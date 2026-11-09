/// <reference types="vite/client" />
// The edge functions cannot import src/, so they repeat the edge time limits. This keeps
// the one documented set (timeouts.ts, docs/audio-pipeline.md) and the copies in step.
import { describe, expect, it } from 'vitest';
import { TIMEOUTS } from './timeouts.ts';
import transcribe from '../../../supabase/functions/transcribe-deepgram/index.ts?raw';
import isolate from '../../../supabase/functions/isolate-vocals/index.ts?raw';
import checkVocal from '../../../supabase/functions/check-vocal-isolation/index.ts?raw';
import separate from '../../../supabase/functions/separate-stems-api/index.ts?raw';
import checkStems from '../../../supabase/functions/check-stem-separation/index.ts?raw';

function constants(src: string): Record<string, number> {
  const out: Record<string, number> = {};
  const re = /const ([A-Z_]+_MS) = ([\d_\s*]+);/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    out[m[1]] = m[2].split('*').map((x) => Number(x.replace(/[_\s]/g, ''))).reduce((a, b) => a * b, 1);
  }
  return out;
}

describe('edge-function time limits match timeouts.ts', () => {
  const files = { transcribe, isolate, checkVocal, separate, checkStems };
  for (const [name, src] of Object.entries(files)) {
    it(name, () => {
      const found = constants(src);
      for (const [key, value] of Object.entries(found)) {
        if (key in TIMEOUTS) expect({ key, value }).toEqual({ key, value: TIMEOUTS[key as keyof typeof TIMEOUTS] });
      }
      expect(Object.keys(found).length).toBeGreaterThan(0);
    });
  }

  it('the browser waits longer than the edge functions it calls', () => {
    expect(TIMEOUTS.transcribeClientMs).toBeGreaterThan(TIMEOUTS.SOURCE_FETCH_TIMEOUT_MS + TIMEOUTS.DEEPGRAM_TIMEOUT_MS);
    expect(TIMEOUTS.startPredictionClientMs).toBeGreaterThan(TIMEOUTS.REPLICATE_START_TIMEOUT_MS);
    expect(TIMEOUTS.statusCheckClientMs).toBeGreaterThan(TIMEOUTS.REPLICATE_STATUS_TIMEOUT_MS);
  });

  it('analysis stages fit the spec ranges', () => {
    expect(TIMEOUTS.decodeMs).toBeGreaterThanOrEqual(60_000);
    expect(TIMEOUTS.decodeMs).toBeLessThanOrEqual(180_000);
    expect(TIMEOUTS.modelLoadMs).toBeGreaterThanOrEqual(90_000);
    expect(TIMEOUTS.modelLoadMs).toBeLessThanOrEqual(180_000);
    expect(TIMEOUTS.storageUploadMs).toBeGreaterThanOrEqual(120_000);
    expect(TIMEOUTS.storageUploadMs).toBeLessThanOrEqual(600_000);
    expect(TIMEOUTS.analysisTotalMs).toBeLessThanOrEqual(20 * 60_000);
  });
});
