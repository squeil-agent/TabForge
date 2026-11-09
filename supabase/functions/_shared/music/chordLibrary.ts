// Guitar chord shapes. Curated open voicings first, then movable E-shape and A-shape
// templates, so every root (and every enharmonic spelling) of every supported quality
// resolves to one correct diagram.
import { QUALITIES, STANDARD_TUNING, mod12, noteName, parseChord, type ParsedChord } from './theory.ts';

export interface Barre {
  fret: number; // absolute fret
  fromString: number; // 0 = low E
  toString: number; // 5 = high E
}

export interface ChordShape {
  /** Display name, as requested. */
  name: string;
  /** Absolute fret per string, low E first; null = muted, 0 = open. */
  frets: (number | null)[];
  /** Finger per string (0 = none). */
  fingers: number[];
  /** First fret shown in the diagram window (1 = nut). */
  baseFret: number;
  barres: Barre[];
  /** Six-character string, low E first: x = muted, 0 = open, digits relative to baseFret. */
  positions: string;
  /** Slash bass the diagram could not place on a low string (show as a label). */
  bassLabel?: string;
  /** Set when the exact quality has no shape and a simpler one is shown instead. */
  simplifiedFrom?: string;
  /** True when the shape uses only open-position, non-barre fingering. */
  open: boolean;
}

type Frets = (number | null)[];

