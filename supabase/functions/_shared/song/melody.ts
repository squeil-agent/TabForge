// Melody generator. The model writes words and harmony; this code writes the tune,
// so every note obeys the key, lands chord tones on strong beats, moves mostly by step,
// and repeats where a listener expects repetition (choruses, matching lines).
import { chordPitchClasses, MODE_STEPS, mod12, parseKey, type Key } from '../music/theory.ts';
import { splitSyllables, words } from '../music/lyrics.ts';
import { beatsPerBar, type Contour, type MelodyNote, type SongDoc, type SongLine, type SongSection } from './types.ts';

// Small deterministic PRNG so a song always sings the same tune for the same seed.
function rng(seed: number) {
  let s = seed >>> 0 || 0x9e3779b9;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 100000) / 100000;
  };
}

export function hashString(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Vocal range centre (MIDI) per register, kept in a comfortable A3–E5 range. */
const REGISTER_CENTRE = { low: 62, mid: 66, high: 70 } as const;
const RANGE_LO = 55; // G3
const RANGE_HI = 77; // F5

function contourAt(contour: Contour, t: number): number {
  // Returns an offset in scale steps over normalised line position t (0..1).
  switch (contour) {
    case 'rising': return -2 + 4 * t;
    case 'falling': return 2 - 4 * t;
    case 'arch': return 3 * Math.sin(Math.PI * t) - 1;
    case 'valley': return 1 - 3 * Math.sin(Math.PI * t);
    default: return 0;
  }
}

/** All scale MIDI notes in range, sorted. */
function scaleNotes(key: Key): number[] {
  const steps = MODE_STEPS[key.mode].map((s) => mod12(key.tonicPc + s));
  const out: number[] = [];
  for (let m = RANGE_LO - 2; m <= RANGE_HI + 2; m++) if (steps.includes(mod12(m))) out.push(m);
  return out;
}

function nearest(cands: number[], target: number): number {
  let best = cands[0];
  for (const c of cands) if (Math.abs(c - target) < Math.abs(best - target)) best = c;
  return best;
}

interface Slot {
  start: number; // beats from line start
  syl: string;
  word: number;
  strong: boolean;
  chord: string;
  stressed: boolean;
}

/**
 * Lay a line's syllables onto a rhythmic grid. Each chord change lands on the first
 * syllable of its word, so the tab, the player and the notation all agree.
 */
function rhythm(line: SongLine, bpb: number, density: 'sparse' | 'medium' | 'busy', rand: () => number): Slot[] {
  const ws = words(line.lyric);
  if (!ws.length) return [];
  const sylsByWord = ws.map((w) => splitSyllables(w));
  const slots: Slot[] = [];
  let beat = 0;
  const chords = line.chords.length ? line.chords : [{ chord: 'C', word: 0, beats: bpb * 2 }];
  for (let ci = 0; ci < chords.length; ci++) {
    const c = chords[ci];
    const fromWord = ci === 0 ? 0 : Math.min(c.word, ws.length);
    const toWord = ci + 1 < chords.length ? Math.max(fromWord, Math.min(chords[ci + 1].word, ws.length)) : ws.length;
    const syls: { syl: string; word: number; stressed: boolean }[] = [];
    for (let w = fromWord; w < toWord; w++) {
      sylsByWord[w].forEach((s, k) => syls.push({ syl: s, word: w, stressed: k === 0 && (sylsByWord[w].length > 1 || ws[w].length > 3) }));
    }
    const isLast = ci === chords.length - 1;
    // Leave room to breathe at the end of the line.
    const usable = Math.max(0.5, c.beats - (isLast ? (density === 'busy' ? 0.5 : 1) : 0));
    let grid = density === 'busy' ? 0.25 : 0.5;
    while (syls.length > usable / grid && grid > 0.25) grid /= 2;
    const nSlots = Math.max(1, Math.floor(usable / grid));
    // Choose onset slots: first syllable on the chord change, the rest spread with a
    // little syncopation, keeping the final syllable long.
    const picks: number[] = [];
    if (syls.length >= nSlots) {
      for (let i = 0; i < syls.length; i++) picks.push(Math.min(nSlots - 1, i));
    } else {
      const spread = nSlots / syls.length;
      for (let i = 0; i < syls.length; i++) {
        let p = Math.round(i * spread * (density === 'sparse' ? 1 : 0.8));
        if (i > 0 && rand() < 0.25) p += 1; // syncopate
        p = Math.max(i === 0 ? 0 : picks[i - 1] + 1, Math.min(nSlots - (syls.length - i), p));
        picks.push(p);
      }
    }
    syls.forEach((s, i) => {
      const start = beat + picks[i] * grid;
      slots.push({ start, syl: s.syl, word: s.word, strong: Math.abs(start % 1) < 1e-6, chord: c.chord, stressed: s.stressed });
    });
    beat += c.beats;
  }
  return slots;
}

export interface MelodyOptions {
  seed?: number;
}

/**
 * Generate melody notes for every sung line. Mutates and returns the doc.
 * Lines with identical lyric and chords in sections of the same type reuse the tune.
 */
export function generateMelody(doc: SongDoc, opts: MelodyOptions = {}): SongDoc {
  const key = parseKey(doc.key) ?? { tonicPc: 0, mode: 'major' as const };
  const bpb = beatsPerBar(doc);
  const seed = opts.seed ?? doc.melodySeed ?? hashString(doc.title + doc.key);
  doc.melodySeed = seed;
  const rand = rng(seed);
  const scale = scaleNotes(key);
  const tonicMidi = nearest(scale.filter((m) => mod12(m) === key.tonicPc), 62);

  // Memory of tunes, so choruses and repeated lines sing the same melody.
  const lineMemory = new Map<string, MelodyNote[]>();
  // Rhythm-shape memory per section type and line index (verse 2 sings like verse 1).
  const shapeMemory = new Map<string, MelodyNote[]>();

  let prev = tonicMidi;
  for (const section of doc.sections) {
    const centre = REGISTER_CENTRE[section.melody.register] + (key.mode === 'minor' ? -1 : 0);
    section.lines.forEach((line, li) => {
      if (!line.lyric.trim()) {
        line.melody = [];
        return;
      }
      const memKey = `${section.type}|${line.lyric.trim().toLowerCase()}|${line.chords.map((c) => c.chord + c.beats).join(',')}`;
      const remembered = lineMemory.get(memKey);
      if (remembered) {
        line.melody = remembered.map((n) => ({ ...n }));
        prev = remembered[remembered.length - 1]?.midi ?? prev;
        return;
      }
      const slots = rhythm(line, bpb, section.melody.density, rand);
      const total = line.chords.reduce((n, c) => n + c.beats, 0) || bpb * 2;
      const shape = shapeMemory.get(`${section.type}|${li}`);
      const notes: MelodyNote[] = [];
      // Phrase answer: odd lines (2nd, 4th) resolve home, even lines end open.
      const endsHome = li % 2 === 1 || li === section.lines.length - 1;
      slots.forEach((slot, i) => {
        const t = slots.length > 1 ? i / (slots.length - 1) : 0;
        const stepOffset = contourAt(section.melody.contour, t);
        let target = centre + stepOffset * 2;
        // Echo the same line in an earlier section of this type (gives verses a shared tune).
        if (shape && shape[i]) target = (target + shape[i].midi) / 2;
        // Keep near the previous note to stay singable.
        target = prev + Math.max(-5, Math.min(5, target - prev));
        const chordPcs = chordPitchClasses(slot.chord);
        // Chord tones may sit outside the key (borrowed chords), so search the whole range.
        const chordTones: number[] = [];
        for (let m = RANGE_LO; m <= RANGE_HI; m++) if (chordPcs.includes(mod12(m))) chordTones.push(m);
        let pick: number;
        const isFinal = i === slots.length - 1;
        if (isFinal) {
          const homes = endsHome ? [key.tonicPc] : [mod12(key.tonicPc + MODE_STEPS[key.mode][4]), mod12(key.tonicPc + MODE_STEPS[key.mode][1])];
          const cands = scale.filter((m) => homes.includes(mod12(m)));
          pick = nearest(cands.length ? cands : scale, target);
        } else if ((slot.strong || slot.stressed) && chordTones.length) {
          pick = nearest(chordTones, target);
        } else {
          // Passing tone: one scale step toward the target.
          const idx = scale.indexOf(nearest(scale, prev));
          const dir = target > prev ? 1 : target < prev ? -1 : rand() < 0.5 ? 1 : -1;
          pick = scale[Math.max(0, Math.min(scale.length - 1, idx + dir))];
          if (rand() < 0.3) pick = nearest(scale, target);
        }
        pick = Math.max(RANGE_LO, Math.min(RANGE_HI, pick));
        notes.push({ start: slot.start, dur: 0, midi: pick, syl: slot.syl, word: slot.word });
        prev = pick;
      });
      // Durations: legato to the next note; the last note holds toward the line end.
      for (let i = 0; i < notes.length; i++) {
        const next = notes[i + 1]?.start ?? total;
        const gap = notes[i + 1] ? 0 : Math.min(1, Math.max(0, total - notes[i].start - 0.5) * 0.25);
        notes[i].dur = Math.max(0.25, next - notes[i].start - gap);
      }
      line.melody = notes;
      lineMemory.set(memKey, notes);
      if (!shape) shapeMemory.set(`${section.type}|${li}`, notes);
    });
  }
  return doc;
}

/** A fresh tune for a song (or one section), keeping the words and chords. */
export function regenerateMelody(doc: SongDoc, sectionId?: string): SongDoc {
  const copy: SongDoc = JSON.parse(JSON.stringify(doc));
  const seed = (Math.random() * 2 ** 31) | 0;
  if (!sectionId) return generateMelody(copy, { seed });
  const fresh = generateMelody(JSON.parse(JSON.stringify(doc)), { seed });
  copy.sections = copy.sections.map((s, i) => (s.id === sectionId ? fresh.sections[i] : s));
  return copy;
}

/** Give a tune to sung lines that have none, leaving existing melody untouched. */
export function fillMissingMelody(doc: SongDoc): SongDoc {
  const fresh = generateMelody(JSON.parse(JSON.stringify(doc)) as SongDoc);
  doc.melodySeed = fresh.melodySeed;
  doc.sections.forEach((s, si) =>
    s.lines.forEach((l, li) => {
      if (l.lyric.trim() && !(l.melody?.length)) l.melody = fresh.sections[si].lines[li].melody;
    }),
  );
  return doc;
}

export function sectionHasMelody(section: SongSection): boolean {
  return section.lines.some((l) => (l.melody?.length ?? 0) > 0);
}
