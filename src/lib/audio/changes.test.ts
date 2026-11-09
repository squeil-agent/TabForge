import { describe, expect, it } from 'vitest';
import { cleanupChanges, findRepeatingPatterns, simplifyChordProgression, stabilityScore } from './changes.ts';
import { introNotation } from './patterns.ts';
import type { ChordChange } from './types.ts';

const ch = (chord: string, start: number, end: number, confidence = 0.8): ChordChange => ({ chord, start, end, confidence });

describe('cleanupChanges', () => {
  it('merges adjacent repeats and ends the last chord at the end of the song', () => {
    const out = cleanupChanges([ch('C', 0, 2), ch('C', 2, 4), ch('G', 4, 6)], 10);
    expect(out.map((c) => [c.chord, c.start, c.end])).toEqual([['C', 0, 4], ['G', 4, 10]]);
  });

  it('removes changes shorter than 0.5 s and re-merges around them', () => {
    const out = cleanupChanges([ch('C', 0, 2), ch('G', 2, 2.2), ch('C', 2.2, 4)], 4);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ chord: 'C', start: 0, end: 4 });
  });

  it('closes gaps so a chord rings until the next one', () => {
    const out = cleanupChanges([ch('C', 0, 1), ch('G', 3, 5)], 5);
    expect(out[0].end).toBe(3);
  });

  it('keeps Cm and C apart', () => {
    const out = cleanupChanges([ch('C', 0, 2), ch('Cm', 2, 4)], 4);
    expect(out.map((c) => c.chord)).toEqual(['C', 'Cm']);
  });

  it('treats spellings of one chord as the same chord', () => {
    const out = cleanupChanges([ch('C#m', 0, 2), ch('Dbm', 2, 4)], 4);
    expect(out).toHaveLength(1);
  });

  it('does not mutate the input', () => {
    const input = [ch('G', 2, 3), ch('C', 0, 2)];
    const copy = JSON.parse(JSON.stringify(input));
    cleanupChanges(input, 3);
    expect(input).toEqual(copy);
  });
});

describe('stability and simplification', () => {
  it('stability = min(1, average duration / 8) x average confidence', () => {
    expect(stabilityScore([ch('C', 0, 4, 0.8), ch('G', 4, 8, 0.8)])).toBeCloseTo(0.4);
    expect(stabilityScore([])).toBe(0);
  });

  it('simplify keeps confident chords of at least 0.8 s', () => {
    const out = simplifyChordProgression([ch('C', 0, 2, 0.9), ch('F', 2, 2.5, 0.9), ch('G', 2.5, 4, 0.3), ch('Am', 4, 6, 0.7)]);
    expect(out.map((c) => c.chord)).toEqual(['C', 'Am']);
  });

  it('finds repeating patterns', () => {
    const seq = ['C', 'G', 'Am', 'F', 'C', 'G', 'Am', 'F'].map((c, i) => ch(c, i, i + 1));
    const top = findRepeatingPatterns(seq)[0];
    expect(top.occurrences).toBe(2);
  });
});

describe('intro notation', () => {
  it('writes repeated groups compactly', () => {
    expect(introNotation(['D', 'Dsus4', 'D', 'Dsus4', 'G'])).toBe('((D,Dsus4)x2 G)');
    expect(introNotation(['A', 'B', 'C'])).toBe('(A,B,C)');
    expect(introNotation(['G', 'C', 'G', 'C', 'G', 'C', 'Em', 'D'])).toBe('((G,C)x3 Em,D)');
  });
});