// Curated open-position voicings: canonical name (sharps) -> [frets, fingers]
const OPEN: Record<string, [Frets, number[]]> = {
  C: [[null, 3, 2, 0, 1, 0], [0, 3, 2, 0, 1, 0]],
  Cmaj7: [[null, 3, 2, 0, 0, 0], [0, 3, 2, 0, 0, 0]],
  C7: [[null, 3, 2, 3, 1, 0], [0, 3, 2, 4, 1, 0]],
  Cadd9: [[null, 3, 2, 0, 3, 0], [0, 2, 1, 0, 3, 0]],
  Csus2: [[null, 3, 0, 0, 1, 3], [0, 2, 0, 0, 1, 3]],
  Csus4: [[null, 3, 3, 0, 1, 1], [0, 3, 4, 0, 1, 1]],
  C6: [[null, 3, 2, 2, 1, 0], [0, 4, 2, 3, 1, 0]],
  'C/G': [[3, 3, 2, 0, 1, 0], [3, 4, 2, 0, 1, 0]],
  'C/E': [[0, 3, 2, 0, 1, 0], [0, 3, 2, 0, 1, 0]],
  'C/B': [[null, 2, 2, 0, 1, 0], [0, 2, 3, 0, 1, 0]],
  D: [[null, null, 0, 2, 3, 2], [0, 0, 0, 1, 3, 2]],
  Dm: [[null, null, 0, 2, 3, 1], [0, 0, 0, 2, 3, 1]],
  D7: [[null, null, 0, 2, 1, 2], [0, 0, 0, 2, 1, 3]],
  Dmaj7: [[null, null, 0, 2, 2, 2], [0, 0, 0, 1, 1, 1]],
  Dm7: [[null, null, 0, 2, 1, 1], [0, 0, 0, 2, 1, 1]],
  Dsus2: [[null, null, 0, 2, 3, 0], [0, 0, 0, 1, 3, 0]],
  Dsus4: [[null, null, 0, 2, 3, 3], [0, 0, 0, 1, 3, 4]],
  D6: [[null, null, 0, 2, 0, 2], [0, 0, 0, 2, 0, 3]],
  Dadd9: [[null, 5, 4, 2, 3, 0], [0, 4, 3, 1, 2, 0]],
  'D/F#': [[2, null, 0, 2, 3, 2], [1, 0, 0, 2, 4, 3]],
  'D/A': [[null, 0, 0, 2, 3, 2], [0, 0, 0, 1, 3, 2]],
  'D/C': [[null, 3, 0, 2, 3, 2], [0, 3, 0, 1, 4, 2]],
  E: [[0, 2, 2, 1, 0, 0], [0, 2, 3, 1, 0, 0]],
  Em: [[0, 2, 2, 0, 0, 0], [0, 2, 3, 0, 0, 0]],
  E7: [[0, 2, 0, 1, 0, 0], [0, 2, 0, 1, 0, 0]],
  Em7: [[0, 2, 2, 0, 3, 0], [0, 1, 2, 0, 3, 0]],
  Emaj7: [[0, 2, 1, 1, 0, 0], [0, 3, 1, 2, 0, 0]],
  Esus4: [[0, 2, 2, 2, 0, 0], [0, 2, 3, 4, 0, 0]],
  Esus2: [[0, 2, 4, 4, 0, 0], [0, 1, 3, 4, 0, 0]],
  Em9: [[0, 2, 0, 0, 0, 2], [0, 2, 0, 0, 0, 3]],
  Eadd9: [[0, 2, 2, 1, 0, 2], [0, 2, 3, 1, 0, 4]],
  'Em/D': [[null, null, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0]],
  'Em/B': [[null, 2, 2, 0, 0, 0], [0, 2, 3, 0, 0, 0]],
  Fmaj7: [[null, null, 3, 2, 1, 0], [0, 0, 3, 2, 1, 0]],
  'F/C': [[null, 3, 3, 2, 1, 1], [0, 3, 4, 2, 1, 1]],
  Fadd9: [[null, null, 3, 2, 1, 3], [0, 0, 3, 2, 1, 4]],
  G: [[3, 2, 0, 0, 0, 3], [2, 1, 0, 0, 0, 3]],
  G7: [[3, 2, 0, 0, 0, 1], [3, 2, 0, 0, 0, 1]],
  Gmaj7: [[3, 2, 0, 0, 0, 2], [3, 2, 0, 0, 0, 1]],
  G6: [[3, 2, 0, 0, 0, 0], [2, 1, 0, 0, 0, 0]],
  Gsus4: [[3, 3, 0, 0, 1, 3], [2, 3, 0, 0, 1, 4]],
  Gsus2: [[3, 0, 0, 2, 3, 3], [2, 0, 0, 1, 3, 4]],
  Gadd9: [[3, 2, 0, 2, 0, 3], [2, 1, 0, 3, 0, 4]],
  'G/B': [[null, 2, 0, 0, 0, 3], [0, 1, 0, 0, 0, 3]],
  'G/D': [[null, null, 0, 0, 0, 3], [0, 0, 0, 0, 0, 3]],
  'G/F#': [[2, 2, 0, 0, 0, 3], [1, 2, 0, 0, 0, 3]],
  A: [[null, 0, 2, 2, 2, 0], [0, 0, 1, 2, 3, 0]],
  Am: [[null, 0, 2, 2, 1, 0], [0, 0, 2, 3, 1, 0]],
  A7: [[null, 0, 2, 0, 2, 0], [0, 0, 2, 0, 3, 0]],
  Am7: [[null, 0, 2, 0, 1, 0], [0, 0, 2, 0, 1, 0]],
  Amaj7: [[null, 0, 2, 1, 2, 0], [0, 0, 2, 1, 3, 0]],
  Asus2: [[null, 0, 2, 2, 0, 0], [0, 0, 1, 2, 0, 0]],
  Asus4: [[null, 0, 2, 2, 3, 0], [0, 0, 1, 2, 4, 0]],
  A7sus4: [[null, 0, 2, 0, 3, 0], [0, 0, 2, 0, 3, 0]],
  A6: [[null, 0, 2, 2, 2, 2], [0, 0, 1, 1, 1, 1]],
  Am6: [[null, 0, 2, 2, 1, 2], [0, 0, 2, 3, 1, 4]],
  Aadd9: [[null, 0, 2, 4, 2, 0], [0, 0, 1, 4, 2, 0]],
  Amadd9: [[null, 0, 2, 4, 1, 0], [0, 0, 2, 4, 1, 0]],
  'Am/G': [[3, null, 2, 2, 1, 0], [3, 0, 2, 2, 1, 0]],
  'Am/E': [[0, 0, 2, 2, 1, 0], [0, 0, 2, 3, 1, 0]],
  'Am/C': [[null, 3, 2, 2, 1, 0], [0, 4, 2, 3, 1, 0]],
  'A/C#': [[null, 4, 2, 2, 2, 0], [0, 4, 1, 1, 1, 0]],
  'A/E': [[0, 0, 2, 2, 2, 0], [0, 0, 1, 2, 3, 0]],
  B7: [[null, 2, 1, 2, 0, 2], [0, 2, 1, 3, 0, 4]],
  Bm7: [[null, 2, 0, 2, 0, 2], [0, 2, 0, 3, 0, 4]],
  E5: [[0, 2, 2, null, null, null], [0, 1, 2, 0, 0, 0]],
  A5: [[null, 0, 2, 2, null, null], [0, 0, 1, 2, 0, 0]],
  D5: [[null, null, 0, 2, 3, null], [0, 0, 0, 1, 2, 0]],
};

