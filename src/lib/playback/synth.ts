// Instrument voices for the in-browser player. All synthesis, no samples to download.
import { midiToFreq } from '@shared/music/theory.ts';

/** Karplus–Strong plucked string, rendered once per pitch and cached. */
export class PluckBank {
  private cache = new Map<number, { buffer: AudioBuffer; rate: number }>();
  constructor(private ctx: BaseAudioContext) {}

  get(midi: number): { buffer: AudioBuffer; rate: number } {
    const hit = this.cache.get(midi);
    if (hit) return hit;
    const made = this.render(midi);
    this.cache.set(midi, made);
    return made;
  }

  private render(midi: number): { buffer: AudioBuffer; rate: number } {
    const sr = this.ctx.sampleRate;
    const freq = midiToFreq(midi);
    const length = Math.floor(sr * 2.4);
    const buffer = this.ctx.createBuffer(1, length, sr);
    const out = buffer.getChannelData(0);
    // Integer delay line; the two-point average adds half a sample of delay.
    const n = Math.max(2, Math.floor(sr / freq - 0.5));
    const actual = sr / (n + 0.5);
    // Excitation: a softened noise burst for a warm pick.
    const ring = new Float32Array(n);
    let prev = 0;
    for (let i = 0; i < n; i++) {
      prev = prev * 0.4 + (Math.random() * 2 - 1) * 0.6;
      ring[i] = prev;
    }
    // Higher strings ring shorter, like real ones.
    const decay = 0.9965 - Math.min(0.01, (freq / 1000) * 0.005);
    let idx = 0;
    for (let i = 0; i < length; i++) {
      const next = (idx + 1) % n;
      const sample = ring[idx];
      ring[idx] = decay * 0.5 * (sample + ring[next]);
      out[i] = sample;
      idx = next;
    }
    const fade = Math.floor(sr * 0.05);
    for (let i = 0; i < fade; i++) out[length - 1 - i] *= i / fade;
    // Playback rate corrects the small tuning error of the integer delay.
    return { buffer, rate: freq / actual };
  }
}

/** A short convolution reverb made from decaying noise. */
export function makeReverb(ctx: BaseAudioContext, seconds = 1.8): ConvolverNode {
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * seconds);
  const ir = ctx.createBuffer(2, len, sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
  }
  const conv = ctx.createConvolver();
  conv.buffer = ir;
  return conv;
}

let noiseBuf: AudioBuffer | null = null;
function noise(ctx: BaseAudioContext): AudioBuffer {
  if (noiseBuf && noiseBuf.sampleRate === ctx.sampleRate) return noiseBuf;
  const b = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  noiseBuf = b;
  return b;
}

export function playPluck(ctx: BaseAudioContext, bank: PluckBank, dest: AudioNode, midi: number, when: number, gain: number, length: number): void {
  const src = ctx.createBufferSource();
  const { buffer, rate } = bank.get(midi);
  src.buffer = buffer;
  src.playbackRate.value = rate;
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, when);
  // Damp the string when the chord changes (palm/fret release).
  const end = when + Math.max(0.15, length);
  g.gain.setTargetAtTime(0, end, 0.06);
  src.connect(g).connect(dest);
  src.start(when);
  src.stop(end + 0.4);
}

