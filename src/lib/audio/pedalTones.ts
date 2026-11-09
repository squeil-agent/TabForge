// Pedal tones (chord-detection AC 18–19): a bass note shared by slash chords that sit
// within 3 positions of each other, e.g. G  C/G  D/G  C/G.
import { noteName, parseChord } from '@shared/music/theory.ts';

export interface PedalTone {
  /** The held bass note, sharps spelling. */
  bassNote: string;
  /** Indices of the sections it appears in (into the section list passed in). */
  sections: number[];
  startTime?: number;
  endTime?: number;
  confidence: number;
}

export const PEDAL_MAX_SPACING = 3;
export const PEDAL_MIN_CONFIDENCE = 0.5;

export interface TimedChord {
  chord: string;
  time?: number;
}

export interface SectionSpan {
  label: string;
  start: number;
  end: number;
}

/** Pedal tones with confidence >= 0.5, most confident first. Confidence = min(0.95, run / total + 0.3). */
export function detectPedalTones(chords: TimedChord[], sections: SectionSpan[] = []): PedalTone[] {
  if (!chords.length) return [];
  const byBass = new Map<number, number[]>();
  chords.forEach((c, i) => {
    const p = parseChord(c.chord);
    if (!p || p.bassPc === undefined || p.bassPc === p.rootPc) return;
    const bass = p.bassPc;
    const list = byBass.get(bass) ?? [];
    list.push(i);
    byBass.set(bass, list);
  });

  const out: PedalTone[] = [];
  for (const [bassPc, idxs] of byBass) {
    const runs: number[][] = [];
    let run: number[] = [idxs[0]];
    for (let k = 1; k < idxs.length; k++) {
      if (idxs[k] - idxs[k - 1] <= PEDAL_MAX_SPACING) run.push(idxs[k]);
      else {
        runs.push(run);
        run = [idxs[k]];
      }
    }
    runs.push(run);
    for (const r of runs) {
      if (r.length < 2) continue;
      const confidence = Math.min(0.95, r.length / chords.length + 0.3);
      if (confidence < PEDAL_MIN_CONFIDENCE) continue;
      const startTime = chords[r[0]].time;
      const endTime = chords[r[r.length - 1]].time;
      const secs = new Set<number>();
      for (const i of r) {
        const t = chords[i].time;
        if (t === undefined) continue;
        const s = sections.findIndex((sec) => t >= sec.start && t < sec.end);
        if (s >= 0) secs.add(s);
      }
      out.push({
        bassNote: noteName(bassPc, 'sharps'),
        sections: [...secs].sort((a, b) => a - b),
        startTime,
        endTime,
        confidence: Math.round(confidence * 100) / 100,
      });
    }
  }
  return out.sort((a, b) => b.confidence - a.confidence);
}

/** Header lines for the tab, e.g. "G pedal tone (bass holds G) in Verse 1, Chorus". */
export function pedalToneNotes(tones: PedalTone[], sections: SectionSpan[] = []): string[] {
  return tones
    .filter((t) => t.confidence >= PEDAL_MIN_CONFIDENCE)
    .map((t) => {
      const names = [...new Set(t.sections.map((i) => sections[i]?.label).filter((x): x is string => !!x))];
      return names.length
        ? `${t.bassNote} pedal tone: the bass holds ${t.bassNote} under the changes in ${names.join(', ')}.`
        : `${t.bassNote} pedal tone: the bass holds ${t.bassNote} under several changes.`;
    });
}