// Movable templates: fret offsets from the root fret (root on string 6 or 5).
const E_SHAPE: Record<string, Frets> = {
  '': [0, 2, 2, 1, 0, 0],
  m: [0, 2, 2, 0, 0, 0],
  '7': [0, 2, 0, 1, 0, 0],
  maj7: [0, null, 1, 1, 0, null],
  m7: [0, 2, 0, 0, 0, 0],
  sus4: [0, 2, 2, 2, 0, 0],
  '7sus4': [0, 2, 0, 2, 0, 0],
  maj7sus4: [0, 2, 1, 2, 0, 0],
  madd9: [0, 2, 4, 0, 0, 0],
  '5': [0, 2, 2, null, null, null],
  dim: [0, 1, 2, 0, null, null],
  aug: [0, 3, 2, 1, 1, 0],
  '9': [0, 2, 0, 1, 0, 2],
  add9: [0, 2, 4, 1, 0, 0],
  mmaj7: [0, 2, 1, 0, 0, 0],
  m6: [0, 2, 2, 0, 2, 0],
  '13': [0, null, 0, 1, 2, null],
};

const A_SHAPE: Record<string, Frets> = {
  '': [null, 0, 2, 2, 2, 0],
  m: [null, 0, 2, 2, 1, 0],
  '7': [null, 0, 2, 0, 2, 0],
  maj7: [null, 0, 2, 1, 2, 0],
  m7: [null, 0, 2, 0, 1, 0],
  '6': [null, 0, 2, 2, 2, 2],
  m6: [null, 0, 2, 2, 1, 2],
  sus2: [null, 0, 2, 2, 0, 0],
  sus4: [null, 0, 2, 2, 3, 0],
  '7sus4': [null, 0, 2, 0, 3, 0],
  maj7sus4: [null, 0, 2, 1, 3, 0],
  add9: [null, 0, 2, 4, 2, 0],
  madd9: [null, 0, 2, 4, 1, 0],
  '9': [null, 0, 2, 4, 2, 3],
  dim: [null, 0, 1, 2, 1, null],
  dim7: [null, 0, 1, 2, 1, 2],
  m7b5: [null, 0, 1, 0, 1, null],
  aug: [null, 0, 3, 2, 2, 1],
  '5': [null, 0, 2, 2, null, null],
  mmaj7: [null, 0, 2, 1, 1, 0],
  m11: [null, 0, 0, 0, 1, 0],
  '11': [null, 0, 0, 0, 2, 0],
  '13': [null, 0, null, 0, 2, 2],
};

/** Qualities with no shape fall back to the nearest playable one. */
const SIMPLER: Record<string, string> = {
  maj9: 'maj7', m9: 'm7', '7b9': '7', '7#9': '7', '11': '7sus4', m11: 'm7', '13': '7',
  madd9: 'm', maj7sus4: 'sus4', add9: '', mmaj7: 'm', '6': '', m6: 'm', '9': '7', sus2: '', dim7: 'dim', m7b5: 'm7',
};

function assignFingers(frets: Frets, barreFret: number | null): number[] {
  const fingers = frets.map(() => 0);
  let next = barreFret !== null ? 2 : 1;
  const fretted = frets
    .map((f, s) => ({ f, s }))
    .filter((x): x is { f: number; s: number } => x.f !== null && x.f > 0 && x.f !== barreFret)
    .sort((a, b) => a.f - b.f || a.s - b.s);
  frets.forEach((f, s) => {
    if (barreFret !== null && f === barreFret) fingers[s] = 1;
  });
  for (const { s } of fretted) fingers[s] = Math.min(4, next++);
  return fingers;
}

function finishShape(name: string, frets: Frets, fingers: number[] | null, extra: Partial<ChordShape> = {}): ChordShape {
  const fretted = frets.filter((f): f is number => f !== null && f > 0);
  const minF = fretted.length ? Math.min(...fretted) : 0;
  const maxF = fretted.length ? Math.max(...fretted) : 0;
  const baseFret = maxF <= 4 ? 1 : minF;

  // A barre exists when the lowest fretted fret is held on 2+ strings and the
  // shape is not an open-position chord using open strings between them.
  const barres: Barre[] = [];
  let barreFret: number | null = null;
  if (minF > 0) {
    const atMin = frets.map((f, s) => (f === minF ? s : -1)).filter((s) => s >= 0);
    if (atMin.length >= 2) {
      const from = atMin[0];
      const to = atMin[atMin.length - 1];
      const between = frets.slice(from, to + 1);
      const blocked = between.some((f) => f === 0 || f === null || (f !== null && f < minF));
      if (!blocked && (fingers === null || fingers[from] === fingers[to])) {
        barres.push({ fret: minF, fromString: from, toString: to });
        barreFret = minF;
      }
    }
  }
  const finalFingers = fingers ?? assignFingers(frets, barreFret);
  const positions = frets
    .map((f) => (f === null ? 'x' : f === 0 ? '0' : String(f - baseFret + 1)))
    .join('');
  const span = maxF - (minF || maxF);
  return {
    name,
    frets,
    fingers: finalFingers,
    baseFret,
    barres,
    positions,
    open: barres.length === 0 && maxF <= 3 && span <= 3,
    ...extra,
  };
}

