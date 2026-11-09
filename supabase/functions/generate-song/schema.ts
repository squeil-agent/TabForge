// JSON schema the model's answer must match (structured outputs). Every object
// lists all its properties as required and forbids extras, as the API requires.
import { PATTERN_IDS } from '../_shared/music/patterns.ts';
import { SECTION_TYPES } from '../_shared/song/types.ts';

const chordHit = {
  type: 'object',
  additionalProperties: false,
  required: ['chord', 'word', 'beats'],
  properties: {
    chord: { type: 'string', description: 'Chord symbol at concert pitch, e.g. "G", "Em7", "D/F#", "Cadd9".' },
    word: { type: 'integer', description: '0-based index of the lyric word where this chord change lands. 0 for instrumental lines.' },
    beats: { type: 'number', description: 'Duration in quarter-note beats. A line\'s chords add up to whole bars.' },
  },
};

const line = {
  type: 'object',
  additionalProperties: false,
  required: ['lyric', 'chords'],
  properties: {
    lyric: { type: 'string', description: 'One sung line. Empty string for an instrumental line.' },
    chords: { type: 'array', items: chordHit },
  },
};

const section = {
  type: 'object',
  additionalProperties: false,
  required: ['type', 'label', 'melody', 'lines'],
  properties: {
    type: { type: 'string', enum: SECTION_TYPES },
    label: { type: 'string', description: 'e.g. "Verse 1", "Chorus", "Bridge".' },
    melody: {
      type: 'object',
      additionalProperties: false,
      required: ['register', 'contour', 'density'],
      properties: {
        register: { type: 'string', enum: ['low', 'mid', 'high'] },
        contour: { type: 'string', enum: ['rising', 'falling', 'arch', 'valley', 'flat'] },
        density: { type: 'string', enum: ['sparse', 'medium', 'busy'] },
      },
    },
    lines: { type: 'array', items: line },
  },
};

export const SONG_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['title', 'hook', 'theme', 'key', 'tempo', 'timeSignature', 'feel', 'strum', 'picking', 'sections', 'notes', 'writerNote'],
  properties: {
    title: { type: 'string' },
    hook: { type: 'string', description: 'The central hook phrase the chorus is built on.' },
    theme: { type: 'string', description: 'One sentence: what the song is really about.' },
    key: { type: 'string', description: 'Concert key, e.g. "G", "Em", "D dorian".' },
    tempo: { type: 'integer', description: 'BPM.' },
    timeSignature: { type: 'string', enum: ['4/4', '3/4', '6/8', '12/8', '2/4'] },
    feel: { type: 'string', enum: ['straight', 'swing', 'shuffle', 'half-time', 'waltz', 'ballad'] },
    strum: { type: 'string', description: 'One bar on an eighth-note grid using D, U and -. 8 characters in 4/4, 6 in 3/4 or 6/8, 12 in 12/8.' },
    picking: { type: 'string', enum: PATTERN_IDS, description: 'Right-hand accompaniment for the guitar part.' },
    sections: { type: 'array', items: section },
    notes: { type: 'array', items: { type: 'string' }, description: '2-4 short performance tips for the guitarist.' },
    writerNote: { type: 'string', description: 'One or two sentences to the user about the creative choices made.' },
  },
};
