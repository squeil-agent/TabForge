// Dynamic chord segmentation (chord-detection AC 6–11): find where the harmony changes,
// cut the timeline there, then name each segment with the F1 matcher.
import { matchChord } from './chordMatch.ts';
import { NoteIndex, windowProfile } from './noteIndex.ts';
import { ONSET_CLUSTER_SEC, beatGrid, clusterOnsets } from './tempo.ts';
import type { ChordChange, NoteEvent } from './types.ts';

export const SEGMENTATION = {
  windowSec: 0.5,
  stepSec: 0.1,
  /** A change counts above this strength... */
  changeThreshold: 0.4,
  /** ...and is a boundary on its own above this. */
  strongThreshold: 0.5,
  bassChangeBonus: 0.3,
  onsetClusterSec: ONSET_CLUSTER_SEC,
  /** An onset this long after the previous one starts a new segment. */
  onsetGapSec: 0.3,
  snapToleranceSec: 0.25,
  /** Segments shorter than this are merged into a neighbour before naming. */
  minSegmentSec: 0.4,
} as const;

export interface HarmonicChange {
  time: number;
  strength: number;
}

export interface Segment {
  start: number;
  end: number;
  /** Onsets per second inside the segment. */
  onsetDensity: number;
  /** Distinct MIDI pitches heard. */
  pitchCount: number;
  confidence: number;
}

/** 1 - Jaccard similarity of the pitch-class sets, +0.3 when the bass changes; max 1. */
export function harmonicChangeStrength(prev: Set<number>, curr: Set<number>, prevBass: number | null, currBass: number | null): number {
  if (prev.size === 0 || curr.size === 0) return 0.5;
  let inter = 0;
  for (const pc of curr) if (prev.has(pc)) inter++;
  const union = prev.size + curr.size - inter;
  const change = 1 - inter / union;
  const bass = prevBass !== null && currBass !== null && prevBass !== currBass ? SEGMENTATION.bassChangeBonus : 0;
  return Math.min(1, change + bass);
}

export function detectHarmonicChanges(index: NoteIndex, duration: number): HarmonicChange[] {
  const out: HarmonicChange[] = [];
  let prev = new Set<number>();
  let prevBass: number | null = null;
  const { windowSec, stepSec } = SEGMENTATION;
  const steps = Math.floor(duration / stepSec);
  for (let s = 0; s <= steps; s++) {
    const t = s * stepSec;
    const p = windowProfile(index, t, t + windowSec);
    const curr = new Set(p.pcs);
    if (curr.size === 0) continue; // silence: keep comparing against the last sound
    if (s > 0) {
      const strength = harmonicChangeStrength(prev, curr, prevBass, p.bassPc);
      if (strength > SEGMENTATION.changeThreshold) out.push({ time: t, strength });
    }
    prev = curr;
    prevBass = p.bassPc;
  }
  return out;
}

/** Move each time to the nearest beat when one is within `tolerance`. */
export function snapToBeats(times: number[], beatTimes: number[], tolerance: number = SEGMENTATION.snapToleranceSec): number[] {
  return times.map((t) => {
    // beatTimes are sorted: binary search for the neighbours.
    let lo = 0;
    let hi = beatTimes.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (beatTimes[mid] < t) lo = mid + 1;
      else hi = mid;
    }
    let bestT = t;
    let bestD = tolerance;
    for (const k of [lo - 1, lo]) {
      const b = beatTimes[k];
      if (b === undefined) continue;
      const d = Math.abs(b - t);
      if (d <= bestD) {
        bestD = d;
        bestT = b;
      }
    }
    return bestT;
  });
}

/** Segment confidence: 0.7, +0.2 for >= 3 pitches, +0.1 if longer than 0.5 s, -0.1 when onset density > 1.5/s. */
export function segmentConfidence(pitchCount: number, duration: number, onsetDensity: number): number {
  let c = 0.7;
  if (pitchCount >= 3) c += 0.2;
  if (duration > 0.5) c += 0.1;
  if (onsetDensity > 1.5) c -= 0.1;
  return Math.max(0.3, Math.min(1, c));
}

