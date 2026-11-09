import { describe, expect, it } from 'vitest';
import { chordsUsed } from '@shared/music/chordTokens.ts';
import { words as lyricWords } from '@shared/music/lyrics.ts';
import { renderSong } from '@shared/song/render.ts';
import { lineBeats } from '@shared/song/types.ts';
import { cleanPhantomWords } from './phantomWords.ts';
import { buildLyricLines } from './lyricLines.ts';
import { alignChordTimesToWords } from './alignment.ts';
import { buildAlignmentReport } from './alignmentReport.ts';
import { PLACEHOLDER_LYRIC, buildSongFromAnalysis } from './buildSong.ts';
import type { AnalysisResult, ChordChange, WordTimestamp } from './types.ts';

const w = (word: string, start: number, end: number, confidence = 0.95): WordTimestamp => ({ word, start, end, confidence });

/** Words spoken one after another from `start`, `dur` seconds each with small gaps. */
function sentence(text: string, start: number, dur = 0.3, gap = 0.05): WordTimestamp[] {
  return text.split(' ').map((t, i) => w(t, start + i * (dur + gap), start + i * (dur + gap) + dur));
}

describe('phantom word cleaning', () => {
  it('drops a leading run of "music"', () => {
    const out = cleanPhantomWords([w('music', 0, 0.5), w('Music', 0.6, 1), w('hello', 5, 5.5), w('world', 5.6, 6)]);
    expect(out.map((x) => x.word)).toEqual(['hello', 'world']);
  });

  it('keeps phantom vocabulary inside real lyrics', () => {
    const out = cleanPhantomWords(sentence('feel the music tonight', 3));
    expect(out.map((x) => x.word)).toEqual(['feel', 'the', 'music', 'tonight']);
  });

  it('drops web addresses and sign-off phrases', () => {
    const words = [...sentence('visit www.example.com now', 1), ...sentence('love you', 5), ...sentence('thank you for watching', 20)];
    expect(cleanPhantomWords(words).map((x) => x.word)).toEqual(['visit', 'now', 'love', 'you']);
  });

  it('drops an isolated, unsure word', () => {
    const out = cleanPhantomWords([...sentence('we are here', 0), w('yeah', 20, 20.3, 0.3), ...sentence('and now', 40)]);
    expect(out.map((x) => x.word)).toEqual(['we', 'are', 'here', 'and', 'now']);
  });

  it('drops other scripts for Latin-script languages only', () => {
    const words = [...sentence('hello there', 0), w('你好', 0.8, 1.0)];
    expect(cleanPhantomWords(words, 'en').map((x) => x.word)).toEqual(['hello', 'there']);
    expect(cleanPhantomWords(words, 'zh').map((x) => x.word)).toContain('你好');
  });

  it('does not mutate its input', () => {
    const input = [w('music', 0, 0.5), w('hi', 3, 3.2), w('you', 3.3, 3.5)];
    const copy = JSON.parse(JSON.stringify(input));
    cleanPhantomWords(input);
    expect(input).toEqual(copy);
  });
});

describe('lyric lines and alignment', () => {
  it('breaks lines at pauses', () => {
    const lines = buildLyricLines([...sentence('I walked along the river', 0), ...sentence('the water running cold', 3)]);
    expect(lines.map((l) => l.text)).toEqual(['I walked along the river', 'the water running cold']);
  });

  it('places chords on the word they were heard on, never going backwards', () => {
    const line = sentence('I walked along the river', 0); // words start at 0, .35, .7, 1.05, 1.4
    expect(alignChordTimesToWords([0, 0.75, 1.45], line)).toEqual([0, 2, 4]);
    expect(alignChordTimesToWords([1.45, 0.1], line)).toEqual([4, 4]);
  });

  it('alignment report: no division by zero, best-word type, unmatched when far', () => {
    const empty = buildAlignmentReport([], []);
    expect(empty.summary.alignedPercent).toBe(0);
    expect(empty.summary.averageTimeDiff).toBeNull();
    const chords: ChordChange[] = [{ chord: 'G', start: 1.0, end: 2, confidence: 1 }, { chord: 'C', start: 30, end: 31, confidence: 1 }];
    const r = buildAlignmentReport(chords, [w('a', 0.9, 1.1), w('b', 5, 6)]);
    expect(r.rows[0]).toMatchObject({ word: 'a', type: 'exact', score: 100 });
    expect(r.rows[1].type).toBe('unmatched');
    expect(r.summary.unmatched).toBe(1);
    expect(r.summary.alignedPercent).toBe(50);
  });
});

