import { describe, expect, it } from 'vitest';
import { getChordShape, isEasyChord } from './chordLibrary.ts';
import {
  chordCounts, chordLyricPairs, chordTokens, chordsUsed, deleteChord, inlineSectionHeader, isChordLine, lengthMark, replaceChord, setChordLength, shiftChord, transposeContent,
} from './chordTokens.ts';
import { checkRhymeScheme, rhymeStrength, splitSyllables, syllableCount } from './lyrics.ts';
import {
  canonicalChord, chordFitsKey, diatonicChords, formatKey, keyFifths, parseChord, parseKey, transposeChord,
} from './theory.ts';

describe('theory', () => {
  it('keeps major and minor distinct', () => {
    expect(canonicalChord('Cm')).toBe('Cm');
    expect(canonicalChord('Cmin')).toBe('Cm');
    expect(canonicalChord('CM')).toBe('C');
    expect(canonicalChord('C')).not.toBe(canonicalChord('Cm'));
  });
  it('parses complex and slash chords as one chord', () => {
    expect(parseChord('Bm11')?.quality).toBe('m11');
    expect(parseChord('Dsus4')?.quality).toBe('sus4');
    const s = parseChord('Em7/G');
    expect(s?.quality).toBe('m7');
    expect(s?.bass).toBe('G');
  });
  it('rejects words', () => {
    for (const w of ['Gonna', 'Chorus', 'And', 'Am I', 'Bed', 'Dad']) expect(parseChord(w)).toBeNull();
  });
  it('transposes root and bass, keeps quality', () => {
    expect(transposeChord('Em7/G', 2)).toBe('F#m7/A');
    expect(transposeChord('Bb', 2, 'flats')).toBe('C');
    expect(transposeChord('A', 1)).toBe('A#');
    expect(transposeChord('A', 1, 'flats')).toBe('Bb');
  });
  it('knows keys', () => {
    expect(formatKey(parseKey('F')!)).toBe('F');
    expect(keyFifths(parseKey('F')!)).toBe(-1);
    expect(keyFifths(parseKey('E')!)).toBe(4);
    expect(keyFifths(parseKey('Dm')!)).toBe(-1);
    expect(diatonicChords(parseKey('G')!).map((c) => c.chord)).toEqual(['G', 'Am', 'Bm', 'C', 'D', 'Em', 'F#dim']);
    expect(chordFitsKey('C', parseKey('G')!)).toBe(1);
    expect(chordFitsKey('F', parseKey('G')!)).toBe(0.5); // bVII
  });
});

