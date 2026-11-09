// Chord-to-word alignment (vocal-isolation AC 13; chord-position-editor AC 10).
// Each syllable gets a time; a chord lands on the word whose syllable it falls on.
// The same scoring feeds the initial chord positions and the console report.
import { splitSyllables } from '@shared/music/lyrics.ts';
import type { WordTimestamp } from './types.ts';

/** A chord this far before a word still counts as on it (players anticipate). */
export const CLOSE_BEFORE_SEC = 0.5;
/** ...and this far after it (late detection). */
export const CLOSE_AFTER_SEC = 0.3;

export type AlignmentType = 'exact' | 'before' | 'after' | 'unmatched';

export interface WordScore {
  score: number;
  type: AlignmentType;
  /** Seconds between the chord and the word (0 inside the word). */
  timeDiff: number;
}

/** Exact (inside the word) = 100; close before/after scores less; anything further is unmatched. */
export function scoreChordOnWord(chordTime: number, word: WordTimestamp): WordScore {
  if (chordTime >= word.start && chordTime <= word.end) return { score: 100, type: 'exact', timeDiff: 0 };
  if (chordTime < word.start) {
    const d = word.start - chordTime;
    if (d <= CLOSE_BEFORE_SEC) return { score: 80 - d * 40, type: 'before', timeDiff: d };
    return { score: Math.max(0, 40 - d * 10), type: 'unmatched', timeDiff: d };
  }
  const d = chordTime - word.end;
  if (d <= CLOSE_AFTER_SEC) return { score: 70 - d * 50, type: 'after', timeDiff: d };
  return { score: Math.max(0, 30 - d * 10), type: 'unmatched', timeDiff: d };
}

export interface BestWord extends WordScore {
  index: number;
}

/** Best word for a chord time; index -1 when there are no words. The type always describes the chosen word. */
export function bestWordForChord(chordTime: number, words: WordTimestamp[]): BestWord {
  let best: BestWord = { index: -1, score: -1, type: 'unmatched', timeDiff: Infinity };
  for (let i = 0; i < words.length; i++) {
    const s = scoreChordOnWord(chordTime, words[i]);
    if (s.score > best.score || (s.score === best.score && s.timeDiff < best.timeDiff)) best = { ...s, index: i };
  }
  return best;
}

export interface SyllableTime {
  word: number;
  text: string;
  start: number;
  end: number;
}

/** Spread each word's time evenly over its syllables. */
export function syllableTimes(words: WordTimestamp[]): SyllableTime[] {
  const out: SyllableTime[] = [];
  words.forEach((w, i) => {
    const parts = splitSyllables(w.word).filter((p) => p.length > 0);
    const n = Math.max(1, parts.length);
    const step = (w.end - w.start) / n;
    for (let k = 0; k < n; k++) out.push({ word: i, text: parts[k] ?? w.word, start: w.start + k * step, end: w.start + (k + 1) * step });
  });
  return out;
}

/**
 * Word index (within one line) that each chord time lands on. Matched chords take the
 * best-scoring word; an unmatched chord goes to the syllable nearest in time (or the next
 * word to be sung). Indices never go backwards along the line.
 */
export function alignChordTimesToWords(times: number[], words: WordTimestamp[]): number[] {
  if (!words.length) return times.map(() => 0);
  const syl = syllableTimes(words);
  const out: number[] = [];
  let floor = 0;
  for (const t of times) {
    const best = bestWordForChord(t, words);
    let idx = best.index;
    if (best.type === 'unmatched') {
      let nearest = syl[0];
      let d = Infinity;
      for (const s of syl) {
        const dist = t < s.start ? s.start - t : t > s.end ? t - s.end : 0;
        if (dist < d) {
          d = dist;
          nearest = s;
        }
      }
      idx = nearest.word;
      // A chord between words belongs to the next word sung.
      if (t > words[idx].end && idx < words.length - 1) idx += 1;
    }
    idx = Math.max(floor, Math.min(words.length - 1, idx));
    floor = idx;
    out.push(idx);
  }
  return out;
}
