// Chord-change cleanup (chord-detection AC 12–14).
// One name normalizer for the whole pipeline: canonicalChord from the shared theory,
// which keeps Cm, C and CM (= C) correct. The old normalizer upper-cased after mapping
// "min" -> "m", so Cm and CM collided.
import { canonicalChord } from '@shared/music/theory.ts';
import type { ChordChange } from './types.ts';

export const MIN_CHORD_SEC = 0.5;

export function normalizeChordName(chord: string): string {
  return canonicalChord(chord) ?? chord.trim();
}

export function sameChord(a: string, b: string): boolean {
  return normalizeChordName(a) === normalizeChordName(b);
}

function weightedConfidence(a: ChordChange, b: ChordChange): number {
  const da = Math.max(0, a.end - a.start);
  const db = Math.max(0, b.end - b.start);
  return da + db > 0 ? (a.confidence * da + b.confidence * db) / (da + db) : (a.confidence + b.confidence) / 2;
}

export function mergeAdjacentSameChords(changes: ChordChange[]): ChordChange[] {
  const out: ChordChange[] = [];
  for (const c of changes) {
    const last = out[out.length - 1];
    if (last && sameChord(last.chord, c.chord)) {
      last.confidence = weightedConfidence(last, c);
      last.end = Math.max(last.end, c.end);
    } else out.push({ ...c });
  }
  return out;
}

/**
 * Sort, close gaps (a chord rings until the next one), drop changes shorter than 0.5 s
 * (their time goes to the chord before), merge repeats, and end the last chord at the
 * end of the song rather than a fixed guess. Never mutates the input.
 */
export function cleanupChanges(changes: ChordChange[], songEnd: number, minDuration = MIN_CHORD_SEC): ChordChange[] {
  const sorted = changes.map((c) => ({ ...c })).filter((c) => c.end > c.start).sort((a, b) => a.start - b.start);
  if (!sorted.length) return [];
  for (let i = 0; i < sorted.length - 1; i++) sorted[i].end = sorted[i + 1].start;
  let cur = mergeAdjacentSameChords(sorted);

  // Remove the shortest too-short change repeatedly, so A B(0.2 s) A becomes one A.
  for (let guard = 0; guard < 10_000; guard++) {
    let idx = -1;
    let shortest = minDuration;
    for (let i = 0; i < cur.length; i++) {
      const d = cur[i].end - cur[i].start;
      if (d < shortest && cur.length > 1) {
        shortest = d;
        idx = i;
      }
    }
    if (idx < 0) break;
    const victim = cur[idx];
    if (idx > 0) cur[idx - 1].end = victim.end;
    else cur[1].start = victim.start;
    cur.splice(idx, 1);
    cur = mergeAdjacentSameChords(cur);
  }

  const last = cur[cur.length - 1];
  last.end = songEnd > last.start + minDuration ? songEnd : Math.max(last.end, last.start + minDuration);
  return cur;
}

/** min(1, average duration / 8) x average confidence (AC 14). */
export function stabilityScore(changes: ChordChange[]): number {
  if (!changes.length) return 0;
  let dur = 0;
  let conf = 0;
  for (const c of changes) {
    dur += c.end - c.start;
    conf += c.confidence;
  }
  return Math.min(1, dur / changes.length / 8) * (conf / changes.length);
}

/** Keep confident (>= 0.5), long (>= 0.8 s) chords. */
export function simplifyChordProgression(changes: ChordChange[]): ChordChange[] {
  const confident = changes.filter((c) => c.confidence >= 0.5);
  return mergeAdjacentSameChords(confident).filter((c) => c.end - c.start >= 0.8);
}

/** Repeating chord sequences of length 2–4, most frequent first (top 5). */
export function findRepeatingPatterns(changes: ChordChange[]): { pattern: string[]; occurrences: number }[] {
  const names = changes.map((c) => normalizeChordName(c.chord));
  const counts = new Map<string, number>();
  for (let len = 2; len <= 4; len++) {
    for (let i = 0; i + len <= names.length; i++) {
      const key = names.slice(i, i + len).join(' ');
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .filter(([, n]) => n > 1)
    .map(([k, n]) => ({ pattern: k.split(' '), occurrences: n }))
    .sort((a, b) => b.occurrences - a.occurrences || b.pattern.length - a.pattern.length)
    .slice(0, 5);
}
