// Notes indexed by time, so a window query touches only the notes near it
// (the old code filtered the whole note list for every window: O(windows x notes)).
import type { NoteEvent } from './types.ts';

export class NoteIndex {
  private readonly buckets: NoteEvent[][] = [];
  /** End of the last sounding note, seconds. */
  readonly duration: number;

  constructor(notes: NoteEvent[], private readonly bucketSec = 1) {
    let end = 0;
    for (const n of notes) {
      const e = n.time + n.duration;
      if (e > end) end = e;
    }
    this.duration = end;
    const count = Math.max(1, Math.ceil(end / bucketSec) + 1);
    for (let i = 0; i < count; i++) this.buckets.push([]);
    for (const n of notes) {
      const a = Math.max(0, Math.floor(n.time / bucketSec));
      const b = Math.min(count - 1, Math.floor((n.time + n.duration) / bucketSec));
      for (let k = a; k <= b; k++) this.buckets[k].push(n);
    }
  }

  /** Notes sounding at any moment in [t0, t1). Each note is returned once. */
  overlapping(t0: number, t1: number): NoteEvent[] {
    if (t1 <= t0) return [];
    const last = this.buckets.length - 1;
    const a = Math.min(last, Math.max(0, Math.floor(t0 / this.bucketSec)));
    const b = Math.min(last, Math.max(0, Math.floor((t1 - 1e-9) / this.bucketSec)));
    const out: NoteEvent[] = [];
    for (let k = a; k <= b; k++) {
      for (const n of this.buckets[k]) {
        if (n.time >= t1 || n.time + n.duration <= t0) continue;
        // A note spans several buckets: keep it only in the first bucket of this query that holds it.
        if (Math.max(a, Math.floor(n.time / this.bucketSec)) === k) out.push(n);
      }
    }
    return out;
  }
}

export interface PitchProfile {
  /** Weight per pitch class: overlap seconds x amplitude. */
  weights: number[];
  /** Pitch classes that matter in this window, strongest first (at most 6). */
  pcs: number[];
  /** Pitch class of the lowest substantial note, if any. */
  bassPc: number | null;
  /** True when that low note holds through most of the window under the other notes. */
  bassClear: boolean;
  /** Distinct MIDI pitches heard. */
  pitchCount: number;
}

const PC_FLOOR = 0.15; // share of the strongest pitch class a pc needs to count
const MAX_PCS = 6;

export function windowProfile(index: NoteIndex, t0: number, t1: number): PitchProfile {
  const notes = index.overlapping(t0, t1);
  const span = t1 - t0;
  const weights = new Array<number>(12).fill(0);
  const pitches = new Set<number>();
  let lowest: NoteEvent | null = null;
  let lowestOverlap = 0;
  for (const n of notes) {
    const overlap = Math.min(t1, n.time + n.duration) - Math.max(t0, n.time);
    if (overlap <= 0) continue;
    const midi = Math.round(n.pitch);
    pitches.add(midi);
    weights[((midi % 12) + 12) % 12] += overlap * (n.amplitude > 0 ? n.amplitude : 0.5);
    // Bass candidates must hold for a real part of the window.
    if (overlap >= span * 0.3 && (lowest === null || midi < Math.round(lowest.pitch))) {
      lowest = n;
      lowestOverlap = overlap;
    }
  }
  let max = 0;
  for (const w of weights) if (w > max) max = w;
  const pcs: number[] = [];
  if (max > 0) {
    const ranked = weights
      .map((w, pc) => ({ w, pc }))
      .filter((x) => x.w >= max * PC_FLOOR)
      .sort((a, b) => b.w - a.w);
    for (const x of ranked.slice(0, MAX_PCS)) pcs.push(x.pc);
  }
  let bassPc: number | null = null;
  let bassClear = false;
  if (lowest) {
    const midi = Math.round(lowest.pitch);
    bassPc = ((midi % 12) + 12) % 12;
    // Clear bass: low register, sustained for most of the window and audible.
    bassClear = midi < 60 && lowestOverlap >= span * 0.5 && weights[bassPc] >= max * 0.2 && pitches.size >= 3;
  }
  return { weights, pcs, bassPc, bassClear, pitchCount: pitches.size };
}

/** Loop-based min/max (spreading a huge array into Math.min can exceed the argument limit). */
export function pitchRange(notes: NoteEvent[]): { min: number; max: number } {
  if (!notes.length) return { min: 60, max: 72 };
  let min = Infinity;
  let max = -Infinity;
  for (const n of notes) {
    const p = Math.round(n.pitch);
    if (p < min) min = p;
    if (p > max) max = p;
  }
  return { min, max };
}

/** Duration-weighted pitch-class histogram of a whole note list. */
export function pitchClassHistogram(notes: NoteEvent[]): number[] {
  const h = new Array<number>(12).fill(0);
  for (const n of notes) {
    const midi = Math.round(n.pitch);
    h[((midi % 12) + 12) % 12] += n.duration * (n.amplitude > 0 ? n.amplitude : 0.5);
  }
  return h;
}