function analysis(chords: ChordChange[], extra: Partial<AnalysisResult> = {}): AnalysisResult {
  const end = chords[chords.length - 1].end;
  return {
    duration: end, noteCount: 100, chords, stability: 0.8, key: 'G', keyConfidence: 0.8, tempo: 120, beatOffset: 0,
    timeSignature: [4, 4], mood: 'upbeat', complexity: 'simple', rhythm: 'moderate', genre: 'Pop', pitchRange: { min: 40, max: 80 },
    source: 'mix', ...extra,
  };
}

const gd = (n: number): ChordChange[] =>
  Array.from({ length: n }, (_, i) => ({ chord: i % 2 ? 'D' : 'G', start: i * 8, end: (i + 1) * 8, confidence: 0.9 }));

describe('buildSongFromAnalysis', () => {
  const words = [
    ...sentence('Am I wrong to love you so', 2),
    ...sentence('A man walks down the road', 10),
    ...sentence('Am I wrong to love you so', 18),
    ...sentence('E is for the evening glow', 26),
  ];
  const out = buildSongFromAnalysis({ analysis: analysis(gd(4)), words, title: 'Test Song', lyricSource: 'vocal_stem' });
  const content = renderSong(out.doc);

  it('never counts lyric words as chords', () => {
    expect(chordsUsed(content)).toEqual(['G', 'D']);
    expect(out.chordsUsed).toEqual(['G', 'D']);
  });

  it('gives every line whole bars and valid word indices', () => {
    for (const s of out.doc.sections) {
      for (const l of s.lines) {
        expect(lineBeats(l) % 4).toBe(0);
        expect(lineBeats(l)).toBeGreaterThan(0);
        const n = lyricWords(l.lyric).length;
        for (const c of l.chords) {
          expect(c.beats).toBeGreaterThan(0);
          if (n) expect(c.word).toBeLessThan(n);
        }
      }
    }
  });

  it('keeps the sung lines, labels the repeat as the chorus and adds an intro', () => {
    const lyrics = out.doc.sections.flatMap((s) => s.lines.map((l) => l.lyric)).filter(Boolean);
    expect(lyrics).toEqual(['Am I wrong to love you so', 'A man walks down the road', 'Am I wrong to love you so', 'E is for the evening glow']);
    expect(out.doc.sections[0].type).toBe('intro');
    expect(out.doc.sections.some((s) => s.type === 'chorus')).toBe(true);
    expect(out.placeholderLyrics).toBe(false);
  });

  it('marks placeholder lyrics when nothing was sung', () => {
    const p = buildSongFromAnalysis({ analysis: analysis(gd(8)), words: null, title: 'Instrumental' });
    expect(p.placeholderLyrics).toBe(true);
    const lyrics = p.doc.sections.flatMap((s) => s.lines.map((l) => l.lyric));
    expect(lyrics.every((l) => l === '' || l === PLACEHOLDER_LYRIC)).toBe(true);
    expect(p.doc.notes?.some((n) => /placeholder/i.test(n))).toBe(true);
    for (const s of p.doc.sections) for (const l of s.lines) expect(lineBeats(l) % 4).toBe(0);
  });

  it('refuses a recording with no chords', () => {
    expect(() => buildSongFromAnalysis({ analysis: { ...analysis(gd(1)), chords: [] }, words: null, title: 'x' })).toThrow();
  });
});
