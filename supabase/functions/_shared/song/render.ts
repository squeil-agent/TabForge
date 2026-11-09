// SongDoc -> chord-over-lyric tab text. The text is what users read, edit and export;
// the SongDoc stays alongside it for playback and notation.
import { lengthMark } from '../music/chordTokens.ts';
import { transposeChord, parseKey, keySpelling } from '../music/theory.ts';
import { words } from '../music/lyrics.ts';
import { beatsPerBar, type SongDoc, type SongLine, type SongSection } from './types.ts';

/** Column of each word's first character in a lyric line. */
export function wordColumns(lyric: string): number[] {
  const cols: number[] = [];
  const re = /\S+/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(lyric))) {
    if (/[A-Za-z0-9]/.test(m[0])) cols.push(m.index);
  }
  return cols;
}

function shapeName(chord: string, capo: number, spelling: 'sharps' | 'flats'): string {
  return capo ? transposeChord(chord, -capo, spelling) : transposeChord(chord, 0, spelling);
}

/** Place chord names over a lyric line, never overlapping. */
export function renderChordLine(line: SongLine, capo: number, spelling: 'sharps' | 'flats', bpb?: number): string {
  const cols = wordColumns(line.lyric);
  // A chord longer or shorter than normal carries a length mark ("G*2"), so the text alone
  // plays the same as the doc. Normal: a bar each, half a bar when a line has many chords.
  const normal = bpb ? (line.chords.length > 4 ? bpb / 2 : bpb) : 0;
  let out = '';
  for (const hit of line.chords) {
    const name = shapeName(hit.chord, capo, spelling) + (normal ? lengthMark(hit.beats / normal) : '');
    const want = cols.length ? cols[Math.min(Math.max(hit.word, 0), cols.length - 1)] : out.length;
    const col = out.length === 0 ? want : Math.max(want, out.length + 1);
    out = out.padEnd(col, ' ') + name;
  }
  return out;
}

/** Instrumental lines as bars: "| G . . . | D . . . |". */
export function renderBars(line: SongLine, bpb: number, capo: number, spelling: 'sharps' | 'flats'): string {
  const cells: string[] = [];
  let beatInBar = 0;
  let bar = '';
  for (const hit of line.chords) {
    let remaining = hit.beats;
    let first = true;
    while (remaining > 0) {
      const take = Math.min(remaining, bpb - beatInBar);
      const name = first ? shapeName(hit.chord, capo, spelling) : '.';
      bar += (bar ? ' ' : '') + name + ' .'.repeat(Math.max(0, Math.round(take) - 1));
      first = false;
      remaining -= take;
      beatInBar += take;
      if (beatInBar >= bpb - 1e-6) {
        cells.push(bar);
        bar = '';
        beatInBar = 0;
      }
    }
  }
  if (bar) cells.push(bar);
  return cells.length ? `| ${cells.join(' | ')} |` : '';
}

function strumDisplay(strum: string): string {
  return strum.split('').join(' ');
}

export interface RenderOptions {
  artist?: string;
  /** Prefer flat or sharp spelling; defaults to the key's own spelling. */
  spelling?: 'sharps' | 'flats';
}

function uniqueInOrder(xs: string[]): string[] {
  const seen = new Set<string>();
  return xs.filter((x) => (seen.has(x) ? false : (seen.add(x), true)));
}

export function sectionHeader(section: SongSection): string {
  return `[${section.label}]`;
}

export function renderSong(doc: SongDoc, opts: RenderOptions = {}): string {
  const key = parseKey(doc.key);
  const spelling = opts.spelling ?? (key ? keySpelling(key) : 'sharps');
  const bpb = beatsPerBar(doc);
  const shapesUsed = uniqueInOrder(doc.sections.flatMap((s) => s.lines.flatMap((l) => l.chords.map((c) => shapeName(c.chord, doc.capo, spelling)))));
  const lines: string[] = [];
  lines.push(`Title: ${doc.title}`);
  if (opts.artist) lines.push(`Artist: ${opts.artist}`);
  lines.push(`Key: ${doc.key}${doc.capo ? ` (capo ${doc.capo}, shapes in ${transposeChord(doc.key.replace(/\s.*$/, ''), -doc.capo, spelling)})` : ''}`);
  lines.push(`Tempo: ${doc.tempo} BPM  |  Time: ${doc.timeSignature[0]}/${doc.timeSignature[1]}  |  Feel: ${doc.feel}`);
  lines.push('Tuning: Standard');
  lines.push(`Capo: ${doc.capo}`);
  lines.push(`Strum: ${strumDisplay(doc.strum)}   (one bar, eighth notes: D = down, U = up, - = miss)`);
  lines.push(`Chords used: ${shapesUsed.join(' ')}`);
  lines.push(`SONG STRUCTURE: ${doc.sections.map((s) => s.label.replace(/\s+\d+$/, '')).join(' - ')}`);
  lines.push('');

  for (const section of doc.sections) {
    lines.push(sectionHeader(section));
    for (const line of section.lines) {
      if (!line.lyric.trim()) {
        const bars = renderBars(line, bpb, doc.capo, spelling);
        if (bars) lines.push(bars);
        continue;
      }
      lines.push(renderChordLine(line, doc.capo, spelling, bpb));
      lines.push(line.lyric);
    }
    lines.push('');
  }

  if (doc.notes?.length) {
    lines.push('Playing Notes:');
    for (const n of doc.notes) lines.push(`- ${n}`);
  }
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
}

/** Total words sung in the song (for stats). */
export function songWordCount(doc: SongDoc): number {
  return doc.sections.reduce((n, s) => n + s.lines.reduce((m, l) => m + words(l.lyric).length, 0), 0);
}
