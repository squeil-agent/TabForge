// Chord-line detection and column-preserving edits on chord-over-lyric text.
// Every tool that reads or rewrites chords in tab text goes through this file,
// so lyric words ("A", "Gonna", "Chorus") are never treated as chords.
import { canonicalChord, parseChord, transposeChord, type Spelling } from './theory.ts';

export interface ChordToken {
  /** The chord name, without any length mark. */
  text: string;
  start: number; // column of first character
  end: number; // column after last character (length mark included)
  /** Length mark as written, e.g. "*2" or "*1/2"; "" when the chord has its normal length. */
  mark?: string;
  /** Length as a multiple of the chord's normal length (1 when unmarked). */
  len?: number;
}

/**
 * Length marks: "Bm7*2" lasts twice as long as normal, "D*1/2" half as long, "G*1.5" one and a half.
 * Normal is one bar per chord (half a bar when a lyric line has more than four chords).
 */
const LENGTH_MARK = /^(.+?)\*(\d+(?:\.\d+)?|\d+\/\d+)$/;

export function splitLength(core: string): { chord: string; mark: string; len: number } {
  const m = LENGTH_MARK.exec(core);
  if (!m) return { chord: core, mark: '', len: 1 };
  const [a, b] = m[2].split('/').map(Number);
  const len = b ? a / b : a;
  if (!(len > 0 && len <= 16)) return { chord: core, mark: '', len: 1 };
  return { chord: m[1], mark: core.slice(m[1].length), len };
}

/** The mark for a length multiple: 1 -> "", 2 -> "*2", 0.5 -> "*1/2", 1.5 -> "*1.5". */
export function lengthMark(len: number): string {
  if (Math.abs(len - 1) < 1e-6) return '';
  for (const d of [2, 3, 4]) {
    const n = len * d;
    if (len < 1 && Math.abs(n - Math.round(n)) < 1e-6 && Math.round(n) === 1) return `*1/${d}`;
  }
  return `*${Number(len.toFixed(3))}`;
}

function chordCore(core: string): string | null {
  const { chord } = splitLength(core);
  return parseChord(chord) ? chord : null;
}

// Decorations allowed on a chord line besides chords.
const DECORATION = /^(\||\|\||:\||\|:|-+|\.+|\/|%|x\d+|\(x?\d+\)|\(|\)|N\.?C\.?|\*|~|>|,|\d+x)$/i;

export function isSectionHeader(line: string): boolean {
  return /^\s*\[[^\]]+\]\s*$/.test(line) || /^\s*(intro|verse|pre-?chorus|chorus|bridge|outro|hook|interlude|solo|instrumental|refrain|tag|coda)(\s*\d+)?\s*:?\s*$/i.test(line);
}

const INLINE_LABEL =
  /^(\s*(?:\[[^\]]+\]|(?:intro|verse|pre-?chorus|chorus|bridge|outro|hook|interlude|solo|instrumental|refrain|tag|coda)(?:\s*\d+)?)\s*[:\-–]?)\s+\S/i;

/**
 * A section label followed by chords on the same line, e.g. "Intro Bm7, Gmaj7" or
 * "[Solo] Em C". Returns the label and the line with the label blanked out (columns kept),
 * or null when the line is not of that form.
 */
export function inlineSectionHeader(line: string): { label: string; rest: string } | null {
  const m = INLINE_LABEL.exec(line);
  if (!m) return null;
  const rest = ' '.repeat(m[1].length) + line.slice(m[1].length);
  if (!isBareChordLine(rest)) return null;
  return { label: m[1].replace(/[[\]:\-–]/g, '').trim(), rest };
}

function splitTokens(line: string): ChordToken[] {
  const out: ChordToken[] = [];
  const re = /\S+/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line))) out.push({ text: m[0], start: m.index, end: m.index + m[0].length });
  return out;
}

/** Strip wrapping brackets/parentheses and list commas around chords, e.g. "(G)", "[Am]" or "Bm7,". */
function stripWrap(t: string): { core: string; lead: number; trail: number } {
  const m = /^([[(]*)(.*?)([\]),;]*)$/.exec(t)!;
  return { core: m[2], lead: m[1].length, trail: m[3].length };
}

/**
 * A chord line holds only chord tokens and bar decorations, with at least one chord.
 * Lines like "A man walks" fail because "man" is not a chord.
 */
