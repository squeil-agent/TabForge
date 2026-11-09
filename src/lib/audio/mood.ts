// Mood, complexity, rhythm and a broad style guess (audio-upload AC 11).
import { mod12 } from '@shared/music/theory.ts';
import type { ComplexityLabel, NoteEvent, RhythmLabel } from './types.ts';

/**
 * Mood from tempo and the third above the detected tonic. The old code counted pitch
 * classes 3 and 4 twice (15 % 12) regardless of key; this uses intervals relative to
 * the tonic: minor third = tonic + 3, major third = tonic + 4.
 */
export function analyzeMood(histogram: number[], tonicPc: number, tempo: number): string {
  const minorThird = histogram[mod12(tonicPc + 3)] ?? 0;
  const majorThird = histogram[mod12(tonicPc + 4)] ?? 0;
  const minorish = minorThird > majorThird;
  if (tempo > 130) return 'energetic';
  if (tempo < 90) return minorish ? 'melancholic' : 'calm';
  return minorish ? 'contemplative' : 'upbeat';
}

/**
 * Distinct pitch classes, counting only those with at least 3% of the note time
 * (otherwise one stray detection makes every song "complex").
 * <= 5 simple, <= 8 moderate, else complex.
 */
export function analyzeComplexity(histogram: number[]): ComplexityLabel {
  let total = 0;
  for (const w of histogram) total += w;
  let count = 0;
  for (const w of histogram) if (total > 0 && w / total >= 0.03) count++;
  if (count <= 5) return 'simple';
  if (count <= 8) return 'moderate';
  return 'complex';
}

/** Average note length: < 0.2 s dense, < 0.5 s moderate, else sparse (sparse below 10 notes). */
export function analyzeRhythm(notes: NoteEvent[]): RhythmLabel {
  if (notes.length < 10) return 'sparse';
  let sum = 0;
  for (const n of notes) sum += n.duration;
  const avg = sum / notes.length;
  if (avg < 0.2) return 'dense';
  if (avg < 0.5) return 'moderate';
  return 'sparse';
}

/**
 * A broad style label for the song row. This is a rule of thumb from tempo, density
 * and mode, not a genre classifier; the user can change it.
 */
export function estimateGenre(tempo: number, rhythm: RhythmLabel, minor: boolean): string {
  if (tempo >= 150 && rhythm === 'dense') return 'Rock';
  if (tempo < 80 && rhythm !== 'dense') return minor ? 'Ballad' : 'Acoustic';
  if (tempo >= 118 && rhythm !== 'sparse') return minor ? 'Rock' : 'Pop';
  return minor ? 'Folk' : 'Pop';
}
