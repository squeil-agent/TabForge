import { describe, expect, it } from 'vitest';
import { getChordShapes } from '@shared/music/chordLibrary.ts';
import { getPattern, PATTERNS, patternBar, roleNotes } from '@shared/music/patterns.ts';
import { accompany, voicingFor } from './accompaniment.ts';
import type { TLChord, Timeline } from './timeline.ts';

function tl(bpb: number, strum = 'D-DU-UDU'): Timeline {
  return { tempo: 100, bpb, timeSignature: [bpb, 4], strum, feel: 'straight', totalBeats: 16, chords: [], notes: [], lines: [], sections: [] };
}
const chord = (name: string, picking: string, dur = 4): TLChord => ({ beat: 0, dur, chord: name, section: 0, line: 0, hit: 0, picking });

describe('patterns', () => {
  it('every pattern has a bar for 4/4 and 3/4', () => {
    for (const p of PATTERNS.filter((x) => x.kind === 'pick')) {
      expect(patternBar(p, 8)).toHaveLength(8);
      expect(patternBar(p, 6)).toHaveLength(6);
    }
  });
  it('finds bass, alternate bass and treble roles', () => {
    const c = voicingFor('C'); // x32010 -> C3 E3 G3 C4 E4
    const r = roleNotes(c, 0);
    expect(r.B).toBe(48); // C on the A string
    expect(r.A).toBe(52); // E on the D string
    expect(r['1']).toBe(64); // high E
    const slash = roleNotes(voicingFor('C/G'), 7);
    expect(slash.B! % 12).toBe(7);
  });
});

describe('accompany', () => {
  it('strum follows the song strum string', () => {
    const ev = accompany(chord('G', 'strum'), tl(4));
    const hits = new Set(ev.map((e) => e.beat));
    expect([...hits]).toEqual([0, 1, 1.5, 2.5, 3, 3.5]); // D - D U - U D U
  });
  it('travis alternates the bass on the beat', () => {
    const ev = accompany(chord('C', 'travis'), tl(4));
    const bassOnBeats = [0, 1, 2, 3].map((b) => ev.filter((e) => e.beat === b).map((e) => e.midi).sort((x, y) => x - y)[0]);
    expect(bassOnBeats).toEqual([48, 52, 48, 52]);
  });
  it('waltz fits 3/4 and stays inside the chord span', () => {
    const ev = accompany(chord('G', 'waltz', 3), tl(3, 'D-DUDU'));
    expect(ev.every((e) => e.beat >= 0 && e.beat < 3)).toBe(true);
    expect(ev.filter((e) => e.beat === 0)).toHaveLength(1);
    expect(getPattern('nope').id).toBe('strum');
  });
});

describe('voicings', () => {
  it('offers more than one shape for common chords', () => {
    expect(getChordShapes('G').length).toBeGreaterThan(1);
    expect(getChordShapes('Am').length).toBeGreaterThan(1);
    const shapes = getChordShapes('F#m');
    expect(new Set(shapes.map((s) => s.frets.join(','))).size).toBe(shapes.length);
    expect(getChordShapes('Gonna')).toEqual([]);
  });
});
