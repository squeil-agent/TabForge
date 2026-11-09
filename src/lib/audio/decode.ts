// Decoding on the main thread. OfflineAudioContext is not available inside Web Workers
// in current browsers (the old worker called it there and failed), so the hook decodes
// here and hands the worker plain samples.

/** Sample rate the analysis keeps the song at (audio-upload AC 5). */
export const ANALYSIS_SAMPLE_RATE = 44_100;
/** Sample rate @spotify/basic-pitch requires for its input. */
export const MODEL_SAMPLE_RATE = 22_050;

/** Decode any supported file and render it as mono 44.1 kHz. */
export async function decodeToMono(data: ArrayBuffer): Promise<AudioBuffer> {
  // decodeAudioData resamples to the context's rate; channels are kept.
  const probe = new OfflineAudioContext(1, 1, ANALYSIS_SAMPLE_RATE);
  const decoded = await probe.decodeAudioData(data);
  if (decoded.numberOfChannels === 1 && decoded.sampleRate === ANALYSIS_SAMPLE_RATE) return decoded;
  return render(decoded, ANALYSIS_SAMPLE_RATE);
}

/** Render a buffer as mono at `rate` (the browser does the down-mix and resampling). */
export async function render(buffer: AudioBuffer, rate: number): Promise<AudioBuffer> {
  const length = Math.max(1, Math.ceil(buffer.duration * rate));
  const ctx = new OfflineAudioContext(1, length, rate);
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.connect(ctx.destination);
  src.start(0);
  return ctx.startRendering();
}

/** Mono samples at the model's rate, as a fresh (transferable) array. */
export async function modelInput(buffer: AudioBuffer): Promise<Float32Array> {
  const r = buffer.sampleRate === MODEL_SAMPLE_RATE && buffer.numberOfChannels === 1 ? buffer : await render(buffer, MODEL_SAMPLE_RATE);
  return new Float32Array(r.getChannelData(0));
}
