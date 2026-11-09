// API stem separation: starting a job, remembering its prediction id for this tab
// session, and building the instrumental mix in the browser.
//
// There is no column for the Replicate prediction id, so it is kept in memory here.
// After a reload, check-stem-separation finds the prediction from the song's audio URL
// instead (see that function). A `songs.stem_prediction_id` column would remove the lookup.
import { supabase } from '../supabase.ts';
import { invokeEdge } from './edge.ts';
import { decodeToMono } from './decode.ts';
import { AUDIO_BUCKET, publicAudioUrl } from './storage.ts';
import { TIMEOUTS } from './timeouts.ts';
import { encodeWav } from './wav.ts';

const predictions = new Map<string, string>();

export function rememberStemPrediction(songId: string, predictionId: string): void {
  predictions.set(songId, predictionId);
}

export function rememberedStemPrediction(songId: string): string | undefined {
  return predictions.get(songId);
}

export interface StemStartResponse {
  success?: boolean;
  predictionId?: string;
  error?: string;
}

/** Start htdemucs for a song that already exists. Throws with a readable message on failure. */
export async function startStemSeparation(songId: string, audioPath: string, signal?: AbortSignal): Promise<string> {
  const res = await invokeEdge<StemStartResponse>('separate-stems-api', { songId, audioPath }, TIMEOUTS.startPredictionClientMs, signal);
  if (!res?.success || !res.predictionId) throw new Error(res?.error || 'High-quality separation could not be started');
  rememberStemPrediction(songId, res.predictionId);
  return res.predictionId;
}

export interface StemCheckResponse {
  status: 'pending' | 'processing' | 'completed' | 'failed';
  vocalUrl?: string | null;
  instrumentalUrl?: string | null;
  /** Public URLs of the copied stems by name (vocals, bass, drums, other, ...). */
  stems?: Record<string, string>;
  error?: string | null;
}

export async function checkStemSeparation(songId: string, signal?: AbortSignal): Promise<StemCheckResponse> {
  return invokeEdge<StemCheckResponse>(
    'check-stem-separation',
    { songId, predictionId: rememberedStemPrediction(songId) },
    TIMEOUTS.statusCheckClientMs + 90_000, // the finishing call also copies the stems into storage
    signal,
  );
}

/** Stem folder for a song: {userId}/stems/{songId}/ */
export function stemFolder(userId: string, songId: string): string {
  return `${userId}/stems/${songId}`;
}

/** Non-vocal stems already copied for a song (bass, drums, other, and guitar/piano when present). */
export async function listAccompanimentStems(userId: string, songId: string): Promise<string[]> {
  const folder = stemFolder(userId, songId);
  const { data, error } = await supabase.storage.from(AUDIO_BUCKET).list(folder, { limit: 20 });
  if (error) throw new Error(error.message);
  return (data ?? [])
    .map((f) => f.name)
    .filter((n) => /\.(mp3|wav|ogg)$/i.test(n) && !/^(vocals|instrumental)\./i.test(n))
    .map((n) => publicAudioUrl(`${folder}/${n}`));
}

/** Largest WAV we write (the bucket limit is 50 MB). */
const MAX_MIX_BYTES = 45 * 1024 * 1024;

/**
 * Instrumental = the sum of every non-vocal stem (bass + drums + other [+ guitar + piano]).
 * htdemucs stems add back up to the original mix, so summing them gives the song without
 * the vocal. Written as mono 16-bit WAV, at the highest rate (<= 44.1 kHz) that fits.
 */
export async function mixAccompaniment(stemUrls: string[]): Promise<Blob> {
  if (!stemUrls.length) throw new Error('No accompaniment stems to mix');
  const buffers: AudioBuffer[] = [];
  for (const url of stemUrls) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Could not download a stem (${res.status})`);
    buffers.push(await decodeToMono(await res.arrayBuffer()));
  }
  let length = 0;
  for (const b of buffers) if (b.length > length) length = b.length;
  const mix = new Float32Array(length);
  for (const b of buffers) {
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) mix[i] += d[i];
  }
  const srcRate = buffers[0].sampleRate;
  const seconds = length / srcRate;
  const fitRate = Math.floor((MAX_MIX_BYTES - 44) / 2 / Math.max(1, seconds));
  const rate = Math.max(8_000, Math.min(srcRate, fitRate));
  if (rate === srcRate) return encodeWav([mix], srcRate);
  // Resample with the browser's renderer.
  const outLen = Math.ceil(seconds * rate);
  const ctx = new OfflineAudioContext(1, outLen, rate);
  const buf = ctx.createBuffer(1, length, srcRate);
  buf.copyToChannel(mix, 0);
  const node = ctx.createBufferSource();
  node.buffer = buf;
  node.connect(ctx.destination);
  node.start(0);
  const out = await ctx.startRendering();
  return encodeWav([out.getChannelData(0)], rate);
}

/** Mix, upload to {user}/stems/{song}/instrumental.wav and record it on the song (RLS-scoped update). */
export async function buildInstrumentalTrack(userId: string, songId: string, stemUrls?: string[]): Promise<string> {
  const urls = stemUrls?.length ? stemUrls : await listAccompanimentStems(userId, songId);
  const wav = await mixAccompaniment(urls);
  const path = `${stemFolder(userId, songId)}/instrumental.wav`;
  // upsert so a retry after a half-finished attempt works
  const { error } = await supabase.storage.from(AUDIO_BUCKET).upload(path, wav, { contentType: 'audio/wav', upsert: true });
  if (error) throw new Error(`Saving the instrumental mix failed: ${error.message}`);
  const url = publicAudioUrl(path);
  const { error: dbError } = await supabase.from('songs').update({ instrumental_track_url: url }).eq('id', songId).eq('artist_id', userId);
  if (dbError) throw new Error(dbError.message);
  return url;
}
