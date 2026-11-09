// Per-browser sound preferences: guitar sound, chord preview mode, and the chord
// shape the player prefers for each chord. Kept in localStorage (a convenience;
// the app works the same when storage is unavailable).
import { useSyncExternalStore } from 'react';
import { getChordShape, getChordShapes, type ChordShape } from '@shared/music/chordLibrary.ts';
import { canonicalChord } from '@shared/music/theory.ts';

export type GuitarSound = 'guitar-steel' | 'guitar-nylon' | 'synth';
export type PreviewMode = 'strum' | 'arpeggio' | 'strings';

export const GUITAR_SOUNDS: { value: GuitarSound; label: string }[] = [
  { value: 'guitar-steel', label: 'Steel acoustic' },
  { value: 'guitar-nylon', label: 'Nylon classical' },
  { value: 'synth', label: 'Synth pluck' },
];

export const PREVIEW_MODES: { value: PreviewMode; label: string }[] = [
  { value: 'strum', label: 'Strum' },
  { value: 'arpeggio', label: 'Arpeggio' },
  { value: 'strings', label: 'String by string' },
];

interface Prefs {
  guitar: GuitarSound;
  preview: PreviewMode;
  /** canonical chord -> index into getChordShapes() */
  voicings: Record<string, number>;
}

const KEY = 'tabforge.sound';
const DEFAULTS: Prefs = { guitar: 'guitar-steel', preview: 'strum', voicings: {} };

function read(): Prefs {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...DEFAULTS, ...JSON.parse(raw) };
  } catch {
    /* storage unavailable */
  }
  return DEFAULTS;
}

let prefs: Prefs = read();
const listeners = new Set<() => void>();

function write(next: Prefs) {
  prefs = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* ignore */
  }
  listeners.forEach((l) => l());
}

export function getPrefs(): Prefs {
  return prefs;
}

export function setGuitarSound(guitar: GuitarSound) {
  write({ ...prefs, guitar });
}

export function setPreviewMode(preview: PreviewMode) {
  write({ ...prefs, preview });
}

export function setVoicing(chord: string, index: number) {
  const k = canonicalChord(chord);
  if (!k) return;
  const voicings = { ...prefs.voicings };
  if (index <= 0) delete voicings[k];
  else voicings[k] = index;
  write({ ...prefs, voicings });
}

export function voicingIndex(chord: string): number {
  const k = canonicalChord(chord);
  return (k && prefs.voicings[k]) || 0;
}

/** The shape the player and diagrams use for a chord (the user's choice, else the default). */
export function preferredShape(chord: string): ChordShape | null {
  const i = voicingIndex(chord);
  if (i > 0) {
    const all = getChordShapes(chord);
    if (all[i]) return all[i];
  }
  return getChordShape(chord);
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function useSoundPrefs(): Prefs {
  return useSyncExternalStore(subscribe, getPrefs, getPrefs);
}
