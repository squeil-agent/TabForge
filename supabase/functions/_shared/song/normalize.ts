// Turn whatever the model returned into a valid SongDoc, then fit it to the player's
// level. Everything here is deterministic code, so a bad model output can never
// reach the user as a broken chart.
import { getChordShape, isEasyChord } from '../music/chordLibrary.ts';
import { canonicalChord, formatKey, keySpelling, parseChord, parseKey, QUALITIES, transposeChord } from '../music/theory.ts';
import { words } from '../music/lyrics.ts';
import { defaultPattern, PATTERN_IDS } from '../music/patterns.ts';
import { defaultMelodyFor } from './parse.ts';
import type { Difficulty } from './request.ts';
import { beatsPerBar, SECTION_TYPES, type SectionType, type SongDoc, type SongLine, type SongSection } from './types.ts';

type Raw = Record<string, unknown>;

const asString = (v: unknown, d = ''): string => (typeof v === 'string' ? v : d);
const asNumber = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const asArray = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** Repair common chord spellings the parser rejects ("Gmaj" -> "G", "Bbmin7" -> "Bbm7"). */
export function repairChord(text: string): string | null {
  const t = text.trim().replace(/\s+/g, '').replace(/♯/g, '#').replace(/♭/g, 'b');
  // Always return the canonical suffix ("Gmaj" -> "G", "Cmin7" -> "Cm7"), keeping the written root.
  const canon = (x: string): string | null => {
    const p = parseChord(x);
    if (!p) return null;
    return p.root + QUALITIES[p.quality].suffix + (p.bass && p.bassPc !== p.rootPc ? `/${p.bass}` : '');
  };
  if (canon(t)) return canon(t);
  const tries = [
    t.replace(/maj$/i, ''),
    t.replace(/min/i, 'm'),
    t.replace(/\(([^)]*)\)/g, '$1'),
    t.replace(/add11/i, 'sus4'),
    t.replace(/sus(?!2|4)/i, 'sus4'),
    t.replace(/^([A-G][#b]?)M(?!aj)/, '$1maj'),
    t.replace(/^([A-G][#b]?)(m?).*$/, '$1$2'), // last resort: keep root and minor-ness
  ];
  for (const x of tries) if (canon(x)) return canon(x);
  return null;
}

function sectionType(v: unknown, label: string): SectionType {
  const s = asString(v).toLowerCase().replace(/\s+/g, '-');
  if ((SECTION_TYPES as string[]).includes(s)) return s as SectionType;
  const l = label.toLowerCase();
  return (SECTION_TYPES.find((t) => l.includes(t.replace('-', ''))) ?? (l.includes('pre') ? 'pre-chorus' : 'verse')) as SectionType;
}

function normalizeLine(raw: Raw, bpb: number, instrumental: boolean): SongLine | null {
  const lyric = instrumental ? '' : asString(raw.lyric).replace(/\s+/g, ' ').trim();
  const nWords = words(lyric).length;
  const hits: SongLine['chords'] = [];
  for (const h of asArray(raw.chords)) {
    const hr = h as Raw;
    const chord = repairChord(asString(hr.chord));
    let beats = asNumber(hr.beats, bpb);
    beats = Math.max(0.5, Math.min(bpb * 4, Math.round(beats * 2) / 2));
    if (!chord) {
      if (hits.length) hits[hits.length - 1].beats += beats;
      continue;
    }
    const word = instrumental ? 0 : Math.max(0, Math.min(Math.max(0, nWords - 1), Math.round(asNumber(hr.word, 0))));
    hits.push({ chord, word, beats });
  }
  if (!hits.length) return lyric ? { lyric, chords: [{ chord: 'C', word: 0, beats: bpb * 2 }] } : null;
  // First chord starts the line; words never go backwards.
  hits[0].word = 0;
  for (let i = 1; i < hits.length; i++) if (hits[i].word < hits[i - 1].word) hits[i].word = hits[i - 1].word;
  // A line lasts a whole number of bars.
  const total = hits.reduce((n, c) => n + c.beats, 0);
  const bars = Math.max(1, Math.round(total / bpb));
  hits[hits.length - 1].beats += bars * bpb - total;
  if (hits[hits.length - 1].beats <= 0) {
    // Over-long last chord trimmed below zero: rescale evenly instead.
    const each = (bars * bpb) / hits.length;
    hits.forEach((h) => (h.beats = each));
  }
  return { lyric, chords: hits };
}

const STRUM_DEFAULTS: Record<number, string> = { 8: 'D-DU-UDU', 6: 'D-DUDU', 12: 'D-DU-UD-DU-U' };

export function normalizeSong(raw: unknown, fallback: { title?: string; key?: string; genres?: string[] } = {}): SongDoc {
  const r = (raw ?? {}) as Raw;
  const tsText = asString(r.timeSignature, '4/4');
  const tsM = /(\d+)\s*\/\s*(\d+)/.exec(tsText);
  let timeSignature: [number, number] = tsM ? [Number(tsM[1]), Number(tsM[2])] : [4, 4];
  if (![[4, 4], [3, 4], [6, 8], [2, 4], [12, 8]].some(([a, b]) => a === timeSignature[0] && b === timeSignature[1])) timeSignature = [4, 4];
  const bpb = beatsPerBar({ timeSignature });

  const key = parseKey(asString(r.key, fallback.key ?? 'C')) ?? { tonicPc: 0, mode: 'major' as const };
  const feel = asString(r.feel, 'straight') as SongDoc['feel'];
  const strumLen = bpb * 2;
  let strum = asString(r.strum).toUpperCase().replace(/[^DUX-]/g, '').replace(/X/g, '-');
  if (strum.length !== strumLen || !strum.includes('D')) strum = STRUM_DEFAULTS[strumLen] ?? 'D-DU-UDU';

  const counts = new Map<SectionType, number>();
  const sections: SongSection[] = [];
  for (const s of asArray(r.sections)) {
    const sr = s as Raw;
    const rawLabel = asString(sr.label) || asString(sr.type) || 'Verse';
    const type = sectionType(sr.type, rawLabel);
    const instrumental = ['intro', 'interlude', 'solo', 'breakdown'].includes(type) || /instrumental/i.test(rawLabel)
      ? asArray(sr.lines).every((l) => !asString((l as Raw).lyric).trim())
      : false;
    const lines = asArray(sr.lines)
      .map((l) => normalizeLine(l as Raw, bpb, instrumental || !asString((l as Raw).lyric).trim()))
      .filter((l): l is SongLine => l !== null);
    if (!lines.length) continue;
    const n = (counts.get(type) ?? 0) + 1;
    counts.set(type, n);
    const m = (sr.melody ?? {}) as Raw;
    const def = defaultMelodyFor(type);
    const register = ['low', 'mid', 'high'].includes(asString(m.register)) ? (m.register as SongSection['melody']['register']) : def.register;
    const contour = ['rising', 'falling', 'arch', 'valley', 'flat'].includes(asString(m.contour)) ? (m.contour as SongSection['melody']['contour']) : def.contour;
    const density = ['sparse', 'medium', 'busy'].includes(asString(m.density)) ? (m.density as SongSection['melody']['density']) : def.density;
    sections.push({
      id: `s${sections.length + 1}`,
      type,
      label: rawLabel.replace(/\s+\d+$/, '') + (['verse', 'chorus', 'pre-chorus', 'bridge'].includes(type) ? ` ${n}` : ''),
      melody: { register, contour, density },
      lines,
    });
  }
  // Number labels only where a type repeats ("Chorus" when there is one, "Verse 1/2/3").
  for (const type of counts.keys()) {
    if ((counts.get(type) ?? 0) === 1) {
      const s = sections.find((x) => x.type === type)!;
      s.label = s.label.replace(/\s+\d+$/, '');
    }
  }

  const notes = asArray(r.notes).map((n) => asString(n)).filter(Boolean).slice(0, 6);
  return {
    version: 1,
    title: asString(r.title, fallback.title ?? 'Untitled').slice(0, 80) || 'Untitled',
    key: formatKey(key),
    tempo: Math.round(Math.min(200, Math.max(50, asNumber(r.tempo, 96)))),
    timeSignature,
    feel: ['straight', 'swing', 'shuffle', 'half-time', 'waltz', 'ballad'].includes(feel) ? feel : 'straight',
    strum,
    picking: PATTERN_IDS.includes(asString(r.picking)) ? asString(r.picking) : defaultPattern(fallback.genres ?? [], feel),
    capo: 0,
    hook: asString(r.hook).slice(0, 120),
    theme: asString(r.theme).slice(0, 240) || undefined,
    notes: notes.length ? notes : undefined,
    sections,
  };
}

// ---------------------------------------------------------------------------
// Difficulty fitting
// ---------------------------------------------------------------------------

const BEGINNER_KEEP = new Set(['', 'm', '7', 'sus2', 'sus4', '5', 'maj7', 'm7', 'add9']);

function simplifyForBeginner(chord: string): string {
  const p = parseChord(chord);
  if (!p) return chord;
  let quality = p.quality;
  if (!BEGINNER_KEEP.has(quality)) {
    quality = ['m', 'm6', 'm9', 'm11', 'madd9', 'mmaj7', 'dim', 'dim7', 'm7b5'].includes(quality) ? 'm' : '';
  }
  const name = p.root + QUALITIES[quality].suffix;
  // Keep slash chords only when they have an easy shape.
  if (p.bass) {
    const slash = `${name}/${p.bass}`;
    return isEasyChord(slash) ? slash : name;
  }
  return name;
}

function allChords(doc: SongDoc): string[] {
  return doc.sections.flatMap((s) => s.lines.flatMap((l) => l.chords.map((c) => c.chord)));
}

function mapChords(doc: SongDoc, fn: (c: string) => string): void {
  for (const s of doc.sections) for (const l of s.lines) for (const c of l.chords) c.chord = fn(c.chord);
}

/** Capo fret (0–7) that makes the most chords easy open shapes. */
export function bestCapo(chords: string[], maxCapo = 7): { capo: number; hard: number } {
  const unique = [...new Set(chords.map((c) => canonicalChord(c) ?? c))];
  let best = { capo: 0, hard: Infinity };
  for (let capo = 0; capo <= maxCapo; capo++) {
    const hard = unique.filter((c) => !isEasyChord(transposeChord(c, -capo))).length;
    // Prefer lower capo positions on ties.
    if (hard < best.hard) best = { capo, hard };
  }
  return best;
}

export function fitDifficulty(doc: SongDoc, difficulty: Difficulty): SongDoc {
  const key = parseKey(doc.key);
  const spelling = key ? keySpelling(key) : 'sharps';
  if (difficulty === 'Beginner') {
    mapChords(doc, simplifyForBeginner);
    const { capo } = bestCapo(allChords(doc));
    doc.capo = capo;
  } else if (difficulty === 'Intermediate') {
    const chords = allChords(doc);
    const now = bestCapo(chords, 0).hard;
    const { capo, hard } = bestCapo(chords, 5);
    if (now > 2 && hard < now) doc.capo = capo;
  }
  // Spell chords in the key's accidentals for readability.
  mapChords(doc, (c) => transposeChord(c, 0, spelling));
  return doc;
}

/** Chords in the doc that have no diagram even after simplification. */
export function chordsWithoutShapes(doc: SongDoc): string[] {
  return [...new Set(allChords(doc))].filter((c) => !getChordShape(c));
}
