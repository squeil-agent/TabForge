// Runs audio analysis in a module Web Worker with per-stage timeouts that really stop the
// work: on timeout, cancel, error, completion or unmount the worker is terminated.
// Decoding runs here on the main thread (Web Audio is not available inside workers);
// decodeAudioData itself cannot be aborted, so its timeout stops waiting and drops the result.
import { useCallback, useEffect, useRef, useState } from 'react';
import { CancelledError } from '../lib/audio/edge.ts';
import { decodeToMono, modelInput, MODEL_SAMPLE_RATE } from '../lib/audio/decode.ts';
import { isolateGuitarFrequencies } from '../lib/audio/guitarIsolation.ts';
import { MAX_AUDIO_SECONDS, TIMEOUTS } from '../lib/audio/timeouts.ts';
import type { AnalysisResult } from '../lib/audio/types.ts';
import { STAGE_LABEL, STAGE_PERCENT, type AnalysisStage, type FromWorker, type ToWorker } from '../lib/audio/workerProtocol.ts';

/**
 * Where the basic-pitch model is loaded from. The npm package ships model/model.json
 * plus its weight shard; Vite does not emit those, so by default they come from the
 * pinned package on unpkg. To self-host, copy node_modules/@spotify/basic-pitch/model/*
 * to public/basic-pitch/ and set VITE_BASIC_PITCH_MODEL_URL=/basic-pitch/model.json.
 */
export const BASIC_PITCH_MODEL_URL: string =
  (import.meta.env.VITE_BASIC_PITCH_MODEL_URL as string | undefined) || 'https://unpkg.com/@spotify/basic-pitch@1.0.1/model/model.json';

const STAGE_TIMEOUT: Record<AnalysisStage, number> = {
  loading: TIMEOUTS.readFileMs,
  model: TIMEOUTS.modelLoadMs,
  decoding: TIMEOUTS.decodeMs,
  notes: TIMEOUTS.noteDetectionMs,
  chords: TIMEOUTS.chordAnalysisMs,
  finalizing: TIMEOUTS.chordAnalysisMs,
};

export interface AnalysisProgress {
  stage: AnalysisStage;
  percent: number;
  label: string;
}

export interface AnalyzeOptions {
  /** Run note detection on the frequency-filtered, guitar-focused render instead of the full mix. */
  guitarFocus?: boolean;
}

export interface AnalyzeOutput {
  result: AnalysisResult;
  /** The decoded song, mono 44.1 kHz (for the in-browser vocal filter). */
  audio: AudioBuffer;
}

export interface AudioWorkerCallbacks {
  onProgress?: (p: AnalysisProgress) => void;
  onComplete?: (out: AnalyzeOutput) => void;
  onError?: (message: string) => void;
}

export function useAudioWorker(callbacks: AudioWorkerCallbacks = {}) {
  const cb = useRef(callbacks);
  cb.current = callbacks;
  const active = useRef<{ cancel: () => void } | null>(null);
  const [running, setRunning] = useState(false);

  const cancel = useCallback(() => {
    active.current?.cancel();
    active.current = null;
  }, []);

  useEffect(() => cancel, [cancel]);

  const analyzeAudio = useCallback(
    (file: File, opts: AnalyzeOptions = {}): Promise<AnalyzeOutput> => {
      active.current?.cancel();
      return new Promise<AnalyzeOutput>((resolve, reject) => {
        let settled = false;
        let worker: Worker | null = null;
        let stageTimer: ReturnType<typeof setTimeout> | undefined;
        let modelReady: (() => void) | null = null;

        const finish = (err: Error | null, out?: AnalyzeOutput) => {
          if (settled) return;
          settled = true;
          clearTimeout(stageTimer);
          clearTimeout(totalTimer);
          worker?.terminate();
          worker = null;
          if (active.current === handle) active.current = null;
          setRunning(false);
          if (err) {
            if (!(err instanceof CancelledError)) cb.current.onError?.(err.message);
            reject(err);
          } else if (out) {
            cb.current.onComplete?.(out);
            resolve(out);
          }
        };
        const handle = { cancel: () => finish(new CancelledError()) };
        active.current = handle;
        setRunning(true);

        const totalTimer = setTimeout(
          () => finish(new Error(`Analysis took longer than ${TIMEOUTS.analysisTotalMs / 60000} minutes and was stopped.`)),
          TIMEOUTS.analysisTotalMs,
        );
        const progress = (stage: AnalysisStage, percent: number) => {
          if (!settled) cb.current.onProgress?.({ stage, percent, label: STAGE_LABEL[stage] });
        };
        const enterStage = (stage: AnalysisStage, percent = STAGE_PERCENT[stage]) => {
          clearTimeout(stageTimer);
          stageTimer = setTimeout(
            () => finish(new Error(`${STAGE_LABEL[stage]} took longer than ${Math.round(STAGE_TIMEOUT[stage] / 1000)} s and was stopped.`)),
            STAGE_TIMEOUT[stage],
          );
          progress(stage, percent);
        };

        let decoded: AudioBuffer | null = null;
        const onMessage = (e: MessageEvent<FromWorker>) => {
          const m = e.data;
          if (m.type === 'stage') enterStage(m.stage, m.percent);
          else if (m.type === 'progress') progress(m.stage, m.percent);
          else if (m.type === 'model-ready') modelReady?.();
          else if (m.type === 'error') finish(new Error(m.error || 'Analysis failed'));
          else if (m.type === 'complete') {
            progress('finalizing', 100);
            if (decoded) finish(null, { result: m.result, audio: decoded });
            else finish(new Error('Analysis finished without audio'));
          }
        };

        (async () => {
          enterStage('loading');
          const data = await file.arrayBuffer();
          if (settled) return;

          worker = new Worker(new URL('../workers/audioAnalysis.worker.ts', import.meta.url), { type: 'module' });
          worker.onmessage = onMessage;
          worker.onerror = (ev) => {
            ev.preventDefault();
            finish(new Error(ev.message || 'The analysis worker stopped unexpectedly'));
          };
          const ready = new Promise<void>((r) => (modelReady = r));
          const load: ToWorker = { type: 'load', modelUrl: BASIC_PITCH_MODEL_URL };
          worker.postMessage(load);
          await ready;
          if (settled) return;

          enterStage('decoding');
          let mono: AudioBuffer;
          try {
            mono = await decodeToMono(data);
          } catch {
            throw new Error('This file could not be decoded. It may be damaged, or in a format this browser cannot play.');
          }
          if (settled) return;
          if (mono.duration > MAX_AUDIO_SECONDS) {
            throw new Error(`This recording is ${Math.round(mono.duration / 60)} minutes long. Songs up to ${MAX_AUDIO_SECONDS / 60} minutes can be analysed.`);
          }
          if (mono.duration < 3) throw new Error('This recording is too short to analyse (under 3 seconds).');
          decoded = mono;
          const forModel = opts.guitarFocus ? await isolateGuitarFrequencies(mono) : mono;
          const samples = await modelInput(forModel);
          if (settled || !worker) return;
          const msg: ToWorker = { type: 'analyze', samples, sampleRate: MODEL_SAMPLE_RATE, duration: mono.duration, source: opts.guitarFocus ? 'guitar_focus' : 'mix' };
          worker.postMessage(msg, [samples.buffer as ArrayBuffer]);
        })().catch((e: unknown) => finish(e instanceof Error ? e : new Error(String(e))));
      });
    },
    [],
  );

  return { analyzeAudio, cancel, running };
}
