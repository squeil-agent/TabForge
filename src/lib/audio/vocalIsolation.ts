// In-browser fallback when API vocal isolation is skipped (vocal-isolation AC 5).
// A band filter on the full mix that favours the voice range; instruments in the same
// range stay. Used only to give speech recognition a slightly cleaner input.
import { encodeWav } from './wav.ts';
import { render } from './decode.ts';

export interface VocalFilterOptions {
  lowCutoff?: number;
  highCutoff?: number;
}

/** Speech recognition needs no more than 16 kHz; it keeps the upload small. */
export const SPEECH_SAMPLE_RATE = 16_000;

export async function filterVocalRange(buffer: AudioBuffer, opts: VocalFilterOptions = {}): Promise<AudioBuffer> {
  const { lowCutoff = 120, highCutoff = 7_000 } = opts;
  const mono = buffer.numberOfChannels === 1 && buffer.sampleRate === SPEECH_SAMPLE_RATE ? buffer : await render(buffer, SPEECH_SAMPLE_RATE);
  const ctx = new OfflineAudioContext(1, mono.length, mono.sampleRate);
  const src = ctx.createBufferSource();
  src.buffer = mono;
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = lowCutoff;
  hp.Q.value = 0.7;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = Math.min(highCutoff, mono.sampleRate / 2 - 100);
  lp.Q.value = 0.7;
  // Vocal presence (2–4 kHz) up, guitar body (250 Hz) slightly down.
  const presence = ctx.createBiquadFilter();
  presence.type = 'peaking';
  presence.frequency.value = 3_000;
  presence.Q.value = 1.0;
  presence.gain.value = 5;
  const body = ctx.createBiquadFilter();
  body.type = 'peaking';
  body.frequency.value = 250;
  body.Q.value = 1.0;
  body.gain.value = -4;
  src.connect(hp);
  hp.connect(lp);
  lp.connect(presence);
  presence.connect(body);
  body.connect(ctx.destination);
  src.start(0);
  return ctx.startRendering();
}

/** Filtered 16 kHz mono WAV ready for upload (about 1.9 MB per minute). */
export async function vocalFilteredWav(buffer: AudioBuffer): Promise<Blob> {
  const out = await filterVocalRange(buffer);
  return encodeWav([out.getChannelData(0)], out.sampleRate);
}
