// The ONE set of audio-pipeline time limits (see docs/audio-pipeline.md).
// Older notes (TIMEOUT_HIERARCHY.md, LARGE_FILE_HANDLING.md) disagreed with each other
// and with the code; these values replace all of them.
//
// Edge functions cannot import from src/, so each one declares the edge values below
// as local constants with the same names. timeouts.test.ts checks they stay in step.

export const TIMEOUTS = {
  // --- Browser: analysis (spec: decode 60–180 s, model 90–180 s, overall <= 20 min) ---
  /** Reading the File into memory. */
  readFileMs: 60_000,
  /** Downloading and initialising the basic-pitch model in the worker. */
  modelLoadMs: 120_000,
  /** decodeAudioData + mono 44.1 kHz render + 22.05 kHz model input render. */
  decodeMs: 120_000,
  /** Note detection on the model. Long songs on a CPU-only backend are slow. */
  noteDetectionMs: 15 * 60_000,
  /** Chord, key, tempo and mood analysis after notes exist. */
  chordAnalysisMs: 120_000,
  /** Hard cap on the whole worker run. */
  analysisTotalMs: 20 * 60_000,

  // --- Browser: storage and edge calls (spec: storage upload 120–600 s) ---
  storageUploadMs: 300_000,
  /** Starting a Replicate prediction through an edge function (edge waits 45 s). */
  startPredictionClientMs: 60_000,
  /** One status check through an edge function (edge waits 15 s). */
  statusCheckClientMs: 25_000,
  /** How often the browser polls a vocal-isolation job. */
  vocalPollIntervalMs: 4_000,
  /** Give up on vocal isolation after this long and use the full mix. */
  vocalIsolationMaxMs: 8 * 60_000,
  /** Transcription through the edge function (edge: 20 s source + 120 s Deepgram). */
  transcribeClientMs: 160_000,
  /** StemSeparationStatus poll interval (spec: every 5 s). */
  stemPollIntervalMs: 5_000,

  // --- Edge functions (mirrored as constants in each function) ---
  /** POST /v1/predictions to Replicate. */
  REPLICATE_START_TIMEOUT_MS: 45_000,
  /** GET /v1/predictions/{id} (spec: 15 s, 504 on timeout). */
  REPLICATE_STATUS_TIMEOUT_MS: 15_000,
  /** Opening the audio source (storage or Replicate output) before streaming it on. */
  SOURCE_FETCH_TIMEOUT_MS: 20_000,
  /** Deepgram upload + transcription. 45 s was too short for long songs. */
  DEEPGRAM_TIMEOUT_MS: 120_000,
  /** Copying one finished stem from Replicate into storage. */
  STEM_COPY_TIMEOUT_MS: 60_000,
  /** A stem job still running after this long is cancelled and marked failed. */
  STEM_JOB_MAX_MS: 30 * 60_000,
} as const;

/** Longest recording the browser analyses (memory: ~10 MB per minute of decoded audio). */
export const MAX_AUDIO_SECONDS = 15 * 60;

/** Bucket limit, matching storage.buckets.file_size_limit for audio-files. */
export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;
