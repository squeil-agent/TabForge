// check-stem-separation: advance one of the caller's API stem jobs. Polled by
// StemSeparationStatus every 5 s until the song reaches 'completed' or 'failed'.
//
// Body:     { songId, predictionId? }
//           predictionId is optional: without it (after a page reload) the job is found among
//           recent Replicate predictions by the song's audio URL.
// Response: { status: 'pending'|'processing'|'completed'|'failed', vocalUrl, instrumentalUrl,
//             stems: { vocals, bass, drums, other, ... } (public URLs), error }
//
// Security: the caller must own the song (checked before any write; writes go through the
// RLS-scoped client) and the prediction's input must be that song's audio.
//
// On success the stems are COPIED into audio-files/{user.id}/stems/{songId}/, because Replicate
// deletes prediction outputs after one hour (replicate.com/docs/topics/predictions/data-retention).
//
// Instrumental track: cjwbw/demucs (htdemucs) outputs { vocals, bass, drums, other } and, per its
// schema, optional guitar/piano; it has no instrumental output. The old code stored the first
// non-vocal stem (usually just the bass). Mixing MP3s needs a decoder this runtime does not have,
// so instrumental_track_url stays null here and StemSeparationStatus mixes every non-vocal stem
// in the browser (src/lib/audio/stemJobs.ts), uploads it, and saves the URL. If a future model
// version returns an accompaniment/no_vocals/instrumental output, that is used directly.
//
// Jobs never stay 'processing' forever: after 30 min the prediction is cancelled and the song
// is marked failed; a job that cannot be found 10 min after starting is marked failed too.
// Limits: Replicate status 15 s (504), each stem copy 60 s.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.57.4';
import { fetchWithTimeout, json, preflight, requireUser } from '../_shared/http.ts';

// Keep in step with src/lib/audio/timeouts.ts (checked by timeouts.test.ts).
const REPLICATE_STATUS_TIMEOUT_MS = 15_000;
const STEM_COPY_TIMEOUT_MS = 60_000;
const STEM_JOB_MAX_MS = 30 * 60_000;
const LOOKUP_GRACE_MS = 10 * 60_000;

const DEMUCS_VERSION = '25a173108cff36ef9f80f854c162d01df9e6528be175794b81158fa03836d953';
const BUCKET = 'audio-files';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STEM_NAMES = ['vocals', 'bass', 'drums', 'other', 'guitar', 'piano', 'accompaniment', 'no_vocals', 'instrumental'];
const INSTRUMENTAL_KEYS = ['instrumental', 'accompaniment', 'no_vocals'];

interface Song {
  id: string;
  artist_id: string;
  audio_url: string | null;
  separation_method: string | null;
  processing_status: string | null;
  vocal_track_url: string | null;
  instrumental_track_url: string | null;
  processing_error: string | null;
  api_processing_started_at: string | null;
}

interface Prediction {
  id: string;
  version?: string;
  status?: string;
  created_at?: string;
  input?: { audio?: string };
  output?: unknown;
  error?: string | null;
}

function ownedPath(userId: string, supabaseUrl: string, audioUrl?: string | null): string | null {
  if (!audioUrl) return null;
  const prefix = `${supabaseUrl.replace(/\/+$/, '')}/storage/v1/object/public/${BUCKET}/`;
  if (!audioUrl.startsWith(prefix)) return null;
  const path = decodeURIComponent(audioUrl.slice(prefix.length).split('?')[0]);
  if (path.includes('..') || path.startsWith('/') || path.includes('\\') || !/^[\w./-]+$/.test(path)) return null;
  return path.startsWith(`${userId}/`) && path.length > userId.length + 1 ? path : null;
}

function publicUrl(supabaseUrl: string, path: string): string {
  return `${supabaseUrl.replace(/\/+$/, '')}/storage/v1/object/public/${BUCKET}/${path.split('/').map(encodeURIComponent).join('/')}`;
}

const isAbort = (e: unknown) => (e as { name?: string })?.name === 'AbortError';

async function replicate(token: string, path: string, init: RequestInit = {}): Promise<Response> {
  return fetchWithTimeout(`https://api.replicate.com/v1${path}`, { ...init, headers: { Authorization: `Bearer ${token}`, ...(init.headers ?? {}) } }, REPLICATE_STATUS_TIMEOUT_MS);
}

