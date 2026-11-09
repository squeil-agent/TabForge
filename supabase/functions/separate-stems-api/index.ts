// separate-stems-api: start Replicate htdemucs (4 stems) for one of the caller's songs.
//
// Body:     { songId, audioPath? | audioUrl? }  audio defaults to the song's audio_url; it must be
//           in audio-files/{user.id}/ and, when the song has audio, be that same file.
// Response: { success: true, predictionId }  or  { success: false, error } (song marked failed).
// Writes (caller's own row only, through the RLS-scoped client): processing_status 'processing',
// separation_method 'api_based', api_processing_started_at, cleared error and track URLs.
//
// Model: cjwbw/demucs, version 25a173108cff36ef9f80f854c162d01df9e6528be175794b81158fa03836d953
// (the latest listed on replicate.com, checked 2026-11-08). Inputs used: audio, model_name
// ("htdemucs"; the old code sent "model", which the model ignores), output_format ("mp3").
// Secret: REPLICATE_API_TOKEN. Limit: 45 s for the create call.
import { fetchWithTimeout, json, preflight, requireUser } from '../_shared/http.ts';

// Keep in step with src/lib/audio/timeouts.ts (checked by timeouts.test.ts).
const REPLICATE_START_TIMEOUT_MS = 45_000;

const DEMUCS_VERSION = '25a173108cff36ef9f80f854c162d01df9e6528be175794b81158fa03836d953';
const BUCKET = 'audio-files';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function ownedPath(userId: string, supabaseUrl: string, audioPath?: string | null, audioUrl?: string | null): string | null {
  let path = audioPath ?? undefined;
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

// Every response, including unexpected failures, carries CORS headers.
Deno.serve((req) =>
  handle(req).catch((e: unknown) => {
    console.error(`[separate-stems-api]`, e);
    return json({ error: "Unexpected server error" }, 500);
  }),
);

async function handle(req: Request): Promise<Response> {
  const pre = preflight(req);
  if (pre) return pre;
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405);

  const caller = await requireUser(req);
  if (caller instanceof Response) return caller;
  const { user, db } = caller;
  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;

  let body: { songId?: string; audioPath?: string; audioUrl?: string };
  try {
    body = await req.json();
  } catch {
    return json({ success: false, error: 'Send a JSON body' }, 400);
  }
  if (!body.songId || !UUID.test(body.songId)) return json({ success: false, error: 'A valid songId is required' }, 400);

  // Ownership first: RLS-scoped read plus an explicit owner filter (public songs are readable too).
  const { data: song, error: songError } = await db
    .from('songs')
    .select('id, artist_id, audio_url')
    .eq('id', body.songId)
    .eq('artist_id', user.id)
    .maybeSingle();
  if (songError) return json({ success: false, error: songError.message }, 500);
  if (!song) return json({ success: false, error: 'Song not found' }, 404);

  const songPath = ownedPath(user.id, supabaseUrl, null, song.audio_url as string | null);
  const path = ownedPath(user.id, supabaseUrl, body.audioPath, body.audioUrl) ?? (body.audioPath || body.audioUrl ? null : songPath);
  if (!path) return json({ success: false, error: 'The audio must be a file in your own audio folder' }, 403);
  if (songPath && songPath !== path) return json({ success: false, error: 'That audio does not belong to this song' }, 400);

  const fail = async (message: string, status: number) => {
    await db.from('songs').update({ processing_status: 'failed', separation_method: 'api_based', processing_error: message }).eq('id', song.id).eq('artist_id', user.id);
    return json({ success: false, error: message }, status);
  };

  const token = Deno.env.get('REPLICATE_API_TOKEN');
  if (!token) return fail('High-quality separation is not configured on this server.', 503);

  let predictionId: string;
  try {
    const res = await fetchWithTimeout(
      'https://api.replicate.com/v1/predictions',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ version: DEMUCS_VERSION, input: { audio: publicUrl(supabaseUrl, path), model_name: 'htdemucs', output_format: 'mp3' } }),
      },
      REPLICATE_START_TIMEOUT_MS,
    );
    if (!res.ok) {
      const detail = (await res.text().catch(() => '')).slice(0, 300);
      console.error('[separate-stems-api] Replicate error', res.status, detail);
      return fail(`The separation service refused the job (${res.status}).`, 502);
    }
    const prediction = (await res.json()) as { id?: string };
    if (!prediction.id) return fail('The separation service did not return a job id.', 502);
    predictionId = prediction.id;
  } catch (e) {
    const timedOut = (e as { name?: string })?.name === 'AbortError';
    return fail(timedOut ? 'The separation service did not answer in time.' : 'The separation service could not be reached.', timedOut ? 504 : 502);
  }

  const { error: updateError } = await db
    .from('songs')
    .update({
      processing_status: 'processing',
      separation_method: 'api_based',
      api_processing_started_at: new Date().toISOString(),
      api_processing_completed_at: null,
      processing_error: null,
      vocal_track_url: null,
      instrumental_track_url: null,
    })
    .eq('id', song.id)
    .eq('artist_id', user.id);
  if (updateError) console.error('[separate-stems-api] status update failed', updateError.message);

  return json({ success: true, predictionId });
}
