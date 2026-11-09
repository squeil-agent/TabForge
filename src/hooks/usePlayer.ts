import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SongDoc } from '@shared/song/types.ts';
import { SongPlayer, type Track } from '../lib/playback/engine.ts';
import { buildTimeline, eventAt, type Timeline } from '../lib/playback/timeline.ts';

export interface PlayerView {
  timeline: Timeline;
  playing: boolean;
  beat: number;
  /** Indices of what is sounding now (section, line, chord hit), or null. */
  current: { section: number; line: number; hit: number } | null;
  play: (fromBeat?: number) => void;
  pause: () => void;
  toggle: () => void;
  stop: () => void;
  seek: (beat: number) => void;
  playSection: (index: number) => void;
  loopSection: (index: number | null) => void;
  loopIndex: number | null;
  tempoScale: number;
  setTempoScale: (s: number) => void;
  muted: Record<Track, boolean>;
  toggleTrack: (t: Track) => void;
  countIn: boolean;
  setCountIn: (on: boolean) => void;
  strum: (chord: string) => void;
  /** Pattern the song itself asks for (song level). */
  songPicking: string;
  pickingOverride: string | null;
  setPickingOverride: (id: string | null) => void;
}

/** One player per mounted component; follows the song and a sounding transpose. */
export function usePlayer(doc: SongDoc | null, transpose = 0, tuning = 'Standard'): PlayerView | null {
  const playerRef = useRef<SongPlayer | null>(null);
  const [playing, setPlaying] = useState(false);
  const [beat, setBeat] = useState(0);
  const [loopIndex, setLoopIndex] = useState<number | null>(null);
  const [tempoScale, setTempoScaleState] = useState(1);
  const [muted, setMutedState] = useState<Record<Track, boolean>>({ guitar: false, melody: false, bass: false, drums: true });
  const [countIn, setCountInState] = useState(false);
  // Listener's pattern override for this session; null = the song's own choice.
  const [pickingOverride, setPickingOverride] = useState<string | null>(null);
  const picking = pickingOverride ?? undefined;

  const timeline = useMemo(() => (doc ? buildTimeline(doc, { transpose, picking }) : null), [doc, transpose, picking]);

  const getPlayer = useCallback(() => {
    if (!playerRef.current) {
      const p = new SongPlayer();
      p.onEnd = () => setPlaying(false);
      playerRef.current = p;
    }
    return playerRef.current;
  }, []);

  useEffect(() => {
    if (timeline) getPlayer().load(timeline, tuning);
  }, [timeline, tuning, getPlayer]);

  useEffect(() => () => playerRef.current?.dispose(), []);

  // Follow the playhead.
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const loop = () => {
      const p = playerRef.current;
      if (p) {
        setBeat(p.position());
        if (!p.playing) setPlaying(false);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [playing]);

  const play = useCallback((from?: number) => {
    void getPlayer().play(from).then(() => setPlaying(true));
  }, [getPlayer]);
  const pause = useCallback(() => {
    getPlayer().pause();
    setPlaying(false);
    setBeat(getPlayer().position());
  }, [getPlayer]);
  const stop = useCallback(() => {
    getPlayer().stop();
    setPlaying(false);
    setBeat(getPlayer().position());
  }, [getPlayer]);
  const seek = useCallback((b: number) => {
    getPlayer().seek(b);
    setBeat(b);
  }, [getPlayer]);
  const toggle = useCallback(() => (getPlayer().playing ? pause() : play()), [getPlayer, pause, play]);

  const loopSection = useCallback((index: number | null) => {
    const p = getPlayer();
    setLoopIndex(index);
    if (index === null || !timeline) {
      p.loop = null;
      return;
    }
    const s = timeline.sections[index];
    p.loop = { from: s.beat, to: s.beat + s.dur };
    p.seek(s.beat);
    if (!p.playing) play(s.beat);
  }, [getPlayer, timeline, play]);

  const playSection = useCallback((index: number) => {
    if (!timeline) return;
    const s = timeline.sections[index];
    if (loopIndex !== null && loopIndex !== index) loopSection(index);
    else play(s.beat);
  }, [timeline, play, loopIndex, loopSection]);

  const setTempoScale = useCallback((s: number) => {
    getPlayer().setTempoScale(s);
    setTempoScaleState(s);
  }, [getPlayer]);

  const toggleTrack = useCallback((t: Track) => {
    const p = getPlayer();
    p.setMuted(t, !p.getMuted()[t]);
    setMutedState(p.getMuted());
  }, [getPlayer]);

  const setCountIn = useCallback((on: boolean) => {
    getPlayer().countIn = on;
    setCountInState(on);
  }, [getPlayer]);

  // Chord audition follows the user's preview mode (strum, arpeggio, string by string).
  const strum = useCallback((chord: string) => void getPlayer().preview(chord), [getPlayer]);

  if (!timeline) return null;
  const chord = eventAt(timeline.chords, beat);
  const current = playing || beat > 0 ? (chord ? { section: chord.section, line: chord.line, hit: chord.hit } : null) : null;
  return {
    timeline, playing, beat, current, play, pause, toggle, stop, seek, playSection, loopSection, loopIndex,
    tempoScale, setTempoScale, muted, toggleTrack, countIn, setCountIn, strum,
    songPicking: doc?.picking ?? 'strum', pickingOverride, setPickingOverride,
  };
}