/** Fold segments shorter than `min` into the next one (the last into the previous). */
export function mergeShortSegments<T extends { start: number; end: number; confidence: number }>(segments: T[], min: number = SEGMENTATION.minSegmentSec): T[] {
  if (segments.length <= 1) return segments.map((s) => ({ ...s }));
  const out: T[] = [];
  let carry: T | null = null;
  for (const seg of segments) {
    const cur: T = carry ? { ...seg, start: carry.start, confidence: Math.min(carry.confidence, seg.confidence) } : { ...seg };
    carry = null;
    if (cur.end - cur.start < min) carry = cur;
    else out.push(cur);
  }
  if (carry) {
    const last = out[out.length - 1];
    if (last) last.end = carry.end;
    else out.push(carry);
  }
  return out;
}

export interface SegmentationResult {
  segments: Segment[];
  harmonicChanges: HarmonicChange[];
  gridTempo: number;
  beatTimes: number[];
  onsets: number[];
}

export function segmentNotes(notes: NoteEvent[], index: NoteIndex, tempo: number, duration: number): SegmentationResult {
  const starts: number[] = [];
  for (const n of notes) starts.push(n.time);
  const onsets = clusterOnsets(starts, SEGMENTATION.onsetClusterSec);
  const harmonicChanges = detectHarmonicChanges(index, duration);
  const grid = beatGrid(onsets, tempo, duration);

  const points: number[] = [];
  // Strong changes are boundaries; weaker ones only where an onset confirms them.
  let oi = 0;
  for (const hc of harmonicChanges) {
    if (hc.strength > SEGMENTATION.strongThreshold) {
      points.push(hc.time);
      continue;
    }
    while (oi < onsets.length && onsets[oi] < hc.time - SEGMENTATION.onsetClusterSec) oi++;
    if (oi < onsets.length && Math.abs(onsets[oi] - hc.time) <= SEGMENTATION.onsetClusterSec) points.push(hc.time);
  }
  // Onsets after a gap start a new segment.
  for (let i = 0; i < onsets.length; i++) {
    if (i === 0 || onsets[i] - onsets[i - 1] > SEGMENTATION.onsetGapSec) points.push(onsets[i]);
  }

  const snapped = snapToBeats(points.sort((a, b) => a - b), grid.beatTimes)
    .filter((t) => t > 0.05 && t < duration - 0.05)
    .sort((a, b) => a - b);
  const bounds: number[] = [0];
  for (const t of snapped) if (t - bounds[bounds.length - 1] >= 0.1) bounds.push(t);
  bounds.push(duration);

  const raw: Segment[] = [];
  let oj = 0;
  for (let i = 0; i < bounds.length - 1; i++) {
    const start = bounds[i];
    const end = bounds[i + 1];
    if (end <= start) continue;
    let count = 0;
    while (oj < onsets.length && onsets[oj] < start) oj++;
    for (let k = oj; k < onsets.length && onsets[k] < end; k++) count++;
    const profile = windowProfile(index, start, end);
    const density = count / (end - start);
    raw.push({ start, end, onsetDensity: density, pitchCount: profile.pitchCount, confidence: segmentConfidence(profile.pitchCount, end - start, density) });
  }
  return { segments: mergeShortSegments(raw), harmonicChanges, gridTempo: grid.tempo, beatTimes: grid.beatTimes, onsets };
}

/** Name each segment. Segments with fewer than two pitch classes extend the previous chord. */
export function segmentsToChords(segments: Segment[], index: NoteIndex): ChordChange[] {
  const out: ChordChange[] = [];
  for (const seg of segments) {
    const p = windowProfile(index, seg.start, seg.end);
    const m = matchChord(p.pcs, p.bassPc, p.bassClear);
    if (!m) {
      const last = out[out.length - 1];
      if (last) last.end = seg.end;
      continue;
    }
    out.push({ chord: m.chord, start: seg.start, end: seg.end, confidence: Math.round(m.confidence * seg.confidence * 1000) / 1000 });
  }
  return out;
}
