// Craft checks run on every generated song. The report is shown to the user as a
// "song health" panel, and hard failures trigger one automatic repair pass.
import { getChordShape } from '../music/chordLibrary.ts';
import { chordFitsKey, parseKey } from '../music/theory.ts';
import { checkRhymeScheme, findCliches, lineSyllables, words } from '../music/lyrics.ts';
import type { SongRequest } from './request.ts';
import type { SongDoc } from './types.ts';

export interface QualityCheck {
  id: string;
  label: string;
  ok: boolean;
  /** Hard failures are worth an automatic rewrite. */
  severity: 'hard' | 'soft';
  detail: string;
}

export interface QualityReport {
  score: number; // 0-100
  checks: QualityCheck[];
  hardFailures: QualityCheck[];
}

const LYRIC_TYPES = new Set(['verse', 'pre-chorus', 'chorus', 'post-chorus', 'bridge', 'hook']);

function normalizePart(p: string): string {
  return p.toLowerCase().replace(/^instrumental\s+/, '').replace(/\s+/g, '-').replace(/break$/, 'interlude');
}

export function qualityReport(doc: SongDoc, req: Pick<SongRequest, 'structure' | 'rhymeScheme'>): QualityReport {
  const checks: QualityCheck[] = [];
  const add = (c: QualityCheck) => checks.push(c);
  const key = parseKey(doc.key);
  const lyricSections = doc.sections.filter((s) => LYRIC_TYPES.has(s.type));
  const allLyric = lyricSections.flatMap((s) => s.lines.map((l) => l.lyric)).filter(Boolean);

  // Structure follows the request.
  const wanted = req.structure.map(normalizePart);
  const got = doc.sections.map((s) => s.type);
  const missing = [...new Set(wanted)].filter((w) => !got.includes(w as never));
  add({
    id: 'structure', label: 'Follows the requested structure', severity: missing.length ? 'hard' : 'soft',
    ok: missing.length === 0 && Math.abs(got.length - wanted.length) <= 2,
    detail: missing.length ? `Missing: ${missing.join(', ')}` : `${got.length} sections (asked for ${wanted.length})`,
  });

  // Chorus carries the hook and repeats.
  const choruses = doc.sections.filter((s) => s.type === 'chorus');
  if (wanted.includes('chorus')) {
    const hookWords = words(doc.hook || doc.title).map((w) => w.toLowerCase().replace(/[^a-z']/g, '')).filter((w) => w.length > 2);
    const chorusText = choruses.map((c) => c.lines.map((l) => l.lyric).join(' ')).join(' ').toLowerCase();
    const hits = hookWords.filter((w) => chorusText.includes(w)).length;
    const hookOk = hookWords.length === 0 || hits / hookWords.length >= 0.6;
    add({ id: 'hook', label: 'Chorus is built on the hook', severity: hookOk ? 'soft' : 'hard', ok: hookOk, detail: hookOk ? `“${doc.hook || doc.title}” is in the chorus` : 'The hook/title does not appear in the chorus' });
    const sameChorus = choruses.length < 2 || choruses.every((c) => c.lines[0]?.lyric === choruses[0].lines[0]?.lyric);
    add({ id: 'chorus-repeat', label: 'Choruses repeat (singable on first listen)', severity: 'soft', ok: sameChorus, detail: sameChorus ? 'Each chorus opens the same way' : 'Choruses change their opening line' });
  }

  // Verses tell different things.
  const verses = doc.sections.filter((s) => s.type === 'verse');
  const verseOpeners = verses.map((v) => v.lines[0]?.lyric.toLowerCase() ?? '');
  const distinctVerses = new Set(verseOpeners).size === verseOpeners.length;
  add({ id: 'verses-advance', label: 'Each verse moves the story on', severity: distinctVerses ? 'soft' : 'hard', ok: distinctVerses, detail: distinctVerses ? `${verses.length} distinct verses` : 'Two verses start with the same line' });

  // Rhyme scheme.
  if (!['None', 'Random'].includes(req.rhymeScheme)) {
    let pairs = 0;
    let good = 0;
    let weak = 0;
    for (const s of lyricSections) {
      const lyr = s.lines.map((l) => l.lyric).filter(Boolean);
      const scheme = req.rhymeScheme === 'Partial' ? 'ABAB' : req.rhymeScheme;
      for (const r of checkRhymeScheme(lyr, scheme)) {
        pairs++;
        if (r.strength === 'perfect') good++;
        else if (r.strength === 'slant') weak++;
      }
    }
    const ratio = pairs ? (good + weak * 0.7) / pairs : 1;
    const target = req.rhymeScheme === 'Partial' ? 0.4 : 0.6;
    add({
      id: 'rhyme', label: `Rhymes follow ${req.rhymeScheme}`, severity: 'soft', ok: ratio >= target,
      detail: pairs ? `${good} strong + ${weak} slant of ${pairs} rhyme pairs` : 'No rhyme pairs to check',
    });
  }

  // Singable line lengths and balanced pairs.
  const sylls = allLyric.map(lineSyllables);
  const tooLong = sylls.filter((n) => n > 14).length;
  add({ id: 'line-length', label: 'Lines are singable (≤ 14 syllables)', severity: tooLong > 3 ? 'hard' : 'soft', ok: tooLong === 0, detail: tooLong ? `${tooLong} long line(s)` : `${Math.min(...sylls, 99)}–${Math.max(...sylls, 0)} syllables per line` });
  let unbalanced = 0;
  for (const s of lyricSections) {
    const n = s.lines.map((l) => lineSyllables(l.lyric));
    for (let i = 0; i + 1 < n.length; i += 2) if (Math.abs(n[i] - n[i + 1]) > 4) unbalanced++;
  }
  add({ id: 'prosody', label: 'Paired lines have matching length', severity: 'soft', ok: unbalanced <= 1, detail: unbalanced ? `${unbalanced} uneven pair(s)` : 'Line pairs scan evenly' });

  // Originality.
  const cliches = findCliches(allLyric.join('\n'));
  add({ id: 'cliche', label: 'Avoids clichés', severity: cliches.length > 2 ? 'hard' : 'soft', ok: cliches.length === 0, detail: cliches.length ? `Found: ${cliches.join('; ')}` : 'No stock phrases found' });
  const allWords = allLyric.flatMap((l) => words(l).map((w) => w.toLowerCase().replace(/[^a-z']/g, ''))).filter((w) => w.length > 3);
  const variety = allWords.length ? new Set(allWords).size / allWords.length : 1;
  add({ id: 'variety', label: 'Fresh, varied wording', severity: 'soft', ok: variety >= 0.45, detail: `${Math.round(variety * 100)}% distinct content words` });

  // Harmony.
  const chords = doc.sections.flatMap((s) => s.lines.flatMap((l) => l.chords.map((c) => c.chord)));
  if (key && chords.length) {
    const fit = chords.reduce((n, c) => n + chordFitsKey(c, key), 0) / chords.length;
    add({ id: 'key-fit', label: `Chords sit in ${doc.key}`, severity: fit < 0.5 ? 'hard' : 'soft', ok: fit >= 0.75, detail: `${Math.round(fit * 100)}% of chord changes fit the key` });
  }
  const noShape = [...new Set(chords)].filter((c) => !getChordShape(c));
  add({ id: 'diagrams', label: 'Every chord has a diagram', severity: 'soft', ok: noShape.length === 0, detail: noShape.length ? `No shape: ${noShape.join(', ')}` : `${new Set(chords).size} chords, all with diagrams` });
  const sectionsWithMovement = lyricSections.filter((s) => new Set(s.lines.flatMap((l) => l.chords.map((c) => c.chord))).size >= 2).length;
  add({ id: 'harmonic-motion', label: 'Harmony moves within sections', severity: 'soft', ok: sectionsWithMovement >= lyricSections.length - 1, detail: `${sectionsWithMovement}/${lyricSections.length} sung sections change chords` });

  const weights = { hard: 14, soft: 6 };
  const max = checks.reduce((n, c) => n + weights[c.severity], 0) || 1;
  const got2 = checks.reduce((n, c) => n + (c.ok ? weights[c.severity] : 0), 0);
  return {
    score: Math.round((got2 / max) * 100),
    checks,
    hardFailures: checks.filter((c) => !c.ok && c.severity === 'hard'),
  };
}
