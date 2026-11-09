// Standard MIDI File (type 1) from a Timeline: tempo map, strummed guitar,
// melody with UTF-8 lyric events, and bass. 480 ticks per quarter note.
import { parseChord, mod12 } from '@shared/music/theory.ts';
import { accompany } from '../playback/accompaniment.ts';
import type { Timeline } from '../playback/timeline.ts';

const PPQ = 480;
const enc = new TextEncoder();

function vlq(n: number): number[] {
  let v = Math.max(0, Math.round(n));
  const bytes = [v & 0x7f];
  while ((v >>= 7)) bytes.unshift((v & 0x7f) | 0x80);
  return bytes;
}

function u32(n: number): number[] {
  return [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
}

interface Ev {
  tick: number;
  order: number; // note-offs before note-ons at the same tick
  bytes: number[];
}

function meta(type: number, data: number[]): number[] {
  return [0xff, type, ...vlq(data.length), ...data];
}

function textMeta(type: number, text: string): number[] {
  // Byte length, not string length, so non-ASCII text stays intact.
  return meta(type, [...enc.encode(text)]);
}

function track(events: Ev[], name: string): number[] {
  events.sort((a, b) => a.tick - b.tick || a.order - b.order);
  const body: number[] = [...vlq(0), ...textMeta(0x03, name)];
  let last = 0;
  for (const e of events) {
    body.push(...vlq(e.tick - last), ...e.bytes);
    last = e.tick;
  }
  body.push(...vlq(0), 0xff, 0x2f, 0x00);
  return [0x4d, 0x54, 0x72, 0x6b, ...u32(body.length), ...body];
}

function note(events: Ev[], ch: number, midi: number, startTick: number, durTicks: number, vel: number) {
  const m = Math.max(0, Math.min(127, Math.round(midi)));
  events.push({ tick: startTick, order: 1, bytes: [0x90 | ch, m, vel] });
  events.push({ tick: startTick + Math.max(1, durTicks), order: 0, bytes: [0x80 | ch, m, 0] });
}

export function exportMidi(tl: Timeline, title: string): Uint8Array {
  const toTick = (beats: number) => Math.round(beats * PPQ);

  // Track 0: tempo + time signature + title.
  const conductor: Ev[] = [];
  const usPerBeat = Math.round(60_000_000 / tl.tempo);
  conductor.push({ tick: 0, order: 0, bytes: textMeta(0x01, title) });
  conductor.push({ tick: 0, order: 0, bytes: meta(0x51, [(usPerBeat >> 16) & 0xff, (usPerBeat >> 8) & 0xff, usPerBeat & 0xff]) });
  const [num, den] = tl.timeSignature;
  conductor.push({ tick: 0, order: 0, bytes: meta(0x58, [num, Math.log2(den), 24, 8]) });
  for (const s of tl.sections) conductor.push({ tick: toTick(s.beat), order: 0, bytes: textMeta(0x06, s.label) });

  // Guitar (ch 0, steel acoustic): the same pattern the player uses.
  const guitar: Ev[] = [{ tick: 0, order: 0, bytes: [0xc0, 25] }];
  for (const c of tl.chords) {
    for (const e of accompany(c, tl)) {
      note(guitar, 0, e.midi, toTick(e.beat) + e.roll * 10, Math.max(1, toTick(e.ring) - e.roll * 10), Math.round(40 + 55 * e.velocity));
    }
    guitar.push({ tick: toTick(c.beat), order: 0, bytes: textMeta(0x01, c.chord) });
  }

  // Melody (ch 1, choir aahs) with lyric events per syllable.
  const melody: Ev[] = [{ tick: 0, order: 0, bytes: [0xc1, 52] }];
  for (const n of tl.notes) {
    if (n.syl) melody.push({ tick: toTick(n.beat), order: 1, bytes: textMeta(0x05, n.syl.endsWith('-') ? n.syl : `${n.syl} `) });
    note(melody, 1, n.midi, toTick(n.beat), toTick(n.dur), 88);
  }

  // Bass (ch 2, acoustic bass).
  const bass: Ev[] = [{ tick: 0, order: 0, bytes: [0xc2, 32] }];
  for (const c of tl.chords) {
    const p = parseChord(c.chord);
    if (!p) continue;
    const root = 36 + mod12(p.bassPc ?? p.rootPc);
    for (let b = 0; b < c.dur; b += tl.bpb === 4 ? 2 : tl.bpb) note(bass, 2, root, toTick(c.beat + b), toTick(Math.min(2, c.dur - b)), 84);
  }

  const tracks = [track(conductor, title), track(guitar, 'Guitar'), track(melody, 'Melody'), track(bass, 'Bass')];
  const header = [0x4d, 0x54, 0x68, 0x64, ...u32(6), 0, 1, 0, tracks.length, (PPQ >> 8) & 0xff, PPQ & 0xff];
  return new Uint8Array([...header, ...tracks.flat()]);
}
