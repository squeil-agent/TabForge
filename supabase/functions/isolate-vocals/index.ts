// isolate-vocals: start a Replicate Spleeter (2-stem) job on the caller's own upload.
//
// Body:     { audioPath: "{user.id}/..." }  (or audioUrl: the file's public audio-files URL)
// Response: { success: true, predictionId }
//        or HTTP 200 { success: false, skipVocalIsolation: true, message } when isolation is not
//        configured or the provider fails or times out. Clients must check the flag, not the status.
//
// Model: soykertje/spleeter, version cd128044253523c86abfd743dea680c88559ad975ccd72378c8433f067ab5d0a
// (checked on replicate.com 2026-11-08; the hash in the old code, cd128044f8cf..., does not exist).
// Its only input is `audio`; its output is { vocals: uri, accompaniment: uri }. There is no
// `stems` input; the model always returns two stems.
// Secret: REPLICATE_API_TOKEN. Limit: 45 s for the create call.
import { fetchWithTimeout, json, preflight, requireUser } from '../_shared/http.ts';

// Keep in step with src/lib/audio/timeouts.ts (checked by timeouts.test.ts).
const REPLICATE_START_TIMEOUT_MS = 45_000;

const SPLEETER_VERSION = 'cd128044253523c86abfd743dea680c88559ad975ccd72378c8433f067ab5d0a';
const BUCKET = 'audio-files';
const PLACEHOLDER_TOKENS = new Set(['', 'your_replicate_api_token_here', 'changeme', 'placeholder']);

function ownedPath(userId: string, supabaseUrl: string, audioPath?: string, audioUrl?: string): string | null {
  let path = audioPath;
  if (!path && audioUrl) {
    const prefix = `${supabaseUrl.replace(/\/+$/, '')}/storage/v1/object/public/${BUCKET}/`;
    if (!audioUrl.startsWith(prefix)) return null;
    path = decodeURIComponent(audioUrl.slice(prefix.length).split('?')[0]);
  }
  if (!path) return null;
  if (path.includes('..') || path.startsWith('/') || path.includes('\\') || !/^[\w./-]+$/.test(path)) return null;
  return path.startsWith(`${userId}/`) && path.length > userId.length + 1 ? path : null;
}

function publicUrl(supabaseUrl: string, path: string): string {
  return `${supabaseUrl.replace(/\/+$/, '')}/storage/v1/object/public/${BUCKET}/${path.split('/').map(encodeURIComponent).join('/')}`;
}

const skip = (message: string) => json({ success: false, skipVocalIsolation: true, message });

// Every response, including unexpected failures, carries CORS headers.
Deno.serve((req) =>
  handle(req).catch((e: unknown) => {
    console.error(`[isolate-vocals]`, e);
    return skip("Vocal isolation is unavailable; the full mix will be used.");
  }),
);

async function handle(req: Request): Promise<Response> {
  const pre = preflight(req);
  if (pre) return pre;
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405);

  const caller = await requireUser(req);
  if (caller instanceof Response) return caller;

  let body: { audioPath?: string; audioUrl?: string };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Send a JSON body' }, 400);
  }
  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const path = ownedPath(caller.user.id, supabaseUrl, body.audioPath, body.audioUrl);
  if (!path) return json({ error: 'audioPath must be a file in your own audio folder' }, 403);

  const token = (Deno.env.get('REPLICATE_API_TOKEN') ?? '').trim();
  if (PLACEHOLDER_TOKENS.has(token.toLowerCase())) return skip('Vocal isolation is not configured; the full mix will be used.');

  try {
    const res = await fetchWithTimeout(
      'https://api.replicate.com/v1/predictions',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ version: SPLEETER_VERSION, input: { audio: publicUrl(supabaseUrl, path) } }),
      },
      REPLICATE_START_TIMEOUT_MS,
    );
    if (!res.ok) {
      const detail = (await res.text().catch(() => '')).slice(0, 300);
      console.error('[isolate-vocals] Replicate error', res.status, detail);
      return skip(`Vocal isolation service error (${res.status}); the full mix will be used.`);
    }
    const prediction = (await res.json()) as { id?: string };
    if (!prediction.id) return skip('Vocal isolation did not start; the full mix will be used.');
    return json({ success: true, predictionId: prediction.id });
  } catch (e) {
    const timedOut = (e as { name?: string })?.name === 'AbortError';
    console.error('[isolate-vocals]', timedOut ? 'timeout' : e);
    return skip(timedOut ? 'Vocal isolation did not answer in time; the full mix will be used.' : 'Vocal isolation is unavailable; the full mix will be used.');
  }
}