describe('chord library', () => {
  it('has a shape for every root and common quality', () => {
    const roots = ['C', 'C#', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
    const qualities = ['', 'm', '7', 'maj7', 'm7', 'sus2', 'sus4', 'add9', '6', 'dim', 'aug', '9', 'm11', '7sus4'];
    for (const r of roots) for (const q of qualities) expect(getChordShape(r + q), r + q).not.toBeNull();
  });
  it('enharmonics share one shape', () => {
    expect(getChordShape('C#')!.frets).toEqual(getChordShape('Db')!.frets);
  });
  it('draws F as a barre and C as open', () => {
    expect(getChordShape('F')!.barres.length).toBe(1);
    expect(getChordShape('C')!.barres.length).toBe(0);
    expect(isEasyChord('G')).toBe(true);
    expect(isEasyChord('F#m')).toBe(false);
  });
  it('places slash basses or labels them', () => {
    expect(getChordShape('D/F#')!.frets[0]).toBe(2);
    const c = getChordShape('C/E')!;
    expect(c.frets[0]).toBe(0);
    expect(getChordShape('Bm11')).not.toBeNull();
  });
  it('positions string is relative to the base fret', () => {
    const cm = getChordShape('Cm')!; // A-shape at fret 3: x35543
    expect(cm.baseFret).toBe(3);
    expect(cm.positions).toBe('x13321');
  });
});

const TAB = `[Verse]
G       D        Em
A man walked down the road
C              G
Gonna find a way home`;

describe('chord lines', () => {
  it('never treats lyrics as chords', () => {
    expect(isChordLine('A man walked down the road')).toBe(false);
    expect(isChordLine('G       D        Em')).toBe(true);
    expect(isChordLine('| G . . . | D . . . |')).toBe(true);
    expect(isChordLine('Chorus')).toBe(false);
    expect(chordsUsed(TAB)).toEqual(['G', 'D', 'Em', 'C']);
  });
  it('counts by frequency', () => {
    expect(chordCounts(TAB)[0]).toEqual({ chord: 'G', count: 2 });
  });
  it('deletes only chord tokens', () => {
    const out = deleteChord(TAB, 'G');
    expect(out).toContain('Gonna find a way home');
    expect(out).toContain('A man walked');
    expect(out).not.toMatch(/^G\s/m);
    // D keeps its column.
    expect(out.split('\n')[1].indexOf('D')).toBe(8);
  });
  it('replaces and transposes without touching words', () => {
    expect(replaceChord(TAB, 'G', 'G7')).toContain('A man walked down the road');
    const t = transposeContent(TAB, 2);
    expect(t).toContain('A man walked down the road');
    expect(t.split('\n')[1].trim().split(/\s+/)).toEqual(['A', 'E', 'F#m']);
  });
  it('shifts and blocks collisions', () => {
    const r = shiftChord('G D', 'G', 1);
    expect(r.blocked).toBe(1);
    const ok = shiftChord('G    D', 'G', 1);
    expect(ok.content).toBe(' G   D');
  });
  it('finds chord/lyric pairs', () => {
    expect(chordLyricPairs(TAB)).toEqual([{ chordLine: 1, lyricLine: 2 }, { chordLine: 3, lyricLine: 4 }]);
  });
});

describe('lyrics', () => {
  it('counts syllables', () => {
    expect(syllableCount('table')).toBe(2);
    expect(syllableCount('forever')).toBe(3);
    expect(syllableCount('home')).toBe(1);
    expect(splitSyllables('forever')).toHaveLength(3);
  });
  it('hears rhymes', () => {
    expect(rhymeStrength('night', 'light')).toBe('perfect');
    expect(rhymeStrength('site', 'might')).toBe('perfect');
    expect(rhymeStrength('love', 'above')).toBe('perfect');
    expect(rhymeStrength('road', 'home')).not.toBe('perfect');
    expect(rhymeStrength('table', 'garden')).toBe('none');
  });
  it('checks a scheme', () => {
    const r = checkRhymeScheme(['I walked out in the night', 'the dog was at the door', 'and every porch was bright', 'I could not take much more'], 'ABAB');
    expect(r.map((x) => x.strength)).toEqual(['perfect', 'perfect']);
  });
});

describe('chords from hand-written tabs', () => {
  it('reads add2 minors, maj7sus, lowercase roots and list commas', () => {
    for (const c of ['Em2', 'Em6', 'Em7', 'A7sus4', 'Dsus2', 'Amaj7sus', 'Cadd9', 'Bm7', 'Gmaj7', 'a7sus4']) {
      expect(parseChord(c), c).not.toBeNull();
      expect(getChordShape(c), c).not.toBeNull();
    }
    expect(parseChord('Em2')!.quality).toBe('madd9');
    expect(parseChord('Amaj7sus')!.quality).toBe('maj7sus4');
    expect(parseChord('a7sus4')!.root).toBe('A');
    // Lowercase only with a suffix no word has.
    for (const w of ['a', 'am', 'be', 'add', 'bad', 'dim', 'egg']) expect(parseChord(w), w).toBeNull();
  });

  it('keeps a whole line when one chord is spelled unusually', () => {
    expect(chordTokens('Em6        Em7  a7sus4').map((t) => t.text)).toEqual(['Em6', 'Em7', 'a7sus4']);
    expect(chordTokens('     Dsus2 D Amaj7sus    Cadd9').map((t) => t.text)).toEqual(['Dsus2', 'D', 'Amaj7sus', 'Cadd9']);
    expect(chordTokens('Dsus2    D     A7sus4  Em2 Em6').map((t) => t.text)).toEqual(['Dsus2', 'D', 'A7sus4', 'Em2', 'Em6']);
  });

  it('reads a labelled, comma-separated chord line', () => {
    const line = 'Intro Bm7, Gmaj7, Bm7, Gmaj7, Dsus2, D';
    const toks = chordTokens(line);
    expect(toks.map((t) => t.text)).toEqual(['Bm7', 'Gmaj7', 'Bm7', 'Gmaj7', 'Dsus2', 'D']);
    expect(line.slice(toks[1].start, toks[1].end)).toBe('Gmaj7');
    expect(inlineSectionHeader(line)!.label).toBe('Intro');
    expect(inlineSectionHeader('Chorus we sing along')).toBeNull();
    expect(isChordLine('Verse 2 starts here')).toBe(false);
  });
});

describe('chord length marks', () => {
  it('reads Bm7*2, D*1/2 and G*1.5 as chords with lengths', () => {
    const toks = chordTokens('Intro Bm7*2, Gmaj7*2, D*1/2 G*1.5');
    expect(toks.map((t) => [t.text, t.len])).toEqual([['Bm7', 2], ['Gmaj7', 2], ['D', 0.5], ['G', 1.5]]);
    expect(chordsUsed('Bm7*2 Bm7 G')).toEqual(['Bm7', 'G']);
    expect(isChordLine('Gonna*2 dance')).toBe(false);
  });

  it('writes and clears a length on one chord, keeping the others in place', () => {
    const tab = 'Em6        Em7  A7sus4\nwhere to start';
    const doubled = setChordLength(tab, 0, 1, 2);
    expect(doubled.split('\n')[0]).toBe('Em6        Em7*2 A7sus4');
    expect(setChordLength(doubled, 0, 1, 1).split('\n')[0]).toBe('Em6        Em7   A7sus4');
    expect(lengthMark(0.5)).toBe('*1/2');
    expect(lengthMark(3)).toBe('*3');
  });

  it('keeps marks through transpose and rename', () => {
    expect(transposeContent('G*2 D', 2)).toBe('A*2 E');
    expect(replaceChord('G*2 D G', 'G', 'C')).toBe('C*2 D C');
  });
});
