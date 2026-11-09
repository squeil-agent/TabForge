// Analysis + timed words -> SongDoc with real chords and timing.
// Bars come from the detected tempo and beat grid; every lyric line covers whole bars,
// and each chord sits on the word it was heard on. With no usable speech the lyric
// lines are clearly marked placeholders.
import { defaultMelodyFor } from '@shared/song/parse.ts';
import type { ChordHit, SectionType, SongDoc, SongLine, SongSection } from '@shared/song/types.ts';
import { alignChordTimesToWords } from './alignment.ts';
import { logAlignmentReport, type AlignmentReport } from './alignmentReport.ts';
import { normalizeChordName, sameChord } from './changes.ts';
import { INSTRUMENTAL_LABELS, detectInstrumentalSections, type InstrumentalSection, type InstrumentalType } from './instrumental.ts';
import { buildLyricLines, textSimilarity, type LyricLine } from './lyricLines.ts';
import { introNotation } from './patterns.ts';
import { detectPedalTones, pedalToneNotes, type PedalTone, type SectionSpan } from './pedalTones.ts';
import type { AnalysisResult, ChordChange, WordTimestamp } from './types.ts';

export const PLACEHOLDER_LYRIC = '(lyrics go here)';
/** Fewer words than this after cleaning counts as "no speech". */
export const MIN_WORDS_FOR_LYRICS = 3;
const BARS_PER_INSTRUMENTAL_LINE = 4;
const PLACEHOLDER_BARS_PER_LINE = 4;
const PLACEHOLDER_LINES_PER_SECTION = 4;

export interface BuildSongInput {
  analysis: AnalysisResult;
  /** Cleaned words (see cleanPhantomWords); null or empty when nothing was sung or transcribed. */
  words: WordTimestamp[] | null;
  title: string;
  /** Where the words came from, for the notes line. */
  lyricSource?: 'vocal_stem' | 'filtered_mix' | 'mix';
}

export interface BuildSongOutput {
  doc: SongDoc;
  placeholderLyrics: boolean;
  pedalTones: PedalTone[];
  instrumentalSections: InstrumentalSection[];
  /** Section time spans, for the pedal-tone notes and debugging. */
  sectionSpans: SectionSpan[];
  chordsUsed: string[];
  /** Console-only alignment report (null for placeholder lyrics). */
  alignment: AlignmentReport | null;
}

// ---------------------------------------------------------------------------
// Beat grid
// ---------------------------------------------------------------------------

interface Grid {
  origin: number;
  spb: number;
  bpb: number;
}

interface BeatChord {
  chord: string;
  beat: number;
  time: number;
}

const beatOf = (g: Grid, t: number) => (t - g.origin) / g.spb;
const timeOfBeat = (g: Grid, b: number) => g.origin + b * g.spb;

/** Chord changes quantised to whole beats; changes that land on the same beat keep the later chord. */
export function quantizeChords(chords: ChordChange[], g: Grid): BeatChord[] {
  const out: BeatChord[] = [];
  for (const c of chords) {
    const beat = Math.max(0, Math.round(beatOf(g, c.start)));
    const last = out[out.length - 1];
    if (last && beat <= last.beat) {
      last.chord = c.chord;
      last.time = c.start;
    } else out.push({ chord: c.chord, beat, time: c.start });
    // Collapse repeats created by the replacement above.
    while (out.length >= 2 && sameChord(out[out.length - 1].chord, out[out.length - 2].chord)) out.pop();
  }
  return out;
}

function chordAt(timeline: BeatChord[], beat: number): BeatChord {
  let found = timeline[0];
  for (const bc of timeline) {
    if (bc.beat <= beat) found = bc;
    else break;
  }
  return found;
}

interface TimedHit {
  chord: string;
  beat: number;
  beats: number;
  time: number;
}

/** Chords covering beats [b0, b1): the chord already sounding, then each change. Beats sum to b1 - b0. */
function hitsBetween(timeline: BeatChord[], b0: number, b1: number, g: Grid): TimedHit[] {
  const first = chordAt(timeline, b0);
  const hits: TimedHit[] = [{ chord: first.chord, beat: b0, beats: 0, time: first.beat === b0 ? first.time : timeOfBeat(g, b0) }];
  for (const bc of timeline) {
    if (bc.beat <= b0 || bc.beat >= b1) continue;
    if (sameChord(hits[hits.length - 1].chord, bc.chord)) continue;
    hits.push({ chord: bc.chord, beat: bc.beat, beats: 0, time: bc.time });
  }
  for (let i = 0; i < hits.length; i++) hits[i].beats = (hits[i + 1]?.beat ?? b1) - hits[i].beat;
  return hits;
}

