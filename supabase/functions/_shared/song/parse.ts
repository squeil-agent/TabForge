// Tab text -> SongDoc, so any tab (imported, transcribed or hand-edited) can be
// played back and exported. Timing is inferred: one bar per chord on a lyric line,
// bar lines respected on instrumental lines.
import { chordTokens, inlineSectionHeader, isChordLine, isSectionHeader } from '../music/chordTokens.ts';
import { parseChord, parseKey, transposeChord } from '../music/theory.ts';
import { wordColumns } from './render.ts';
import { beatsPerBar, type SectionType, type SongDoc, type SongLine, type SongSection } from './types.ts';

function header(content: string, name: string): string | undefined {
  const m = new RegExp(`^\\s*${name}\\s*:\\s*(.+)$`, 'im').exec(content);
  return m?.[1].trim();
}

function sectionTypeOf(label: string): SectionType {
  const l = label.toLowerCase();
  if (l.includes('pre')) return 'pre-chorus';
  if (l.includes('post')) return 'post-chorus';
  if (l.includes('chorus') || l.includes('refrain')) return 'chorus';
  if (l.includes('bridge')) return 'bridge';
  if (l.includes('intro')) return 'intro';
  if (l.includes('outro') || l.includes('coda') || l.includes('tag')) return 'outro';
  if (l.includes('solo')) return 'solo';
  if (l.includes('interlude') || l.includes('instrumental')) return 'interlude';
  if (l.includes('hook')) return 'hook';
  if (l.includes('breakdown')) return 'breakdown';
  return 'verse';
}

const DEFAULT_MELODY: Record<SectionType, SongSection['melody']> = {
  intro: { register: 'mid', contour: 'flat', density: 'sparse' },
  verse: { register: 'low', contour: 'arch', density: 'medium' },
  'pre-chorus': { register: 'mid', contour: 'rising', density: 'medium' },
  chorus: { register: 'high', contour: 'arch', density: 'medium' },
  'post-chorus': { register: 'high', contour: 'falling', density: 'sparse' },
  bridge: { register: 'mid', contour: 'valley', density: 'sparse' },
  hook: { register: 'high', contour: 'flat', density: 'busy' },
  interlude: { register: 'mid', contour: 'flat', density: 'sparse' },
  solo: { register: 'high', contour: 'arch', density: 'busy' },
  breakdown: { register: 'low', contour: 'flat', density: 'sparse' },
  outro: { register: 'mid', contour: 'falling', density: 'sparse' },
};

export function defaultMelodyFor(type: SectionType): SongSection['melody'] {
  return { ...DEFAULT_MELODY[type] };
}

/** Bars on an instrumental chord line: "| G . . . | D |" or "G  D  Em  C". */
function barLine(line: string, bpb: number): SongLine {
  const chords: SongLine['chords'] = [];
  const bars = line.includes('|') ? line.split('|').filter((b) => b.trim()) : [line];
  for (const bar of bars) {
    const toks = chordTokens(bar);
    const parts = bar.trim().split(/\s+/);
    const repeat = /x(\d+)/i.exec(bar);
    const times = repeat ? Math.min(8, Number(repeat[1])) : 1;
    if (!toks.length) continue;
    if (!line.includes('|')) {
      // No bar lines: one bar per chord, times any length mark ("Bm7*2").
      for (let r = 0; r < times; r++) for (const t of toks) chords.push({ chord: t.text, word: 0, beats: bpb * (t.len ?? 1) });
      continue;
    }
    // Dots or slashes after a chord extend it; otherwise split the bar evenly.
    const slots = parts.filter((p) => !/^x\d+$/i.test(p));
    const per = bpb / Math.max(1, slots.length);
    for (let r = 0; r < times; r++) {
      let current: SongLine['chords'][number] | null = null;
      for (const p of slots) {
        if (/^[./%-]+$/.test(p) && current) current.beats += per;
        else {
          const tok = toks.find((t) => t.text + (t.mark ?? '') === p.replace(/[[\]()]|[,;]+$/g, ''));
          if (tok) {
            current = { chord: tok.text, word: 0, beats: per * (tok.len ?? 1) };
            chords.push(current);
          }
        }
      }
    }
  }
  return { lyric: '', chords };
}

function lyricLine(chordLine: string, lyric: string, bpb: number): SongLine {
  const toks = chordTokens(chordLine);
  const cols = wordColumns(lyric);
  const chords = toks.map((t) => {
    // Word under (or just after) the chord's first column.
    let word = cols.findIndex((c, i) => t.start < (cols[i + 1] ?? Infinity) && t.start >= c - 1);
    if (word < 0) word = t.start < (cols[0] ?? 0) ? 0 : cols.length - 1;
    return { chord: t.text, word: Math.max(0, word), beats: bpb };
  });
  // Normal length is a bar per chord (half a bar when a line has many), times any length mark.
  const normal = chords.length > 4 ? bpb / 2 : bpb;
  chords.forEach((c, i) => (c.beats = normal * (toks[i].len ?? 1)));
  // Keep word order monotonic.
  for (let i = 1; i < chords.length; i++) if (chords[i].word < chords[i - 1].word) chords[i].word = chords[i - 1].word;
  return { lyric: lyric.trimEnd(), chords };
}

