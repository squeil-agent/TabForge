// Notes -> chords, key, tempo, mood. Pure, so the worker runs it and tests can too.
import { cleanupChanges, stabilityScore } from './changes.ts';
import { detectKey } from './key.ts';
import { analyzeComplexity, analyzeMood, analyzeRhythm, estimateGenre } from './mood.ts';
import { NoteIndex, pitchClassHistogram, pitchRange } from './noteIndex.ts';
import { segmentNotes, segmentsToChords } from './segmentation.ts';
import { beatPhase, estimateTempo } from './tempo.ts';
import type { AnalysisResult, NoteEvent } from './types.ts';

export function analyzeNotes(notesIn: NoteEvent[], audioDuration: number, source: AnalysisResult['source']): AnalysisResult {
  // Sorted copy: never reorder the caller's array.
  const notes = notesIn.filter((n) => n.duration > 0 && Number.isFinite(n.pitch)).slice().sort((a, b) => a.time - b.time);
  const index = new NoteIndex(notes);
  const duration = Math.max(audioDuration, 0);
  const songEnd = Math.min(duration || index.duration, Math.max(index.duration, 0.5));

  const tempo = estimateTempo(notes);
  const seg = segmentNotes(notes, index, tempo, songEnd);
  const chords = cleanupChanges(segmentsToChords(seg.segments, index), songEnd);

  const keyEst = detectKey(notes, chords);
  const hist = pitchClassHistogram(notes);
  const rhythm = analyzeRhythm(notes);
  const minor = keyEst.key.mode === 'minor';

  return {
    duration,
    noteCount: notes.length,
    chords,
    stability: Math.round(stabilityScore(chords) * 1000) / 1000,
    key: keyEst.name,
    keyConfidence: Math.round(keyEst.confidence * 1000) / 1000,
    tempo,
    // Phase at the song tempo (the segmentation grid may be clamped to 180).
    beatOffset: beatPhase(seg.onsets, tempo),
    timeSignature: [4, 4],
    mood: analyzeMood(hist, keyEst.key.tonicPc, tempo),
    complexity: analyzeComplexity(hist),
    rhythm,
    genre: estimateGenre(tempo, rhythm, minor),
    pitchRange: pitchRange(notes),
    source,
  };
}
