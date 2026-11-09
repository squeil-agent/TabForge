// Tempo from inter-onset intervals (audio-upload AC 10) and the beat grid used for bars.
import type { NoteEvent } from './types.ts';

export const TEMPO_MIN = 60;
export const TEMPO_MAX = 200;
export const TEMPO_DEFAULT = 120;
/** Below this many notes there is not enough rhythm to measure. */
export const TEMPO_MIN_NOTES = 10;
/** Notes looked at for the median interval (spec: the first 50). */
export const TEMPO_NOTE_SAMPLE = 50;
/** Onsets closer than this are one strum/chord, not two beats (same value as segmentation). */
export const ONSET_CLUSTER_SEC = 0.15;

/** Merge onsets within `window` of a cluster's first onset; returns cluster centres, sorted. */
export function clusterOnsets(times: number[], window = ONSET_CLUSTER_SEC): number[] {
  const sorted = times.slice().sort((a, b) => a - b);
  const out: number[] = [];
  let i = 0;
  while (i < sorted.length) {
    const first = sorted[i];
    let sum = first;
    let n = 1;
    let j = i + 1;
    while (j < sorted.length && sorted[j] - first < window) {
      sum += sorted[j];
      n++;
      j++;
    }
    out.push(n >= 2 ? sum / n : first);
    i = j;
  }
  return out;
}

function median(xs: number[]): number {
  const s = xs.slice().sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

/**
 * Median inter-onset interval over the first 50 notes, as BPM, clamped to 60–200;
 * 120 when there are fewer than 10 notes.
 *
 * Two refinements over the old code: notes struck together (a strummed chord) are one
 * onset, not several 0 s intervals; and the raw value is moved by whole multiples
 * (x2, /2, /3, /4) toward 80–160 BPM, because the median interval is usually an eighth
 * or sixteenth note rather than the beat. The result is still clamped to 60–200.
 */
export function estimateTempo(notes: NoteEvent[]): number {
  if (notes.length < TEMPO_MIN_NOTES) return TEMPO_DEFAULT;
  const starts: number[] = [];
  for (const n of notes) starts.push(n.time);
  starts.sort((a, b) => a - b);
  const onsets = clusterOnsets(starts.slice(0, TEMPO_NOTE_SAMPLE));
  const intervals: number[] = [];
  for (let i = 1; i < onsets.length; i++) {
    const d = onsets[i] - onsets[i - 1];
    if (d > 0.05) intervals.push(d);
  }
  if (intervals.length < 3) return TEMPO_DEFAULT;
  const raw = 60 / median(intervals);
  const candidates = [raw, raw / 2, raw / 3, raw / 4, raw * 2].filter((b) => b >= TEMPO_MIN && b <= TEMPO_MAX);
  const preferred = candidates.find((b) => b >= 80 && b <= 160) ?? candidates[0] ?? raw;
  return Math.round(Math.max(TEMPO_MIN, Math.min(TEMPO_MAX, preferred)));
}

export interface BeatGrid {
  tempo: number;
  /** Time of beat 0, seconds. */
  offset: number;
  beatTimes: number[];
}

/** Grid tempo for boundary snapping (chord-detection AC 10: 60–180, default 120). */
export const GRID_TEMPO_MIN = 60;
export const GRID_TEMPO_MAX = 180;

export function clampGridTempo(tempo: number | null | undefined): number {
  if (!tempo || !Number.isFinite(tempo)) return TEMPO_DEFAULT;
  return Math.max(GRID_TEMPO_MIN, Math.min(GRID_TEMPO_MAX, tempo));
}

/** Offset within one beat (seconds) that puts the most onsets within 70 ms of a beat. */
export function beatPhase(onsets: number[], tempo: number): number {
  const spb = 60 / (tempo > 0 ? tempo : TEMPO_DEFAULT);
  let offset = 0;
  let bestScore = -1;
  const steps = 16;
  for (let s = 0; s < steps; s++) {
    const phase = (s / steps) * spb;
    let score = 0;
    for (const o of onsets) {
      const x = (o - phase) / spb;
      if (Math.abs(x - Math.round(x)) * spb < 0.07) score++;
    }
    if (score > bestScore) {
      bestScore = score;
      offset = phase;
    }
  }
  return offset;
}

/**
 * Beat grid at `tempo`, phased to the onsets: the offset (within one beat) that puts
 * the most onsets near a beat.
 */
export function beatGrid(onsets: number[], tempo: number, duration: number): BeatGrid {
  const t = clampGridTempo(tempo);
  const spb = 60 / t;
  const offset = beatPhase(onsets, t);
  const beatTimes: number[] = [];
  for (let b = offset; b <= duration + spb; b += spb) beatTimes.push(b);
  return { tempo: t, offset, beatTimes };
}
