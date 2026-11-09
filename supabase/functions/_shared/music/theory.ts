// Core music theory shared by the browser app and the generate-song edge function.
// Dependency-free on purpose: Deno and Vite both import this file directly.

export const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;
export const FLAT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'] as const;

export type Spelling = 'sharps' | 'flats';

const LETTER_PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

export function mod12(n: number): number {
  return ((n % 12) + 12) % 12;
}

/** Pitch class (0–11) of a note name such as "C", "F#", "Bb". Returns null when it is not a note. */
export function pitchClass(note: string): number | null {
  const m = /^([A-Ga-g])(#|b|♯|♭)?$/.exec(note.trim());
  if (!m) return null;
  let pc = LETTER_PC[m[1].toUpperCase()];
  if (m[2] === '#' || m[2] === '♯') pc += 1;
  if (m[2] === 'b' || m[2] === '♭') pc -= 1;
  return mod12(pc);
}

export function noteName(pc: number, spelling: Spelling = 'sharps'): string {
  return (spelling === 'flats' ? FLAT_NAMES : SHARP_NAMES)[mod12(pc)];
}

// ---------------------------------------------------------------------------
// Chord qualities
// ---------------------------------------------------------------------------

export interface ChordQuality {
  /** Canonical suffix written after the root, e.g. "m7". */
  suffix: string;
  /** Intervals in semitones above the root (root included as 0). */
  intervals: number[];
  /** MusicXML <kind> value. */
  xmlKind: string;
  /** Extra MusicXML <degree> additions, if the kind alone is not enough. */
  xmlDegrees?: { value: number; alter: number; type: 'add' | 'alter' | 'subtract' }[];
  /** Rough difficulty contribution for beginner simplification. */
  complexity: number;
}

// Canonical suffix -> quality. Aliases map onto these keys below.
export const QUALITIES: Record<string, ChordQuality> = {
  '': { suffix: '', intervals: [0, 4, 7], xmlKind: 'major', complexity: 0 },
  m: { suffix: 'm', intervals: [0, 3, 7], xmlKind: 'minor', complexity: 0 },
  '5': { suffix: '5', intervals: [0, 7], xmlKind: 'power', complexity: 0 },
  '7': { suffix: '7', intervals: [0, 4, 7, 10], xmlKind: 'dominant', complexity: 1 },
  maj7: { suffix: 'maj7', intervals: [0, 4, 7, 11], xmlKind: 'major-seventh', complexity: 1 },
  m7: { suffix: 'm7', intervals: [0, 3, 7, 10], xmlKind: 'minor-seventh', complexity: 1 },
  mmaj7: { suffix: 'mmaj7', intervals: [0, 3, 7, 11], xmlKind: 'major-minor', complexity: 3 },
  '6': { suffix: '6', intervals: [0, 4, 7, 9], xmlKind: 'major-sixth', complexity: 1 },
  m6: { suffix: 'm6', intervals: [0, 3, 7, 9], xmlKind: 'minor-sixth', complexity: 2 },
  sus2: { suffix: 'sus2', intervals: [0, 2, 7], xmlKind: 'suspended-second', complexity: 1 },
  sus4: { suffix: 'sus4', intervals: [0, 5, 7], xmlKind: 'suspended-fourth', complexity: 1 },
  '7sus4': {
    suffix: '7sus4', intervals: [0, 5, 7, 10], xmlKind: 'suspended-fourth',
    xmlDegrees: [{ value: 7, alter: 0, type: 'add' }], complexity: 2,
  },
  maj7sus4: {
    suffix: 'maj7sus4', intervals: [0, 5, 7, 11], xmlKind: 'suspended-fourth',
    xmlDegrees: [{ value: 7, alter: 1, type: 'add' }], complexity: 2,
  },
  add9: {
    suffix: 'add9', intervals: [0, 4, 7, 14], xmlKind: 'major',
    xmlDegrees: [{ value: 9, alter: 0, type: 'add' }], complexity: 1,
  },
  madd9: {
    suffix: 'madd9', intervals: [0, 3, 7, 14], xmlKind: 'minor',
    xmlDegrees: [{ value: 9, alter: 0, type: 'add' }], complexity: 2,
  },
  '9': { suffix: '9', intervals: [0, 4, 7, 10, 14], xmlKind: 'dominant-ninth', complexity: 2 },
  maj9: { suffix: 'maj9', intervals: [0, 4, 7, 11, 14], xmlKind: 'major-ninth', complexity: 3 },
  m9: { suffix: 'm9', intervals: [0, 3, 7, 10, 14], xmlKind: 'minor-ninth', complexity: 3 },
  '11': { suffix: '11', intervals: [0, 4, 7, 10, 14, 17], xmlKind: 'dominant-11th', complexity: 3 },
  m11: { suffix: 'm11', intervals: [0, 3, 7, 10, 14, 17], xmlKind: 'minor-11th', complexity: 3 },
  '13': { suffix: '13', intervals: [0, 4, 7, 10, 14, 21], xmlKind: 'dominant-13th', complexity: 3 },
  dim: { suffix: 'dim', intervals: [0, 3, 6], xmlKind: 'diminished', complexity: 2 },
  dim7: { suffix: 'dim7', intervals: [0, 3, 6, 9], xmlKind: 'diminished-seventh', complexity: 3 },
  m7b5: { suffix: 'm7b5', intervals: [0, 3, 6, 10], xmlKind: 'half-diminished', complexity: 3 },
  aug: { suffix: 'aug', intervals: [0, 4, 8], xmlKind: 'augmented', complexity: 2 },
  '7b9': {
    suffix: '7b9', intervals: [0, 4, 7, 10, 13], xmlKind: 'dominant',
    xmlDegrees: [{ value: 9, alter: -1, type: 'add' }], complexity: 3,
  },
  '7#9': {
    suffix: '7#9', intervals: [0, 4, 7, 10, 15], xmlKind: 'dominant',
    xmlDegrees: [{ value: 9, alter: 1, type: 'add' }], complexity: 3,
  },
};

const QUALITY_ALIASES: Record<string, string> = {
  '': '', maj: '', M: '', major: '',
  m: 'm', min: 'm', mi: 'm', '-': 'm', minor: 'm',
  '5': '5',
  '7': '7', dom7: '7',
  maj7: 'maj7', M7: 'maj7', 'Δ': 'maj7', 'Δ7': 'maj7', ma7: 'maj7',
  m7: 'm7', min7: 'm7', '-7': 'm7', mi7: 'm7',
  mmaj7: 'mmaj7', 'm(maj7)': 'mmaj7', mM7: 'mmaj7', minmaj7: 'mmaj7',
  '6': '6', m6: 'm6', min6: 'm6',
  sus2: 'sus2', '2': 'sus2', sus4: 'sus4', sus: 'sus4', '4': 'sus4',
  '7sus4': '7sus4', '7sus': '7sus4',
  maj7sus4: 'maj7sus4', maj7sus: 'maj7sus4', M7sus4: 'maj7sus4', M7sus: 'maj7sus4',
  add9: 'add9', add2: 'add9', '(add9)': 'add9',
  madd9: 'madd9', 'm(add9)': 'madd9', minadd9: 'madd9', m2: 'madd9', madd2: 'madd9', 'm(add2)': 'madd9', m9no7: 'madd9',
  '9': '9', maj9: 'maj9', M9: 'maj9', m9: 'm9', min9: 'm9',
  '11': '11', m11: 'm11', min11: 'm11',
  '13': '13',
  dim: 'dim', '°': 'dim', o: 'dim',
  dim7: 'dim7', '°7': 'dim7', o7: 'dim7',
  m7b5: 'm7b5', 'ø': 'm7b5', 'ø7': 'm7b5', 'm7-5': 'm7b5',
  aug: 'aug', '+': 'aug',
  '7b9': '7b9', '7#9': '7#9',
};

export interface ParsedChord {
  /** Root as written (normalized letter case and accidental), e.g. "Bb". */
  root: string;
  rootPc: number;
  /** Canonical quality key into QUALITIES. */
  quality: string;
  /** Bass note for slash chords, as written. */
  bass?: string;
  bassPc?: number;
  /** Original text. */
  text: string;
}

const CHORD_RE = /^([A-G])(#|b)?([^/\s]*)(?:\/([A-G])(#|b)?)?$/;

/**
 * Strict chord parser. Returns null for anything that is not a recognised chord,
 * so a lyric word such as "Am" (the word) can still be told apart by context,
 * but "Gonna", "Chorus" or "And" never parse.
 */
// A lowercase root ("a7sus4") counts only with a suffix no English word has,
// so "a", "am", "be" or "add" are never read as chords.
const LOWER_RE = /^([a-g])(#|b)?((?:\d|sus|add|maj|dim|aug|m\d|m7|m6|m9|madd)[^/\s]*)(?:\/([A-Ga-g])(#|b)?)?$/;

export function parseChord(text: string): ParsedChord | null {
  const t = text.trim();
  const m = CHORD_RE.exec(t) ?? LOWER_RE.exec(t);
  if (!m) return null;
  const quality = QUALITY_ALIASES[m[3]];
  if (quality === undefined) return null;
  m[1] = m[1].toUpperCase();
  if (m[4]) m[4] = m[4].toUpperCase();
  const root = m[1] + (m[2] ?? '');
  const rootPc = pitchClass(root)!;
  const out: ParsedChord = { root, rootPc, quality, text: t };
  if (m[4]) {
    out.bass = m[4] + (m[5] ?? '');
    out.bassPc = pitchClass(out.bass)!;
  }
  return out;
}

export function isChord(text: string): boolean {
  return parseChord(text) !== null;
}

/** Canonical spelling of a chord with chosen accidental style, e.g. "A#m7/F". */
export function formatChord(c: Pick<ParsedChord, 'rootPc' | 'quality' | 'bassPc'>, spelling: Spelling = 'sharps'): string {
  const base = noteName(c.rootPc, spelling) + QUALITIES[c.quality].suffix;
  return c.bassPc !== undefined && c.bassPc !== c.rootPc ? `${base}/${noteName(c.bassPc, spelling)}` : base;
}

/** Normalized name used for comparisons and library lookup (sharps, canonical suffix). */
export function canonicalChord(text: string): string | null {
  const p = parseChord(text);
  return p ? formatChord(p, 'sharps') : null;
}

export function transposeChord(text: string, semitones: number, spelling: Spelling = 'sharps'): string {
  const p = parseChord(text);
  if (!p) return text;
  return formatChord(
    { rootPc: mod12(p.rootPc + semitones), quality: p.quality, bassPc: p.bassPc === undefined ? undefined : mod12(p.bassPc + semitones) },
    spelling,
  );
}

/** Pitch classes sounded by a chord (bass included). */
export function chordPitchClasses(text: string): number[] {
  const p = parseChord(text);
  if (!p) return [];
  const set = new Set(QUALITIES[p.quality].intervals.map((i) => mod12(p.rootPc + i)));
  if (p.bassPc !== undefined) set.add(p.bassPc);
  return [...set];
}

// ---------------------------------------------------------------------------
// Keys and scales
// ---------------------------------------------------------------------------

export type Mode = 'major' | 'minor' | 'dorian' | 'mixolydian';

export const MODE_STEPS: Record<Mode, number[]> = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
};

export interface Key {
  tonicPc: number;
  mode: Mode;
}

/** Parse "G", "Em", "F# minor", "D dorian", "Bb major". */
export function parseKey(text: string): Key | null {
  const m = /^\s*([A-G](?:#|b)?)\s*(m|min|minor|maj|major|dorian|mixolydian)?\s*$/i.exec(text);
  if (!m) return null;
  const pc = pitchClass(m[1][0].toUpperCase() + m[1].slice(1));
  if (pc === null) return null;
  const word = (m[2] ?? '').toLowerCase();
  const mode: Mode = word === 'm' || word === 'min' || word === 'minor' ? 'minor'
    : word === 'dorian' ? 'dorian' : word === 'mixolydian' ? 'mixolydian' : 'major';
  return { tonicPc: pc, mode };
}

// Keys conventionally written with flats.
const FLAT_MAJOR_PCS = new Set([5, 10, 3, 8, 1, 6]); // F Bb Eb Ab Db Gb

export function keySpelling(key: Key): Spelling {
  // Relative major decides spelling for minor and modal keys.
  const offset = key.mode === 'minor' ? 3 : key.mode === 'dorian' ? -2 : key.mode === 'mixolydian' ? -7 : 0;
  return FLAT_MAJOR_PCS.has(mod12(key.tonicPc + offset)) ? 'flats' : 'sharps';
}

export function formatKey(key: Key): string {
  const name = noteName(key.tonicPc, keySpelling(key));
  if (key.mode === 'major') return name;
  if (key.mode === 'minor') return `${name}m`;
  return `${name} ${key.mode}`;
}

/** Number of sharps (positive) or flats (negative) — MusicXML <fifths>. */
export function keyFifths(key: Key): number {
  const offset = key.mode === 'minor' ? 3 : key.mode === 'dorian' ? -2 : key.mode === 'mixolydian' ? -7 : 0;
  const majorPc = mod12(key.tonicPc + offset);
  const circle = [0, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10, 5]; // C G D A E B F#/Gb Db Ab Eb Bb F
  const idx = circle.indexOf(majorPc);
  const fifths = idx <= 6 ? idx : idx - 12;
  return keySpelling(key) === 'flats' && fifths > 0 ? fifths - 12 : fifths;
}

export function scalePitchClasses(key: Key): number[] {
  return MODE_STEPS[key.mode].map((s) => mod12(key.tonicPc + s));
}

/** The seven diatonic triads (and sevenths) of a key, with roman numerals. */
export function diatonicChords(key: Key, sevenths = false): { roman: string; chord: string; degree: number }[] {
  const steps = MODE_STEPS[key.mode];
  const spelling = keySpelling(key);
  const romans = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];
  const out: { roman: string; chord: string; degree: number }[] = [];
  for (let d = 0; d < 7; d++) {
    const root = steps[d];
    const third = mod12(steps[(d + 2) % 7] - root);
    const fifth = mod12(steps[(d + 4) % 7] - root);
    const seventh = mod12(steps[(d + 6) % 7] - root);
    let quality = third === 4 ? (fifth === 8 ? 'aug' : '') : fifth === 6 ? 'dim' : 'm';
    if (sevenths) {
      if (quality === '') quality = seventh === 11 ? 'maj7' : '7';
      else if (quality === 'm') quality = 'm7';
      else if (quality === 'dim') quality = 'm7b5';
    }
    const roman = third === 4 ? romans[d] : romans[d].toLowerCase();
    out.push({
      degree: d + 1,
      roman: roman + (quality === 'dim' ? '°' : quality === 'm7b5' ? 'ø' : ''),
      chord: noteName(key.tonicPc + root, spelling) + QUALITIES[quality].suffix,
    });
  }
  return out;
}

/**
 * How well a chord fits a key: 1 = diatonic triad/seventh root and tones,
 * 0.5 = common borrowed chord (bVII, bVI, iv in major; V/IV-style secondary dominants),
 * 0 = outside.
 */
export function chordFitsKey(chord: string, key: Key): number {
  const pcs = chordPitchClasses(chord);
  if (!pcs.length) return 0;
  const scale = new Set(scalePitchClasses(key));
  const outside = pcs.filter((pc) => !scale.has(pc)).length;
  if (outside === 0) return 1;
  const p = parseChord(chord)!;
  const rel = mod12(p.rootPc - key.tonicPc);
  // Common borrowed / chromatic colours that sound "in style".
  const borrowedMajor = new Set([10, 8, 3, 5, 2, 4, 9]); // bVII bVI bIII iv II(V/V) III(V/vi) VI(V/ii)
  const borrowedMinor = new Set([7, 5, 2, 0]); // V (harmonic), IV (dorian), II, I (picardy)
  const borrowed = key.mode === 'major' || key.mode === 'mixolydian' ? borrowedMajor : borrowedMinor;
  if (outside <= 1 && borrowed.has(rel)) return 0.5;
  return 0;
}

/** Roman numeral of a chord relative to a key, e.g. "IV", "vi", "bVII", "V/V". */
export function romanNumeral(chord: string, key: Key): string {
  const p = parseChord(chord);
  if (!p) return '?';
  const rel = mod12(p.rootPc - key.tonicPc);
  const names = ['I', 'bII', 'II', 'bIII', 'III', 'IV', '#IV', 'V', 'bVI', 'VI', 'bVII', 'VII'];
  const minorish = ['m', 'm7', 'm6', 'm9', 'm11', 'madd9', 'mmaj7', 'dim', 'dim7', 'm7b5'].includes(p.quality);
  let r = names[rel];
  if (minorish) r = r.replace(/[IV]+/, (s) => s.toLowerCase());
  const suffix = p.quality === 'dim' ? '°' : p.quality === 'm7b5' ? 'ø7' : QUALITIES[p.quality].suffix.replace(/^m(?!aj)/, '');
  return r + suffix;
}

// ---------------------------------------------------------------------------
// Pitches
// ---------------------------------------------------------------------------

export function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function midiName(midi: number, spelling: Spelling = 'sharps'): string {
  return noteName(midi, spelling) + (Math.floor(midi / 12) - 1);
}

/** Standard-tuning open string MIDI numbers, low E first. */
export const STANDARD_TUNING = [40, 45, 50, 55, 59, 64];

export const TUNINGS: Record<string, number[]> = {
  Standard: STANDARD_TUNING,
  'Drop D': [38, 45, 50, 55, 59, 64],
  'Drop C': [36, 43, 48, 53, 57, 62],
  'Open G': [38, 43, 50, 55, 59, 62],
  'Open D': [38, 45, 50, 54, 57, 62],
  DADGAD: [38, 45, 50, 55, 57, 62],
};
