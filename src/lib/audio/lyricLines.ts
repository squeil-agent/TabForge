// Timed words -> lyric lines, grouped by pauses and phrase length (vocal-isolation AC 12).
import type { WordTimestamp } from './types.ts';

export interface LyricLine {
  words: WordTimestamp[];
  text: string;
  start: number;
  end: number;
}

export const LINE_RULES = {
  /** A pause this long always ends a line. */
  pauseSec: 0.6,
  /** After . ? ! a shorter pause is enough. */
  punctuationPauseSec: 0.25,
  maxWords: 10,
  maxSeconds: 6,
  /** Lines shorter than this join a neighbour when the pause between them is small. */
  minWords: 2,
  joinPauseSec: 1.5,
} as const;

function lineOf(words: WordTimestamp[]): LyricLine {
  return {
    words,
    text: words.map((w) => w.word.trim()).join(' '),
    start: words[0].start,
    end: words[words.length - 1].end,
  };
}

/**
 * Break words into singable lines. Words without a letter or digit are dropped first,
 * so a line's word indices match words() in the shared lyric helpers exactly.
 */
export function buildLyricLines(input: WordTimestamp[]): LyricLine[] {
  const words = input
    .map((w) => ({ ...w, word: w.word.replace(/\s+/g, '') }))
    // Same test as words() / wordColumns() in the shared code, so indices line up.
    .filter((w) => /[A-Za-z0-9]/.test(w.word))
    .sort((a, b) => a.start - b.start);
  if (!words.length) return [];

  const groups: WordTimestamp[][] = [];
  let cur: WordTimestamp[] = [words[0]];
  for (let i = 1; i < words.length; i++) {
    const prev = words[i - 1];
    const w = words[i];
    const pause = w.start - prev.end;
    const sentenceEnd = /[.?!]["')]?$/.test(prev.word);
    const tooLong = cur.length >= LINE_RULES.maxWords || w.end - cur[0].start > LINE_RULES.maxSeconds;
    if (pause > LINE_RULES.pauseSec || (sentenceEnd && pause > LINE_RULES.punctuationPauseSec) || tooLong) {
      groups.push(cur);
      cur = [w];
    } else cur.push(w);
  }
  groups.push(cur);

  // Long lines that were cut by the length rule: re-split at the largest inner pause.
  const balanced: WordTimestamp[][] = [];
  for (const g of groups) {
    if (g.length > LINE_RULES.maxWords) {
      let at = Math.floor(g.length / 2);
      let best = -1;
      for (let i = 2; i < g.length - 2; i++) {
        const p = g[i].start - g[i - 1].end;
        if (p > best) {
          best = p;
          at = i;
        }
      }
      balanced.push(g.slice(0, at), g.slice(at));
    } else balanced.push(g);
  }

  // Join very short lines onto a close neighbour.
  const joined: WordTimestamp[][] = [];
  for (const g of balanced) {
    const last = joined[joined.length - 1];
    if (last && (g.length < LINE_RULES.minWords || last.length < LINE_RULES.minWords)
      && g[0].start - last[last.length - 1].end < LINE_RULES.joinPauseSec
      && last.length + g.length <= LINE_RULES.maxWords + 2) {
      last.push(...g);
    } else joined.push(g.slice());
  }
  return joined.map(lineOf);
}

/** Lower-case word set of a line, for repeat (chorus) detection. */
export function lineWordSet(text: string): Set<string> {
  return new Set(text.toLowerCase().replace(/[^\p{L}\p{N}\s']/gu, ' ').split(/\s+/).filter(Boolean));
}

export function textSimilarity(a: string, b: string): number {
  const A = lineWordSet(a);
  const B = lineWordSet(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const w of A) if (B.has(w)) inter++;
  return inter / (A.size + B.size - inter);
}