/** Lead "voice": two oscillators, vibrato after the attack, soft low-pass. */
export function playVoice(ctx: BaseAudioContext, dest: AudioNode, midi: number, when: number, dur: number, gain = 0.22): void {
  const f = midiToFreq(midi);
  const o1 = ctx.createOscillator();
  const o2 = ctx.createOscillator();
  o1.type = 'triangle';
  o2.type = 'sine';
  o1.frequency.setValueAtTime(f, when);
  o2.frequency.setValueAtTime(f * 2, when);
  const vib = ctx.createOscillator();
  const vibGain = ctx.createGain();
  vib.frequency.value = 5.3;
  vibGain.gain.setValueAtTime(0, when);
  vibGain.gain.linearRampToValueAtTime(f * 0.006, when + Math.min(0.35, dur * 0.6));
  vib.connect(vibGain);
  vibGain.connect(o1.frequency);
  vibGain.connect(o2.frequency);
  const mix2 = ctx.createGain();
  mix2.gain.value = 0.18;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 2600;
  lp.Q.value = 0.7;
  const env = ctx.createGain();
  const attack = 0.03;
  const release = 0.09;
  const end = when + Math.max(0.08, dur);
  env.gain.setValueAtTime(0.0001, when);
  env.gain.exponentialRampToValueAtTime(gain, when + attack);
  env.gain.setTargetAtTime(gain * 0.78, when + attack, 0.12);
  env.gain.setTargetAtTime(0.0001, end - release * 0.5, release / 3);
  o1.connect(lp);
  o2.connect(mix2).connect(lp);
  lp.connect(env).connect(dest);
  for (const o of [o1, o2, vib]) {
    o.start(when);
    o.stop(end + 0.3);
  }
}

export function playBass(ctx: BaseAudioContext, dest: AudioNode, midi: number, when: number, dur: number, gain = 0.32): void {
  const o = ctx.createOscillator();
  o.type = 'triangle';
  o.frequency.value = midiToFreq(midi);
  const sub = ctx.createOscillator();
  sub.type = 'sine';
  sub.frequency.value = midiToFreq(midi);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 700;
  const env = ctx.createGain();
  const end = when + Math.max(0.1, dur);
  env.gain.setValueAtTime(0.0001, when);
  env.gain.exponentialRampToValueAtTime(gain, when + 0.012);
  env.gain.setTargetAtTime(gain * 0.55, when + 0.02, 0.18);
  env.gain.setTargetAtTime(0.0001, end, 0.05);
  o.connect(lp);
  sub.connect(lp);
  lp.connect(env).connect(dest);
  o.start(when);
  sub.start(when);
  o.stop(end + 0.3);
  sub.stop(end + 0.3);
}

export function playKick(ctx: BaseAudioContext, dest: AudioNode, when: number, gain = 0.6): void {
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.frequency.setValueAtTime(130, when);
  o.frequency.exponentialRampToValueAtTime(42, when + 0.12);
  g.gain.setValueAtTime(gain, when);
  g.gain.exponentialRampToValueAtTime(0.001, when + 0.28);
  o.connect(g).connect(dest);
  o.start(when);
  o.stop(when + 0.3);
}

export function playSnare(ctx: BaseAudioContext, dest: AudioNode, when: number, gain = 0.28): void {
  const n = ctx.createBufferSource();
  n.buffer = noise(ctx);
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 1900;
  bp.Q.value = 0.8;
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, when);
  g.gain.exponentialRampToValueAtTime(0.001, when + 0.18);
  n.connect(bp).connect(g).connect(dest);
  n.start(when);
  n.stop(when + 0.2);
  const tone = ctx.createOscillator();
  const tg = ctx.createGain();
  tone.frequency.value = 185;
  tg.gain.setValueAtTime(gain * 0.6, when);
  tg.gain.exponentialRampToValueAtTime(0.001, when + 0.08);
  tone.connect(tg).connect(dest);
  tone.start(when);
  tone.stop(when + 0.1);
}

export function playHat(ctx: BaseAudioContext, dest: AudioNode, when: number, gain = 0.08): void {
  const n = ctx.createBufferSource();
  n.buffer = noise(ctx);
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 7500;
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, when);
  g.gain.exponentialRampToValueAtTime(0.001, when + 0.05);
  n.connect(hp).connect(g).connect(dest);
  n.start(when);
  n.stop(when + 0.06);
}

export function playClick(ctx: BaseAudioContext, dest: AudioNode, when: number, accent: boolean): void {
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.frequency.value = accent ? 1760 : 1320;
  g.gain.setValueAtTime(0.25, when);
  g.gain.exponentialRampToValueAtTime(0.001, when + 0.05);
  o.connect(g).connect(dest);
  o.start(when);
  o.stop(when + 0.06);
}
