// Look-ahead scheduler that plays a Timeline: guitar (recorded samples, or the
// Karplus-Strong synth as fallback) through the chosen picking pattern, the sung
// melody line, bass, light drums and an optional count-in. One AudioContext per page.
import { getPattern, roleNotes } from '@shared/music/patterns.ts';
import { mod12, parseChord, TUNINGS } from '@shared/music/theory.ts';
import { getPrefs, type GuitarSound, type PreviewMode } from '../soundPrefs.ts';
import { accompany, voicingFor } from './accompaniment.ts';
import { SampleBank, type SampledInstrument } from './samples.ts';
import { makeReverb, playBass, playClick, playHat, playKick, playSnare, playVoice, PluckBank } from './synth.ts';
import type { Timeline } from './timeline.ts';

export { voicingFor } from './accompaniment.ts';

export type Track = 'guitar' | 'melody' | 'bass' | 'drums';

export interface MixState {
  guitar: number;
  melody: number;
  bass: number;
  drums: number;
}

export const DEFAULT_MIX: MixState = { guitar: 0.9, melody: 0.8, bass: 0.55, drums: 0.4 };

const LOOKAHEAD_S = 0.15;
const TICK_MS = 25;

let sharedCtx: AudioContext | null = null;
export function audioContext(): AudioContext {
  if (!sharedCtx) sharedCtx = new AudioContext({ latencyHint: 'interactive' });
  return sharedCtx;
}

// Sample banks are shared by every player on the page.
const banks = new Map<SampledInstrument, SampleBank>();
function bank(instrument: SampledInstrument): SampleBank {
  let b = banks.get(instrument);
  if (!b) {
    b = new SampleBank(audioContext(), instrument);
    banks.set(instrument, b);
  }
  return b;
}

/** Start loading samples ahead of time (e.g. when a song opens). */
export function preloadSounds(guitar: GuitarSound = getPrefs().guitar): Promise<boolean> {
  const loads: Promise<boolean>[] = [bank('bass-acoustic').load()];
  if (guitar !== 'synth') loads.push(bank(guitar).load());
  return Promise.all(loads).then((r) => r.every(Boolean));
}

export class SongPlayer {
  private ctx = audioContext();
  private pluck = new PluckBank(this.ctx);
  private master: GainNode;
  private buses: Record<Track, GainNode>;
  private reverb: ConvolverNode;
  private timeline: Timeline | null = null;
  private timer: number | null = null;
  private startTime = 0;
  private startBeat = 0;
  private scheduledTo = 0;
  private tempoScale = 1;
  private mix: MixState = { ...DEFAULT_MIX };
  private muted: Record<Track, boolean> = { guitar: false, melody: false, bass: false, drums: true };
  private tuning = TUNINGS.Standard;
  loop: { from: number; to: number } | null = null;
  playing = false;
  countIn = false;
  onEnd?: () => void;

  constructor() {
    const ctx = this.ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.9;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 3;
    this.master.connect(comp).connect(ctx.destination);
    this.reverb = makeReverb(ctx);
    const wet = ctx.createGain();
    wet.gain.value = 0.14;
    this.reverb.connect(wet).connect(this.master);
    this.buses = { guitar: ctx.createGain(), melody: ctx.createGain(), bass: ctx.createGain(), drums: ctx.createGain() };
    for (const t of Object.keys(this.buses) as Track[]) {
      this.buses[t].connect(this.master);
      if (t === 'guitar' || t === 'melody') this.buses[t].connect(this.reverb);
    }
    this.applyMix();
  }

  load(timeline: Timeline, tuningName = 'Standard'): void {
    const wasPlaying = this.playing;
    const at = this.position();
    this.stopScheduling();
    this.timeline = timeline;
    this.tuning = TUNINGS[tuningName] ?? TUNINGS.Standard;
    void preloadSounds();
    if (wasPlaying) void this.play(Math.min(at, timeline.totalBeats));
  }

  get tempo(): number {
    return (this.timeline?.tempo ?? 100) * this.tempoScale;
  }

  setTempoScale(scale: number): void {
    const at = this.position();
    this.tempoScale = Math.min(1.5, Math.max(0.5, scale));
    if (this.playing) {
      this.stopScheduling();
      void this.play(at);
    }
  }

  setMix(track: Track, value: number): void {
    this.mix[track] = value;
    this.applyMix();
  }

  setMuted(track: Track, muted: boolean): void {
    this.muted[track] = muted;
    this.applyMix();
  }

  getMuted(): Record<Track, boolean> {
    return { ...this.muted };
  }

  private applyMix(): void {
    const now = this.ctx.currentTime;
    for (const t of Object.keys(this.buses) as Track[]) {
      this.buses[t].gain.setTargetAtTime(this.muted[t] ? 0 : this.mix[t], now, 0.02);
    }
  }

