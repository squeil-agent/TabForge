// Repeating chord groups written compactly, e.g. "((D,Dsus4)x2 G,A)" (chord-detection AC 15–17).
import { sameChord } from './changes.ts';

export interface ChordGroup {
  chords: string[];
  repetitions: number;
}

function countRepeats(chords: string[], start: number, len: number): number {
  let reps = 1;
  let at = start + len;
  while (at + len <= chords.length) {
    let same = true;
    for (let k = 0; k < len && same; k++) same = sameChord(chords[start + k], chords[at + k]);
    if (!same) break;
    reps++;
    at += len;
  }
  return reps;
}

/**
 * Greedy repeat detection over groups of 2–6 chords: at each position take the group
 * that covers the most chords (ties go to the shorter group); runs of single chords
 * between groups are merged into one plain group.
 */
export function detectChordGroups(chords: string[]): ChordGroup[] {
  const groups: ChordGroup[] = [];
  let i = 0;
  while (i < chords.length) {
    let bestLen = 0;
    let bestReps = 1;
    for (let len = 2; len <= Math.min(6, chords.length - i); len++) {
      const reps = countRepeats(chords, i, len);
      if (reps >= 2 && len * reps > bestLen * bestReps) {
        bestLen = len;
        bestReps = reps;
      }
    }
    if (bestLen) {
      groups.push({ chords: chords.slice(i, i + bestLen), repetitions: bestReps });
      i += bestLen * bestReps;
      continue;
    }
    const last = groups[groups.length - 1];
    if (last && last.repetitions === 1) last.chords.push(chords[i]);
    else groups.push({ chords: [chords[i]], repetitions: 1 });
    i++;
  }
  return groups;
}

/** "((A,B)x2 C,D)". A single plain group is written "(A,B,C)". */
export function formatChordGroups(groups: ChordGroup[]): string {
  if (!groups.length) return '';
  const parts = groups.map((g) => (g.repetitions > 1 ? `(${g.chords.join(',')})x${g.repetitions}` : g.chords.join(',')));
  return `(${parts.join(' ')})`;
}

export function introNotation(chords: string[]): string {
  return formatChordGroups(detectChordGroups(chords));
}
