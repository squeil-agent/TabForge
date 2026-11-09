// Plain-text and ASCII-tab exports. One implementation, shared by viewer and editor.
import { getChordShape } from '@shared/music/chordLibrary.ts';
import { chordTokens, isSectionHeader } from '@shared/music/chordTokens.ts';

export interface TextExportInput {
  title: string;
  content: string;
  copyrightNotice?: string | null;
  /** Semitones the sound was moved from the original. */
  transpose?: number;
  /** Capo fret the shown shapes assume. */
  capo?: number;
}

export function fileSlug(title: string): string {
  return (title || 'song').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'song';
}

function headerLines(input: TextExportInput): string[] {
  const out = [input.title, '='.repeat(Math.max(4, input.title.length))];
  if (input.transpose) out.push(`Transposed: ${input.transpose > 0 ? '+' : ''}${input.transpose} semitones`);
  if (input.capo) out.push(`Capo: fret ${input.capo} (chords below are the shapes you play)`);
  if (input.copyrightNotice) out.push(input.copyrightNotice);
  out.push('');
  return out;
}

/** Remove header lines that the export header already states. */
function bodyOf(content: string): string {
  return content
    .split('\n')
    .filter((l) => !/^\s*(title|capo)\s*:/i.test(l))
    .join('\n')
    .trim();
}

export function exportText(input: TextExportInput): string {
  return [...headerLines(input), bodyOf(input.content), ''].join('\n');
}

const STRING_NAMES = ['E', 'B', 'G', 'D', 'A', 'E'];

/** Six-line tab block of chord shapes, one column per chord. */
function tabBlock(chords: string[]): string[] {
  const rows = STRING_NAMES.map((n) => `${n}|`);
  for (const chord of chords) {
    const shape = getChordShape(chord);
    const cells = shape
      ? [...shape.frets].reverse().map((f) => (f === null ? 'x' : String(f)))
      : ['-', '-', '-', '-', '-', '-'];
    const w = Math.max(chord.length, ...cells.map((c) => c.length)) + 2;
    for (let s = 0; s < 6; s++) rows[s] += `-${cells[s].padEnd(w - 1, '-')}`;
  }
  return rows.map((r) => `${r}|`);
}

/**
 * ASCII tab: every chord line becomes a six-string tab block showing the shapes,
 * with the chord names above and the lyric below.
 */
export function exportAsciiTab(input: TextExportInput): string {
  const out = headerLines(input);
  out.push('Chord shapes written as tablature (high E on top).', '');
  const lines = bodyOf(input.content).split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const toks = chordTokens(line);
    if (isSectionHeader(line)) {
      out.push('', line.trim());
      continue;
    }
    if (!toks.length) {
      if (line.trim()) out.push(line);
      continue;
    }
    const names = toks.map((t) => t.text);
    const block = tabBlock(names);
    // Chord name row aligned with the tab columns.
    let nameRow = '  ';
    for (const n of names) {
      const shape = getChordShape(n);
      const cells = shape ? shape.frets.map((f) => (f === null ? 'x' : String(f))) : ['-'];
      const w = Math.max(n.length, ...cells.map((c) => c.length)) + 2;
      nameRow += ` ${n.padEnd(w - 1)}`;
    }
    out.push(nameRow.trimEnd(), ...block);
    const next = lines[i + 1];
    if (next !== undefined && next.trim() && !chordTokens(next).length && !isSectionHeader(next)) {
      out.push(`  ${next.trim()}`);
      i++;
    }
    out.push('');
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n') + '\n';
}

export function download(filename: string, data: BlobPart, type: string): void {
  const blob = new Blob([data], { type });
  if (blob.size === 0) throw new Error('Export produced an empty file');
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