/**
 * Parse a tab. Chord names in the result are concert pitch (shapes + capo).
 * Lyric lines without chords inherit the last chord for one bar so playback keeps going.
 */
export function parseTab(content: string, fallbackTitle = 'Untitled'): SongDoc {
  return parseTabWithMap(content, fallbackTitle).doc;
}

/**
 * Same as parseTab, plus where each parsed line sits in the text:
 * lineMap[section][line] = text line indices (chord line, then lyric line if any).
 */
export function parseTabWithMap(content: string, fallbackTitle = 'Untitled'): { doc: SongDoc; lineMap: number[][][] } {
  const where = new Map<SongLine, number[]>();
  const title = header(content, 'Title') ?? fallbackTitle;
  const tempo = Math.min(220, Math.max(40, Number(/(\d{2,3})/.exec(header(content, 'Tempo') ?? '')?.[1] ?? 96)));
  const timeM = /(\d+)\s*\/\s*(\d+)/.exec(header(content, 'Time') ?? content.match(/Time:\s*\d+\s*\/\s*\d+/)?.[0] ?? '');
  const timeSignature: [number, number] = timeM ? [Number(timeM[1]), Number(timeM[2])] : [4, 4];
  const capo = Math.min(12, Math.max(0, Number(/(\d+)/.exec(header(content, 'Capo') ?? '0')?.[1] ?? 0)));
  const bpb = beatsPerBar({ timeSignature });

  const sections: SongSection[] = [];
  const state: { current: SongSection | null } = { current: null };
  const ensure = (label: string): SongSection => {
    const type = sectionTypeOf(label);
    const s: SongSection = { id: `s${sections.length + 1}`, type, label, melody: defaultMelodyFor(type), lines: [] };
    sections.push(s);
    state.current = s;
    return s;
  };

  const lines = content.split('\n');
  let lastChord = 'C';
  let inBody = false;
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];
    if (/^\s*playing notes\s*:/i.test(line)) break;
    // "Intro Bm7, Gmaj7": start the section, then read the rest as a chord line.
    const inline = inlineSectionHeader(line);
    if (inline) {
      ensure(inline.label);
      inBody = true;
      line = inline.rest;
    }
    if (isSectionHeader(line)) {
      ensure(line.replace(/[[\]:]/g, '').trim());
      inBody = true;
      continue;
    }
    if (!line.trim() || /^\s*[A-Za-z][A-Za-z ]*:\s/.test(line)) continue;
    if (isChordLine(line)) {
      inBody = true;
      const next = lines[i + 1] ?? '';
      const sec = state.current ?? ensure(sections.length ? 'Verse' : 'Intro');
      if (next.trim() && /[A-Za-z]/.test(next) && !isChordLine(next) && !isSectionHeader(next) && !/^\s*[A-Za-z][A-Za-z ]*:\s/.test(next)) {
        const l = lyricLine(line, next, bpb);
        sec.lines.push(l);
        where.set(l, [i, i + 1]);
        lastChord = l.chords[l.chords.length - 1]?.chord ?? lastChord;
        i++;
      } else {
        const l = barLine(line, bpb);
        if (l.chords.length) {
          sec.lines.push(l);
          where.set(l, [i]);
          lastChord = l.chords[l.chords.length - 1].chord;
        }
      }
      continue;
    }
    // Plain lyric line (no chord above it).
    if (/[A-Za-z]/.test(line) && (inBody || state.current)) {
      const sec = state.current ?? ensure('Verse');
      const l: SongLine = { lyric: line.trim(), chords: [{ chord: lastChord, word: 0, beats: bpb * 2 }] };
      sec.lines.push(l);
      where.set(l, [i]);
    }
  }

  const keyText = header(content, 'Key')?.replace(/\(.*$/, '').trim();
  // Shapes are written relative to the capo; the doc stores concert pitch.
  if (capo) {
    for (const s of sections) for (const l of s.lines) for (const c of l.chords) c.chord = transposeChord(c.chord, capo);
  }
  // Without a Key: header, guess from the first chord (its root, minor if it is minor).
  const first = parseChord(sections.flatMap((s) => s.lines.flatMap((l) => l.chords))[0]?.chord ?? '');
  const guessed = first ? first.root + (['m', 'm7', 'm6', 'm9', 'm11', 'madd9'].includes(first.quality) ? 'm' : '') : 'C';
  const key = keyText && parseKey(keyText) ? keyText : guessed;

  const kept = sections.filter((s) => s.lines.length);
  const strum = bpb === 3 ? 'D-DUDU' : bpb === 6 ? 'D-DU-UD-DU-U' : 'D-DU-UDU';
  const doc: SongDoc = {
    version: 1,
    title,
    key,
    tempo,
    timeSignature,
    feel: 'straight',
    strum,
    capo,
    hook: '',
    sections: kept,
  };
  return { doc, lineMap: kept.map((s) => s.lines.map((l) => where.get(l) ?? [])) };
}
