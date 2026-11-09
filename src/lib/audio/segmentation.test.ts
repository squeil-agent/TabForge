import { describe, expect, it } from 'vitest';
import { analyzeNotes } from './analyzeNotes.ts';
import { harmonicChangeStrength, mergeShortSegments, segmentConfidence, snapToBeats } from './segmentation.ts';
import { NoteIndex } from './noteIndex.ts';
import type { NoteEvent } from './types.ts';

describe('segment merging', () => {
  it('folds a short segment into the next one', () => {
    const out = mergeShortSegments([
      { start: 0, end: 1, confidence: 0.9 },
      { start: 1, end: 1.2, confidence: 0.8 },
      { start: 1.2, end: 3, confidence: 0.9 },
    ]);
    expect(out.map((s) => [s.start, s.end])).toEqual([[0, 1], [1, 3]]);
    expect(out[1].confidence).toBe(0.8);
  });

  it('folds a short last segment into the previous one', () => {
    const out = mergeShortSegments([{ start: 0, end: 2, confidence: 1 }, { start: 2, end: 2.1, confidence: 1 }]);
    expect(out).toEqual([{ start: 0, end: 2.1, confidence: 1 }]);
  });
});

describe('harmonic change and boundaries', () => {
  it('measures change as 1 - Jaccard, +0.3 for a new bass', () => {
    const cMaj = new Set([0, 4, 7]);
    expect(harmonicChangeStrength(cMaj, new Set([0, 4, 7]), 0, 0)).toBe(0);
    expect(harmonicChangeStrength(cMaj, new Set([2, 6, 9]), 0, 2)).toBe(1);
    expect(harmonicChangeStrength(cMaj, new Set([0, 4, 7]), 0, 4)).toBeCloseTo(0.3);
  });

  it('snaps to a beat within 0.25 s only', () => {
    expect(snapToBeats([1.1, 1.4, 2.3], [0, 0.5, 1, 1.5, 2, 3])).toEqual([1, 1.5, 2.3]);
  });

  it('segment confidence follows the formula', () => {
    expect(segmentConfidence(3, 1, 1)).toBeCloseTo(1);
    expect(segmentConfidence(2, 0.4, 2)).toBeCloseTo(0.6);
    expect(segmentConfidence(1, 0.2, 5)).toBeCloseTo(0.6);
  });
});

describe('note index', () => {
  it('returns each overlapping note once, including long notes across buckets', () => {
    const notes: NoteEvent[] = [
      { pitch: 60, time: 0, duration: 5, amplitude: 1 },
      { pitch: 64, time: 2.5, duration: 0.2, amplitude: 1 },
      { pitch: 67, time: 4, duration: 1, amplitude: 1 },
    ];
    const idx = new NoteIndex(notes);
    expect(idx.overlapping(2, 3).map((n) => n.pitch).sort()).toEqual([60, 64]);
    expect(idx.overlapping(3.9, 4.5).map((n) => n.pitch).sort()).toEqual([60, 67]);
    expect(idx.overlapping(6, 7)).toEqual([]);
  });
});

/** A strummed progression: bass + triad struck every 0.5 s (120 BPM), two seconds per chord. */
function progression(chords: number[][], seconds = 2, strike = 0.5): NoteEvent[] {
  const notes: NoteEvent[] = [];
  chords.forEach((pitches, i) => {
    for (let t = i * seconds; t < (i + 1) * seconds - 1e-9; t += strike) {
      for (const p of pitches) notes.push({ pitch: p, time: t, duration: strike, amplitude: 0.8 });
    }
  });
  return notes;
}

describe('analysis of a known progression', () => {
  const Cc = [48, 60, 64, 67];
  const Gc = [43, 55, 59, 62];
  const Am = [45, 57, 60, 64];
  const Fc = [41, 53, 57, 60];

  it('detects C G Am F in order, with tempo and key', () => {
    const notes = progression([Cc, Gc, Am, Fc, Cc, Gc, Am, Fc]);
    const r = analyzeNotes(notes, 16, 'mix');
    expect(r.chords.map((c) => c.chord)).toEqual(['C', 'G', 'Am', 'F', 'C', 'G', 'Am', 'F']);
    expect(r.tempo).toBe(120);
    expect(['C', 'Am']).toContain(r.key);
    expect(r.chords[r.chords.length - 1].end).toBeCloseTo(16);
    for (const c of r.chords) expect(c.confidence).toBeGreaterThan(0.5);
  });

  it('does not reorder the caller’s note array', () => {
    const notes = progression([Gc, Cc]).reverse();
    const first = notes[0];
    analyzeNotes(notes, 4, 'mix');
    expect(notes[0]).toBe(first);
  });
});