function templateShape(rootPc: number, quality: string, stringIdx: 0 | 1): Frets | null {
  const template = (stringIdx === 0 ? E_SHAPE : A_SHAPE)[quality];
  if (!template) return null;
  const openPc = STANDARD_TUNING[stringIdx] % 12;
  let r = mod12(rootPc - openPc);
  // Prefer a low position, but avoid shapes that need a negative fret.
  const minOffset = Math.min(...template.filter((x): x is number => x !== null));
  if (r + minOffset < 0) r += 12;
  if (r > 11) return null;
  return template.map((o) => (o === null ? null : o + r));
}

function shapeCost(frets: Frets): number {
  const fretted = frets.filter((f): f is number => f !== null && f > 0);
  if (!fretted.length) return 0;
  const minF = Math.min(...fretted);
  const maxF = Math.max(...fretted);
  return minF * 1.2 + (maxF - minF) * 2 + (minF > 0 && fretted.length >= 4 ? 2 : 0);
}

/** Try to put a slash bass note on one of the three low strings. */
function placeBass(frets: Frets, bassPc: number): Frets | null {
  const fretted = frets.filter((f): f is number => f !== null && f > 0);
  const lo = fretted.length ? Math.min(...fretted) : 0;
  const hi = fretted.length ? Math.max(...fretted) : 3;
  // The lowest sounding string must hold the bass; strings below it are muted.
  const lowest = frets.findIndex((f) => f !== null);
  for (let s = 0; s <= Math.min(2, Math.max(lowest, 0)); s++) {
    const open = STANDARD_TUNING[s] % 12;
    for (const f of [mod12(bassPc - open), mod12(bassPc - open) + 12]) {
      const reachable = f === 0 || (f >= Math.max(1, lo - 1) && f <= Math.max(hi + 1, 4) && f - lo <= 4);
      if (!reachable) continue;
      const out = frets.slice();
      out[s] = f;
      for (let k = 0; k < s; k++) out[k] = null;
      return out;
    }
  }
  return null;
}

const cache = new Map<string, ChordShape | null>();

/**
 * Shape for a chord name. Tries an exact curated voicing, then movable templates,
 * then a simpler quality. Returns null only when the text is not a chord.
 */
export function getChordShape(name: string): ChordShape | null {
  const key = name.trim();
  if (cache.has(key)) return cache.get(key)!;
  const result = buildShape(key);
  cache.set(key, result);
  return result;
}

function buildShape(name: string): ChordShape | null {
  const p = parseChord(name);
  if (!p) return null;
  const sharpRoot = noteName(p.rootPc, 'sharps');
  const suffix = QUALITIES[p.quality].suffix;
  const bassName = p.bassPc !== undefined && p.bassPc !== p.rootPc ? noteName(p.bassPc, 'sharps') : undefined;

  // 1. Curated exact (slash) voicing.
  if (bassName) {
    const curatedSlash = OPEN[`${sharpRoot}${suffix}/${bassName}`];
    if (curatedSlash) return finishShape(name, curatedSlash[0], curatedSlash[1]);
  }

  const base = baseShape(p, sharpRoot);
  if (!base) return null;
  if (!bassName) return finishShape(name, base.frets, base.fingers, base.simplifiedFrom ? { simplifiedFrom: base.simplifiedFrom } : {});

  const withBass = placeBass(base.frets, p.bassPc!);
  if (withBass) return finishShape(name, withBass, null, base.simplifiedFrom ? { simplifiedFrom: base.simplifiedFrom } : {});
  return finishShape(name, base.frets, base.fingers, { bassLabel: noteName(p.bassPc!, 'sharps'), simplifiedFrom: base.simplifiedFrom });
}

