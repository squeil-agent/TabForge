// transcribe-deepgram: word-timed lyrics from the caller's own audio with Deepgram nova-2.
//
// Body (one source):
//   { audioPath: "{user.id}/...", language?: "en" }        a file in audio-files under the caller's folder
//   { audioUrl: "<public audio-files URL>", language? }   same, as its public URL
//   { vocalPredictionId: "<replicate id>", language? }    the vocals of an isolate-vocals job the caller started
// Response: { transcript, words: [{word, start, end, confidence}], duration, confidence, language }
//
// Secrets: DEEPGRAM_API_KEY (required), REPLICATE_API_TOKEN (only for vocalPredictionId).
// Limits: opening the source 20 s, Deepgram upload + transcription 120 s (504 on either).
// The audio is streamed from the source to Deepgram, so long files do not sit in memory.
// Not enabled: music_detection (earlier docs claimed it; it is not a nova-2 option here).
import { fetchWithTimeout, json, preflight, requireUser } from '../_shared/http.ts';

// Keep in step with src/lib/audio/timeouts.ts (checked by timeouts.test.ts).
const SOURCE_FETCH_TIMEOUT_MS = 20_000;
const DEEPGRAM_TIMEOUT_MS = 120_000;
const REPLICATE_STATUS_TIMEOUT_MS = 15_000;

const BUCKET = 'audio-files';

interface Body {
  audioPath?: string;
  audioUrl?: string;
  vocalPredictionId?: string;
  language?: string;
}

interface DeepgramWord {
  word: string;
  punctuated_word?: string;
  start: number;
  end: number;
  confidence: number;
}

interface DeepgramResponse {
  metadata?: { duration?: number };
  results?: {
    channels?: { detected_language?: string; alternatives?: { transcript?: string; confidence?: number; words?: DeepgramWord[] }[] }[];
  };
}

/** Storage path under the caller's folder, from a path or a public URL; null if it is not theirs. */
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

function isAbort(e: unknown): boolean {
  return e instanceof DOMException ? e.name === 'AbortError' : (e as { name?: string })?.name === 'AbortError';
}