/** Find this song's job among recent predictions (newest first, up to 3 pages). */
async function findPrediction(token: string, audioPath: string, supabaseUrl: string, userId: string, startedAt: number | null): Promise<string | null> {
  let url: string | null = '/predictions';
  let detailLookups = 0;
  for (let page = 0; page < 3 && url; page++) {
    const res = await replicate(token, url);
    if (!res.ok) return null;
    const data = (await res.json()) as { results?: Prediction[]; next?: string | null };
    for (const p of data.results ?? []) {
      const created = p.created_at ? Date.parse(p.created_at) : NaN;
      if (startedAt && Number.isFinite(created) && created < startedAt - 60_000) return null; // older than this job
      if (p.version && p.version !== DEMUCS_VERSION) continue;
      let input = p.input;
      // The list may omit inputs; read a few candidates in full.
      if (!input && detailLookups < 5) {
        detailLookups++;
        const one = await replicate(token, `/predictions/${p.id}`);
        if (one.ok) input = ((await one.json()) as Prediction).input;
      }
      if (ownedPath(userId, supabaseUrl, input?.audio) === audioPath) return p.id;
    }
    url = data.next ? data.next.replace('https://api.replicate.com/v1', '') : null;
  }
  return null;
}

function extOf(url: string): string {
  const ext = new URL(url).pathname.split('.').pop()?.toLowerCase() ?? '';
  return ['mp3', 'wav', 'ogg'].includes(ext) ? ext : 'mp3';
}

