// Downloads the sampled instruments TabForge plays and writes one MP3 per note to
// public/samples/<instrument>/<midi>.mp3 plus a manifest.
//
// Source: FluidR3_GM by Frank Wen, Creative Commons Attribution 3.0
// (https://creativecommons.org/licenses/by/3.0/), as packaged by
// midi-js-soundfonts (https://github.com/gleitz/midi-js-soundfonts).
//
// The source files are JavaScript wrappers. They are never executed: only the
// base64 MP3 payloads are pulled out with a strict pattern.
//
// Usage: node scripts/fetch-samples.mjs
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'samples');
const BASE = 'https://gleitz.github.io/midi-js-soundfonts/FluidR3_GM';

// MIDI ranges kept: guitar E2 (40) to C6 (84); bass E1 (28) to G3 (55).
const INSTRUMENTS = [
  { id: 'guitar-steel', source: 'acoustic_guitar_steel', lo: 40, hi: 84, label: 'Steel-string acoustic' },
  { id: 'guitar-nylon', source: 'acoustic_guitar_nylon', lo: 40, hi: 84, label: 'Nylon-string classical' },
  { id: 'bass-acoustic', source: 'acoustic_bass', lo: 28, hi: 55, label: 'Acoustic bass' },
];

const PC = { C: 0, Db: 1, D: 2, Eb: 3, E: 4, F: 5, Gb: 6, G: 7, Ab: 8, A: 9, Bb: 10, B: 11 };
const ENTRY = /"([A-G]b?)(\d)"\s*:\s*"data:audio\/(?:mp3|mpeg);base64,([A-Za-z0-9+/=]+)"/g;

const manifest = { source: 'FluidR3_GM (Frank Wen), CC BY 3.0, via midi-js-soundfonts', instruments: {} };

for (const inst of INSTRUMENTS) {
  const url = `${BASE}/${inst.source}-mp3.js`;
  process.stdout.write(`${inst.id}: downloading ${url}\n`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const text = await res.text();
  const dir = join(ROOT, inst.id);
  await mkdir(dir, { recursive: true });
  const notes = [];
  let bytes = 0;
  for (const m of text.matchAll(ENTRY)) {
    const midi = (Number(m[2]) + 1) * 12 + PC[m[1]];
    if (midi < inst.lo || midi > inst.hi) continue;
    const buf = Buffer.from(m[3], 'base64');
    // Every payload must be an MP3 (ID3 tag or MPEG frame sync).
    const isMp3 = (buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0);
    if (!isMp3) throw new Error(`${inst.id} ${m[1]}${m[2]}: payload is not an MP3`);
    await writeFile(join(dir, `${midi}.mp3`), buf);
    notes.push(midi);
    bytes += buf.length;
  }
  if (notes.length < inst.hi - inst.lo + 1) throw new Error(`${inst.id}: expected ${inst.hi - inst.lo + 1} notes, found ${notes.length}`);
  notes.sort((a, b) => a - b);
  manifest.instruments[inst.id] = { label: inst.label, notes };
  process.stdout.write(`  ${notes.length} notes, ${(bytes / 1024).toFixed(0)} KB\n`);
}

await writeFile(join(ROOT, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
await writeFile(
  join(ROOT, 'ATTRIBUTION.md'),
  `# Instrument samples\n\nThe guitar and bass samples in this folder come from **FluidR3_GM** by Frank Wen,\nlicensed under Creative Commons Attribution 3.0 (https://creativecommons.org/licenses/by/3.0/).\nThey were converted to per-note MP3 files from midi-js-soundfonts by Benjamin Gleitzman\n(https://github.com/gleitz/midi-js-soundfonts). No changes were made to the audio.\n\nRegenerate with: \`node scripts/fetch-samples.mjs\`\n`,
);
process.stdout.write('done\n');
