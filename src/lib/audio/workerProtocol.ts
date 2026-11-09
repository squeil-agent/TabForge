// Messages between useAudioWorker and audioAnalysis.worker.ts.
import type { AnalysisResult } from './types.ts';

export type AnalysisStage = 'loading' | 'model' | 'decoding' | 'notes' | 'chords' | 'finalizing';

/** Stage start percentages (audio-upload AC 6). */
export const STAGE_PERCENT: Record<AnalysisStage, number> = {
  loading: 10,
  model: 20,
  decoding: 40,
  notes: 60,
  chords: 75,
  finalizing: 95,
};

export const STAGE_LABEL: Record<AnalysisStage, string> = {
  loading: 'Loading audio',
  model: 'Loading the note-detection model',
  decoding: 'Decoding audio',
  notes: 'Detecting notes',
  chords: 'Identifying chords, key and tempo',
  finalizing: 'Finalizing analysis',
};

export type ToWorker =
  | { type: 'load'; modelUrl: string }
  | { type: 'analyze'; samples: Float32Array; sampleRate: number; duration: number; source: AnalysisResult['source'] };

export type FromWorker =
  | { type: 'stage'; stage: AnalysisStage; percent: number }
  | { type: 'progress'; stage: AnalysisStage; percent: number }
  | { type: 'model-ready' }
  | { type: 'complete'; result: AnalysisResult }
  | { type: 'error'; error: string };
