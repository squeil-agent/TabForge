// Instrumental sections from pauses in the singing (chord-detection AC 20–22).
import type { WordTimestamp } from './types.ts';

export const INSTRUMENTAL_MIN_GAP_SEC = 4.0;
export const BRIDGE_MIN_SEC = 8;

export type InstrumentalType = 'intro' | 'interlude' | 'bridge' | 'outro';

export interface InstrumentalSection {
  type: InstrumentalType;
  start: number;
  end: number;
}

/**
 * - Intro: the stretch before the first word, when it is at least 4 s long. Its
 *   threshold is min(first word time + 2, 15) s: a gap counts as the intro when it
 *   starts before that point (so a leading silence is always the intro).
 * - Gaps of >= 4 s between sung words: a bridge when longer than 8 s and its midpoint is
 *   within 25% of the song's middle; anything else is an interlude.
 * - After the last word: the outro (AC 20–22 cover the stretches before and between
 *   words; the tail is neither, and calling it an interlude would mislead).
 * No words -> no sections (the caller writes a placeholder chart instead).
 */
export function detectInstrumentalSections(words: WordTimestamp[], duration: number, minGap = INSTRUMENTAL_MIN_GAP_SEC): InstrumentalSection[] {
  if (!words.length) return [];
  const out: InstrumentalSection[] = [];
  const first = words[0].start;
  const introThreshold = Math.min(first + 2, 15);
  // A leading gap starts at 0, which is always before the intro threshold.
  if (first >= minGap && introThreshold > 0) out.push({ type: 'intro', start: 0, end: first });

  const mid = duration / 2;
  for (let i = 0; i < words.length - 1; i++) {
    const start = words[i].end;
    const end = words[i + 1].start;
    if (end - start < minGap) continue;
    const midpoint = (start + end) / 2;
    const bridge = end - start > BRIDGE_MIN_SEC && Math.abs(midpoint - mid) <= duration * 0.25;
    out.push({ type: bridge ? 'bridge' : 'interlude', start, end });
  }

  const lastEnd = words[words.length - 1].end;
  if (duration - lastEnd >= minGap) out.push({ type: 'outro', start: lastEnd, end: duration });
  return out;
}

export const INSTRUMENTAL_LABELS: Record<InstrumentalType, string> = {
  intro: 'Intro',
  interlude: 'Interlude',
  bridge: 'Bridge (instrumental)',
  outro: 'Outro',
};
