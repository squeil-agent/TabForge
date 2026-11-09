// generate-song: writes or revises a song with Claude, then normalises, fits the
// difficulty and scores it. The API key never leaves this function.
//
// Secrets (Supabase dashboard → Edge Functions → Secrets):
//   ANTHROPIC_API_KEY   required
//   SONG_MODEL          optional, default claude-opus-5-5 (claude-sonnet-5-5 / claude-haiku-5-5 are cheaper)
//   SONG_EFFORT         optional, low | medium | high (default medium)
//   DAILY_SONG_LIMIT    optional, generations per user per 24h (default 25)
import Anthropic from 'npm:@anthropic-ai/sdk@1.1.0';
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.57.4';
import { json, preflight, requireUser } from '../_shared/http.ts';
import { fitDifficulty, normalizeSong } from '../_shared/song/normalize.ts';
import { qualityReport } from '../_shared/song/quality.ts';
import { DEFAULT_REQUEST, type ReviseRequest, type SongRequest } from '../_shared/song/request.ts';
import type { SongDoc } from '../_shared/song/types.ts';
import { createMessage, creativeSeed, repairMessage, reviseMessage, SYSTEM_PROMPT } from './prompt.ts';
import { SONG_SCHEMA } from './schema.ts';

// USD per million tokens [input, output]. Cache reads are billed lower; this is an upper estimate.
const PRICES: Record<string, [number, number]> = {
  'claude-opus-5-5': [4, 20],
  'claude-sonnet-5-5': [2, 10],
  'claude-haiku-5-5': [0.1, 0.5],
};

interface Body {
  mode?: 'create' | 'revise';
  request?: Partial<SongRequest>;
  song?: SongDoc;
  revise?: ReviseRequest;
}

interface Usage {
  input: number;
  output: number;
  calls: number;
}

function sanitizeRequest(r: Partial<SongRequest> | undefined): SongRequest {
  const req: SongRequest = { ...DEFAULT_REQUEST, ...(r ?? {}) };
  const clip = (s: unknown, n: number) => (typeof s === 'string' ? s.slice(0, n) : undefined);
  return {
    ...req,
    idea: clip(req.idea, 1500) ?? '',
    title: clip(req.title, 80) || undefined,
    genres: (Array.isArray(req.genres) ? req.genres : []).slice(0, 3).map((g) => String(g).slice(0, 30)),
    moods: (Array.isArray(req.moods) ? req.moods : []).slice(0, 5).map((m) => ({ name: String(m.name).slice(0, 30), percentage: Number(m.percentage) || 0 })),
    structure: (Array.isArray(req.structure) && req.structure.length ? req.structure : DEFAULT_REQUEST.structure).slice(0, 16).map((p) => String(p).slice(0, 30)),
    vibe: clip(req.vibe, 200) || undefined,
    mustInclude: clip(req.mustInclude, 300) || undefined,
    key: clip(req.key, 20) || undefined,
    timeSignature: clip(req.timeSignature, 5) || undefined,
    language: clip(req.language, 30) || undefined,
    tempo: req.tempo ? Math.min(200, Math.max(50, Number(req.tempo))) : undefined,
    adventurousness: Math.min(1, Math.max(0, Number(req.adventurousness ?? 0.6))),
  };
}

async function callClaude(client: Anthropic, model: string, effort: string, content: string, usage: Usage): Promise<unknown> {
  const params = {
    model,
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort, format: { type: 'json_schema', schema: SONG_SCHEMA } },
    system: [{ type: 'text', text: SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content }],
  };
  // Cheaper models do not take the server-side fallback; drop it for them.
  if (!model.startsWith('claude-opus') && !model.startsWith('claude-sonnet')) {
    delete (params as Record<string, unknown>).fallbacks;
    params.betas = [];
  }
  const res = await client.beta.messages.create(params as unknown as Parameters<typeof client.beta.messages.create>[0]) as Anthropic.Beta.BetaMessage;
  usage.calls++;
  usage.input += (res.usage.input_tokens ?? 0) + (res.usage.cache_creation_input_tokens ?? 0) + (res.usage.cache_read_input_tokens ?? 0);
  usage.output += res.usage.output_tokens ?? 0;
  if (res.stop_reason === 'refusal') throw new SongError('The song writer declined this idea. Try rephrasing it.', 422);
  if (res.stop_reason === 'max_tokens') throw new SongError('The song came out too long. Try fewer sections.', 422);
  const text = res.content.filter((b) => b.type === 'text').map((b) => (b as { text: string }).text).join('');
  try {
    return JSON.parse(text);
  } catch {
    throw new SongError('The song writer returned an unreadable answer. Please try again.', 502);
  }
}

class SongError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