  private beatToTime(beat: number): number {
    return this.startTime + ((beat - this.startBeat) * 60) / this.tempo;
  }

  position(): number {
    if (!this.playing) return this.startBeat;
    return this.startBeat + ((this.ctx.currentTime - this.startTime) * this.tempo) / 60;
  }

  async play(fromBeat?: number): Promise<void> {
    if (!this.timeline) return;
    if (this.ctx.state !== 'running') await this.ctx.resume();
    // Give samples a moment on the very first play; fall back to the synth if slow.
    await Promise.race([preloadSounds(), new Promise((r) => setTimeout(r, 1500))]);
    const tl = this.timeline;
    const from = fromBeat ?? this.startBeat;
    this.startBeat = from >= tl.totalBeats ? 0 : from;
    let lead = 0.08;
    if (this.countIn) {
      const secPerBeat = 60 / this.tempo;
      for (let i = 0; i < tl.bpb; i++) playClick(this.ctx, this.master, this.ctx.currentTime + lead + i * secPerBeat, i === 0);
      lead += tl.bpb * secPerBeat;
    }
    this.startTime = this.ctx.currentTime + lead;
    this.scheduledTo = this.startBeat;
    this.playing = true;
    this.tick();
    this.timer = window.setInterval(() => this.tick(), TICK_MS);
  }

  pause(): void {
    if (!this.playing) return;
    this.startBeat = Math.max(0, this.position());
    this.stopScheduling();
  }

  stop(): void {
    this.stopScheduling();
    this.startBeat = this.loop?.from ?? 0;
  }

  seek(beat: number): void {
    const was = this.playing;
    this.stopScheduling();
    this.startBeat = Math.max(0, beat);
    if (was) void this.play(this.startBeat);
  }

  private stopScheduling(): void {
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
    this.playing = false;
    const now = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setTargetAtTime(0, now, 0.02);
    this.master.gain.setTargetAtTime(0.9, now + 0.12, 0.01);
    this.rebuildBuses();
  }

  /** Swap in fresh buses so nodes already scheduled on the old ones fall silent. */
  private rebuildBuses(): void {
    for (const t of Object.keys(this.buses) as Track[]) {
      this.buses[t].disconnect();
      const g = this.ctx.createGain();
      g.connect(this.master);
      if (t === 'guitar' || t === 'melody') g.connect(this.reverb);
      this.buses[t] = g;
    }
    this.applyMix();
  }

  private tick(): void {
    const tl = this.timeline;
    if (!tl || !this.playing) return;
    const horizonBeat = this.startBeat + ((this.ctx.currentTime + LOOKAHEAD_S - this.startTime) * this.tempo) / 60;
    const end = this.loop ? Math.min(this.loop.to, tl.totalBeats) : tl.totalBeats;
    const to = Math.min(horizonBeat, end);
    if (to > this.scheduledTo) {
      this.schedule(this.scheduledTo, to);
      this.scheduledTo = to;
    }
    if (this.position() >= end) {
      if (this.loop) {
        const from = this.loop.from;
        this.stopScheduling();
        void this.play(from);
      } else {
        this.stopScheduling();
        this.startBeat = 0;
        this.onEnd?.();
      }
    }
  }

