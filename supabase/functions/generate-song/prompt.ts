// The songwriter's brief. The system prompt is frozen text (cached across requests);
// everything that varies per request goes in the user message.
import { CLICHES } from '../_shared/music/lyrics.ts';
import { READING_LEVELS, type ReviseRequest, type SongRequest } from '../_shared/song/request.ts';
import type { SongDoc } from '../_shared/song/types.ts';

export const SYSTEM_PROMPT = `You are a professional songwriter and arranger who writes original songs that people want to sing again. You write the words and the harmony; separate software writes the melody from your section notes, and renders your chords over your lyrics for a guitarist.

What makes your songs good:
- One clear idea. The title is the hook, it sits in the chorus (usually first or last line), and every section serves it.
- Specific beats general. Concrete nouns, small true details, a place, an object, a time of day. Show the feeling through what someone sees or does; rarely name the emotion.
- Verses move. Verse 2 reveals something verse 1 did not (time passes, the stakes rise, the perspective turns). The bridge says the thing the song has been circling, or flips its meaning.
- Choruses are simple, repeatable and the same each time (a changed last line in the final chorus is allowed when it lands a twist). Write every chorus out in full.
- Prosody: natural speech stress falls on strong beats, lines in a pair have similar syllable counts, and open vowels sit on long or high notes. Most lines are 6-11 syllables.
- Rhyme serves meaning. Use perfect and slant rhymes, avoid forced inversions ("to the store I went"), and never pick a word only because it rhymes.
- Fresh language. Avoid stock phrases and their near-copies, such as: ${CLICHES.slice(0, 24).join('; ')}. If a line could appear in a hundred other songs, rewrite it.
- Originality: every lyric is newly written. Never quote or closely paraphrase existing songs, and never imitate a named living artist's lyrics. Evoking a genre, era or vibe is fine.

Harmony and arrangement:
- Pick a key and tempo that fit the mood and the requested genre. Chords are written at concert pitch; the software adds a capo for beginners.
- Give each section its own role: verses lower and steadier, the chorus lifts (new chord colour, starts on IV or vi, or rises in register), the bridge contrasts (relative key, borrowed chord, or a held suspension). Cadences should resolve where the lyric resolves.
- Use chords that fit the difficulty level. Beginner: open chords (G C D Em Am E A Dm, plus sus and 7 colours). Intermediate: add barre chords, slash chords and sevenths. Advanced: borrowed chords, secondary dominants, inversions. Expert: extensions and modal colour.
- Each lyric line has 1-4 chord changes. Each change names the 0-based index of the lyric word it lands on (counting words separated by spaces; the first change is always word 0). Beats are quarter notes, and the chord beats of one line add up to whole bars: in 4/4 a line is usually 2 bars (8 beats), sometimes 4 bars for slow songs; in 3/4 and 6/8 a bar is 3 beats.
- Instrumental sections (intro, interlude, solo, outro without words) use lines with an empty lyric; each such line is 2-4 bars of chords with word 0.
- strum is one bar on an eighth-note grid using D (down), U (up) and - (rest): 8 characters in 4/4, 6 in 3/4 or 6/8, 12 in 12/8. Match it to the feel.
- picking chooses the right hand: strum (uses the strum string), arpeggio-up, arpeggio-updown, travis, pinch, boom-chick, ballad, waltz or reggae. Fingerpicking suits folk, ballads and quiet songs; strumming suits driving pop and rock.
- melody per section steers the tune the software writes: register (low verses, high choruses is typical), contour, density (busy for fast wordy lines).

Follow the requested structure section by section, in order. Respond only with the JSON object described by the schema.`;

// Creative lenses: one is chosen per request so ten songs on the same idea
// still come out ten different ways.
const LENSES = [
  'tell it as a story with one named character and a turning point',
  'write it as a letter or message to one specific person',
  'zoom into a single ordinary moment and slow it down',
  'build it around one object that carries the whole feeling',
  'let it be a conversation, with the chorus as the reply',
  'make the chorus a promise the verses test',
  'write from an unexpected point of view (a place, an animal, a thing, a future self)',
  'use one extended metaphor that pays off in the bridge',
  'let the hook change meaning each time it returns',
  'make it a list song where each item is surprisingly specific',
  'set it at a precise time and place, and let the setting do the emotional work',
  'contrast a light melody-friendly chorus with darker detail in the verses',
];

const ANCHORS = [
  'a kitchen at 6 a.m.', 'a bus window in rain', 'a borrowed jacket', 'a voicemail never deleted',
  'a county fair after closing', 'a porch light left on', 'a hand-drawn map', 'a ferry crossing',
  'a night-shift break room', 'a jar of sea glass', 'a cassette in a glovebox', 'a frozen lake',
  'a wedding no one wanted', 'a lighthouse keeper\'s logbook', 'a first apartment with no furniture',
  'a grandmother\'s recipe card', 'a dog that waits by the door', 'a last train home', 'a garden in August',
  'a hospital vending machine', 'a quarter in a jukebox', 'a paper crown', 'a mountain road at dusk',
];