function baseShape(p: ParsedChord, sharpRoot: string): { frets: Frets; fingers: number[] | null; simplifiedFrom?: string } | null {
  let quality = p.quality;
  let simplifiedFrom: string | undefined;
  for (let guard = 0; guard < 4; guard++) {
    const curated = OPEN[sharpRoot + QUALITIES[quality].suffix];
    if (curated) return { frets: curated[0], fingers: curated[1], simplifiedFrom };
    const options = [templateShape(p.rootPc, quality, 0), templateShape(p.rootPc, quality, 1)]
      .filter((f): f is Frets => f !== null)
      .sort((a, b) => shapeCost(a) - shapeCost(b));
    if (options.length) return { frets: options[0], fingers: null, simplifiedFrom };
    const simpler = SIMPLER[quality];
    if (simpler === undefined) return null;
    simplifiedFrom = simplifiedFrom ?? QUALITIES[p.quality].suffix;
    quality = simpler;
  }
  return null;
}

const allCache = new Map<string, ChordShape[]>();

/**
 * Every playable shape for a chord: the default first, then other positions on the
 * neck (open, E-shape and A-shape barres, an octave up). Empty for non-chords.
 */
export function getChordShapes(name: string): ChordShape[] {
  const key = name.trim();
  const hit = allCache.get(key);
  if (hit) return hit;
  const first = getChordShape(key);
  if (!first) {
    allCache.set(key, []);
    return [];
  }
  const p = parseChord(key)!;
  const sharpRoot = noteName(p.rootPc, 'sharps');
  const extra = first.simplifiedFrom !== undefined ? {} : undefined;
  const quality = first.simplifiedFrom !== undefined ? simplestAvailable(p.quality) : p.quality;
  const frets: Frets[] = [];
  const curated = OPEN[sharpRoot + QUALITIES[quality].suffix];
  if (curated) frets.push(curated[0]);
  for (const stringIdx of [0, 1] as const) {
    const t = templateShape(p.rootPc, quality, stringIdx);
    if (!t) continue;
    frets.push(t);
    // The same shape an octave up, if it still fits on the neck.
    const up = t.map((f) => (f === null ? null : f + 12));
    if (Math.max(...up.filter((f): f is number => f !== null)) <= 17) frets.push(up);
  }
  const seen = new Set([first.frets.join(',')]);
  const out: ChordShape[] = [first];
  for (const f of frets) {
    let shapeFrets = f;
    let bassLabel: string | undefined;
    if (p.bassPc !== undefined && p.bassPc !== p.rootPc) {
      const placed = placeBass(f, p.bassPc);
      if (placed) shapeFrets = placed;
      else bassLabel = noteName(p.bassPc, 'sharps');
    }
    const k = shapeFrets.join(',');
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(finishShape(key, shapeFrets, null, { ...(extra ? { simplifiedFrom: first.simplifiedFrom } : {}), ...(bassLabel ? { bassLabel } : {}) }));
  }
  out.sort((a, b) => (a === first ? -1 : b === first ? 1 : a.baseFret - b.baseFret));
  allCache.set(key, out);
  return out;
}

function simplestAvailable(quality: string): string {
  let q = quality;
  for (let i = 0; i < 4; i++) {
    if (E_SHAPE[q] || A_SHAPE[q]) return q;
    const next = SIMPLER[q];
    if (next === undefined) return q;
    q = next;
  }
  return q;
}

/** MIDI notes the shape sounds, low to high, with an optional capo and tuning. */
export function shapeMidi(shape: ChordShape, tuning: number[] = STANDARD_TUNING, capo = 0): (number | null)[] {
  return shape.frets.map((f, s) => (f === null ? null : tuning[s] + f + capo));
}

export type ShapeDifficulty = 'easy' | 'medium' | 'hard';

export function shapeDifficulty(shape: ChordShape): ShapeDifficulty {
  const fretted = shape.frets.filter((f): f is number => f !== null && f > 0);
  const span = fretted.length ? Math.max(...fretted) - Math.min(...fretted) : 0;
  const barre = shape.barres.length > 0;
  if (barre && span > 3) return 'hard';
  if (barre || span > 3) return 'medium';
  return span <= 2 ? 'easy' : 'medium';
}

const COMMON = new Set(['C', 'D', 'E', 'G', 'A', 'Am', 'Dm', 'Em']);

export function chordCommonness(name: string): 'common' | 'uncommon' | 'rare' {
  const p = parseChord(name);
  if (!p) return 'rare';
  const canon = noteName(p.rootPc, 'sharps') + QUALITIES[p.quality].suffix;
  if (COMMON.has(canon) && p.bassPc === undefined) return 'common';
  const shape = getChordShape(name);
  return shape && shape.baseFret <= 3 ? 'uncommon' : 'rare';
}

/** True when a chord has an easy, open-position shape (used for beginner capo search). */
export function isEasyChord(name: string): boolean {
  const s = getChordShape(name);
  return !!s && !s.simplifiedFrom && s.open && shapeDifficulty(s) !== 'hard';
}
