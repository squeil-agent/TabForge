import { describe, expect, it } from 'vitest';
import { chordsUsed } from '../music/chordTokens.ts';
import { generateMelody } from './melody.ts';
import { fitDifficulty, normalizeSong, repairChord } from './normalize.ts';
import { parseTab, parseTabWithMap } from './parse.ts';
import { qualityReport } from './quality.ts';
import { renderSong } from './render.ts';
import { lineBeats } from './types.ts';

const RAW = {
  title: 'Porch Light',
  hook: 'leave the porch light on',
  theme: 'A parent waiting up for a kid who moved away',
  key: 'G',
  tempo: 92,
  timeSignature: '4/4',
  feel: 'straight',
  strum: 'D-DU-UDU',
  writerNote: 'x',
  notes: ['Let the chorus ring'],
  sections: [
    { type: 'intro', label: 'Intro', melody: { register: 'mid', contour: 'flat', density: 'sparse' }, lines: [{ lyric: '', chords: [{ chord: 'G', word: 0, beats: 4 }, { chord: 'Cadd9', word: 0, beats: 4 }] }] },
    {
      type: 'verse', label: 'Verse 1', melody: { register: 'low', contour: 'arch', density: 'medium' },
      lines: [
        { lyric: 'Your boots are by the kitchen door', chords: [{ chord: 'G', word: 0, beats: 4 }, { chord: 'D', word: 4, beats: 4 }] },
        { lyric: 'the radio still plays your song', chords: [{ chord: 'Em', word: 0, beats: 4 }, { chord: 'C', word: 3, beats: 4 }] },
        { lyric: 'I tell the dog you won\'t be long', chords: [{ chord: 'Gmaj', word: 0, beats: 4 }, { chord: 'D', word: 5, beats: 4 }] },
        { lyric: 'and wipe the counter clean once more', chords: [{ chord: 'C', word: 0, beats: 4 }, { chord: 'NOTACHORD', word: 3, beats: 2 }, { chord: 'D', word: 5, beats: 1 }] },
      ],
    },
    {
      type: 'chorus', label: 'Chorus', melody: { register: 'high', contour: 'arch', density: 'medium' },
      lines: [
        { lyric: 'So I leave the porch light on', chords: [{ chord: 'C', word: 0, beats: 4 }, { chord: 'G', word: 4, beats: 4 }] },
        { lyric: 'for the hours you are gone', chords: [{ chord: 'D', word: 0, beats: 4 }, { chord: 'Em', word: 3, beats: 4 }] },
      ],
    },
  ],
};

describe('normalizeSong', () => {
  it('repairs chords and fills whole bars', () => {
    expect(repairChord('Gmaj')).toBe('G');
    expect(repairChord('Bbmin7')).toBe('Bbm7');
    const doc = normalizeSong(RAW);
    expect(doc.sections).toHaveLength(3);
    expect(doc.sections[1].lines[2].chords[0].chord).toBe('G');
    // Bad chord folded into the previous one, line rounded to whole bars.
    const l4 = doc.sections[1].lines[3];
    expect(l4.chords.map((c) => c.chord)).toEqual(['C', 'D']);
    expect(lineBeats(l4) % 4).toBe(0);
    expect(doc.sections[1].label).toBe('Verse');
  });
  it('fits beginners with a capo when it helps', () => {
    const doc = normalizeSong({ ...RAW, key: 'Ab', sections: [{ type: 'verse', label: 'Verse', melody: {}, lines: [{ lyric: 'one two three four', chords: [{ chord: 'Ab', word: 0, beats: 4 }, { chord: 'Db', word: 2, beats: 2 }, { chord: 'Eb7', word: 3, beats: 2 }] }] }] });
    fitDifficulty(doc, 'Beginner');
    expect(doc.capo).toBeGreaterThan(0);
  });
});

describe('render and parse', () => {
  it('round-trips structure and chords', () => {
    const doc = normalizeSong(RAW);
    const text = renderSong(doc, { artist: 'tester' });
    expect(text).toContain('[Chorus]');
    expect(text).toContain('Chords used: G Cadd9 D Em C');
    const back = parseTab(text);
    expect(back.sections.map((s) => s.label)).toEqual(doc.sections.map((s) => s.label));
    expect(back.sections[1].lines[0].chords.map((c) => c.chord)).toEqual(['G', 'D']);
    expect(back.sections[1].lines[0].chords[1].word).toBe(4);
    expect(back.key).toBe('G');
  });
  it('writes capo shapes and reads them back as concert pitch', () => {
    const doc = normalizeSong({ ...RAW, key: 'A' });
    doc.sections.forEach((s) => s.lines.forEach((l) => l.chords.forEach((c) => (c.chord = c.chord.replace(/^G/, 'A')))));
    doc.capo = 2;
    const text = renderSong(doc);
    expect(chordsUsed(text)).toContain('G'); // A shown as a G shape
    expect(parseTab(text).sections[1].lines[0].chords[0].chord).toBe('A');
  });
  it('maps lines back to text', () => {
    const text = renderSong(normalizeSong(RAW));
    const { lineMap } = parseTabWithMap(text);
    const lines = text.split('\n');
    expect(lines[lineMap[1][0][1]]).toBe('Your boots are by the kitchen door');
  });
});