const TYPES: Record<string, string> = { mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg' };

/** Copy one Replicate output into the caller's stem folder; returns its public URL. */
async function copyStem(db: SupabaseClient, supabaseUrl: string, folder: string, name: string, url: string): Promise<string> {
  const host = new URL(url).hostname;
  if (!(host === 'replicate.delivery' || host.endsWith('.replicate.delivery'))) throw new Error(`Unexpected stem location for ${name}`);
  const res = await fetchWithTimeout(url, {}, STEM_COPY_TIMEOUT_MS);
  if (!res.ok) throw new Error(`Downloading ${name} failed (${res.status})`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  const ext = extOf(url);
  const path = `${folder}/${name}.${ext}`;
  const { error } = await db.storage.from(BUCKET).upload(path, bytes, { contentType: TYPES[ext], upsert: true });
  if (error) throw new Error(`Saving ${name} failed: ${error.message}`);
  return publicUrl(supabaseUrl, path);
}

async function listStems(db: SupabaseClient, supabaseUrl: string, folder: string): Promise<Record<string, string>> {
  const { data } = await db.storage.from(BUCKET).list(folder, { limit: 20 });
  const out: Record<string, string> = {};
  for (const f of data ?? []) {
    const name = f.name.replace(/\.[^.]+$/, '');
    if (STEM_NAMES.includes(name)) out[name] = publicUrl(supabaseUrl, `${folder}/${f.name}`);
  }
  return out;
}

// Every response, including unexpected failures, carries CORS headers.
Deno.serve((req) =>
  handle(req).catch((e: unknown) => {
    console.error(`[check-stem-separation]`, e);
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

  let body: { songId?: string; predictionId?: string };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Send a JSON body' }, 400);
  }
  if (!body.songId || !UUID.test(body.songId)) return json({ error: 'A valid songId is required' }, 400);
  if (body.predictionId && !/^[a-z0-9]{10,64}$/i.test(body.predictionId)) return json({ error: 'Invalid predictionId' }, 400);

  // Ownership before anything else.
  const { data, error } = await db
    .from('songs')
    .select('id, artist_id, audio_url, separation_method, processing_status, vocal_track_url, instrumental_track_url, processing_error, api_processing_started_at')
    .eq('id', body.songId)
    .eq('artist_id', user.id)
    .maybeSingle();
  if (error) return json({ error: error.message }, 500);
  const song = data as Song | null;
  if (!song) return json({ error: 'Song not found' }, 404);
  if (song.separation_method !== 'api_based') return json({ error: 'This song does not use API separation' }, 400);

  const folder = `${user.id}/stems/${song.id}`;
  const update = (fields: Record<string, unknown>) => db.from('songs').update(fields).eq('id', song.id).eq('artist_id', user.id);
  const failed = async (message: string) => {
    await update({ processing_status: 'failed', processing_error: message });
    return json({ status: 'failed', vocalUrl: null, instrumentalUrl: null, stems: {}, error: message });
  };

  if (song.processing_status === 'completed') {
    return json({ status: 'completed', vocalUrl: song.vocal_track_url, instrumentalUrl: song.instrumental_track_url, stems: await listStems(db, supabaseUrl, folder), error: null });
  }
  if (song.processing_status === 'failed') {
    return json({ status: 'failed', vocalUrl: null, instrumentalUrl: null, stems: {}, error: song.processing_error });
  }

  const token = Deno.env.get('REPLICATE_API_TOKEN');
  if (!token) return failed('High-quality separation is not configured on this server.');

  const audioPath = ownedPath(user.id, supabaseUrl, song.audio_url);
  if (!audioPath) return failed('This song has no audio file to separate.');
  const startedAt = song.api_processing_started_at ? Date.parse(song.api_processing_started_at) : null;
  const age = startedAt ? Date.now() - startedAt : null;

  let predictionId = body.predictionId ?? null;
  try {
    if (!predictionId) predictionId = await findPrediction(token, audioPath, supabaseUrl, user.id, startedAt);
  } catch (e) {
    if (isAbort(e)) return json({ status: song.processing_status ?? 'processing', error: 'Replicate did not answer in time' }, 504);
    return json({ status: song.processing_status ?? 'processing', error: 'Could not reach Replicate' }, 502);
  }
  if (!predictionId) {
    if (age === null || age > LOOKUP_GRACE_MS) return failed('The separation job could not be found. Start it again.');
    return json({ status: song.processing_status ?? 'pending', vocalUrl: null, instrumentalUrl: null, stems: {}, error: null });
  }

  let p: Prediction;
  try {
    const res = await replicate(token, `/predictions/${predictionId}`);
    if (res.status === 404) return failed('The separation job no longer exists.');
    if (!res.ok) return json({ status: song.processing_status ?? 'processing', error: `Replicate status ${res.status}` }, 502);
    p = await res.json();
  } catch (e) {
    if (isAbort(e)) return json({ status: song.processing_status ?? 'processing', error: 'Replicate did not answer in time' }, 504);
    return json({ status: song.processing_status ?? 'processing', error: 'Could not reach Replicate' }, 502);
  }
  // The job must be this song's audio (stops copying someone else's stems into your song).
  if (ownedPath(user.id, supabaseUrl, p.input?.audio) !== audioPath) return json({ error: 'That job does not belong to this song' }, 403);

  if (p.status === 'failed' || p.status === 'canceled') return failed(p.error || (p.status === 'canceled' ? 'The separation job was canceled.' : 'The separation job failed.'));

  if (p.status === 'succeeded') {
    const output = (p.output && typeof p.output === 'object' ? p.output : {}) as Record<string, unknown>;
    const stems: Record<string, string> = {};
    const problems: string[] = [];
    for (const name of STEM_NAMES) {
      const url = output[name];
      if (typeof url !== 'string') continue;
      try {
        stems[name] = await copyStem(db, supabaseUrl, folder, name, url);
      } catch (e) {
        problems.push(e instanceof Error ? e.message : String(e));
      }
    }
    if (!stems.vocals) {
      // Outputs expire after an hour; past the job limit there is nothing left to retry.
      if (age !== null && age > STEM_JOB_MAX_MS) return failed(`The separated tracks could not be saved: ${problems.join('; ') || 'no vocal output'}`);
      return json({ status: 'processing', vocalUrl: null, instrumentalUrl: null, stems, error: problems.join('; ') || null });
    }
    const instrumentalKey = INSTRUMENTAL_KEYS.find((k) => stems[k]);
    const instrumentalUrl = instrumentalKey ? stems[instrumentalKey] : null;
    await update({
      processing_status: 'completed',
      vocal_track_url: stems.vocals,
      instrumental_track_url: instrumentalUrl,
      processing_error: null,
      api_processing_completed_at: new Date().toISOString(),
    });
    return json({ status: 'completed', vocalUrl: stems.vocals, instrumentalUrl, stems, error: null });
  }

  // starting / processing
  if (age !== null && age > STEM_JOB_MAX_MS) {
    await replicate(token, `/predictions/${predictionId}/cancel`, { method: 'POST' }).catch(() => undefined);
    return failed(`Separation took longer than ${STEM_JOB_MAX_MS / 60000} minutes and was stopped.`);
  }
  if (song.processing_status !== 'processing') await update({ processing_status: 'processing' });
  return json({ status: 'processing', vocalUrl: null, instrumentalUrl: null, stems: {}, error: null });
}
