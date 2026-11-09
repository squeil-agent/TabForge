// What a user asks the song writer for. Shared by the form, the edge function and the DB.

export type Difficulty = 'Beginner' | 'Intermediate' | 'Advanced' | 'Expert';
export const DIFFICULTIES: { value: Difficulty; blurb: string }[] = [
  { value: 'Beginner', blurb: 'Open chords, capo if needed, steady strum' },
  { value: 'Intermediate', blurb: 'Some barre chords and sevenths' },
  { value: 'Advanced', blurb: 'Colour chords, borrowed harmony' },
  { value: 'Expert', blurb: 'Extensions, modal shifts, anything goes' },
];

export type RhymeStructure = 'None' | 'Partial' | 'AAAA' | 'AABB' | 'ABAB' | 'ABAAB' | 'AABCCB' | 'ABABCB' | 'ABABCC' | 'Random';
export const RHYME_STRUCTURES: { value: RhymeStructure; blurb: string }[] = [
  { value: 'ABAB', blurb: 'Alternating rhymes — the classic' },
  { value: 'AABB', blurb: 'Couplets — punchy, folk and pop' },
  { value: 'ABAAB', blurb: 'Limerick-like lift' },
  { value: 'AAAA', blurb: 'Every line rhymes — chant-like' },
  { value: 'AABCCB', blurb: 'Six-line, tail-rhyme' },
  { value: 'ABABCB', blurb: 'Six-line, extended ABAB' },
  { value: 'ABABCC', blurb: 'Sonnet-style closing couplet' },
  { value: 'Partial', blurb: 'About half the lines rhyme, loosely' },
  { value: 'Random', blurb: 'Rhymes where they feel natural' },
  { value: 'None', blurb: 'Free verse, no forced rhymes' },
];

export type ReadingLevel = 'elementary' | 'middle_school' | 'high_school' | 'college' | 'adult';
export const READING_LEVELS: { value: ReadingLevel; label: string; guide: string }[] = [
  { value: 'elementary', label: 'Elementary', guide: 'short, concrete, everyday words a child knows; playful images' },
  { value: 'middle_school', label: 'Middle school', guide: 'plain language, clear images, a little wordplay' },
  { value: 'high_school', label: 'High school', guide: 'natural conversational language with some metaphor' },
  { value: 'college', label: 'College', guide: 'rich vocabulary, layered metaphor, subtext' },
  { value: 'adult', label: 'Adult', guide: 'unrestricted vocabulary and mature themes handled with craft' },
];

export const GENRES = [
  'pop', 'rock', 'indie', 'folk', 'country', 'americana', 'blues', 'soul', 'r&b', 'funk', 'jazz',
  'reggae', 'punk', 'metal', 'acoustic', 'singer-songwriter', 'gospel', 'bluegrass', 'latin',
  'ambient', 'synth-pop', 'lo-fi', 'children', 'worship', 'sea shanty',
] as const;

export const MOODS = [
  'happy', 'hopeful', 'nostalgic', 'bittersweet', 'melancholic', 'longing', 'romantic', 'playful',
  'defiant', 'angry', 'calm', 'dreamy', 'energetic', 'triumphant', 'dark', 'mysterious', 'tender', 'funny',
] as const;

export interface MoodWeight {
  name: string;
  percentage: number;
}

export const STRUCTURE_PRESETS: { value: string; label: string; parts: string[] }[] = [
  { value: 'ABABCB', label: 'Verse–Chorus with Bridge', parts: ['Intro', 'Verse', 'Chorus', 'Verse', 'Chorus', 'Bridge', 'Chorus', 'Outro'] },
  { value: 'ABABCB_PRE', label: 'With Pre-Chorus', parts: ['Intro', 'Verse', 'Pre-Chorus', 'Chorus', 'Verse', 'Pre-Chorus', 'Chorus', 'Bridge', 'Chorus', 'Outro'] },
  { value: 'AABA', label: 'AABA (Tin Pan Alley)', parts: ['Intro', 'Verse', 'Verse', 'Bridge', 'Verse', 'Outro'] },
  { value: 'ABAB', label: 'Verse–Chorus', parts: ['Verse', 'Chorus', 'Verse', 'Chorus'] },
  { value: 'FOLK', label: 'Story ballad (verses + refrain)', parts: ['Intro', 'Verse', 'Verse', 'Chorus', 'Verse', 'Verse', 'Chorus', 'Outro'] },
];

export const SONG_PARTS = [
  'Intro', 'Verse', 'Pre-Chorus', 'Chorus', 'Post-Chorus', 'Bridge', 'Hook', 'Interlude', 'Solo', 'Breakdown', 'Outro',
  'Instrumental Intro', 'Instrumental Break', 'Instrumental Outro',
] as const;

export type PointOfView = 'any' | 'first' | 'second' | 'third';

export interface SongRequest {
  /** What the song is about, in the user's own words. */
  idea: string;
  title?: string;
  genres: string[];
  moods: MoodWeight[];
  difficulty: Difficulty;
  structure: string[];
  structureType: string;
  rhymeScheme: RhymeStructure;
  readingLevel: ReadingLevel;
  pointOfView: PointOfView;
  /** Optional constraints; empty means "the writer chooses". */
  key?: string;
  tempo?: number;
  timeSignature?: string;
  language?: string;
  /** An era or vibe to evoke (never a specific artist to copy). */
  vibe?: string;
  /** 0 = familiar and safe, 1 = bold and unexpected. */
  adventurousness: number;
  /** Must-include words, places or details. */
  mustInclude?: string;
}

export interface ReviseRequest {
  instruction: string;
  /** Only rewrite this section (by id), keeping the rest word-for-word. */
  sectionId?: string;
}

export const DEFAULT_REQUEST: SongRequest = {
  idea: '',
  genres: ['folk'],
  moods: [{ name: 'hopeful', percentage: 100 }],
  difficulty: 'Beginner',
  structure: STRUCTURE_PRESETS[0].parts,
  structureType: 'ABABCB',
  rhymeScheme: 'ABAB',
  readingLevel: 'high_school',
  pointOfView: 'any',
  adventurousness: 0.6,
};
