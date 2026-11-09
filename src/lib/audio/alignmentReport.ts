// Console-only chord/word alignment report (chord-position-editor AC 11). Never shown to
// users. Turn it on in the browser console with:
//   localStorage.setItem('tabforge:alignment-report', '1')
// Fixes over the old grid: the type describes the best word (not whichever word was
// scored last), chords far from any word are reported "unmatched", and the summary
// does not divide by zero when there are no chords.
import { bestWordForChord, type AlignmentType } from './alignment.ts';
import type { ChordChange, WordTimestamp } from './types.ts';

export interface AlignmentRow {
  time: number;
  chord: string;
  word: string | null;
  wordStart: number | null;
  timeDiff: number | null;
  score: number;
  type: AlignmentType;
}

export interface AlignmentReport {
  rows: AlignmentRow[];
  summary: {
    totalChords: number;
    exact: number;
    before: number;
    after: number;
    unmatched: number;
    /** Percent of chords that are exact or close; 0 when there are no chords. */
    alignedPercent: number;
    /** Average time difference of matched chords; null when none matched. */
    averageTimeDiff: number | null;
  };
}

export function buildAlignmentReport(chords: ChordChange[], words: WordTimestamp[]): AlignmentReport {
  const rows: AlignmentRow[] = chords.map((c) => {
    const best = bestWordForChord(c.start, words);
    const w = best.index >= 0 ? words[best.index] : null;
    return {
      time: Math.round(c.start * 100) / 100,
      chord: c.chord,
      word: w ? w.word : null,
      wordStart: w ? Math.round(w.start * 100) / 100 : null,
      timeDiff: w ? Math.round(best.timeDiff * 1000) / 1000 : null,
      score: Math.round(Math.max(0, best.score)),
      type: w ? best.type : 'unmatched',
    };
  });
  const count = (t: AlignmentType) => rows.filter((r) => r.type === t).length;
  const matched = rows.filter((r) => r.type !== 'unmatched' && r.timeDiff !== null);
  const total = rows.length;
  return {
    rows,
    summary: {
      totalChords: total,
      exact: count('exact'),
      before: count('before'),
      after: count('after'),
      unmatched: count('unmatched'),
      alignedPercent: total ? Math.round(((total - count('unmatched')) / total) * 1000) / 10 : 0,
      averageTimeDiff: matched.length ? matched.reduce((n, r) => n + (r.timeDiff ?? 0), 0) / matched.length : null,
    },
  };
}

export function alignmentReportEnabled(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem('tabforge:alignment-report') === '1';
  } catch {
    return false;
  }
}

/** Print the report when enabled. Returns it either way (for tests and debugging). */
export function logAlignmentReport(chords: ChordChange[], words: WordTimestamp[], label = 'Song'): AlignmentReport {
  const report = buildAlignmentReport(chords, words);
  if (alignmentReportEnabled()) {
    console.groupCollapsed(`[TabForge] Chord/word alignment: ${label} (${report.summary.alignedPercent}% aligned)`);
    console.table(report.rows);
    console.log(report.summary);
    console.groupEnd();
  }
  return report;
}
