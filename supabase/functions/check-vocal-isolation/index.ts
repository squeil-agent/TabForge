// check-vocal-isolation: status of an isolate-vocals job the caller started.
//
// Body:     { predictionId }
// Response: { status: "succeeded", vocalUrl }          vocals ready (Replicate URL, kept ~1 hour)
//           { status: "failed", error }                 failed or canceled
//           { status: "<starting|processing|...>" }     still running: keep polling
// 504 when Replicate does not answer within 15 s; 403 when the job is not on the caller's audio.
// To transcribe, pass the predictionId to transcribe-deepgram (it re-checks ownership), not the URL.
// Secret: REPLICATE_API_TOKEN.
import { fetchWithTimeout, json, preflight, requireUser } from '../_shared/http.ts';

// Keep in step with src/lib/audio/timeouts.ts (checked by timeouts.test.ts).
const REPLICATE_STATUS_TIMEOUT_MS = 15_000;

const BUCKET = 'audio-files';

function ownedPath(userId: string, supabaseUrl: string, audioUrl?: string): string | null {
  if (!audioUrl) return null;
  const prefix = `${supabaseUrl.replace(/\/+$/, '')}/storage/v1/object/public/${BUCKET}/`;
  if (!audioUrl.startsWith(prefix)) return null;
  const path = decodeURIComponent(audioUrl.slice(prefix.length).split('?')[0]);
  if (path.includes('..') || path.startsWith('/') || path.includes('\\') || !/^[\w./-]+$/.test(path)) return null;
  return path.startsWith(`${userId}/`) && path.length > userId.length + 1 ? path : null;
}

interface Prediction {
  status?: string;
  input?: { audio?: string };
  output?: unknown;
  error?: string | null;
}

// Every response, including unexpected failures, carries CORS headers.
Deno.serve((req) =>
  handle(req).catch((e: unknown) => {
    console.error(`[check-vocal-isolation]`, e);
    return json({ error: "Unexpected server error" }, 500);
  }),
);

async function handle(req: Request): Promise<Response> {
  const pre = preflight(req);
  if (pre) return pre;
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405);

  const caller = await requireUser(req);
  if (caller instanceof Response) return caller;

  let body: { predictionId?: string };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Send a JSON body' }, 400);
  }
  const id = body.predictionId;
  if (!id || !/^[a-z0-9]{10,64}$/i.test(id)) return json({ status: 'failed', error: 'A valid predictionId is required' }, 400);

  const token = Deno.env.get('REPLICATE_API_TOKEN');
  if (!token) return json({ status: 'failed', error: 'Vocal isolation is not configured', skipVocalIsolation: true });

  let p: Prediction;
  try {
    const res = await fetchWithTimeout(`https://api.replicate.com/v1/predictions/${id}`, { headers: { Authorization: `Bearer ${token}` } }, REPLICATE_STATUS_TIMEOUT_MS);
    if (!res.ok) return json({ status: 'error', error: `Replicate status ${res.status}` }, 502);
    p = await res.json();
  } catch (e) {
    if ((e as { name?: string })?.name === 'AbortError') return json({ status: 'error', error: 'Replicate did not answer in time' }, 504);
    return json({ status: 'error', error: 'Could not reach Replicate' }, 502);
  }

  if (!ownedPath(caller.user.id, Deno.env.get('SUPABASE_URL')!, p.input?.audio)) return json({ status: 'failed', error: 'This job is not yours' }, 403);

  if (p.status === 'succeeded') {
    // Documented output: { vocals: uri, accompaniment: uri }. A bare string is accepted defensively.
    const out = p.output as { vocals?: unknown } | string | null | undefined;
    const vocalUrl = typeof out === 'string' ? out : typeof out?.vocals === 'string' ? out.vocals : null;
    if (!vocalUrl) return json({ status: 'failed', error: 'The job finished without a vocal track' });
    return json({ status: 'succeeded', vocalUrl });
  }
  if (p.status === 'failed') return json({ status: 'failed', error: p.error || 'Vocal isolation failed' });
  if (p.status === 'canceled') return json({ status: 'failed', error: 'Vocal isolation was canceled' });
  return json({ status: p.status ?? 'processing' });
}