function instrumentalLines(timeline: BeatChord[], barFrom: number, barTo: number, g: Grid): SongLine[] {
  const lines: SongLine[] = [];
  for (let bar = barFrom; bar < barTo; bar += BARS_PER_INSTRUMENTAL_LINE) {
    const end = Math.min(barTo, bar + BARS_PER_INSTRUMENTAL_LINE);
    const hits = hitsBetween(timeline, bar * g.bpb, end * g.bpb, g);
    lines.push({ lyric: '', chords: hits.map((h) => ({ chord: h.chord, word: 0, beats: h.beats })) });
  }
  return lines;
}

// ---------------------------------------------------------------------------
// Sections
// ---------------------------------------------------------------------------

interface PlannedSection {
  type: SectionType;
  label: string;
  lines: SongLine[];
  startBar: number;
  endBar: number;
}

function section(id: number, p: PlannedSection): SongSection {
  return { id: `s${id}`, type: p.type, label: p.label, melody: defaultMelodyFor(p.type), lines: p.lines };
}

/** Name vocal sections: the most repeated text is the chorus, the rest are numbered verses. */
function labelVocalSections(texts: string[]): { type: SectionType; label: string }[] {
  const group: number[] = texts.map(() => -1);
  let groups = 0;
  for (let i = 0; i < texts.length; i++) {
    for (let j = 0; j < i; j++) {
      if (textSimilarity(texts[i], texts[j]) >= 0.45) {
        group[i] = group[j];
        break;
      }
    }
    if (group[i] < 0) group[i] = groups++;
  }
  const sizes = new Array<number>(groups).fill(0);
  for (const gIdx of group) sizes[gIdx]++;
  let chorus = -1;
  for (let k = 0; k < groups; k++) if (sizes[k] >= 2 && (chorus < 0 || sizes[k] > sizes[chorus])) chorus = k;
  let verse = 0;
  return group.map((gIdx) => (gIdx === chorus ? { type: 'chorus' as const, label: 'Chorus' } : { type: 'verse' as const, label: `Verse ${++verse}` }));
}

function chunkLines<T>(xs: T[]): T[][] {
  if (xs.length <= 6) return [xs];
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += 4) out.push(xs.slice(i, i + 4));
  const last = out[out.length - 1];
  if (out.length > 1 && last.length < 2) {
    out.pop();
    out[out.length - 1].push(...last);
  }
  return out;
}

function lyricSongLine(line: LyricLine, timeline: BeatChord[], b0: number, b1: number, g: Grid): SongLine {
  const hits = hitsBetween(timeline, b0, b1, g);
  const idx = alignChordTimesToWords(hits.map((h) => h.time), line.words);
  const chords: ChordHit[] = hits.map((h, i) => ({ chord: h.chord, word: idx[i], beats: h.beats }));
  return { lyric: line.text, chords };
}

