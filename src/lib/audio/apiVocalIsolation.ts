// Client for API vocal isolation (Replicate Spleeter via isolate-vocals and
// check-vocal-isolation). The Replicate token lives only in the edge functions.
import { TIMEOUTS } from './timeouts.ts';
import { EdgeError, invokeEdge, isCancelled, sleep, throwIfAborted } from './edge.ts';

export type VocalIsolationOutcome =
  /** Vocals are ready; transcribe with this prediction as the source. */
  | { kind: 'isolated'; predictionId: string }
  /** Isolation is not available or did not work; use another input. Not an error. */
  | { kind: 'skipped'; reason: string };

interface StartResponse {
  success?: boolean;
  skipVocalIsolation?: boolean;
  predictionId?: string;
  message?: string;
  error?: string;
}

interface StatusResponse {
  status?: string;
  vocalUrl?: string;
  error?: string;
}

/**
 * Start isolation for an uploaded file and wait for it. Always resolves (skipped on any
 * provider problem) unless cancelled. `onStatus` receives short progress text.
 */
export async function isolateVocalsWithApi(audioPath: string, signal?: AbortSignal, onStatus?: (text: string) => void): Promise<VocalIsolationOutcome> {
  let start: StartResponse;
  try {
    start = await invokeEdge<StartResponse>('isolate-vocals', { audioPath }, TIMEOUTS.startPredictionClientMs, signal);
  } catch (e) {
    if (isCancelled(e)) throw e;
    return { kind: 'skipped', reason: e instanceof Error ? e.message : 'Vocal isolation is unavailable' };
  }
  // The function answers 200 with skipVocalIsolation on provider problems: check the flag, not the status.
  if (start.skipVocalIsolation || !start.success || !start.predictionId) {
    return { kind: 'skipped', reason: start.message || start.error || 'Vocal isolation is not configured' };
  }

  const id = start.predictionId;
  const began = Date.now();
  let misses = 0;
  while (Date.now() - began < TIMEOUTS.vocalIsolationMaxMs) {
    await sleep(TIMEOUTS.vocalPollIntervalMs, signal);
    throwIfAborted(signal);
    let s: StatusResponse;
    try {
      s = await invokeEdge<StatusResponse>('check-vocal-isolation', { predictionId: id }, TIMEOUTS.statusCheckClientMs, signal);
      misses = 0;
    } catch (e) {
      if (isCancelled(e)) throw e;
      // 504 and network blips: keep polling a few times before giving up.
      if (++misses >= 5) return { kind: 'skipped', reason: e instanceof EdgeError ? e.message : 'Vocal isolation status could not be read' };
      continue;
    }
    if (s.status === 'succeeded') return { kind: 'isolated', predictionId: id };
    if (s.status === 'failed') return { kind: 'skipped', reason: s.error || 'Vocal isolation failed' };
    const secs = Math.round((Date.now() - began) / 1000);
    onStatus?.(s.status === 'starting' ? `Waiting for a vocal-isolation worker… ${secs}s` : `Isolating vocals… ${secs}s`);
  }
  return { kind: 'skipped', reason: `Vocal isolation took longer than ${Math.round(TIMEOUTS.vocalIsolationMaxMs / 60000)} minutes` };
}
