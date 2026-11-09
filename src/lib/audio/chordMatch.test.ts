import { describe, expect, it } from 'vitest';
import { getChordShape } from '@shared/music/chordLibrary.ts';
import { FALLBACK_CONFIDENCE, MATCH_THRESHOLD, fallbackChord, matchChord, scoreTemplate } from './chordMatch.ts';
import { normalizeChordName, sameChord } from './changes.ts';

const C = 0, D = 2, E = 4, F = 5, Fs = 6, G = 7, A = 9, B = 11, Eb = 3;

describe('matchChord on known pitch-class sets', () => {
  it('names plain triads', () => {
    expect(matchChord([C, E, G])?.chord).toBe('C');
    expect(matchChord([A, C, E])?.chord).toBe('Am');
    expect(matchChord([G, B, D])?.chord).toBe('G');
    expect(matchChord([E, G, B])?.chord).toBe('Em');
  });

  it('names a dominant seventh when all four notes are there', () => {
    expect(matchChord([G, B, D, F])?.chord).toBe('G7');
  });

  it('keeps Cm and C distinct', () => {
    const minor = matchChord([C, Eb, G]);
    const major = matchChord([C, E, G]);
    expect(minor?.chord).toBe('Cm');
    expect(major?.chord).toBe('C');
    expect(sameChord('Cm', 'C')).toBe(false);
    expect(normalizeChordName('Cmin')).toBe('Cm');
    expect(normalizeChordName('CM')).toBe('C');
    expect(normalizeChordName('Cm')).not.toBe(normalizeChordName('CM'));
  });

  it('keeps a clear bass that is not the root as a slash chord', () => {
    expect(matchChord([D, Fs, A], Fs, true)?.chord).toBe('D/F#');
    expect(matchChord([C, E, G], E, true)?.chord).toBe('C/E');
    // An unclear bass is not written.
    expect(matchChord([D, Fs, A], Fs, false)?.chord).toBe('D');
  });

  it('needs at least two pitch classes', () => {
    expect(matchChord([])).toBeNull();
    expect(matchChord([C])).toBeNull();
    expect(matchChord([C, C + 12])).toBeNull();
  });

  it('gives a real confidence (score / 100, capped), not a constant', () => {
    const exact = matchChord([C, E, G])!;
    const noisy = matchChord([C, E, G, A, D])!;
    expect(exact.confidence).toBe(1);
    expect(noisy.confidence).toBeLessThan(exact.confidence);
    expect(noisy.confidence).toBeGreaterThan(0);
  });

  it('only emits names the chord library has a diagram for', () => {
    const sets = [[C, E, G], [C, Eb, G], [D, F, A, C], [E, G, B, D], [F, A, C, E], [G, C, D], [A, B, E], [B, D, F], [C, E, G, B, D], [C, 1, 2, 3, 4, 5]];
    for (const s of sets) {
      const m = matchChord(s, s[0], true);
      expect(m).not.toBeNull();
      expect(getChordShape(m!.chord)).not.toBeNull();
    }
  });
});

describe('scoring rules', () => {
  it('scores F1 x 100 with +10 common, +5 easy, -10 per extra note, -5 per missing note', () => {
    const t = { pcs: new Set([C, E, G]), common: true, easy: true };
    expect(scoreTemplate(new Set([C, E, G]), t)).toBeCloseTo(115);
    // One extra note: precision 3/4, recall 1 -> F1 = 6/7.
    expect(scoreTemplate(new Set([C, E, G, A]), t)).toBeCloseTo((6 / 7) * 100 + 15 - 10);
    // One missing note: precision 1, recall 2/3 -> F1 = 0.8.
    expect(scoreTemplate(new Set([C, E]), { ...t, common: false, easy: false })).toBeCloseTo(80 - 5);
  });

  it('falls back to bass + triad at 0.25 confidence', () => {
    expect(fallbackChord(new Set([E, G, B]), E)).toMatchObject({ chord: 'Em', confidence: FALLBACK_CONFIDENCE, fallback: true });
    expect(fallbackChord(new Set([E, 8, B]), E)?.chord).toBe('E');
    expect(fallbackChord(new Set([E, B]), E)?.chord).toBe('E5');
    expect(MATCH_THRESHOLD).toBe(30);
  });
});