// ---------------------------------------------------------------------------
// Builder
// ---------------------------------------------------------------------------

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function buildSongFromAnalysis(input: BuildSongInput): BuildSongOutput {
  const { analysis } = input;
  if (!analysis.chords.length) {
    throw new Error('No chords could be heard in this recording. Try a clearer recording with the guitar or piano audible.');
  }
  const [beatsInBar, unit] = analysis.timeSignature;
  const g: Grid = { origin: analysis.beatOffset, spb: 60 / analysis.tempo, bpb: (beatsInBar * 4) / unit };
  const barSec = g.spb * g.bpb;
  const timeline = quantizeChords(analysis.chords, g);
  const songEnd = analysis.chords[analysis.chords.length - 1].end;
  const endBar = Math.max(1, Math.ceil(beatOf(g, songEnd) / g.bpb - 0.1));

  const words = (input.words ?? []).filter((w) => /[A-Za-z0-9]/.test(w.word));
  const lines = words.length >= MIN_WORDS_FOR_LYRICS ? buildLyricLines(words) : [];
  const placeholder = lines.length === 0;
  const planned: PlannedSection[] = [];
  let instrumental: InstrumentalSection[] = [];

  if (placeholder) {
    planPlaceholder(planned, timeline, endBar, g);
  } else {
    instrumental = detectInstrumentalSections(words, songEnd);
    planWithLyrics(planned, lines, instrumental, timeline, endBar, g);
  }

  const sections = planned.filter((p) => p.lines.length).map((p, i) => section(i + 1, p));
  const sectionSpans: SectionSpan[] = planned
    .filter((p) => p.lines.length)
    .map((p) => ({ label: p.label, start: g.origin + p.startBar * barSec, end: g.origin + p.endBar * barSec }));

  // Intro notation from the chords heard before the first sung word (or the Intro section).
  const introEnd = placeholder ? (sectionSpans[0]?.label === 'Intro' ? sectionSpans[0].end : 0) : words[0].start;
  const introChords = analysis.chords.filter((c) => c.start < introEnd).map((c) => c.chord);
  const notation = introChords.length >= 2 ? introNotation(introChords) : '';

  const pedalTones = detectPedalTones(analysis.chords.map((c) => ({ chord: c.chord, time: c.start })), sectionSpans);

  const notes: string[] = [
    'Chords, key and tempo were detected from the recording and may need correcting by ear.',
  ];
  if (placeholder) notes.push('No singing was detected, so the lyric lines are placeholders. Replace them with the real words.');
  else {
    const from = input.lyricSource === 'vocal_stem' ? 'the isolated vocal track' : input.lyricSource === 'filtered_mix' ? 'a vocal-range filtered copy of the mix' : 'the full mix';
    notes.push(`Lyrics were transcribed by speech recognition from ${from}. Check the words.`);
  }
  if (notation) notes.push(`Intro pattern: ${notation}`);
  notes.push(...pedalToneNotes(pedalTones, sectionSpans));

  const chorus = sections.find((s) => s.type === 'chorus');
  const firstSung = sections.flatMap((s) => s.lines).find((l) => l.lyric.trim() && l.lyric !== PLACEHOLDER_LYRIC);
  const hook = placeholder ? '' : (chorus?.lines.find((l) => l.lyric.trim())?.lyric ?? firstSung?.lyric ?? '');
  const ballad = analysis.tempo < 76 && analysis.rhythm !== 'dense';
  const bpbWhole = g.bpb === 3 ? 'D-DUDU' : ballad ? 'D-D-DUDU' : 'D-DU-UDU';

  const doc: SongDoc = {
    version: 1,
    title: input.title,
    key: analysis.key,
    tempo: Math.round(analysis.tempo),
    timeSignature: analysis.timeSignature,
    feel: g.bpb === 3 ? 'waltz' : ballad ? 'ballad' : 'straight',
    strum: bpbWhole,
    capo: 0,
    hook,
    notes,
    sections,
    melodySeed: hashString(`${input.title}|${analysis.duration.toFixed(2)}|${analysis.key}`),
  };

  const seen = new Set<string>();
  const chordsUsed: string[] = [];
  for (const s of sections) for (const l of s.lines) for (const c of l.chords) {
    const k = normalizeChordName(c.chord);
    if (!seen.has(k)) {
      seen.add(k);
      chordsUsed.push(c.chord);
    }
  }

  const alignment = placeholder ? null : logAlignmentReport(analysis.chords, words, input.title);
  return { doc, placeholderLyrics: placeholder, pedalTones, instrumentalSections: instrumental, sectionSpans, chordsUsed, alignment };
}

function planPlaceholder(planned: PlannedSection[], timeline: BeatChord[], endBar: number, g: Grid): void {
  let bar = 0;
  if (endBar > 12) {
    planned.push({ type: 'intro', label: 'Intro', lines: instrumentalLines(timeline, 0, 4, g), startBar: 0, endBar: 4 });
    bar = 4;
  }
  const outroBars = endBar > 20 ? 4 : 0;
  const bodyEnd = endBar - outroBars;
  const perSection = PLACEHOLDER_BARS_PER_LINE * PLACEHOLDER_LINES_PER_SECTION;
  let part = 0;
  while (bar < bodyEnd) {
    const sectionEnd = Math.min(bodyEnd, bar + perSection);
    const lines: SongLine[] = [];
    for (let b = bar; b < sectionEnd; b += PLACEHOLDER_BARS_PER_LINE) {
      const e = Math.min(sectionEnd, b + PLACEHOLDER_BARS_PER_LINE);
      const hits = hitsBetween(timeline, b * g.bpb, e * g.bpb, g);
      const span = (e - b) * g.bpb;
      const wordsInLine = 3; // "(lyrics", "go", "here)"
      lines.push({
        lyric: PLACEHOLDER_LYRIC,
        chords: hits.map((h, i) => ({
          chord: h.chord,
          // Spread chords across the placeholder words in time order.
          word: i === 0 ? 0 : Math.min(wordsInLine - 1, Math.floor(((h.beat - b * g.bpb) / span) * wordsInLine)),
          beats: h.beats,
        })),
      });
    }
    planned.push({ type: 'verse', label: `Part ${++part}`, lines, startBar: bar, endBar: sectionEnd });
    bar = sectionEnd;
  }
  if (outroBars) planned.push({ type: 'outro', label: 'Outro', lines: instrumentalLines(timeline, bodyEnd, endBar, g), startBar: bodyEnd, endBar });
}