  /** Play one guitar string: recorded sample when loaded, synth otherwise. */
  private string(dest: AudioNode, midi: number, when: number, gain: number, ringSec: number): void {
    const sound = getPrefs().guitar;
    const sample = sound === 'synth' ? null : bank(sound).get(midi);
    const src = this.ctx.createBufferSource();
    if (sample) {
      src.buffer = sample.buffer;
      src.playbackRate.value = sample.rate;
    } else {
      const k = this.pluck.get(midi);
      src.buffer = k.buffer;
      src.playbackRate.value = k.rate;
      gain *= 0.9;
    }
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, when);
    const end = when + Math.max(0.15, ringSec);
    // Damp the string when the next chord takes over.
    g.gain.setTargetAtTime(0, end, 0.07);
    src.connect(g).connect(dest);
    src.start(when);
    src.stop(end + 0.5);
  }

  private bassNote(midi: number, when: number, durSec: number): void {
    const sample = bank('bass-acoustic').get(midi);
    if (!sample) return playBass(this.ctx, this.buses.bass, midi, when, durSec);
    const src = this.ctx.createBufferSource();
    src.buffer = sample.buffer;
    src.playbackRate.value = sample.rate;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.75, when);
    g.gain.setTargetAtTime(0, when + durSec, 0.06);
    src.connect(g).connect(this.buses.bass);
    src.start(when);
    src.stop(when + durSec + 0.4);
  }

  private schedule(from: number, to: number): void {
    const tl = this.timeline!;
    const secPerBeat = 60 / this.tempo;
    const swing = tl.feel === 'swing' || tl.feel === 'shuffle';

    for (const c of tl.chords) {
      if (c.beat + c.dur <= from || c.beat >= to) continue;
      // Guitar through the pattern.
      const picked = getPattern(c.picking).kind === 'pick';
      for (const e of accompany(c, tl, this.tuning)) {
        if (e.beat < from || e.beat >= to) continue;
        let when = this.beatToTime(e.beat) + e.roll * (picked ? 0.006 : 0.011);
        if (swing && e.offbeat) when += secPerBeat * 0.16;
        this.string(this.buses.guitar, e.midi, when, 0.2 * e.velocity, e.ring * secPerBeat);
      }
      // Bass on beat 1 (and the middle of 4/4 bars): root or slash bass.
      const p = parseChord(c.chord);
      if (!p) continue;
      const bassMidi = 36 + mod12(p.bassPc ?? p.rootPc);
      const fifthMidi = bassMidi + 7 > 50 ? bassMidi - 5 : bassMidi + 7;
      for (let b = Math.ceil(c.beat); b < c.beat + c.dur; b++) {
        if (b < from || b >= to) continue;
        const inBar = ((b % tl.bpb) + tl.bpb) % tl.bpb;
        const isOne = inBar === 0 || b === c.beat;
        const isMid = tl.bpb === 4 && inBar === 2;
        if (!isOne && !isMid) continue;
        this.bassNote(isMid && b !== c.beat ? fifthMidi : bassMidi, this.beatToTime(b), secPerBeat * (isMid ? 1.8 : 1.9));
      }
    }

    for (const n of tl.notes) {
      if (n.beat < from || n.beat >= to) continue;
      playVoice(this.ctx, this.buses.melody, n.midi, this.beatToTime(n.beat), n.dur * secPerBeat);
    }

    for (let e = Math.ceil(from * 2); e < to * 2; e++) {
      const beat = e / 2;
      const inBar = ((beat % tl.bpb) + tl.bpb) % tl.bpb;
      let when = this.beatToTime(beat);
      const off = e % 2 === 1;
      if (swing && off) when += secPerBeat * 0.16;
      const halfTime = tl.feel === 'half-time' || tl.feel === 'ballad';
      if (tl.bpb === 3) {
        if (inBar === 0) playKick(this.ctx, this.buses.drums, when);
        if (!off && inBar !== 0) playHat(this.ctx, this.buses.drums, when, 0.07);
        if (tl.timeSignature[1] === 8 && inBar === 1.5) playSnare(this.ctx, this.buses.drums, when, 0.18);
        continue;
      }
      if (inBar === 0 || (!halfTime && inBar === 2)) playKick(this.ctx, this.buses.drums, when);
      if (halfTime ? inBar === 2 : inBar === 1 || inBar === 3) playSnare(this.ctx, this.buses.drums, when);
      if (!halfTime || !off) playHat(this.ctx, this.buses.drums, when, off ? 0.05 : 0.08);
    }
  }

  /** Audition one chord: a strum, an arpeggio, or each string in turn. */
  async preview(chord: string, mode: PreviewMode = getPrefs().preview): Promise<void> {
    if (this.ctx.state !== 'running') await this.ctx.resume();
    await Promise.race([preloadSounds(), new Promise((r) => setTimeout(r, 800))]);
    const voicing = voicingFor(chord, this.tuning);
    const now = this.ctx.currentTime + 0.03;
    if (mode === 'strum') {
      voicing.forEach((m, i) => this.string(this.master, m, now + i * 0.018, 0.24, 2.2));
      return;
    }
    if (mode === 'strings') {
      voicing.forEach((m, i) => this.string(this.master, m, now + i * 0.42, 0.26, 0.9));
      return;
    }
    const p = parseChord(chord);
    const roles = roleNotes(voicing, p ? (p.bassPc ?? p.rootPc) : mod12(voicing[0]));
    const order = [roles.B, roles.A, roles['3'], roles['2'], roles['1'], roles['2'], roles['3']].filter((m): m is number => m !== undefined);
    order.forEach((m, i) => this.string(this.master, m, now + i * 0.16, 0.24, 2 - i * 0.16));
  }

  /** Kept for callers that only want a strum. */
  strum(chord: string): Promise<void> {
    return this.preview(chord, 'strum');
  }

  dispose(): void {
    this.stopScheduling();
    for (const t of Object.keys(this.buses) as Track[]) this.buses[t].disconnect();
    this.reverb.disconnect();
    this.master.disconnect();
  }
}
