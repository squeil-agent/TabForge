// Recorded instrument samples (FluidR3_GM, CC BY 3.0 — see public/samples/ATTRIBUTION.md).
// One MP3 per note is fetched and decoded on first use; missing notes are pitched
// from the nearest sample.

export type SampledInstrument = 'guitar-steel' | 'guitar-nylon' | 'bass-acoustic';

interface Manifest {
  instruments: Record<string, { label: string; notes: number[] }>;
}

let manifestPromise: Promise<Manifest | null> | null = null;
function manifest(): Promise<Manifest | null> {
  manifestPromise ??= fetch(`${import.meta.env.BASE_URL}samples/manifest.json`)
    .then((r) => (r.ok ? (r.json() as Promise<Manifest>) : null))
    .catch(() => null);
  return manifestPromise;
}

export class SampleBank {
  private buffers = new Map<number, AudioBuffer>();
  private loading: Promise<boolean> | null = null;
  ready = false;

  constructor(private ctx: BaseAudioContext, readonly instrument: SampledInstrument) {}

  /** Load every note of the instrument. Resolves false if samples are unavailable. */
  load(): Promise<boolean> {
    this.loading ??= (async () => {
      const m = await manifest();
      const notes = m?.instruments[this.instrument]?.notes;
      if (!notes?.length) return false;
      const base = `${import.meta.env.BASE_URL}samples/${this.instrument}/`;
      const results = await Promise.allSettled(
        notes.map(async (midi) => {
          const res = await fetch(`${base}${midi}.mp3`);
          if (!res.ok) throw new Error(`sample ${midi}: ${res.status}`);
          const buf = await this.ctx.decodeAudioData(await res.arrayBuffer());
          this.buffers.set(midi, buf);
        }),
      );
      this.ready = results.some((r) => r.status === 'fulfilled');
      return this.ready;
    })();
    return this.loading;
  }

  /** Buffer and playback rate for a MIDI note, or null if nothing is loaded. */
  get(midi: number): { buffer: AudioBuffer; rate: number } | null {
    if (!this.buffers.size) return null;
    const exact = this.buffers.get(midi);
    if (exact) return { buffer: exact, rate: 1 };
    let best = -1;
    for (const m of this.buffers.keys()) if (best < 0 || Math.abs(m - midi) < Math.abs(best - midi)) best = m;
    return { buffer: this.buffers.get(best)!, rate: Math.pow(2, (midi - best) / 12) };
  }
}