function planWithLyrics(planned: PlannedSection[], lines: LyricLine[], inst: InstrumentalSection[], timeline: BeatChord[], endBar: number, g: Grid): void {
  // Start bar of each line: words sung within the last beat before a bar line are a pickup.
  const startBars: number[] = [];
  for (const l of lines) {
    let bar = Math.max(0, Math.floor(beatOf(g, l.start) / g.bpb + 1 / g.bpb));
    if (startBars.length && bar <= startBars[startBars.length - 1]) bar = startBars[startBars.length - 1] + 1;
    startBars.push(bar);
  }

  // Blocks of singing, split where an instrumental section sits between two lines.
  const between = (a: LyricLine, b: LyricLine): InstrumentalSection | undefined =>
    inst.find((s) => (s.type === 'interlude' || s.type === 'bridge') && s.start >= a.end - 0.05 && s.end <= b.start + 0.05);
  const blocks: { from: number; to: number; after?: InstrumentalSection }[] = [];
  let from = 0;
  for (let i = 1; i < lines.length; i++) {
    const s = between(lines[i - 1], lines[i]);
    if (s) {
      blocks.push({ from, to: i, after: s });
      from = i;
    }
  }
  blocks.push({ from, to: lines.length });

  // End bar of each line.
  const lineEnd: number[] = lines.map((l, i) => {
    const next = startBars[i + 1];
    const inBlock = blocks.some((b) => i >= b.from && i < b.to - 1);
    if (inBlock && next !== undefined) return next;
    const own = Math.max(startBars[i] + 1, Math.ceil(beatOf(g, l.end) / g.bpb));
    return Math.min(own, next ?? Math.max(own, endBar));
  });

  // Intro.
  if (startBars[0] >= 1) {
    planned.push({ type: 'intro', label: 'Intro', lines: instrumentalLines(timeline, 0, startBars[0], g), startBar: 0, endBar: startBars[0] });
  }

  // Vocal sections, labelled by repetition, with instrumental sections between blocks.
  const vocalChunks: { lines: number[]; afterInst?: { type: InstrumentalType; from: number; to: number } }[] = [];
  for (const b of blocks) {
    const idx = Array.from({ length: b.to - b.from }, (_, k) => b.from + k);
    const chunks = chunkLines(idx);
    chunks.forEach((c, k) => {
      const entry: (typeof vocalChunks)[number] = { lines: c };
      if (k === chunks.length - 1 && b.after) {
        const fromBar = lineEnd[b.to - 1];
        const toBar = startBars[b.to];
        if (toBar > fromBar) entry.afterInst = { type: b.after.type, from: fromBar, to: toBar };
      }
      vocalChunks.push(entry);
    });
  }
  const labels = labelVocalSections(vocalChunks.map((c) => c.lines.map((i) => lines[i].text).join(' ')));
  vocalChunks.forEach((c, k) => {
    const songLines = c.lines.map((i) => lyricSongLine(lines[i], timeline, startBars[i] * g.bpb, lineEnd[i] * g.bpb, g));
    planned.push({ ...labels[k], lines: songLines, startBar: startBars[c.lines[0]], endBar: lineEnd[c.lines[c.lines.length - 1]] });
    if (c.afterInst) {
      const t = c.afterInst.type;
      planned.push({ type: t, label: INSTRUMENTAL_LABELS[t], lines: instrumentalLines(timeline, c.afterInst.from, c.afterInst.to, g), startBar: c.afterInst.from, endBar: c.afterInst.to });
    }
  });

  // Outro.
  const lastEnd = lineEnd[lineEnd.length - 1];
  if (endBar > lastEnd) {
    planned.push({ type: 'outro', label: 'Outro', lines: instrumentalLines(timeline, lastEnd, endBar, g), startBar: lastEnd, endBar });
  }
}
