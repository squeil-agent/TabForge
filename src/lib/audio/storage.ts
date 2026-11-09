// Storage helpers for the audio-files bucket. Every object lives under {userId}/ so the
// bucket's row-level policies accept it.
import { supabase } from '../supabase.ts';
import { withTimeout } from './edge.ts';
import { MAX_UPLOAD_BYTES, TIMEOUTS } from './timeouts.ts';

export const AUDIO_BUCKET = 'audio-files';

/** MIME types the bucket accepts (storage.buckets.allowed_mime_types). */
export const ACCEPTED_AUDIO_TYPES = ['audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/x-wav', 'audio/wave', 'audio/ogg'];
export const ACCEPTED_EXTENSIONS = ['.mp3', '.wav', '.ogg'];

/** Content type for a file, falling back to its extension when the browser gives none. */
export function audioContentType(file: { name: string; type: string }): string | null {
  if (ACCEPTED_AUDIO_TYPES.includes(file.type)) return file.type;
  const ext = file.name.toLowerCase().match(/\.[a-z0-9]+$/)?.[0];
  if (ext === '.mp3') return 'audio/mpeg';
  if (ext === '.wav') return 'audio/wav';
  if (ext === '.ogg') return 'audio/ogg';
  return null;
}

/** Problem with a picked file, or null when it can be uploaded. */
export function validateAudioFile(file: { name: string; type: string; size: number }): string | null {
  if (!audioContentType(file)) return 'Choose an MP3, WAV or OGG file.';
  if (file.size === 0) return 'This file is empty.';
  if (file.size > MAX_UPLOAD_BYTES) {
    return `This file is ${(file.size / 1024 / 1024).toFixed(1)} MB. The limit is ${MAX_UPLOAD_BYTES / 1024 / 1024} MB.`;
  }
  return null;
}

export function safeFileName(name: string): string {
  const dot = name.lastIndexOf('.');
  const base = (dot > 0 ? name.slice(0, dot) : name)
    .normalize('NFKD')
    .replace(/[^\w.-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '')
    .slice(0, 80) || 'audio';
  const ext = dot > 0 ? name.slice(dot).toLowerCase().replace(/[^.a-z0-9]/g, '') : '';
  return `${base}${ext}`;
}

/** `{user.id}/{Date.now()}-{safe-name}` */
export function audioUploadPath(userId: string, fileName: string): string {
  return `${userId}/${Date.now()}-${safeFileName(fileName)}`;
}

export function publicAudioUrl(path: string): string {
  return supabase.storage.from(AUDIO_BUCKET).getPublicUrl(path).data.publicUrl;
}

/**
 * Upload with a timeout. The storage client cannot abort an upload in flight, so on
 * timeout this rejects and removes the object if the upload still lands later.
 */
export async function uploadAudio(path: string, body: Blob, contentType: string, timeoutMs: number = TIMEOUTS.storageUploadMs): Promise<void> {
  const upload = supabase.storage.from(AUDIO_BUCKET).upload(path, body, { contentType, upsert: false, cacheControl: '3600' });
  const result = await withTimeout(upload, timeoutMs, 'Uploading the audio', () => {
    void upload.then(() => removeAudio([path]));
  });
  if (result.error) throw new Error(`Upload failed: ${result.error.message}`);
}

/** Best-effort delete; never throws (used during cleanup). */
export async function removeAudio(paths: (string | null | undefined)[]): Promise<void> {
  const list = paths.filter((p): p is string => !!p);
  if (!list.length) return;
  try {
    const { error } = await supabase.storage.from(AUDIO_BUCKET).remove(list);
    if (error) console.warn('[TabForge] Could not remove uploaded audio', error.message);
  } catch (e) {
    console.warn('[TabForge] Could not remove uploaded audio', e);
  }
}

/** Storage path from a public audio-files URL, or null if it is not one. */
export function pathFromPublicUrl(url: string): string | null {
  const marker = `/storage/v1/object/public/${AUDIO_BUCKET}/`;
  const i = url.indexOf(marker);
  return i >= 0 ? decodeURIComponent(url.slice(i + marker.length).split('?')[0]) : null;
}
