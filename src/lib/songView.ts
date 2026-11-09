// How a stored song is shown, played and exported.
//
// Stored tab text is written in chord SHAPES for the capo in its "Capo:" header.
// The SongDoc keeps CONCERT pitch. In the viewer:
//   transpose t  -> the song sounds t semitones higher (chord names change)
//   capo c       -> where the player puts the capo (shapes change, sound does not)
//   shapes shown = stored shapes + headerCapo + t - c
import { transposeContent } from '@shared/music/chordTokens.ts';
import { keySpelling, parseKey, transposeChord, type Spelling } from '@shared/music/theory.ts';
import { hashString } from '@shared/song/melody.ts';
import { fillMissingMelody } from '@shared/song/melody.ts';
import { parseTab } from '@shared/song/parse.ts';
import type { SongDoc } from '@shared/song/types.ts';
import { exportMidi } from './export/midi.ts';
import { exportMusicXml } from './export/musicxml.ts';
import { download, exportAsciiTab, exportText, fileSlug } from './export/text.ts';
import { buildTimeline } from './playback/timeline.ts';

export function headerCapo(content: string): number {
  const m = /^\s*capo\s*:\s*(?:fret\s*)?(\d+)/im.exec(content);
  return m ? Math.min(12, Number(m[1])) : 0;
}

export function contentHash(content: string): number {
  return hashString(content.replace(/\r\n/g, '\n').trimEnd());
}

/**
 * The doc to play for a tab. If the saved text still matches the doc, use the doc.
 * Otherwise rebuild from the text, carrying over melody for lines that did not change.
 */
export function docForTab(content: string, title: string, saved: SongDoc | null | undefined): SongDoc {
  const parsed = parseTab(content, title);
  // A saved doc is reused while the text is unchanged, unless it was read by an older,
  // stricter chord reader and is missing chords the text has (then it is rebuilt).
  if (saved && saved.sourceHash === contentHash(content) && chordCount(saved) >= chordCount(parsed)) return saved;
  if (!saved) return parsed;
  const melodies = new Map<string, NonNullable<SongDoc['sections'][number]['lines'][number]['melody']>>();
  for (const s of saved.sections) {
    for (const l of s.lines) {
      if (l.melody?.length) melodies.set(`${l.lyric.trim()}|${l.chords.map((c) => `${c.chord}:${c.beats}`).join(' ')}`, l.melody);
    }
  }
  let carried = 0;
  for (const s of parsed.sections) {
    for (const l of s.lines) {
      const m = melodies.get(`${l.lyric.trim()}|${l.chords.map((c) => `${c.chord}:${c.beats}`).join(' ')}`);
      if (m) {
        l.melody = m;
        carried++;
      }
    }
  }
  const out: SongDoc = {
    ...parsed,
    tempo: saved.tempo,
    feel: saved.feel,
    strum: saved.strum.length === parsed.strum.length ? saved.strum : parsed.strum,
    hook: saved.hook,
    theme: saved.theme,
    picking: saved.picking,
    notes: saved.notes,
    melodySeed: saved.melodySeed,
  };
  // Section patterns follow their section label.
  const sectionPicking = new Map(saved.sections.filter((s) => s.picking).map((s) => [s.label, s.picking!]));
  for (const s of out.sections) if (sectionPicking.has(s.label)) s.picking = sectionPicking.get(s.label);
  // Songs that had a tune keep one: new or edited lines get fresh melody.
  if (carried > 0) fillMissingMelody(out);
  return out;
}

function chordCount(doc: SongDoc): number {
  return doc.sections.reduce((n, s) => n + s.lines.reduce((m, l) => m + l.chords.length, 0), 0);
}

/** Prepare a doc for saving next to its tab text. */
export function syncDoc(content: string, title: string, saved: SongDoc | null | undefined): SongDoc {
  const doc = docForTab(content, title, saved);
  return { ...doc, sourceHash: contentHash(content) };
}

export interface ViewSettings {
  transpose: number;
  capo: number;
}

function displaySpelling(keyText: string, semis: number): Spelling {
  const k = parseKey(keyText);
  if (!k) return 'sharps';
  return keySpelling({ ...k, tonicPc: (k.tonicPc + semis + 1200) % 12 });
}

/** Tab text as the player should read it with the chosen transpose and capo. */
export function displayContent(content: string, keyText: string, view: ViewSettings): string {
  const stored = headerCapo(content);
  const shift = stored + view.transpose - view.capo;
  const spelling = displaySpelling(keyText, view.transpose);
  let out = shift ? transposeContent(content, shift, spelling) : content;
  if (view.capo !== stored || view.transpose) {
    out = out.replace(/^(\s*capo\s*:\s*).*$/im, `$1${view.capo}`);
    if (view.transpose) {
      out = out.replace(/^(\s*key\s*:\s*)([A-G][#b]?m?)(.*)$/im, (_m, a: string, k: string) => `${a}${transposeChord(k, view.transpose, spelling)}${view.capo ? ` (capo ${view.capo})` : ''}`);
    }
  }
  return out;
}

export function soundingKey(keyText: string, transpose: number): string {
  const root = /^([A-G][#b]?)(.*)$/.exec(keyText.trim());
  if (!root) return keyText;
  return transposeChord(root[1], transpose, displaySpelling(keyText, transpose)) + root[2];
}

export type ExportFormat = 'text' | 'ascii' | 'midi' | 'musicxml';

export const EXPORT_FORMATS: { value: ExportFormat; label: string; hint: string }[] = [
  { value: 'text', label: 'Text', hint: 'Chord sheet (.txt)' },
  { value: 'ascii', label: 'ASCII tab', hint: 'Chord shapes as tablature (.txt)' },
  { value: 'midi', label: 'MIDI', hint: 'Guitar, melody, bass (.mid)' },
  { value: 'musicxml', label: 'MusicXML', hint: 'For MuseScore, Sibelius… (.musicxml)' },
];

export interface ExportInput {
  title: string;
  content: string;
  doc: SongDoc;
  view: ViewSettings;
  copyrightNotice?: string | null;
  author?: string | null;
}

export function exportSong(format: ExportFormat, input: ExportInput): void {
  const slug = fileSlug(input.title);
  const shown = displayContent(input.content, input.doc.key, input.view);
  const textInput = { title: input.title, content: shown, copyrightNotice: input.copyrightNotice, transpose: input.view.transpose, capo: input.view.capo };
  if (format === 'text') return download(`${slug}_tab.txt`, exportText(textInput), 'text/plain;charset=utf-8');
  if (format === 'ascii') return download(`${slug}_ascii_tab.txt`, exportAsciiTab(textInput), 'text/plain;charset=utf-8');
  const tl = buildTimeline(input.doc, { transpose: input.view.transpose });
  if (!tl.chords.length) throw new Error('This tab has no chords to export');
  if (format === 'midi') return download(`${slug}.mid`, exportMidi(tl, input.title) as Uint8Array<ArrayBuffer>, 'audio/midi');
  return download(`${slug}.musicxml`, exportMusicXml(tl, input.title, soundingKey(input.doc.key, input.view.transpose), input.author ?? undefined), 'application/vnd.recordare.musicxml+xml');
}
