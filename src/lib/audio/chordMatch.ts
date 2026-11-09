// Pitch classes -> chord name, scored by F1 against every root x quality in the shared
// chord library (chord-detection AC 1–5). Only names getChordShape accepts are emitted,
// so every detected chord has a diagram.
import { QUALITIES, chordPitchClasses, mod12, noteName } from '@shared/music/theory.ts';
import { chordCommonness, getChordShape, isEasyChord } from '@shared/music/chordLibrary.ts';

/**
 * Qualities the matcher may name. The nine spec templates (major, minor, dim, aug, 7,
 * maj7, m7, sus4, sus2) plus a few common colours with their own shapes. Extended
 * chords (9, 11, 13, altered) are left out on purpose: from noisy note detection they
 * win by accident far more often than they are right.
 */
export const CANDIDATE_QUALITIES = ['', 'm', '7', 'maj7', 'm7', 'sus2', 'sus4', 'dim', 'aug', '5', '7sus4', 'add9', '6', 'm6', 'dim7', 'm7b5'];

export const MATCH_THRESHOLD = 30;
export const FALLBACK_CONFIDENCE = 0.25;
const COMMON_BONUS = 10;
const EASY_BONUS = 5;
const EXTRA_PENALTY = 10;
const MISSING_PENALTY = 5;
/** Ranking-only tie-breaker: Am7 and C6 share notes; the bass decides. Not part of the score. */
const BASS_ROOT_TIEBREAK = 3;

interface Template {
  name: string;
  rootPc: number;
  quality: string;
  pcs: Set<number>;
  common: boolean;
  easy: boolean;
}

let templates: Template[] | null = null;

function getTemplates(): Template[] {
  if (templates) return templates;
  const out: Template[] = [];
  for (let root = 0; root < 12; root++) {
    for (const q of CANDIDATE_QUALITIES) {
      const quality = QUALITIES[q];
      if (!quality) continue;
      const name = noteName(root, 'sharps') + quality.suffix;
      if (!getChordShape(name)) continue;
      out.push({
        name,
        rootPc: root,
        quality: q,
        pcs: new Set(chordPitchClasses(name)),
        common: chordCommonness(name) === 'common',
        easy: isEasyChord(name),
      });
    }
  }
  templates = out;
  return out;
}

export interface ChordMatch {
  chord: string;
  /** F1 x 100 with bonuses and penalties (uncapped). */
  score: number;
  /** score / 100, clamped to 0..1; 0.25 for a fallback name. */
  confidence: number;
  fallback: boolean;
}

/** Spec score of one template against a detected pitch-class set. */
export function scoreTemplate(detected: Set<number>, t: { pcs: Set<number>; common: boolean; easy: boolean }): number {
  let inter = 0;
  for (const pc of detected) if (t.pcs.has(pc)) inter++;
  if (inter === 0 || detected.size === 0) return 0;
  const precision = inter / detected.size;
  const recall = inter / t.pcs.size;
  const f1 = (2 * precision * recall) / (precision + recall);
  const extra = detected.size - inter;
  const missing = t.pcs.size - inter;
  return f1 * 100 + (t.common ? COMMON_BONUS : 0) + (t.easy ? EASY_BONUS : 0) - EXTRA_PENALTY * extra - MISSING_PENALTY * missing;
}

function best(detected: Set<number>, bassPc: number | null): { t: Template; score: number; rank: number } | null {
  let top: { t: Template; score: number; rank: number } | null = null;
  for (const t of getTemplates()) {
    const score = scoreTemplate(detected, t);
    const rank = score + (bassPc !== null && t.rootPc === bassPc ? BASS_ROOT_TIEBREAK : 0);
    if (!top || rank > top.rank) top = { t, score, rank };
  }
  return top;
}

/**
 * Name the chord for a set of pitch classes. Needs at least two distinct pitch classes
 * (returns null otherwise, so the previous chord keeps sounding).
 * A clear bass that is not the root is kept as a slash bass (C/E, D/F#, Am7/G).
 */
export function matchChord(pcsIn: Iterable<number>, bassPc: number | null = null, bassClear = false): ChordMatch | null {
  const detected = new Set<number>();
  for (const pc of pcsIn) detected.add(mod12(pc));
  if (detected.size < 2) return null;

  let top = best(detected, bassPc);
  // A clear bass outside the chord (Am/G as A C E + G bass): try the upper notes alone.
  if (bassClear && bassPc !== null && top && !top.t.pcs.has(bassPc) && detected.size > 2) {
    const upper = new Set(detected);
    upper.delete(bassPc);
    const alt = best(upper, null);
    if (alt && alt.score > top.score) top = alt;
  }

  if (top && top.score > MATCH_THRESHOLD) {
    let chord = top.t.name;
    if (bassClear && bassPc !== null && bassPc !== top.t.rootPc) {
      const slash = `${chord}/${noteName(bassPc, 'sharps')}`;
      if (getChordShape(slash)) chord = slash;
    }
    return { chord, score: top.score, confidence: Math.max(0, Math.min(1, top.score / 100)), fallback: false };
  }
  return fallbackChord(detected, bassPc);
}

/**
 * No good match: name a chord from the bass and its triad (AC 4). Always a library name
 * ("E", "Em", "E5"), so it still gets a diagram.
 */
export function fallbackChord(detected: Set<number>, bassPc: number | null): ChordMatch | null {
  if (!detected.size) return null;
  let root = bassPc;
  if (root === null || !detected.has(root)) {
    // Lowest pitch class number, as a last resort (callers normally pass the bass).
    root = 11;
    for (const pc of detected) if (pc < root) root = pc;
  }
  const has = (i: number) => detected.has(mod12(root! + i));
  const quality = has(3) && !has(4) ? 'm' : has(4) ? '' : has(7) ? '5' : '';
  const chord = noteName(root, 'sharps') + QUALITIES[quality].suffix;
  return { chord, score: FALLBACK_CONFIDENCE * 100, confidence: FALLBACK_CONFIDENCE, fallback: true };
}
