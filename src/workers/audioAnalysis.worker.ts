// Audio analysis worker: note detection with @spotify/basic-pitch, then chords, key,
// tempo and mood. Decoding happens in useAudioWorker on the main thread, because
// OfflineAudioContext does not exist inside workers.
import { analyzeNotes } from '../lib/audio/analyzeNotes.ts';
import { STAGE_PERCENT, type AnalysisStage, type FromWorker, type ToWorker } from '../lib/audio/workerProtocol.ts';
import type { NoteEvent } from '../lib/audio/types.ts';

// Minimal shape of the parts of @spotify/basic-pitch used here (v1.0.1). Declared locally
// so a typings change in the package cannot break the build silently.
interface BpNoteEventTime {
  startTimeSeconds: number;
  durationSeconds: number;
  pitchMidi: number;
  amplitude: number;
}
interface BasicPitchInstance {
  model: Promise<unknown>;
  evaluateModel(
    audio: Float32Array,
    onComplete: (frames: number[][], onsets: number[][], contours: number[][]) => void,
    percentCallback: (percent: number) => void,
  ): Promise<void>;
}
interface BasicPitchModule {
  BasicPitch: new (model: string) => BasicPitchInstance;
  outputToNotesPoly: (frames: number[][], onsets: number[][], onsetThresh?: number, frameThresh?: number, minNoteLen?: number) => unknown[];
  addPitchBendsToNoteEvents: (contours: number[][], notes: unknown[]) => unknown[];
  noteFramesToTime: (notes: unknown[]) => BpNoteEventTime[];
}

// The app compiles with the DOM lib only (adding the webworker lib clashes with it),
// so the worker scope is typed by hand.
interface WorkerScope {
  postMessage(message: FromWorker): void;
  onmessage: ((e: MessageEvent<ToWorker>) => void) | null;
}
const ctx = self as unknown as WorkerScope;
let mod: BasicPitchModule | null = null;
let model: BasicPitchInstance | null = null;

function post(msg: FromWorker): void {
  ctx.postMessage(msg);
}

function stage(s: AnalysisStage): void {
  post({ type: 'stage', stage: s, percent: STAGE_PERCENT[s] });
}

/** Append without spreading (chunks can be large; spread hits the argument limit). */
function append(into: number[][], from: number[][]): void {
  for (let i = 0; i < from.length; i++) into.push(from[i]);
}

async function load(modelUrl: string): Promise<void> {
  stage('model');
  mod = (await import('@spotify/basic-pitch')) as unknown as BasicPitchModule;
  model = new mod.BasicPitch(modelUrl);
  await model.model; // surfaces download/parse errors here, inside the model-load timeout
  post({ type: 'model-ready' });
}

async function analyze(msg: Extract<ToWorker, { type: 'analyze' }>): Promise<void> {
  if (!mod || !model) throw new Error('The note-detection model is not loaded');
  stage('notes');
  const frames: number[][] = [];
  const onsets: number[][] = [];
  const contours: number[][] = [];
  let lastPct = -1;
  await model.evaluateModel(
    msg.samples,
    (f, o, c) => {
      append(frames, f);
      append(onsets, o);
      append(contours, c);
    },
    (p) => {
      const pct = Math.round(STAGE_PERCENT.notes + p * (STAGE_PERCENT.chords - STAGE_PERCENT.notes - 1));
      if (pct !== lastPct) {
        lastPct = pct;
        post({ type: 'progress', stage: 'notes', percent: pct });
      }
    },
  );
  // Thresholds from the basic-pitch README example (onset 0.25, frame 0.25, min length 5 frames).
  const events = mod.noteFramesToTime(mod.addPitchBendsToNoteEvents(contours, mod.outputToNotesPoly(frames, onsets, 0.25, 0.25, 5)));
  const notes: NoteEvent[] = events.map((e) => ({
    pitch: e.pitchMidi,
    time: e.startTimeSeconds,
    duration: e.durationSeconds,
    amplitude: e.amplitude,
  }));

  stage('chords');
  const result = analyzeNotes(notes, msg.duration, msg.source);
  stage('finalizing');
  post({ type: 'complete', result });
}

ctx.onmessage = (e: MessageEvent<ToWorker>) => {
  const msg = e.data;
  const run = msg.type === 'load' ? load(msg.modelUrl) : analyze(msg);
  run.catch((err: unknown) => post({ type: 'error', error: err instanceof Error ? err.message : String(err) }));
};
