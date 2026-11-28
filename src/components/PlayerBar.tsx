import { useState } from 'react';
import { ChevronDown, ChevronUp, Drum, Gauge, Guitar, Mic2, Pause, Play, Repeat, Square, Timer, Waves } from 'lucide-react';
import { PATTERNS } from '@shared/music/patterns.ts';
import type { PlayerView } from '../hooks/usePlayer.ts';
import { GUITAR_SOUNDS, setGuitarSound, useSoundPrefs, type GuitarSound } from '../lib/soundPrefs.ts';
import { formatClock } from '../lib/playback/timeline.ts';
import { cx, IconButton } from './ui.tsx';

export interface PatternControl {
  value: string;
  onChange: (id: string) => void;
}

const MINI_KEY = 'tabforge.playbar';
function readMini(): boolean {
  try {
    return localStorage.getItem(MINI_KEY) === 'mini';
  } catch {
    return false;
  }
}
function writeMini(on: boolean) {
  try {
    localStorage.setItem(MINI_KEY, on ? 'mini' : 'full');
  } catch {
    /* private mode: the choice lasts for this page only */
  }
}

export function PlayerBar({ player, compact, pattern }: { player: PlayerView; compact?: boolean; pattern?: PatternControl }) {
  const { timeline, beat, playing } = player;
  const prefs = useSoundPrefs();
  // Without an explicit control, the pattern menu is a listening override for this visit.
  const patternValue = pattern?.value ?? player.pickingOverride ?? player.songPicking;
  const onPattern = pattern?.onChange ?? ((id: string) => player.setPickingOverride(id === player.songPicking ? null : id));
  const total = timeline.totalBeats || 1;
  const pct = Math.min(100, Math.max(0, (beat / total) * 100));
  const tempo = Math.round(timeline.tempo * player.tempoScale);
  const hasMelody = timeline.notes.length > 0;
  const [mini, setMini] = useState(readMini);
  const toggleMini = () => {
    writeMini(!mini);
    setMini(!mini);
  };

  return (
    <div className={cx('no-print rounded-2xl border border-slate-800 bg-slate-900/80 shadow-xl shadow-black/20 backdrop-blur', mini ? 'px-2 py-1' : 'p-3')}>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={player.toggle}
          aria-label={playing ? 'Pause' : 'Play'}
          className={cx(
            'flex shrink-0 items-center justify-center rounded-full bg-emerald-500 text-slate-950 hover:bg-emerald-400',
            mini ? 'h-7 w-7' : 'h-11 w-11 shadow-lg shadow-emerald-500/30',
          )}
        >
          {playing ? <Pause className={mini ? 'h-3.5 w-3.5' : 'h-5 w-5'} /> : <Play className={cx('ml-0.5', mini ? 'h-3.5 w-3.5' : 'h-5 w-5')} />}
        </button>
        {!mini && <IconButton label="Stop" onClick={player.stop}><Square className="h-4 w-4" /></IconButton>}
        <span className="w-10 text-right font-mono text-xs tabular-nums text-slate-400">{formatClock(Math.max(0, beat), timeline.tempo * player.tempoScale)}</span>
        {/* Seek bar with section markers */}
        <div
          className={cx('relative flex-1 cursor-pointer', mini ? 'h-5' : 'h-8')}
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            player.seek(((e.clientX - rect.left) / rect.width) * total);
          }}
        >
          <div className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 overflow-hidden rounded-full bg-slate-800">
            <div className="h-full bg-emerald-500" style={{ width: `${pct}%` }} />
          </div>
          {timeline.sections.map((s) => (
            <div key={s.index} className="absolute top-0 h-full" style={{ left: `${(s.beat / total) * 100}%` }} title={s.label}>
              <div className={cx('h-full w-px', player.loopIndex === s.index ? 'bg-amber-400' : 'bg-slate-600')} />
            </div>
          ))}
        </div>
        <span className="w-10 font-mono text-xs tabular-nums text-slate-500">{formatClock(total, timeline.tempo * player.tempoScale)}</span>
        <IconButton label={mini ? 'Show the full play bar' : 'Minimize the play bar'} onClick={toggleMini}>
          {mini ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
        </IconButton>
      </div>
      {!compact && !mini && (
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-slate-800 pt-2 text-xs text-slate-400">
          <div className="flex items-center gap-1">
            <IconButton label={player.muted.guitar ? 'Unmute guitar' : 'Mute guitar'} active={!player.muted.guitar} onClick={() => player.toggleTrack('guitar')}><Guitar className="h-4 w-4" /></IconButton>
            <IconButton label={hasMelody ? (player.muted.melody ? 'Unmute melody' : 'Mute melody') : 'No melody for this song'} disabled={!hasMelody} active={hasMelody && !player.muted.melody} onClick={() => player.toggleTrack('melody')}><Mic2 className="h-4 w-4" /></IconButton>
            <IconButton label={player.muted.bass ? 'Unmute bass' : 'Mute bass'} active={!player.muted.bass} onClick={() => player.toggleTrack('bass')}><Waves className="h-4 w-4" /></IconButton>
            <IconButton label={player.muted.drums ? 'Add drums' : 'Mute drums'} active={!player.muted.drums} onClick={() => player.toggleTrack('drums')}><Drum className="h-4 w-4" /></IconButton>
          </div>
          <label className="flex items-center gap-2" title="Practice tempo (pitch stays the same)">
            <Gauge className="h-4 w-4" />
            <input type="range" min={50} max={150} step={5} value={Math.round(player.tempoScale * 100)} onChange={(e) => player.setTempoScale(Number(e.target.value) / 100)} className="w-28" />
            <span className="w-16 tabular-nums">{tempo} BPM</span>
          </label>
          <button type="button" onClick={() => player.setCountIn(!player.countIn)} className={cx('flex items-center gap-1 rounded-md px-2 py-1', player.countIn ? 'bg-emerald-500/15 text-emerald-300' : 'hover:text-white')}>
            <Timer className="h-3.5 w-3.5" /> Count-in
          </button>
          {player.loopIndex !== null && (
            <button type="button" onClick={() => player.loopSection(null)} className="flex items-center gap-1 rounded-md bg-amber-500/15 px-2 py-1 text-amber-300">
              <Repeat className="h-3.5 w-3.5" /> Looping {timeline.sections[player.loopIndex]?.label} · stop
            </button>
          )}
          <select
            aria-label="Guitar sound"
            value={prefs.guitar}
            onChange={(e) => setGuitarSound(e.target.value as GuitarSound)}
            className="h-8 rounded-md border border-slate-700 bg-slate-950 px-2 text-xs text-slate-200"
          >
            {GUITAR_SOUNDS.map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}
          </select>
          <select
            aria-label="Picking pattern"
            title={PATTERNS.find((p) => p.id === patternValue)?.blurb}
            value={patternValue}
            onChange={(e) => onPattern(e.target.value)}
            className="h-8 rounded-md border border-slate-700 bg-slate-950 px-2 text-xs text-slate-200"
          >
            {PATTERNS.map((p) => <option key={p.id} value={p.id}>{p.name}{p.id === player.songPicking && !pattern ? ' (song)' : ''}</option>)}
          </select>
          <span
            className="ml-auto hidden text-slate-600 sm:inline"
            title="Guitar and bass samples: FluidR3_GM by Frank Wen, CC BY 3.0, via midi-js-soundfonts. Melody is a synth sketch."
          >
            Space to play · samples: FluidR3_GM (CC BY 3.0)
          </span>
        </div>
      )}
    </div>
  );
}