describe('melody', () => {
  it('sings every syllable in key, repeatably', () => {
    const a = generateMelody(normalizeSong(RAW), { seed: 7 });
    const b = generateMelody(normalizeSong(RAW), { seed: 7 });
    expect(a.sections[1].lines[0].melody).toEqual(b.sections[1].lines[0].melody);
    const line = a.sections[1].lines[0];
    expect(line.melody!.length).toBeGreaterThanOrEqual(8);
    const G_MAJOR = new Set([7, 9, 11, 0, 2, 4, 6]);
    for (const n of line.melody!) {
      expect(n.start).toBeGreaterThanOrEqual(0);
      expect(n.start + n.dur).toBeLessThanOrEqual(lineBeats(line) + 1e-6);
      expect(G_MAJOR.has(n.midi % 12)).toBe(true);
    }
    // Chord change lands on its word.
    const d = line.chords[1];
    const startOfD = line.chords[0].beats;
    expect(line.melody!.find((n) => n.word === d.word)!.start).toBeCloseTo(startOfD);
  });
});

describe('quality', () => {
  it('scores a decent draft and flags missing parts', () => {
    const doc = normalizeSong(RAW);
    const r = qualityReport(doc, { structure: ['Intro', 'Verse', 'Chorus'], rhymeScheme: 'ABAB' });
    expect(r.score).toBeGreaterThan(50);
    const r2 = qualityReport(doc, { structure: ['Verse', 'Chorus', 'Bridge'], rhymeScheme: 'ABAB' });
    expect(r2.hardFailures.some((c) => c.id === 'structure')).toBe(true);
  });
});

describe('parsing hand-written chord lines', () => {
  it('plays every chord in labelled, lowercase and unusual-chord lines', () => {
    const tab = [
      'Intro Bm7, Gmaj7, Bm7, Gmaj7, Dsus2, D, A7sus4, Em2, Em6',
      '',
      'Em6        Em7  a7sus4',
      'where to start',
      '',
      '                           Dsus2 D Amaj7sus    Cadd9',
      'Do you need some place to start',
      '',
      'Dsus2    D     A7sus4  Em2 Em6',
      '',
    ].join('\n');
    const doc = parseTab(tab, 'T');
    expect(doc.sections[0].label).toBe('Intro');
    const chords = doc.sections.flatMap((s) => s.lines.flatMap((l) => l.chords.map((c) => c.chord)));
    expect(chords).toEqual([
      'Bm7', 'Gmaj7', 'Bm7', 'Gmaj7', 'Dsus2', 'D', 'A7sus4', 'Em2', 'Em6',
      'Em6', 'Em7', 'a7sus4',
      'Dsus2', 'D', 'Amaj7sus', 'Cadd9',
      'Dsus2', 'D', 'A7sus4', 'Em2', 'Em6',
    ]);
  });
});

describe('saved docs stay in use', () => {
  it('a written song reads back with the same number of chords (no needless rebuild)', () => {
    const doc = normalizeSong(RAW);
    const count = (d: { sections: { lines: { chords: unknown[] }[] }[] }) => d.sections.reduce((n, s) => n + s.lines.reduce((m, l) => m + l.chords.length, 0), 0);
    expect(count(parseTab(renderSong(doc), doc.title))).toBe(count(doc));
  });
});

describe('chord lengths in the text', () => {
  it('plays marked chords longer or shorter', () => {
    const doc = parseTab('Intro Bm7*2, Gmaj7*2, D\n\nG*1/2   D*1/2 Em\nwe dance all night long', 'T');
    const beats = doc.sections.flatMap((s) => s.lines.flatMap((l) => l.chords.map((c) => `${c.chord}:${c.beats}`)));
    expect(beats).toEqual(['Bm7:8', 'Gmaj7:8', 'D:4', 'G:2', 'D:2', 'Em:4']);
  });

  it('a written song keeps its exact chord lengths through its text', () => {
    const doc = normalizeSong(RAW);
    const beats = (d: typeof doc) => d.sections.flatMap((s) => s.lines.flatMap((l) => l.chords.map((c) => `${c.chord}:${c.beats}`)));
    expect(beats(parseTab(renderSong(doc), doc.title))).toEqual(beats(doc));
  });
});