export function isChordLine(line: string): boolean {
  if (!line.trim() || isSectionHeader(line)) return false;
  if (inlineSectionHeader(line)) return true;
  if (/^\s*[A-Za-z][A-Za-z ]*:\s/.test(line)) return false; // "Key: G", "Capo: 2"
  return isBareChordLine(line);
}

function isBareChordLine(line: string): boolean {
  let chords = 0;
  for (const tok of splitTokens(line)) {
    if (DECORATION.test(tok.text)) continue;
    const { core } = stripWrap(tok.text);
    if (core && chordCore(core)) {
      chords++;
      continue;
    }
    // Allow bar-wrapped chords like "|G" or "G|".
    const bare = tok.text.replace(/^\|+|\|+$/g, '');
    if (bare && chordCore(stripWrap(bare).core)) {
      chords++;
      continue;
    }
    return false;
  }
  return chords > 0;
}

/** Chord tokens on a chord line, with columns. Returns [] for non-chord lines. */
export function chordTokens(line: string): ChordToken[] {
  if (!isChordLine(line)) return [];
  const out: ChordToken[] = [];
  const body = inlineSectionHeader(line)?.rest ?? line;
  for (const tok of splitTokens(body)) {
    if (DECORATION.test(tok.text)) continue;
    let t = tok.text;
    let start = tok.start;
    const leadBars = /^\|+/.exec(t)?.[0].length ?? 0;
    t = t.slice(leadBars);
    start += leadBars;
    t = t.replace(/\|+$/, '');
    const { core, lead } = stripWrap(t);
    const { chord, mark, len } = splitLength(core);
    if (parseChord(chord)) out.push({ text: chord, start: start + lead, end: start + lead + core.length, mark, len });
  }
  return out;
}

/** All chords in a tab, in order of first appearance (canonical spelling preserved as written). */
export function chordsUsed(content: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const line of content.split('\n')) {
    for (const t of chordTokens(line)) {
      const canon = canonicalChord(t.text)!;
      if (!seen.has(canon)) {
        seen.add(canon);
        out.push(t.text);
      }
    }
  }
  return out;
}

/** Chord usage counts, most frequent first (ties keep first-appearance order). */
export function chordCounts(content: string): { chord: string; count: number }[] {
  const counts = new Map<string, { chord: string; count: number; first: number }>();
  let i = 0;
  for (const line of content.split('\n')) {
    for (const t of chordTokens(line)) {
      const canon = canonicalChord(t.text)!;
      const e = counts.get(canon);
      if (e) e.count++;
      else counts.set(canon, { chord: t.text, count: 1, first: i++ });
    }
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || a.first - b.first).map(({ chord, count }) => ({ chord, count }));
}

/**
 * Rebuild a chord line after replacing token texts, keeping each chord at its
 * original column where possible and always at least one space apart.
 */
function rebuild(line: string, tokens: ChordToken[], replacements: (string | null)[]): string {
  let out = '';
  let cursor = 0; // position in original line
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    const rep = replacements[i];
    // What sits between chords in the original (spaces, bar lines, brackets).
    let gap = line.slice(cursor, t.start);
    if (gap.trim() === '') {
      // Keep the chord on its original column; if an earlier chord grew, keep one space.
      gap = ' '.repeat(Math.max(out.length === 0 ? 0 : 1, t.start - out.length));
    }
    if (rep === null) {
      // Deleted: drop the token and its wrapping brackets; later chords keep their columns.
      if (gap.trim() !== '') out += gap.replace(/[[(]+\s*$/, '');
      cursor = t.end;
      while (line[cursor] === ']' || line[cursor] === ')') cursor++;
      continue;
    }
    // A chord keeps its length mark when it is renamed (transpose, replace).
    out += gap + rep + (t.mark ?? '');
    cursor = t.end;
  }
  out += line.slice(cursor);
  return out.replace(/\s+$/, '');
}

function mapChordLines(content: string, fn: (line: string, tokens: ChordToken[]) => string): string {
  return content
    .split('\n')
    .map((line) => {
      const tokens = chordTokens(line);
      return tokens.length ? fn(line, tokens) : line;
    })
    .join('\n');
}

export function transposeContent(content: string, semitones: number, spelling: Spelling = 'sharps'): string {
  if (semitones % 12 === 0) return content;
  return mapChordLines(content, (line, tokens) => rebuild(line, tokens, tokens.map((t) => transposeChord(t.text, semitones, spelling))));
}

function sameChord(a: string, b: string): boolean {
  return canonicalChord(a) === canonicalChord(b);
}

export function countChord(content: string, chord: string): number {
  let n = 0;
  for (const line of content.split('\n')) n += chordTokens(line).filter((t) => sameChord(t.text, chord)).length;
  return n;
}

export function replaceChord(content: string, from: string, to: string): string {
  if (!parseChord(to)) throw new Error(`"${to}" is not a chord name`);
  return mapChordLines(content, (line, tokens) => rebuild(line, tokens, tokens.map((t) => (sameChord(t.text, from) ? to : t.text))));
}

export function deleteChord(content: string, chord: string): string {
  const out: string[] = [];
  for (const line of content.split('\n')) {
    const tokens = chordTokens(line);
    if (!tokens.length) {
      out.push(line);
      continue;
    }
    const next = rebuild(line, tokens, tokens.map((t) => (sameChord(t.text, chord) ? null : t.text)));
    // A chord line left with no chords (only bars or nothing) is dropped.
    if (next.replace(/[|\s:.-]/g, '') === '') continue;
    out.push(next);
  }
  return out.join('\n');
}

/**
 * Move every instance of a chord one column left or right.
 * A move is skipped where it would collide with a neighbour or pass the line start.
 */
export function shiftChord(content: string, chord: string, dir: -1 | 1): { content: string; moved: number; blocked: number } {
  let moved = 0;
  let blocked = 0;
  const next = mapChordLines(content, (line, tokens) => {
    let chars = line.split('');
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      if (!sameChord(t.text, chord)) continue;
      const res = moveToken(chars.join(''), tokens, i, dir);
      if (res) {
        chars = res.line.split('');
        tokens[i] = res.token;
        moved++;
      } else blocked++;
    }
    return chars.join('').replace(/\s+$/, '');
  });
  return { content: next, moved, blocked };
}

