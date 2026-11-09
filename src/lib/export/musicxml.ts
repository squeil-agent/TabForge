// MusicXML 4.0 partwise export: a Voice part (melody, lyrics, chord symbols) and a
// Guitar part (block chords, treble 8vb). Grid: 4 divisions per quarter note.
import { keyFifths, keySpelling, noteName, parseChord, parseKey, QUALITIES, type Key } from '@shared/music/theory.ts';
import { voicingFor } from '../playback/engine.ts';
import type { Timeline } from '../playback/timeline.ts';

const DIV = 4;
const TYPES: Record<number, [string, boolean]> = {
  1: ['16th', false], 2: ['eighth', false], 3: ['eighth', true], 4: ['quarter', false],
  6: ['quarter', true], 8: ['half', false], 12: ['half', true], 16: ['whole', false],
};
const SIZES = [16, 12, 8, 6, 4, 3, 2, 1];

/** Split a duration (divisions) into notatable pieces. */
function pieces(d: number): number[] {
  const out: number[] = [];
  let left = d;
  while (left > 0) {
    const p = SIZES.find((s) => s <= left) ?? 1;
    out.push(p);
    left -= p;
  }
  return out;
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function pitchXml(midi: number, spelling: 'sharps' | 'flats'): string {
  const name = noteName(midi, spelling);
  const step = name[0];
  const alter = name.length > 1 ? (name[1] === '#' ? 1 : -1) : 0;
  // B# / Cb never occur with this spelling, so the octave comes straight from MIDI.
  const octave = Math.floor(midi / 12) - 1;
  return `<pitch><step>${step}</step>${alter ? `<alter>${alter}</alter>` : ''}<octave>${octave}</octave></pitch>`;
}

function harmonyXml(chord: string, spelling: 'sharps' | 'flats'): string {
  const p = parseChord(chord);
  if (!p) return '';
  const root = noteName(p.rootPc, spelling);
  const q = QUALITIES[p.quality];
  const alter = (n: string) => (n.length > 1 ? `<root-alter>${n[1] === '#' ? 1 : -1}</root-alter>` : '');
  let xml = `<harmony><root><root-step>${root[0]}</root-step>${alter(root)}</root><kind text="${esc(q.suffix)}">${q.xmlKind}</kind>`;
  if (p.bassPc !== undefined && p.bassPc !== p.rootPc) {
    const b = noteName(p.bassPc, spelling);
    xml += `<bass><bass-step>${b[0]}</bass-step>${b.length > 1 ? `<bass-alter>${b[1] === '#' ? 1 : -1}</bass-alter>` : ''}</bass>`;
  }
  for (const d of q.xmlDegrees ?? []) {
    xml += `<degree><degree-value>${d.value}</degree-value><degree-alter>${d.alter}</degree-alter><degree-type>${d.type}</degree-type></degree>`;
  }
  return `${xml}</harmony>`;
}

interface Seg {
  start: number; // divisions from song start
  dur: number;
  midi: number | null; // null = rest
  syl?: string;
  sylType?: 'single' | 'begin' | 'middle' | 'end';
  tieStart?: boolean;
  tieStop?: boolean;
}

/** Split segments at every boundary in `cuts` (bar lines, chord changes), tying notes. */
function splitAt(segs: Seg[], cuts: Set<number>): Seg[] {
  const out: Seg[] = [];
  for (const s of segs) {
    const inner = [...cuts].filter((c) => c > s.start && c < s.start + s.dur).sort((a, b) => a - b);
    let from = s.start;
    const bounds = [...inner, s.start + s.dur];
    bounds.forEach((to, i) => {
      const first = i === 0;
      const last = i === bounds.length - 1;
      out.push({
        start: from,
        dur: to - from,
        midi: s.midi,
        syl: first ? s.syl : undefined,
        sylType: first ? s.sylType : undefined,
        tieStop: s.midi !== null && (!first || s.tieStop),
        tieStart: s.midi !== null && (!last || s.tieStart),
      });
      from = to;
    });
  }
  return out;
}

function noteXml(seg: Seg, piece: number, firstPiece: boolean, lastPiece: boolean, spelling: 'sharps' | 'flats', chordTone = false): string {
  const [type, dotted] = TYPES[piece];
  if (seg.midi === null) return `<note><rest/><duration>${piece}</duration><voice>1</voice><type>${type}</type>${dotted ? '<dot/>' : ''}</note>`;
  const tieStop = seg.tieStop || !firstPiece;
  const tieStart = seg.tieStart || !lastPiece;
  let x = `<note>${chordTone ? '<chord/>' : ''}${pitchXml(seg.midi, spelling)}<duration>${piece}</duration>`;
  if (tieStop) x += '<tie type="stop"/>';
  if (tieStart) x += '<tie type="start"/>';
  x += `<voice>1</voice><type>${type}</type>${dotted ? '<dot/>' : ''}`;
  if (tieStop || tieStart) x += `<notations>${tieStop ? '<tied type="stop"/>' : ''}${tieStart ? '<tied type="start"/>' : ''}</notations>`;
  if (seg.syl && firstPiece && !chordTone) {
    x += `<lyric number="1"><syllabic>${seg.sylType ?? 'single'}</syllabic><text>${esc(seg.syl.replace(/-$/, ''))}</text></lyric>`;
  }
  return `${x}</note>`;
}

export function exportMusicXml(tl: Timeline, title: string, keyText: string, composer?: string): string {
  const key: Key = parseKey(keyText) ?? { tonicPc: 0, mode: 'major' };
  const spelling = keySpelling(key);
  const measureDiv = tl.bpb * DIV;
  const total = Math.max(measureDiv, Math.ceil((tl.totalBeats * DIV) / measureDiv) * measureDiv);
  const q = (beats: number) => Math.round(beats * DIV);

  // Melody segments: notes and filling rests.
  const notes = [...tl.notes].sort((a, b) => a.beat - b.beat);
  const segs: Seg[] = [];
  let cursor = 0;
  let prevSyl = '';
  for (let i = 0; i < notes.length; i++) {
    const n = notes[i];
    const start = q(n.beat);
    const nextStart = i + 1 < notes.length ? q(notes[i + 1].beat) : total;
    if (start < cursor) continue; // overlapping note after quantising: drop
    if (start > cursor) segs.push({ start: cursor, dur: start - cursor, midi: null });
    const dur = Math.max(1, Math.min(q(n.dur), nextStart - start));
    const cont = prevSyl.endsWith('-');
    const sylType: Seg['sylType'] = n.syl?.endsWith('-') ? (cont ? 'middle' : 'begin') : cont ? 'end' : 'single';
    segs.push({ start, dur, midi: n.midi, syl: n.syl, sylType });
    prevSyl = n.syl ?? '';
    cursor = start + dur;
  }
  if (cursor < total) segs.push({ start: cursor, dur: total - cursor, midi: null });

  const barCuts = new Set<number>();
  for (let b = measureDiv; b < total; b += measureDiv) barCuts.add(b);
  const chordStarts = new Map<number, string>();
  for (const c of tl.chords) chordStarts.set(q(c.beat), c.chord);
  const cuts = new Set([...barCuts, ...chordStarts.keys()]);
  const voiceSegs = splitAt(segs, cuts);

  // Guitar segments: one block chord per chord span.
  const gSegs: (Seg & { chord: string })[] = [];
  for (const c of tl.chords) gSegs.push({ start: q(c.beat), dur: Math.max(1, q(c.dur)), midi: 0, chord: c.chord });
  const guitarSplit = splitAt(gSegs, barCuts).map((s) => ({ ...s, chord: findChordAt(gSegs, s.start) ?? "C" }));

  const measures = total / measureDiv;
  const fifths = keyFifths(key);
  const mode = key.mode === 'minor' ? 'minor' : key.mode;
  const attrs = (clef: string) =>
    `<attributes><divisions>${DIV}</divisions><key><fifths>${fifths}</fifths><mode>${mode}</mode></key><time><beats>${tl.timeSignature[0]}</beats><beat-type>${tl.timeSignature[1]}</beat-type></time>${clef}</attributes>`;

  let voice = '';
  let guitar = '';
  for (let m = 0; m < measures; m++) {
    const mStart = m * measureDiv;
    const mEnd = mStart + measureDiv;
    let vx = `<measure number="${m + 1}">`;
    let gx = `<measure number="${m + 1}">`;
    if (m === 0) {
      vx += attrs('<clef><sign>G</sign><line>2</line></clef>');
      vx += `<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${tl.tempo}</per-minute></metronome></direction-type><sound tempo="${tl.tempo}"/></direction>`;
      gx += attrs('<clef><sign>G</sign><line>2</line><clef-octave-change>-1</clef-octave-change></clef>');
    }
    const section = tl.sections.find((s) => q(s.beat) === mStart);
    if (section) vx += `<direction placement="above"><direction-type><rehearsal>${esc(section.label)}</rehearsal></direction-type></direction>`;
    for (const s of voiceSegs.filter((x) => x.start >= mStart && x.start < mEnd)) {
      const chord = chordStarts.get(s.start);
      if (chord) vx += harmonyXml(chord, spelling);
      const ps = pieces(s.dur);
      ps.forEach((p, i) => (vx += noteXml(s, p, i === 0, i === ps.length - 1, spelling)));
    }
    let gCursor = mStart;
    for (const s of guitarSplit.filter((x) => x.start >= mStart && x.start < mEnd)) {
      if (s.start > gCursor) pieces(s.start - gCursor).forEach((p) => (gx += noteXml({ start: 0, dur: p, midi: null }, p, true, true, spelling)));
      const chordNotes = voicingFor(s.chord).map((v) => v + 12); // written an octave up (treble 8vb)
      const ps = pieces(s.dur);
      ps.forEach((p, i) => {
        chordNotes.forEach((midi, k) => {
          gx += noteXml({ ...s, midi, syl: undefined }, p, i === 0, i === ps.length - 1, spelling, k > 0);
        });
      });
      gCursor = s.start + s.dur;
    }
    if (gCursor < mEnd) pieces(mEnd - Math.max(gCursor, mStart)).forEach((p) => (gx += noteXml({ start: 0, dur: p, midi: null }, p, true, true, spelling)));
    voice += `${vx}</measure>`;
    guitar += `${gx}</measure>`;
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">
<score-partwise version="4.0">
<work><work-title>${esc(title)}</work-title></work>
<identification>${composer ? `<creator type="composer">${esc(composer)}</creator>` : ''}<encoding><software>TabForge</software></encoding></identification>
<part-list>
<score-part id="P1"><part-name>Voice</part-name></score-part>
<score-part id="P2"><part-name>Guitar</part-name><score-instrument id="P2-I1"><instrument-name>Acoustic Guitar</instrument-name></score-instrument><midi-instrument id="P2-I1"><midi-program>26</midi-program></midi-instrument></score-part>
</part-list>
<part id="P1">${voice}</part>
<part id="P2">${guitar}</part>
</score-partwise>
`;
}

function findChordAt(segs: (Seg & { chord: string })[], at: number): string | undefined {
  return segs.find((s) => at >= s.start && at < s.start + s.dur)?.chord;
}
