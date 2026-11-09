// Lyric helpers: words, syllables and rhyme. Heuristic English phonetics,
// good enough to flag weak rhymes and uneven lines without a dictionary.

export function words(line: string): string[] {
  return line
    .replace(/[“”"]/g, '')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => /[A-Za-z0-9]/.test(w));
}

function clean(word: string): string {
  return word.toLowerCase().replace(/[^a-z']/g, '').replace(/'/g, '');
}

const SYLLABLE_OVERRIDES: Record<string, number> = {
  fire: 1, hour: 1, our: 1, every: 2, evening: 2, different: 2, family: 3, beautiful: 3, heaven: 2,
  people: 2, little: 2, middle: 2, simple: 2, maybe: 2, someone: 2, somewhere: 2, something: 2,
  everything: 3, everyone: 3, anywhere: 3, business: 2, chocolate: 2, interest: 3, poem: 2,
  quiet: 2, diamond: 2, lion: 2, being: 2, seeing: 2, going: 2, doing: 2, real: 1, idea: 3,
  area: 3, create: 2, created: 3, radio: 3, video: 3, piano: 3, trying: 2, dying: 2, lying: 2,
  flying: 2, crying: 2, crayon: 2, naive: 2, cruel: 1, jewel: 1, fuel: 1, ruin: 2, science: 2,
  violent: 3, desire: 2, lyre: 1, wire: 1, tired: 1, hired: 1, prayer: 1, layer: 2, player: 2,
  wednesday: 2, comfortable: 3, vegetable: 3, temperature: 3, camera: 2, memory: 3,
  gonna: 2, wanna: 2, gotta: 2, outta: 2, kinda: 2, oh: 1, ooh: 1, whoa: 1, yeah: 1,
};

/** Approximate English syllable count of one word. */
export function syllableCount(word: string): number {
  const w = clean(word);
  if (!w) return 0;
  if (/^\d+$/.test(word)) return Math.max(1, word.length);
  if (SYLLABLE_OVERRIDES[w] !== undefined) return SYLLABLE_OVERRIDES[w];
  if (w.length <= 3) return 1;
  let s = w
    .replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '')
    .replace(/^y/, '');
  s = s.replace(/[aeiouy]{2,}/g, 'a');
  const groups = s.match(/[aeiouy]/g)?.length ?? 0;
  let n = groups;
  if (/ism$/.test(w)) n += 1;
  if (/(ia|io|ua|uo|eo)/.test(w) && !/(tion|sion|cious|tious|geous|ious)/.test(w)) n += 1;
  return Math.max(1, n);
}

export function lineSyllables(line: string): number {
  return words(line).reduce((n, w) => n + syllableCount(w), 0);
}

/**
 * Split a word into approximate syllable strings ("forever" -> ["for","ev","er"])
 * so a melody note can carry its own text. Always returns syllableCount parts.
 */
export function splitSyllables(word: string): string[] {
  const n = syllableCount(word);
  if (n <= 1) return [word];
  const letters = word;
  const vowelIdx: number[] = [];
  const lower = letters.toLowerCase();
  for (let i = 0; i < lower.length; i++) {
    if (/[aeiouy]/.test(lower[i]) && !(i > 0 && /[aeiouy]/.test(lower[i - 1]))) vowelIdx.push(i);
  }
  // Choose n-1 cut points between successive vowel groups.
  const cuts: number[] = [];
  for (let k = 1; k < vowelIdx.length && cuts.length < n - 1; k++) {
    const a = vowelIdx[k - 1];
    const b = vowelIdx[k];
    // Cut before the last consonant between the two vowels (VC|V or V|CV).
    let cut = b;
    if (b - a > 2) cut = b - 1;
    else if (b - a === 2) cut = a + 1;
    if (cut > 0 && cut < letters.length) cuts.push(cut);
  }
  while (cuts.length < n - 1) {
    // Not enough vowel groups found; split evenly.
    const step = Math.max(1, Math.floor(letters.length / n));
    cuts.push(Math.min(letters.length - 1, step * (cuts.length + 1)));
  }
  const uniq = [...new Set(cuts)].sort((a, b) => a - b);
  const parts: string[] = [];
  let prev = 0;
  for (const c of uniq) {
    if (c > prev) parts.push(letters.slice(prev, c));
    prev = c;
  }
  parts.push(letters.slice(prev));
  while (parts.length < n) parts.push('');
  return parts.slice(0, n).map((p, i, arr) => (i < arr.length - 1 && p ? p + '-' : p));
}

// ---------------------------------------------------------------------------
// Rhyme
// ---------------------------------------------------------------------------

/** Normalise spelling variants that sound alike. Order matters. */
const SOUND_RULES: [RegExp, string][] = [
  [/igh(t?)$/, 'ai$1'],
  [/ight$/, 'ait'],
  [/ite$/, 'ait'],
  [/ike$/, 'aik'],
  [/ime$/, 'aim'],
  [/yme$/, 'aim'],
  [/ine$/, 'ain'],
  [/ign$/, 'ain'],
  [/ire$/, 'air'],
  [/yre$/, 'air'],
  [/ide$/, 'aid'],
  [/ied$/, 'aid'],
  [/ise$/, 'aiz'],
  [/ize$/, 'aiz'],
  [/ies$/, 'aiz'],
  [/eye$/, 'ai'],
  [/ye$/, 'ai'],
  [/ear$/, 'eer'],
  [/eer$/, 'eer'],
  [/ere$/, 'eer'],
  [/air$/, 'eir'],
  [/are$/, 'eir'],
  [/ere$/, 'eir'],
  [/ow$/, 'ou'],
  [/oe$/, 'ou'],
  [/ough$/, 'ou'],
  [/ew$/, 'uu'],
  [/ue$/, 'uu'],
  [/oo$/, 'uu'],
  [/ou$/, 'uu'],
  [/wo$/, 'uu'],
  [/ay$/, 'ei'],
  [/ey$/, 'ei'],
  [/eigh$/, 'ei'],
  [/ain$/, 'ein'],
  [/ane$/, 'ein'],
  [/eign$/, 'ein'],
  [/ade$/, 'eid'],
  [/aid$/, 'eid'],
  [/ame$/, 'eim'],
  [/aim$/, 'eim'],
  [/ace$/, 'eis'],
  [/ase$/, 'eis'],
  [/ate$/, 'eit'],
  [/ait$/, 'eit'],
  [/eat$/, 'iit'],
  [/eet$/, 'iit'],
  [/ete$/, 'iit'],
  [/ee$/, 'ii'],
  [/ea$/, 'ii'],
  [/eam$/, 'iim'],
  [/eem$/, 'iim'],
  [/eme$/, 'iim'],
  [/ean$/, 'iin'],
  [/een$/, 'iin'],
  [/ene$/, 'iin'],
  [/oad$/, 'oud'],
  [/ode$/, 'oud'],
  [/owed$/, 'oud'],
  [/one$/, 'oun'],
  [/own$/, 'oun'],
  [/oan$/, 'oun'],
  [/ome$/, 'oum'],
  [/oam$/, 'oum'],
  [/ole$/, 'oul'],
  [/oul$/, 'oul'],
  [/owl$/, 'aul'],
  [/oal$/, 'oul'],
  [/ore$/, 'oor'],
  [/oor$/, 'oor'],
  [/our$/, 'oor'],
  [/oar$/, 'oor'],
  [/art$/, 'aart'],
  [/eart$/, 'aart'],
  [/ove$/, 'uv'],
  [/ough$/, 'uf'],
  [/one$/, 'un'],
  [/un$/, 'un'],
  // Generic endings last, so specific spellings win.
  [/y$/, 'ai'],
  [/ie$/, 'ai'],
  [/e$/, 'ii'],
  [/o$/, 'ou'],
];

const IRREGULAR: Record<string, string> = {
  love: 'uv', above: 'uv', of: 'uv', dove: 'uv', glove: 'uv', shove: 'uv',
  heart: 'aart', apart: 'aart', start: 'aart', part: 'aart', art: 'aart', chart: 'aart',
  one: 'un', done: 'un', none: 'un', son: 'un', sun: 'un', run: 'un', won: 'un', someone: 'un', everyone: 'un',
  gone: 'on', on: 'on', dawn: 'on', john: 'on',
  you: 'uu', through: 'uu', who: 'uu', two: 'uu', to: 'uu', do: 'uu', true: 'uu', blue: 'uu', new: 'uu', knew: 'uu',
  me: 'ii', be: 'ii', see: 'ii', free: 'ii', we: 'ii', he: 'ii', she: 'ii', tree: 'ii', sea: 'ii',
  said: 'ed', bed: 'ed', red: 'ed', head: 'ed', dead: 'ed', instead: 'ed', ahead: 'ed', thread: 'ed', bread: 'ed',
  again: 'en', when: 'en', then: 'en', friend: 'end', end: 'end', bend: 'end', send: 'end',
  come: 'um', some: 'um', from: 'um', numb: 'um', drum: 'um', become: 'um',
  home: 'oum', alone: 'oun', stone: 'oun', phone: 'oun', bone: 'oun', known: 'oun', own: 'oun', shown: 'oun', grown: 'oun',
  eyes: 'aiz', skies: 'aiz', lies: 'aiz', cries: 'aiz', rise: 'aiz', wise: 'aiz', size: 'aiz', goodbyes: 'aiz',
  night: 'ait', light: 'ait', right: 'ait', fight: 'ait', bright: 'ait', tight: 'ait', white: 'ait', write: 'ait',
  were: 'er', her: 'er', fur: 'er', blur: 'er', stir: 'er', word: 'erd', heard: 'erd', bird: 'erd',
  says: 'ez', was: 'uz', does: 'uz', because: 'uz',
  are: 'aar', far: 'aar', car: 'aar', star: 'aar', guitar: 'aar', bar: 'aar', scar: 'aar',
  there: 'eir', where: 'eir', air: 'eir', care: 'eir', hair: 'eir', bear: 'eir', wear: 'eir', stare: 'eir', prayer: 'eir',
  fire: 'air', higher: 'air', desire: 'air', wire: 'air', tired: 'aird', liar: 'air', choir: 'air',
  road: 'oud', showed: 'oud', flowed: 'oud', slowed: 'oud', owed: 'oud', code: 'oud', load: 'oud',
  rain: 'ein', pain: 'ein', train: 'ein', plane: 'ein', vein: 'ein', remain: 'ein', chain: 'ein',
};

const VOWEL_GROUP = /[aeiouy]+[^aeiouy]*$/;

/** Rhyme "tail" of a word: last stressed-ish vowel and what follows, normalised. */
export function rhymeKey(word: string): string {
  const w = clean(word);
  if (!w) return '';
  if (IRREGULAR[w]) return IRREGULAR[w];
  let s = w;
  const rule = SOUND_RULES.find(([re]) => re.test(w));
  if (rule) s = w.replace(rule[0], rule[1]);
  else s = w.replace(/([^aeiouy])e$/, '$1'); // silent final e
  const m = VOWEL_GROUP.exec(s);
  return m ? m[0] : s;
}

function vowelCore(key: string): string {
  return key.replace(/[^aeiouy]/g, '');
}

function finalConsonantClass(key: string): string {
  const tail = key.replace(/^.*[aeiouy]/, '');
  // Group consonants that slant-rhyme well together.
  return tail
    .replace(/[mn]g?$/, 'N')
    .replace(/[ptk]s?$/, 'T')
    .replace(/[bdg]z?$/, 'D')
    .replace(/[szf]$/, 'S')
    .replace(/[vth]$/, 'S');
}

export type RhymeStrength = 'perfect' | 'slant' | 'none';

/** Last word of a lyric line, ignoring trailing punctuation and ad-libs in parentheses. */
export function lastWord(line: string): string {
  const ws = words(line.replace(/\([^)]*\)\s*$/, ''));
  return ws[ws.length - 1] ?? '';
}

export function rhymeStrength(a: string, b: string): RhymeStrength {
  const wa = clean(a);
  const wb = clean(b);
  if (!wa || !wb) return 'none';
  if (wa === wb) return 'slant'; // identical words are a weak "rhyme"
  const ka = rhymeKey(wa);
  const kb = rhymeKey(wb);
  if (ka && ka === kb) return 'perfect';
  if (vowelCore(ka) && vowelCore(ka) === vowelCore(kb)) {
    return finalConsonantClass(ka) === finalConsonantClass(kb) ? 'perfect' : 'slant';
  }
  // Same final consonant class with similar vowels counts as slant ("time"/"mine").
  if (finalConsonantClass(ka) && finalConsonantClass(ka) === finalConsonantClass(kb) && vowelCore(ka)[0] === vowelCore(kb)[0]) return 'slant';
  return 'none';
}

export function linesRhyme(a: string, b: string): RhymeStrength {
  return rhymeStrength(lastWord(a), lastWord(b));
}

/**
 * Check a block of lines against a scheme like "ABAB". Returns, for each line
 * that should rhyme with an earlier one, whether it does.
 */
export function checkRhymeScheme(lines: string[], scheme: string): { line: number; partner: number; strength: RhymeStrength }[] {
  const letters = scheme.replace(/[^A-Z]/gi, '').toUpperCase();
  if (!letters || /^(NONE|RANDOM|PARTIAL)$/.test(letters)) return [];
  const out: { line: number; partner: number; strength: RhymeStrength }[] = [];
  const firstOf = new Map<string, number>();
  lines.forEach((line, i) => {
    const letter = letters[i % letters.length];
    // Each repeat of the scheme starts its own rhyme groups.
    const groupKey = `${Math.floor(i / letters.length)}:${letter}`;
    if (!firstOf.has(groupKey)) {
      firstOf.set(groupKey, i);
      return;
    }
    const partner = firstOf.get(groupKey)!;
    out.push({ line: i, partner, strength: linesRhyme(lines[partner], line) });
  });
  return out;
}

/** Overused song phrases. Their presence lowers originality. */
export const CLICHES = [
  'heart of gold', 'set me free', 'fire and desire', 'tear me apart', 'break my heart', 'broken heart',
  'end of the road', 'light up the night', 'dance the night away', 'shine so bright', 'stars in the sky',
  'never let you go', 'here for you', 'one more time', 'all night long', 'touch the sky', 'spread my wings',
  'walk on by', 'lost without you', 'take my breath away', 'sands of time', 'burning bright',
  'cold as ice', 'wild and free', 'tonight is the night', 'feel alive', 'neon lights', 'chasing dreams',
  'against the world', 'through the storm', 'we are young', 'shadows of the night', 'fly away',
  'meant to be', 'rise above', 'fall apart', 'hold me tight', 'end of time', 'rain on my parade',
];

export function findCliches(text: string): string[] {
  const lower = text.toLowerCase();
  return CLICHES.filter((c) => lower.includes(c));
}