Deno.serve(async (req) => {
  const pre = preflight(req);
  if (pre) return pre;
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405);

  const caller = await requireUser(req);
  if (caller instanceof Response) return caller;
  const { user, db, admin } = caller;

  const apiKey = Deno.env.get('ANTHROPIC_API_KEY');
  if (!apiKey) return json({ error: 'Song writing is not set up yet (ANTHROPIC_API_KEY is missing on the server).' }, 503);
  const model = Deno.env.get('SONG_MODEL') || 'claude-opus-5-5';
  const effort = ['low', 'medium', 'high'].includes(Deno.env.get('SONG_EFFORT') ?? '') ? Deno.env.get('SONG_EFFORT')! : 'medium';
  const dailyLimit = Number(Deno.env.get('DAILY_SONG_LIMIT') ?? 25);

  let body: Body;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Invalid request body' }, 400);
  }
  const mode = body.mode === 'revise' ? 'revise' : 'create';
  const request = sanitizeRequest(body.request);

  // Daily cap per user (counts both new songs and revisions).
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const { count, error: countError } = await admin
    .from('song_generations').select('id', { count: 'exact', head: true })
    .eq('user_id', user.id).gt('api_calls', 0).gte('created_at', since);
  if (countError) return json({ error: 'Could not check your usage. Try again shortly.' }, 500);
  if ((count ?? 0) >= dailyLimit) {
    return json({ error: `You have reached today's limit of ${dailyLimit} songs. It resets 24 hours after your first song today.` }, 429);
  }

  const started = Date.now();
  const usage: Usage = { input: 0, output: 0, calls: 0 };
  const client = new Anthropic({ apiKey, timeout: 110_000, maxRetries: 1 });
  let status = 'ok';
  let errorText: string | null = null;
  try {
    let content: string;
    let seed: { lens: string; anchor: string | null } | null = null;
    if (mode === 'revise') {
      if (!body.song || !body.revise?.instruction?.trim()) return json({ error: 'Nothing to revise' }, 400);
      content = reviseMessage(body.song, { instruction: body.revise.instruction.slice(0, 600), sectionId: body.revise.sectionId }, request);
    } else {
      // Recent titles, so a writer's catalogue does not repeat itself.
      const { data: recent } = await db.from('songs').select('title').eq('artist_id', user.id).order('created_at', { ascending: false }).limit(15);
      seed = creativeSeed(request.adventurousness);
      content = createMessage(request, seed, (recent ?? []).map((r: { title: string }) => r.title).filter(Boolean));
    }

    const raw = await callClaude(client, model, effort, content, usage);
    let song = fitDifficulty(normalizeSong(raw, { title: request.title, key: request.key, genres: request.genres }), request.difficulty);
    let report = qualityReport(song, request);

    // One repair pass for hard failures, if there is time left in this request.
    if (report.hardFailures.length && Date.now() - started < 60_000) {
      const fixed = await callClaude(client, model, effort, repairMessage(song, report.hardFailures.map((f) => `${f.label}: ${f.detail}`)), usage);
      const candidate = fitDifficulty(normalizeSong(fixed, { title: request.title, key: request.key, genres: request.genres }), request.difficulty);
      const candidateReport = qualityReport(candidate, request);
      if (candidateReport.score >= report.score) {
        song = candidate;
        report = candidateReport;
      }
    }

    const writerNote = typeof (raw as { writerNote?: unknown }).writerNote === 'string' ? (raw as { writerNote: string }).writerNote : '';
    const [inP, outP] = PRICES[model] ?? [4, 20];
    const costUsd = (usage.input * inP + usage.output * outP) / 1e6;
    await logGeneration(admin, user.id, mode, model, usage, costUsd, status, null, Date.now() - started);
    return json({
      song,
      report,
      writerNote,
      seed,
      usage: { model, inputTokens: usage.input, outputTokens: usage.output, calls: usage.calls, costUsd: Number(costUsd.toFixed(4)) },
      remainingToday: Math.max(0, dailyLimit - (count ?? 0) - 1),
    });
  } catch (e) {
    status = 'error';
    let message = 'Something went wrong writing the song. Please try again.';
    let code = 500;
    if (e instanceof SongError) {
      message = e.message;
      code = e.status;
    } else if (e instanceof Anthropic.RateLimitError) {
      message = 'The song writer is busy right now. Try again in a minute.';
      code = 429;
    } else if (e instanceof Anthropic.AuthenticationError) {
      message = 'Song writing is misconfigured on the server (API key rejected).';
      code = 503;
    } else if (e instanceof Anthropic.APIConnectionTimeoutError) {
      message = 'The song took too long to write. Try a shorter structure.';
      code = 504;
    } else if (e instanceof Anthropic.APIError) {
      message = `The song writer had a problem (${e.status ?? 'network'}). Please try again.`;
      code = 502;
    }
    errorText = e instanceof Error ? e.message.slice(0, 500) : String(e);
    console.error('generate-song failed', errorText);
    const [inP, outP] = PRICES[model] ?? [4, 20];
    await logGeneration(admin, user.id, mode, model, usage, (usage.input * inP + usage.output * outP) / 1e6, status, errorText, Date.now() - started);
    return json({ error: message }, code);
  }
});

async function logGeneration(
  admin: SupabaseClient, userId: string, mode: string, model: string, usage: Usage,
  costUsd: number, status: string, error: string | null, ms: number,
) {
  const { error: logError } = await admin.from('song_generations').insert({
    user_id: userId, mode, model, input_tokens: usage.input, output_tokens: usage.output,
    api_calls: usage.calls, cost_usd: costUsd, status, error, duration_ms: ms,
  });
  if (logError) console.error('could not log generation', logError.message);
}
