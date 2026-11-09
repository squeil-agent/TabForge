// Key detection with Krumhansl–Kessler profiles, major AND minor (the old code only
// ever reported major keys).
import { chordPitchClasses, formatKey, type Key } from '@shared/music/theory.ts';
import { pitchClassHistogram } from './noteIndex.ts';
import type { ChordChange, NoteEvent } from './types.ts';

export const MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
export const MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

function pearson(a: number[], b: number[]): number {
  const n = a.length;
  let ma = 0;
  let mb = 0;
  for (let i = 0; i < n; i++) {
    ma += a[i];
    mb += b[i];
  }
  ma /= n;
  mb /= n;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < n; i++) {
    num += (a[i] - ma) * (b[i] - mb);
    da += (a[i] - ma) ** 2;
    db += (b[i] - mb) ** 2;
  }
  return da && db ? num / Math.sqrt(da * db) : 0;
}

export interface KeyEstimate {
  key: Key;
  name: string;
  /** Pearson correlation of the winning profile (-1..1). */
  confidence: number;
}

/** Best key for a 12-bin pitch-class histogram. */
export function keyFromHistogram(hist: number[]): KeyEstimate {
  let best: KeyEstimate = { key: { tonicPc: 0, mode: 'major' }, name: 'C', confidence: -Infinity };
  for (let tonic = 0; tonic < 12; tonic++) {
    const rotated = hist.map((_, i) => hist[(i + tonic) % 12]);
    for (const [mode, profile] of [['major', MAJOR_PROFILE], ['minor', MINOR_PROFILE]] as const) {
      const r = pearson(rotated, profile);
      if (r > best.confidence) {
        const key: Key = { tonicPc: tonic, mode };
        best = { key, name: formatKey(key), confidence: r };
      }
    }
  }
  if (!Number.isFinite(best.confidence)) best.confidence = 0;
  return best;
}

/**
 * Key from notes, steadied by the detected chords: each chord adds its tones weighted by
 * how long it sounds, so a melody that hangs on the 5th does not pull the key away.
 */
export function detectKey(notes: NoteEvent[], chords: ChordChange[] = []): KeyEstimate {
  const hist = pitchClassHistogram(notes);
  let noteTotal = 0;
  for (const w of hist) noteTotal += w;
  let chordTotal = 0;
  for (const c of chords) chordTotal += Math.max(0, c.end - c.start);
  if (chordTotal > 0 && noteTotal > 0) {
    const scale = (noteTotal * 0.5) / chordTotal; // chords count for a third of the evidence
    for (const c of chords) {
      const d = Math.max(0, c.end - c.start) * scale;
      for (const pc of chordPitchClasses(c.chord)) hist[pc] += d;
    }
  }
  return keyFromHistogram(hist);
}
