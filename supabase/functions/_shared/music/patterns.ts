// Accompaniment patterns: how the right hand plays each chord.
//
// A pattern is one bar of steps on an eighth-note grid. Each step names which
// strings of the current chord shape sound, by role, so one pattern fits any chord:
//   B  bass: the lowest string that holds the chord's bass note (root, or slash bass)
//   A  alternate bass: the next sounding string above B
//   1  the highest sounding string, 2 the next one down, 3, 4 …
//   D  strum down across the whole shape
//   U  strum up across the top four strings
//   d  short down strum over the top three strings (a "chuck" or "chick")

export type PatternToken = 'B' | 'A' | '1' | '2' | '3' | '4' | 'D' | 'U' | 'd';

export interface PickingPattern {
  id: string;
  name: string;
  blurb: string;
  /** 'strum' means "use the song's own strum string". */
  kind: 'strum' | 'pick';
  /** Steps per bar length (in eighths): 8 for 4/4, 6 for 3/4 and 6/8. Missing lengths loop the closest. */
  bars: Partial<Record<number, PatternToken[][]>>;
  /** Genres the pattern suits (for defaults and the writer's choice). */
  suits: string[];
}

const s = (spec: string): PatternToken[][] =>
  spec.split(' ').map((step) => (step === '.' ? [] : (step.split('+') as PatternToken[])));

export const PATTERNS: PickingPattern[] = [
  {
    id: 'strum', name: 'Strum', blurb: "The song's strum pattern", kind: 'strum', bars: {},
    suits: ['pop', 'rock', 'country', 'punk', 'indie', 'worship'],
  },
  {
    id: 'arpeggio-up', name: 'Arpeggio up', blurb: 'Bass, then the chord rolls upward',
    kind: 'pick', bars: { 8: s('B 3 2 1 A 3 2 1'), 6: s('B 3 2 1 2 3'), 12: s('B 3 2 1 2 3 A 3 2 1 2 3') },
    suits: ['pop', 'acoustic', 'singer-songwriter', 'ambient', 'lo-fi'],
  },
  {
    id: 'arpeggio-updown', name: 'Arpeggio up & down', blurb: 'Rises to the top string and falls back',
    kind: 'pick', bars: { 8: s('B A 3 2 1 2 3 A'), 6: s('B 3 2 1 2 3'), 12: s('B A 3 2 1 2 B A 3 2 1 2') },
    suits: ['ballad', 'folk', 'children', 'ambient'],
  },
  {
    id: 'travis', name: 'Travis picking', blurb: 'Alternating thumb bass with melody on top',
    kind: 'pick', bars: { 8: s('B+1 2 A 1 B 2 A+1 3'), 6: s('B+1 2 A 1 B 2') },
    suits: ['folk', 'country', 'americana', 'bluegrass', 'singer-songwriter'],
  },
  {
    id: 'pinch', name: 'Fingerstyle pinch', blurb: 'Thumb and finger together on the beat',
    kind: 'pick', bars: { 8: s('B+1 3 2 3 A+1 3 2 3'), 6: s('B+1 3 2 A+1 3 2'), 12: s('B+1 3 2 3 2 3 A+1 3 2 3 2 3') },
    suits: ['folk', 'acoustic', 'gospel', 'singer-songwriter'],
  },
  {
    id: 'boom-chick', name: 'Bass & strum', blurb: 'Bass note, then a chop on the treble strings',
    kind: 'pick', bars: { 8: s('B . d . A . d U'), 6: s('B . d . d .'), 12: s('B . d . d . A . d . d .') },
    suits: ['country', 'bluegrass', 'americana', 'sea shanty', 'children'],
  },
  {
    id: 'ballad', name: 'Ballad roll', blurb: 'Gentle roll over the top strings',
    kind: 'pick', bars: { 8: s('B 2 1 2 A 2 1 2'), 6: s('B 2 1 2 1 2'), 12: s('B 2 1 2 1 2 A 2 1 2 1 2') },
    suits: ['ballad', 'soul', 'r&b', 'worship', 'jazz'],
  },
  {
    id: 'waltz', name: 'Waltz', blurb: 'Bass on one, chord on two and three',
    kind: 'pick', bars: { 6: s('B . 3+2+1 . 3+2+1 .'), 8: s('B . 3+2+1 . A . 3+2+1 .') },
    suits: ['waltz', 'folk', 'children', 'country'],
  },
  {
    id: 'reggae', name: 'Offbeat skank', blurb: 'Short treble chops on the "and" of every beat',
    kind: 'pick', bars: { 8: s('. d . d . d . d'), 6: s('. d . d . d') },
    suits: ['reggae', 'ska', 'funk'],
  },
];

export const PATTERN_IDS = PATTERNS.map((p) => p.id);

export function getPattern(id: string | undefined): PickingPattern {
  return PATTERNS.find((p) => p.id === id) ?? PATTERNS[0];
}

/** Steps for one bar of the given length in eighths (looping the nearest defined bar). */
export function patternBar(pattern: PickingPattern, eighths: number): PatternToken[][] {
  const exact = pattern.bars[eighths];
  if (exact) return exact;
  const sizes = Object.keys(pattern.bars).map(Number).sort((a, b) => Math.abs(a - eighths) - Math.abs(b - eighths));
  const src: PatternToken[][] = sizes.length ? pattern.bars[sizes[0]]! : [['D']];
  return Array.from({ length: eighths }, (_, i) => src[i % src.length]);
}

/** A sensible pattern for a song's genre and feel. */
export function defaultPattern(genres: string[], feel?: string): string {
  if (feel === 'waltz') return 'waltz';
  const g = genres.map((x) => x.toLowerCase());
  for (const p of PATTERNS) if (p.kind === 'pick' && p.suits.some((s2) => g.includes(s2))) return p.id;
  return 'strum';
}

/**
 * Pick sounding strings for each role from a chord voicing (MIDI notes, low to high,
 * one per string).
 */
export function roleNotes(voicing: number[], bassPc: number): Record<'B' | 'A' | '1' | '2' | '3' | '4', number | undefined> {
  const notes = [...voicing].sort((a, b) => a - b);
  // Bass: the lowest of the bottom three strings carrying the bass pitch class.
  let bi = notes.slice(0, 3).findIndex((m) => ((m % 12) + 12) % 12 === bassPc);
  if (bi < 0) bi = 0;
  const ai = Math.min(notes.length - 1, bi + 1);
  const upper = notes.slice(ai + 1);
  const top = (k: number) => upper[upper.length - k] ?? notes[notes.length - k];
  return { B: notes[bi], A: notes[ai], '1': top(1), '2': top(2), '3': top(3), '4': top(4) };
}
