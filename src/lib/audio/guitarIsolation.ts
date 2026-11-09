// Frequency-based "separation" (stem-separation AC 3–4). These are filters on the full
// mix: they tilt the sound toward the guitar range and away from the voice range. They do
// not separate instruments, and the UI must never call them separation.
import { audioBufferToWav } from './wav.ts';

function chain(ctx: OfflineAudioContext, nodes: BiquadFilterNode[], source: AudioNode): void {
  let cur: AudioNode = source;
  for (const n of nodes) {
    cur.connect(n);
    cur = n;
  }
  cur.connect(ctx.destination);
}

function biquad(ctx: OfflineAudioContext, type: BiquadFilterType, frequency: number, q: number, gain = 0): BiquadFilterNode {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = frequency;
  f.Q.value = q;
  f.gain.value = gain;
  return f;
}

/**
 * Guitar-focused render: high-pass 120 Hz, broad band around 1500 Hz, notches at 800 Hz
 * and 3000 Hz, peaking boosts at 250 Hz (+4 dB), 1000 Hz (+6 dB), 2500 Hz (+3 dB), and a
 * low-pass at 8000 Hz.
 */
export async function isolateGuitarFrequencies(buffer: AudioBuffer): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(buffer.numberOfChannels, buffer.length, buffer.sampleRate);
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  chain(ctx, [
    biquad(ctx, 'highpass', 120, 1.0),
    biquad(ctx, 'bandpass', 1500, 0.5),
    biquad(ctx, 'notch', 800, 0.8),
    biquad(ctx, 'notch', 3000, 0.7),
    biquad(ctx, 'peaking', 250, 1.0, 4),
    biquad(ctx, 'peaking', 1000, 1.2, 6),
    biquad(ctx, 'peaking', 2500, 1.0, 3),
    biquad(ctx, 'lowpass', 8000, 0.7),
  ], src);
  src.start(0);
  const out = await ctx.startRendering();
  normalize(out);
  return out;
}

/**
 * Notches at 1000, 3000 and 5000 Hz. This only reduces some vocal-range content; the
 * voice is still audible. It is not an instrumental track in the separation sense.
 */
export async function createInstrumentalTrack(buffer: AudioBuffer): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(buffer.numberOfChannels, buffer.length, buffer.sampleRate);
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  chain(ctx, [biquad(ctx, 'notch', 1000, 3.0), biquad(ctx, 'notch', 3000, 2.0), biquad(ctx, 'notch', 5000, 1.5)], src);
  src.start(0);
  return ctx.startRendering();
}

/** Playable WAV of a processed buffer. */
export function processedToWav(buffer: AudioBuffer): Blob {
  return audioBufferToWav(buffer);
}

/** Bring the peak back to -1 dBFS after the band filter lost level (in place). */
export function normalize(buffer: AudioBuffer, peak = 0.89): void {
  let max = 0;
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const d = buffer.getChannelData(c);
    for (let i = 0; i < d.length; i++) {
      const a = Math.abs(d[i]);
      if (a > max) max = a;
    }
  }
  if (max <= 0 || max >= peak) return;
  const k = peak / max;
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const d = buffer.getChannelData(c);
    for (let i = 0; i < d.length; i++) d[i] *= k;
  }
}
