// Shared shapes for the audio-to-tab pipeline (worker, hook, builders, UI).

/** One detected note. Times are seconds from the start of the audio. */
export interface NoteEvent {
  /** MIDI pitch (may be fractional before rounding; analysis rounds). */
  pitch: number;
  time: number;
  duration: number;
  /** 0..1 loudness from the model; 0.5 when unknown. */
  amplitude: number;
}

/** A chord sounding from `start` to `end` (seconds). */
export interface ChordChange {
  chord: string;
  start: number;
  end: number;
  /** 0..1, from the match score and the segment's own confidence. */
  confidence: number;
}

/** A sung word with timing, as returned by transcription. */
export interface WordTimestamp {
  word: string;
  start: number;
  end: number;
  confidence?: number;
}

export type ComplexityLabel = 'simple' | 'moderate' | 'complex';
export type RhythmLabel = 'dense' | 'moderate' | 'sparse';

/** What the worker hands back after analysing a recording. */
export interface AnalysisResult {
  /** Length of the analysed audio in seconds. */
  duration: number;
  noteCount: number;
  /** Cleaned, contiguous chord timeline. */
  chords: ChordChange[];
  /** min(1, average chord length / 8) x average confidence. */
  stability: number;
  /** Concert key, e.g. "G" or "F#m". */
  key: string;
  /** Correlation of the winning key profile (-1..1). */
  keyConfidence: number;
  tempo: number;
  /** Time (s) of the first beat of the grid used for bars. */
  beatOffset: number;
  timeSignature: [number, number];
  mood: string;
  complexity: ComplexityLabel;
  rhythm: RhythmLabel;
  /** A broad style guess from tempo and density, not a classifier. */
  genre: string;
  pitchRange: { min: number; max: number };
  /** Which audio the notes came from. */
  source: 'mix' | 'guitar_focus';
}
