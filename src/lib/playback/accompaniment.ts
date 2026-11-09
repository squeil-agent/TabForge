// Chord span + pattern -> guitar note events. Shared by the live player and MIDI export,
// so what you hear is what you download.
import { getPattern, patternBar, roleNotes, type PatternToken } from '@shared/music/patterns.ts';
import { chordPitchClasses, mod12, parseChord, TUNINGS } from '@shared/music/theory.ts';
import { shapeMidi } from '@shared/music/chordLibrary.ts';
import { preferredShape } from '../soundPrefs.ts';
import type { TLChord, Timeline } from './timeline.ts';

export interface GuitarEvent {
  /** Absolute beat. */
  beat: number;
  midi: number;
  /** 0..1 */
  velocity: number;
  /** How long the string rings, in beats. */
  ring: number;
  /** Position within a strum (0 = first string hit), used to spread strums in time. */
  roll: number;
  /** True on off-beat eighths (swing applies). */
  offbeat: boolean;
}

/** Voicing (MIDI notes, low to high) for a sounding chord, honouring the user's chosen shape. */
export function voicingFor(chord: string, tuning: number[] = TUNINGS.Standard): number[] {
  const shape = preferredShape(chord);
  if (shape) {
    const notes = shapeMidi(shape, tuning).filter((m): m is number => m !== null);
    const p = parseChord(chord);
    // A slash bass the diagram could not place still sounds under the chord.
    if (p?.bassPc !== undefined && shape.bassLabel) {
      const lowest = notes[0] ?? 52;
      let bass = lowest - mod12(lowest - p.bassPc);
      if (bass === lowest) bass -= 12;
      notes.unshift(bass);
    }
    return notes;
  }
  const pcs = chordPitchClasses(chord);
  return pcs.map((pc) => 52 + mod12(pc - 4)).sort((a, b) => a - b);
}

function strumNotes(voicing: number[], token: 'D' | 'U' | 'd'): number[] {
  if (token === 'D') return voicing;
  if (token === 'U') return voicing.slice(-4).reverse();
  return voicing.slice(-3);
}

/** Note events for one chord span with the given pattern. */
export function accompany(c: TLChord, tl: Timeline, tuning: number[] = TUNINGS.Standard): GuitarEvent[] {
  const voicing = voicingFor(c.chord, tuning);
  if (!voicing.length) return [];
  const p = parseChord(c.chord);
  const bassPc = p ? (p.bassPc ?? p.rootPc) : mod12(voicing[0]);
  const roles = roleNotes(voicing, bassPc);
  const pattern = getPattern(c.picking);
  const eighthsPerBar = Math.round(tl.bpb * 2);
  const bar = pattern.kind === 'strum'
    ? tl.strum.split('').map((ch) => (ch === 'D' || ch === 'U' ? [ch as PatternToken] : []))
    : patternBar(pattern, eighthsPerBar);
  const out: GuitarEvent[] = [];
  const slots = Math.round(c.dur * 2);
  for (let k = 0; k < slots; k++) {
    const beat = c.beat + k * 0.5;
    const barPos = Math.round(((((beat % tl.bpb) + tl.bpb) % tl.bpb) * 2)) % bar.length;
    const step = bar[barPos] ?? [];
    if (!step.length) continue;
    const offbeat = barPos % 2 === 1;
    const accent = barPos === 0 ? 1 : offbeat ? 0.62 : 0.82;
    // A plucked note rings until the chord changes (capped at two beats for strums).
    const toEnd = c.beat + c.dur - beat;
    let roll = 0;
    for (const token of step) {
      if (token === 'D' || token === 'U' || token === 'd') {
        for (const m of strumNotes(voicing, token)) {
          out.push({ beat, midi: m, velocity: accent * (token === 'd' ? 0.7 : 1), ring: token === 'd' ? 0.35 : Math.min(toEnd, 2), roll: roll++, offbeat });
        }
        continue;
      }
      const m = roles[token];
      if (m === undefined) continue;
      const isBass = token === 'B' || token === 'A';
      out.push({ beat, midi: m, velocity: accent * (isBass ? 1 : 0.85), ring: Math.max(0.5, toEnd), roll: 0, offbeat });
    }
  }
  return out;
}