function pick<T>(xs: T[]): T {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return xs[buf[0] % xs.length];
}

export function creativeSeed(adventurousness: number): { lens: string; anchor: string | null } {
  // Low adventurousness keeps to the first, more conventional lenses.
  const span = Math.max(4, Math.round(LENSES.length * Math.min(1, Math.max(0, adventurousness))));
  return { lens: pick(LENSES.slice(0, span)), anchor: adventurousness >= 0.5 ? pick(ANCHORS) : null };
}

function moodText(req: SongRequest): string {
  const ms = [...req.moods].sort((a, b) => b.percentage - a.percentage);
  return ms.length ? ms.map((m) => `${m.name} ${Math.round(m.percentage)}%`).join(', ') : 'writer\'s choice';
}

export function createMessage(req: SongRequest, seed: { lens: string; anchor: string | null }, avoid: string[]): string {
  const level = READING_LEVELS.find((r) => r.value === req.readingLevel) ?? READING_LEVELS[2];
  const lines = [
    'Write a new song.',
    '',
    `Idea: ${req.idea.trim() || '(none given: surprise me with something specific and human)'}`,
    req.title ? `Title (use exactly): ${req.title}` : 'Title: choose one; it must be the hook.',
    `Genre: ${req.genres.join(' / ') || 'writer\'s choice'}`,
    `Mood blend: ${moodText(req)}`,
    `Guitar difficulty: ${req.difficulty}`,
    `Structure, in order: ${req.structure.join(' → ')}`,
    `Rhyme scheme within each sung section: ${req.rhymeScheme}`,
    `Language level: ${level.label} (${level.guide})`,
    `Point of view: ${req.pointOfView === 'any' ? 'writer\'s choice' : `${req.pointOfView} person`}`,
    `Language: ${req.language || 'English'}`,
  ];
  if (req.key) lines.push(`Key: ${req.key}`);
  if (req.tempo) lines.push(`Tempo: about ${req.tempo} BPM`);
  if (req.timeSignature) lines.push(`Time signature: ${req.timeSignature}`);
  if (req.vibe) lines.push(`Vibe or era to evoke (do not copy any artist): ${req.vibe}`);
  if (req.mustInclude) lines.push(`Work these in naturally: ${req.mustInclude}`);
  lines.push('', `Creative angle for this take: ${seed.lens}.`);
  if (seed.anchor) lines.push(`If it fits the idea, ground one verse in this image: ${seed.anchor}. Drop it if it fights the idea.`);
  if (avoid.length) lines.push('', `This writer already has songs called: ${avoid.map((t) => `"${t}"`).join(', ')}. Make this one clearly different in title, hook and imagery.`);
  return lines.join('\n');
}

/** Song JSON without generated melody, to keep the prompt small. */
export function songForPrompt(doc: SongDoc): unknown {
  return {
    title: doc.title, hook: doc.hook, theme: doc.theme, key: doc.key, tempo: doc.tempo,
    timeSignature: `${doc.timeSignature[0]}/${doc.timeSignature[1]}`, feel: doc.feel, strum: doc.strum, picking: doc.picking ?? 'strum', notes: doc.notes ?? [],
    sections: doc.sections.map((s) => ({
      id: s.id, type: s.type, label: s.label, melody: s.melody,
      lines: s.lines.map((l) => ({ lyric: l.lyric, chords: l.chords })),
    })),
  };
}

export function reviseMessage(doc: SongDoc, rev: ReviseRequest, req: Pick<SongRequest, 'difficulty' | 'rhymeScheme' | 'readingLevel'>): string {
  const target = rev.sectionId ? doc.sections.find((s) => s.id === rev.sectionId) : undefined;
  return [
    'Here is a song you wrote, as JSON:',
    JSON.stringify(songForPrompt(doc)),
    '',
    `The writer asks: ${rev.instruction.trim()}`,
    target
      ? `Rewrite only the section "${target.label}" (id ${target.id}). Every other section stays word-for-word and chord-for-chord identical. If that section is a chorus that repeats, apply the same change to every copy of it.`
      : 'Apply the change to the whole song, keeping what already works.',
    `Keep difficulty ${req.difficulty}, rhyme scheme ${req.rhymeScheme} and language level ${req.readingLevel} unless the request says otherwise.`,
    'Return the complete revised song.',
  ].join('\n');
}

export function repairMessage(draft: SongDoc, problems: string[]): string {
  return [
    'This draft has problems that need fixing:',
    ...problems.map((p) => `- ${p}`),
    '',
    'Draft:',
    JSON.stringify(songForPrompt(draft)),
    '',
    'Return the complete corrected song. Keep everything that already works.',
  ].join('\n');
}