/** Move one token by one column. Returns null when blocked. */
export function moveToken(line: string, tokens: ChordToken[], index: number, dir: -1 | 1): { line: string; token: ChordToken } | null {
  const t = tokens[index];
  const newStart = t.start + dir;
  if (newStart < 0) return null;
  const prev = tokens[index - 1];
  const next = tokens[index + 1];
  if (dir === -1 && prev && newStart <= prev.end) return null; // keep one space
  if (dir === 1 && next && t.end + 1 >= next.start) return null;
  const padded = line.padEnd(t.end + 1, ' ');
  const before = padded.slice(0, t.start);
  const after = padded.slice(t.end);
  const written = t.text + (t.mark ?? '');
  let out: string;
  if (dir === 1) out = before + ' ' + written + after.slice(1);
  else out = before.slice(0, -1) + written + ' ' + after;
  return { line: out.replace(/\s+$/, ''), token: { ...t, start: newStart, end: newStart + written.length } };
}

/**
 * Set the length of one chord (the hit-th chord on text line lineIndex) as a multiple
 * of its normal length. Later chords on the line keep their columns where there is room.
 */
export function setChordLength(content: string, lineIndex: number, hit: number, len: number): string {
  const lines = content.split('\n');
  const line = lines[lineIndex];
  if (line === undefined) throw new Error('That line is not in the tab');
  const tokens = chordTokens(line);
  const t = tokens[hit];
  if (!t) throw new Error('That chord is not in the tab');
  const mark = lengthMark(len);
  const marked = tokens.map((x, i) => (i === hit ? { ...x, mark } : x));
  lines[lineIndex] = rebuild(line, marked, tokens.map((x) => x.text));
  return lines.join('\n');
}

/** Replace or insert the "Chords used:" header line. */
export function updateChordsUsedLine(content: string): string {
  const used = chordsUsed(content.split('\n').filter((l) => !/^\s*chords used\s*:/i.test(l)).join('\n'));
  const line = `Chords used: ${used.join(' ')}`;
  if (/^\s*chords used\s*:.*$/im.test(content)) return content.replace(/^\s*chords used\s*:.*$/im, line);
  return content;
}

/** Pairs of (chord line, lyric line) that the position editor can work on. */
export function chordLyricPairs(content: string): { chordLine: number; lyricLine: number }[] {
  const lines = content.split('\n');
  const out: { chordLine: number; lyricLine: number }[] = [];
  for (let i = 0; i < lines.length - 1; i++) {
    if (chordTokens(lines[i]).length && /[A-Za-z]/.test(lines[i + 1]) && !isChordLine(lines[i + 1]) && !isSectionHeader(lines[i + 1])) {
      out.push({ chordLine: i, lyricLine: i + 1 });
    }
  }
  return out;
}
