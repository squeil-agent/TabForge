// SongDoc -> absolute-beat event lists for the player, MIDI and MusicXML exports.
import { transposeChord } from '@shared/music/theory.ts';
import { beatsPerBar, type SongDoc } from '@shared/song/types.ts';

export interface TLChord {
  beat: number;
  dur: number;
  chord: string; // sounding chord
  section: number;
  line: number;
  hit: number;
  /** Accompaniment pattern id for this chord (section's, else song's). */
  picking: string;
}

export interface TLNote {
  beat: number;
  dur: number;
  midi: number;
  syl?: string;
  word?: number;
  section: number;
  line: number;
}

export interface TLLine {
  beat: number;
  dur: number;
  section: number;
  line: number;
  lyric: string;
}

export interface TLSection {
  beat: number;
  dur: number;
  index: number;
  label: string;
  type: string;
}

export interface Timeline {
  tempo: number;
  bpb: number;
  timeSignature: [number, number];
  strum: string;
  feel: SongDoc['feel'];
  totalBeats: number;
  chords: TLChord[];
  notes: TLNote[];
  lines: TLLine[];
  sections: TLSection[];
}

export interface TimelineOptions {
  /** Semitones to shift everything that sounds. */
  transpose?: number;
  /** Force one accompaniment pattern for the whole song (listener override). */
  picking?: string;
}

export function buildTimeline(doc: SongDoc, opts: TimelineOptions = {}): Timeline {
  const t = opts.transpose ?? 0;
  const bpb = beatsPerBar(doc);
  const chords: TLChord[] = [];
  const notes: TLNote[] = [];
  const lines: TLLine[] = [];
  const sections: TLSection[] = [];
  let beat = 0;
  doc.sections.forEach((section, si) => {
    const sectionStart = beat;
    const picking = opts.picking ?? section.picking ?? doc.picking ?? 'strum';
    section.lines.forEach((line, li) => {
      const lineStart = beat;
      let b = beat;
      line.chords.forEach((c, hi) => {
        chords.push({ beat: b, dur: c.beats, chord: t ? transposeChord(c.chord, t) : c.chord, section: si, line: li, hit: hi, picking });
        b += c.beats;
      });
      const dur = b - lineStart || bpb;
      for (const n of line.melody ?? []) {
        notes.push({ beat: lineStart + n.start, dur: n.dur, midi: n.midi + t, syl: n.syl, word: n.word, section: si, line: li });
      }
      lines.push({ beat: lineStart, dur, section: si, line: li, lyric: line.lyric });
      beat = lineStart + dur;
    });
    sections.push({ beat: sectionStart, dur: beat - sectionStart, index: si, label: section.label, type: section.type });
  });
  return {
    tempo: doc.tempo,
    bpb,
    timeSignature: doc.timeSignature,
    strum: doc.strum,
    feel: doc.feel,
    totalBeats: beat,
    chords,
    notes,
    lines,
    sections,
  };
}

/** Binary search: last event whose start is <= beat. */
export function eventAt<T extends { beat: number; dur: number }>(events: T[], beat: number): T | undefined {
  let lo = 0;
  let hi = events.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (events[mid].beat <= beat + 1e-6) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  if (found < 0) return undefined;
  const e = events[found];
  return beat < e.beat + e.dur ? e : undefined;
}

export function formatClock(beats: number, tempo: number): string {
  const s = Math.max(0, Math.round((beats * 60) / tempo));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
