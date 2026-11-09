// Phantom-word cleaning for transcripts (vocal-isolation AC 11). Pure: no network.
import type { WordTimestamp } from './types.ts';

// ---------------------------------------------------------------------------
// Phantom words: speech models hallucinate text over instrumental passages and
// silence ("music", "playlist of rock album tracks", web addresses, sign-offs).
// ---------------------------------------------------------------------------

/** Words that are hallucinations when they stand alone or open the transcript. */
const PHANTOM_VOCAB = new Set(['music', 'playlist', 'album', 'tracks', 'track', 'instrumental', 'audio', 'applause', 'intro', 'outro']);

/** Multi-word sign-offs and captions seen on silent or instrumental audio. */
const PHANTOM_PHRASES: string[][] = [
  ['thank', 'you', 'for', 'watching'],
  ['thanks', 'for', 'watching'],
  ['please', 'subscribe'],
  ['like', 'and', 'subscribe'],
  ['subtitles', 'by'],
  ['playlist', 'of', 'rock', 'album', 'tracks'],
  ['rock', 'album', 'tracks'],
];

/** Gap (s) on both sides that makes a word "alone". */
const ISOLATION_SEC = 1.5;
/** Isolated words below this confidence are dropped. */
const ISOLATED_MIN_CONFIDENCE = 0.6;
/** Any word below this confidence is dropped. */
const MIN_CONFIDENCE = 0.2;

function bare(word: string): string {
  return word.toLowerCase().replace(/[^\p{L}\p{N}'.]/gu, '').replace(/^'+|'+$/g, '');
}

function isUrlish(word: string): boolean {
  const w = word.toLowerCase();
  return /(^www\.?)|(\.(com|net|org|io|co)\b)|https?:/.test(w);
}

/** Latin-script languages: other scripts in their transcripts are hallucinations. */
const LATIN_LANGS = new Set(['en', 'es', 'fr', 'de', 'it', 'pt', 'nl', 'sv', 'da', 'no', 'fi', 'pl', 'cs', 'ro', 'tr', 'id', 'ms']);

function wrongScript(word: string, language: string): boolean {
  const base = language.toLowerCase().split('-')[0];
  if (!LATIN_LANGS.has(base)) return false;
  return /[\p{Script=Han}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Cyrillic}\p{Script=Arabic}]/u.test(word);
}

/**
 * Remove hallucinated words. Real lyrics that use a phantom word ("feel the music")
 * survive: vocabulary words are only removed when they lead the transcript or stand
 * alone between long pauses.
 */
export function cleanPhantomWords(input: WordTimestamp[], language = 'en'): WordTimestamp[] {
  const words = input
    .filter((w) => /[\p{L}\p{N}]/u.test(w.word))
    .filter((w) => !isUrlish(w.word) && !wrongScript(w.word, language))
    .filter((w) => (w.confidence ?? 1) >= MIN_CONFIDENCE)
    .slice()
    .sort((a, b) => a.start - b.start);

  // Phrases.
  const drop = new Set<number>();
  const lower = words.map((w) => bare(w.word).replace(/\./g, ''));
  for (let i = 0; i < words.length; i++) {
    for (const phrase of PHANTOM_PHRASES) {
      if (i + phrase.length > words.length) continue;
      let ok = true;
      for (let k = 0; k < phrase.length && ok; k++) ok = lower[i + k] === phrase[k];
      if (ok) for (let k = 0; k < phrase.length; k++) drop.add(i + k);
    }
  }

  // Leading run of vocabulary words ("music music ...").
  for (let i = 0; i < words.length && (PHANTOM_VOCAB.has(lower[i]) || drop.has(i)); i++) drop.add(i);

  // Isolated words: vocabulary words always, others when unsure.
  for (let i = 0; i < words.length; i++) {
    const gapBefore = i === 0 ? Infinity : words[i].start - words[i - 1].end;
    const gapAfter = i === words.length - 1 ? Infinity : words[i + 1].start - words[i].end;
    if (gapBefore < ISOLATION_SEC || gapAfter < ISOLATION_SEC) continue;
    if (PHANTOM_VOCAB.has(lower[i]) || (words[i].confidence ?? 1) < ISOLATED_MIN_CONFIDENCE) drop.add(i);
  }

  return words.filter((_, i) => !drop.has(i)).map((w) => ({ ...w }));
}
