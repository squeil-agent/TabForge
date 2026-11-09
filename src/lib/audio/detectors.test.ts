import { describe, expect, it } from 'vitest';
import { detectPedalTones, pedalToneNotes } from './pedalTones.ts';
import { detectInstrumentalSections } from './instrumental.ts';
import { TEMPO_DEFAULT, estimateTempo } from './tempo.ts';
import { detectKey } from './key.ts';
import { analyzeMood } from './mood.ts';
import type { NoteEvent, WordTimestamp } from './types.ts';

describe('pedal tones', () => {
  it('finds a bass note shared by slash chords within 3 positions', () => {
    const chords = ['G', 'C/G', 'D/G', 'C/G', 'Em'].map((chord, i) => ({ chord, time: i * 2 }));
    const tones = detectPedalTones(chords, [{ label: 'Verse 1', start: 0, end: 20 }]);
    expect(tones).toHaveLength(1);
    expect(tones[0].bassNote).toBe('G');
    expect(tones[0].confidence).toBeCloseTo(0.9); // min(0.95, 3/5 + 0.3)
    expect(tones[0].sections).toEqual([0]);
    expect(pedalToneNotes(tones, [{ label: 'Verse 1', start: 0, end: 20 }])[0]).toContain('Verse 1');
  });

  it('ignores slash chords that are far apart', () => {
    const chords = ['C/G', 'Am', 'F', 'Dm', 'Em', 'C/G'].map((chord) => ({ chord }));
    expect(detectPedalTones(chords)).toEqual([]);
  });

  it('reports only confidence >= 0.5', () => {
    const chords = ['C/G', 'F/G', ...new Array(18).fill('Am')].map((chord) => ({ chord }));
    // 2 / 20 + 0.3 = 0.4
    expect(detectPedalTones(chords)).toEqual([]);
  });

  it('does not treat a root-position chord as a slash chord', () => {
    expect(detectPedalTones(['G/G', 'C', 'G/G'].map((chord) => ({ chord })))).toEqual([]);
  });
});

const w = (word: string, start: number, end: number): WordTimestamp => ({ word, start, end, confidence: 0.9 });

describe('instrumental sections', () => {
  it('labels intro, bridge, interlude and outro', () => {
    const words = [w('one', 10, 11), w('two', 11.2, 30), w('three', 45, 50), w('four', 55, 90)];
    const s = detectInstrumentalSections(words, 100);
    expect(s.map((x) => [x.type, x.start, x.end])).toEqual([
      ['intro', 0, 10],
      ['bridge', 30, 45], // 15 s, midpoint 37.5 is within 25 s of 50
      ['interlude', 50, 55], // 5 s: too short for a bridge
      ['outro', 90, 100],
    ]);
  });

  it('a long gap far from the middle is an interlude', () => {
    const s = detectInstrumentalSections([w('a', 0, 10), w('b', 20, 98)], 100);
    expect(s).toEqual([{ type: 'interlude', start: 10, end: 20 }]);
  });

  it('needs at least 4 s between words', () => {
    expect(detectInstrumentalSections([w('a', 0, 10), w('b', 13.9, 20)], 20)).toEqual([]);
    expect(detectInstrumentalSections([w('a', 0, 10), w('b', 14, 20)], 20)).toEqual([{ type: 'interlude', start: 10, end: 14 }]);
  });

  it('returns nothing without words', () => {
    expect(detectInstrumentalSections([], 100)).toEqual([]);
  });
});

const note = (pitch: number, time: number, duration = 0.2): NoteEvent => ({ pitch, time, duration, amplitude: 0.8 });

describe('tempo', () => {
  it('defaults to 120 with fewer than 10 notes', () => {
    expect(estimateTempo([])).toBe(TEMPO_DEFAULT);
    expect(estimateTempo(Array.from({ length: 9 }, (_, i) => note(60, i * 0.5)))).toBe(120);
  });

  it('reads the median inter-onset interval', () => {
    expect(estimateTempo(Array.from({ length: 30 }, (_, i) => note(60, i * 0.5)))).toBe(120);
  });

  it('counts a strummed chord as one onset', () => {
    const notes: NoteEvent[] = [];
    for (let i = 0; i < 20; i++) for (const p of [48, 52, 55, 60]) notes.push(note(p, i * 0.6 + (p - 48) * 0.005));
    expect(estimateTempo(notes)).toBe(100);
  });

  it('always lands inside 60–200 BPM', () => {
    for (const step of [0.05, 0.1, 0.2, 1.5, 2, 3]) {
      const t = estimateTempo(Array.from({ length: 40 }, (_, i) => note(60, i * step)));
      expect(t).toBeGreaterThanOrEqual(60);
      expect(t).toBeLessThanOrEqual(200);
    }
  });
});

describe('key and mood', () => {
  const weighted = (pcs: [number, number][]): NoteEvent[] =>
    pcs.flatMap(([pc, n]) => Array.from({ length: n }, (_, i) => note(60 + pc, i, 1)));

  it('reports major keys', () => {
    expect(detectKey(weighted([[0, 6], [2, 2], [4, 4], [5, 2], [7, 5], [9, 2], [11, 1]])).name).toBe('C');
  });

  it('reports minor keys too', () => {
    expect(detectKey(weighted([[9, 6], [11, 1], [0, 4], [2, 1], [4, 4], [5, 1], [7, 1]])).name).toBe('Am');
  });

  it('mood uses the third above the detected tonic, not fixed pitch classes 3 and 4', () => {
    const hist = new Array(12).fill(0);
    hist[9] = 10; // A tonic
    hist[0] = 5; // C = minor third of A
    hist[4] = 10; // E: a fixed "pitch class 4" count would call this major
    expect(analyzeMood(hist, 9, 100)).toBe('contemplative');
    expect(analyzeMood(hist, 9, 80)).toBe('melancholic');
    expect(analyzeMood(hist, 9, 140)).toBe('energetic');
    const major = new Array(12).fill(0);
    major[0] = 10;
    major[4] = 6;
    expect(analyzeMood(major, 0, 100)).toBe('upbeat');
    expect(analyzeMood(major, 0, 80)).toBe('calm');
  });
});
