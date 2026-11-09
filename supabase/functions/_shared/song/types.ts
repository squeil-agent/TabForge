// The structured song every part of TabForge works from: the generator writes it,
// the renderer turns it into chord-over-lyric text, the player and the exports read it.

export type SectionType =
  | 'intro' | 'verse' | 'pre-chorus' | 'chorus' | 'post-chorus' | 'bridge'
  | 'hook' | 'interlude' | 'solo' | 'breakdown' | 'outro';

export const SECTION_TYPES: SectionType[] = [
  'intro', 'verse', 'pre-chorus', 'chorus', 'post-chorus', 'bridge', 'hook', 'interlude', 'solo', 'breakdown', 'outro',
];

export type Register = 'low' | 'mid' | 'high';
export type Contour = 'rising' | 'falling' | 'arch' | 'valley' | 'flat';
export type Density = 'sparse' | 'medium' | 'busy';

export interface ChordHit {
  /** Chord as heard (concert pitch, before any capo). */
  chord: string;
  /** 0-based index of the lyric word the change lands on. Ignored on instrumental lines. */
  word: number;
  /** Length in beats. */
  beats: number;
}

export interface MelodyNote {
  /** Start in beats from the start of the line. */
  start: number;
  /** Length in beats. */
  dur: number;
  midi: number;
  /** Syllable text sung on this note (with a trailing "-" when the word continues). */
  syl?: string;
  /** Word index in the line. */
  word?: number;
}

export interface SongLine {
  /** Sung text; empty string for an instrumental line. */
  lyric: string;
  chords: ChordHit[];
  /** Filled by the melody generator; never written by the model. */
  melody?: MelodyNote[];
}

export interface SongSection {
  id: string;
  type: SectionType;
  /** Display label, e.g. "Verse 2". */
  label: string;
  melody: { register: Register; contour: Contour; density: Density };
  /** Accompaniment pattern id for this section (see music/patterns.ts); falls back to the song's. */
  picking?: string;
  lines: SongLine[];
}

export interface SongDoc {
  version: 1;
  title: string;
  /** Concert key, e.g. "G", "F#m", "D dorian". */
  key: string;
  tempo: number;
  /** Beats per bar and beat unit, e.g. [4, 4], [3, 4], [6, 8]. */
  timeSignature: [number, number];
  feel: 'straight' | 'swing' | 'shuffle' | 'half-time' | 'waltz' | 'ballad';
  /**
   * One bar of strumming on an eighth-note grid: "D" down, "U" up, "-" rest.
   * Length = beats per bar × 2 (8 for 4/4, 6 for 3/4 and 6/8).
   */
  strum: string;
  /** Accompaniment pattern id for the whole song (default "strum"). */
  picking?: string;
  /** Capo fret the chart is written for; chords in the doc stay concert pitch. */
  capo: number;
  /** The title line or phrase the chorus is built on. */
  hook: string;
  /** One sentence on what the song is about. */
  theme?: string;
  /** Short performance notes for the player. */
  notes?: string[];
  sections: SongSection[];
  /** Seed used by the melody generator, so a song always sings the same tune. */
  melodySeed?: number;
  /**
   * Hash of the tab text this doc was last synced with. When the saved text no longer
   * matches, the text wins and the doc is rebuilt from it (keeping matching melody lines).
   */
  sourceHash?: number;
}

/** Bar length in quarter-note beats (all beat counts in TabForge are quarter notes). */
export function beatsPerBar(doc: Pick<SongDoc, 'timeSignature'>): number {
  const [n, d] = doc.timeSignature;
  return (n * 4) / d; // 4/4 -> 4, 3/4 -> 3, 6/8 -> 3, 12/8 -> 6
}

export function lineBeats(line: SongLine): number {
  return line.chords.reduce((n, c) => n + c.beats, 0);
}

export function sectionBeats(section: SongSection): number {
  return section.lines.reduce((n, l) => n + lineBeats(l), 0);
}