const EXT_TYPES: Record<string, string> = { mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', flac: 'audio/flac', m4a: 'audio/mp4' };

/** The real content type: the source's header, or the file extension when the header is generic. */
function contentTypeFor(header: string | null, url: string): string {
  const h = (header ?? '').split(';')[0].trim().toLowerCase();
  if (h.startsWith('audio/')) return h === 'audio/mp3' ? 'audio/mpeg' : h;
  const ext = new URL(url).pathname.split('.').pop()?.toLowerCase() ?? '';
  return EXT_TYPES[ext] ?? 'audio/mpeg';
}

// Every response, including unexpected failures, carries CORS headers.
Deno.serve((req) =>
  handle(req).catch((e: unknown) => {
    console.error(`[transcribe-deepgram]`, e);
    return json({ error: "Unexpected server error" }, 500);
  }),
);

async function handle(req: Request): Promise<Response> {
  const pre = preflight(req);
  if (pre) return pre;
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405);

  const caller = await requireUser(req);
  if (caller instanceof Response) return caller;
  const { user } = caller;

  const apiKey = Deno.env.get('DEEPGRAM_API_KEY');
  if (!apiKey) return json({ error: 'Transcription is not configured on the server (DEEPGRAM_API_KEY is missing).' }, 500);
  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;

  let body: Body;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Send a JSON body' }, 400);
  }
  const language = typeof body.language === 'string' && /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/.test(body.language) ? body.language : 'en';

  // 1. Resolve a source the caller owns.
  let sourceUrl: string;
  if (body.vocalPredictionId) {
    const token = Deno.env.get('REPLICATE_API_TOKEN');
    if (!token) return json({ error: 'Vocal isolation is not configured' }, 400);
    if (!/^[a-z0-9]{10,64}$/i.test(body.vocalPredictionId)) return json({ error: 'Invalid prediction id' }, 400);
    let prediction: { status?: string; input?: { audio?: string }; output?: unknown };
    try {
      const r = await fetchWithTimeout(`https://api.replicate.com/v1/predictions/${body.vocalPredictionId}`, { headers: { Authorization: `Bearer ${token}` } }, REPLICATE_STATUS_TIMEOUT_MS);
      if (!r.ok) return json({ error: `Could not read the vocal isolation job (${r.status})` }, 502);
      prediction = await r.json();
    } catch (e) {
      return isAbort(e) ? json({ error: 'Vocal isolation status timed out' }, 504) : json({ error: 'Could not reach the vocal isolation service' }, 502);
    }
    // The job's input must be the caller's own upload.
    if (!ownedPath(user.id, supabaseUrl, undefined, prediction.input?.audio)) return json({ error: 'That vocal track does not belong to you' }, 403);
    if (prediction.status !== 'succeeded') return json({ error: 'Vocal isolation has not finished' }, 409);
    // Spleeter (soykertje/spleeter) output: { vocals: uri, accompaniment: uri }. Accept a bare string defensively.
    const out = prediction.output as { vocals?: unknown } | string | undefined;
    const vocals = typeof out === 'string' ? out : typeof out?.vocals === 'string' ? out.vocals : null;
    if (!vocals) return json({ error: 'The vocal isolation job returned no vocal track' }, 502);
    let host: string;
    try {
      host = new URL(vocals).hostname;
    } catch {
      return json({ error: 'The vocal isolation job returned an invalid URL' }, 502);
    }
    if (!(host === 'replicate.delivery' || host.endsWith('.replicate.delivery'))) return json({ error: 'Unexpected vocal track location' }, 502);
    sourceUrl = vocals;
  } else {
    const path = ownedPath(user.id, supabaseUrl, body.audioPath, body.audioUrl);
    if (!path) return json({ error: 'audioPath must be a file in your own audio folder' }, 403);
    sourceUrl = publicUrl(supabaseUrl, path);
  }

  // 2. Open the source.
  let source: Response;
  try {
    source = await fetchWithTimeout(sourceUrl, {}, SOURCE_FETCH_TIMEOUT_MS);
  } catch (e) {
    return isAbort(e) ? json({ error: 'Fetching the audio timed out' }, 504) : json({ error: 'Could not fetch the audio' }, 502);
  }
  if (!source.ok || !source.body) return json({ error: `Could not fetch the audio (${source.status})` }, 400);
  const contentType = contentTypeFor(source.headers.get('content-type'), sourceUrl);

  // 3. Stream it to Deepgram.
  const params = new URLSearchParams({
    model: 'nova-2',
    smart_format: 'true',
    punctuate: 'true',
    words: 'true',
    utterances: 'true',
    filler_words: 'false',
    language,
  });
  const headers: Record<string, string> = { Authorization: `Token ${apiKey}`, 'Content-Type': contentType };
  const length = source.headers.get('content-length');
  if (length) headers['Content-Length'] = length;

  let dg: Response;
  const started = Date.now();
  try {
    dg = await fetchWithTimeout(`https://api.deepgram.com/v1/listen?${params}`, { method: 'POST', headers, body: source.body }, DEEPGRAM_TIMEOUT_MS);
  } catch (e) {
    if (isAbort(e)) return json({ error: `Transcription took longer than ${DEEPGRAM_TIMEOUT_MS / 1000} s` }, 504);
    return json({ error: 'Could not reach the transcription service' }, 502);
  }
  if (!dg.ok) {
    const detail = (await dg.text().catch(() => '')).slice(0, 300);
    console.error('[transcribe-deepgram] Deepgram error', dg.status, detail);
    return json({ error: `Transcription failed (${dg.status})`, details: detail }, dg.status >= 500 ? 502 : 400);
  }
  let result: DeepgramResponse;
  try {
    result = await dg.json();
  } catch {
    return json({ error: 'Transcription service returned an unreadable answer' }, 502);
  }
  const channel = result.results?.channels?.[0];
  const alt = channel?.alternatives?.[0];
  const words = (alt?.words ?? []).map((w) => ({ word: w.punctuated_word || w.word, start: w.start, end: w.end, confidence: w.confidence }));
  console.log(`[transcribe-deepgram] ${words.length} words in ${Date.now() - started} ms (${contentType})`);
  return json({
    transcript: alt?.transcript ?? '',
    words,
    duration: result.metadata?.duration ?? null,
    confidence: alt?.confidence ?? null,
    language: channel?.detected_language ?? language,
  });
}
