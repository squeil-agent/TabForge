import { useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play, ScrollText } from 'lucide-react';
import { chordTokens, isSectionHeader } from '@shared/music/chordTokens.ts';
import { parseTabWithMap } from '@shared/song/parse.ts';
import { ChordDiagram } from './ChordDiagram.tsx';
import type { PlayerView } from '../hooks/usePlayer.ts';
import { cx } from './ui.tsx';

const AUTO_KEY = 'tabforge.autoscroll';
function readAuto(): boolean {
  try {
    return localStorage.getItem(AUTO_KEY) !== 'off';
  } catch {
    return true;
  }
}
function writeAuto(on: boolean) {
  try {
    localStorage.setItem(AUTO_KEY, on ? 'on' : 'off');
  } catch {
    /* private mode: the choice lasts for this page only */
  }
}

/** Where the playing line sits on screen while auto-scrolling (fraction of the window height). */
const ANCHOR = 0.5;
/** Slowest pace the page uses to catch up, so it never stalls on a long held line (px per second). */
const MIN_PACE = 15;

const LENGTHS: { len: number; label: string }[] = [
  { len: 0.5, label: '½' },
  { len: 1, label: '1' },
  { len: 2, label: '2' },
  { len: 3, label: '3' },
  { len: 4, label: '4' },
];

/**
 * Monospace chord-over-lyric sheet that follows the player.
 * With onSetLength, clicking a chord lets the owner change how long it lasts.
 */
export function SongSheet({
  content,
  player,
  follow = true,
  onSetLength,
}: {
  content: string;
  player?: PlayerView | null;
  follow?: boolean;
  /** Called with the text line, the chord's position on it, and the new length (multiples of normal). */
  onSetLength?: (lineIndex: number, hit: number, len: number) => void | Promise<void>;
}) {
  const lines = useMemo(() => content.split('\n'), [content]);
  const lineMap = useMemo(() => parseTabWithMap(content).lineMap, [content]);
  // Rows grouped for layout: a chord line takes the lyric rows right under it, so its
  // diagrams can sit beside the pair. Every other row stands alone.
  const blocks = useMemo(() => {
    const out: { rows: number[]; chords: string[] }[] = [];
    const chordsOf = (row: number) => (isSectionHeader(lines[row]) ? [] : chordTokens(lines[row]).map((t) => t.text));
    for (let i = 0; i < lines.length; i++) {
      const chords = [...new Set(chordsOf(i))];
      const rows = [i];
      if (chords.length) {
        while (i + 1 < lines.length && lines[i + 1].trim() && !isSectionHeader(lines[i + 1]) && !chordsOf(i + 1).length) rows.push(++i);
      }
      out.push({ rows, chords });
    }
    return out;
  }, [lines]);
  const rowRefs = useRef<(HTMLDivElement | null)[]>([]);  const [picked, setPicked] = useState<{ line: number; hit: number } | null>(null);
  // Chord under the mouse, with where to draw its diagram (viewport coordinates).
  const [hover, setHover] = useState<{ chord: string; x: number; top: number; bottom: number; editable: boolean } | null>(null);
  const [auto, setAuto] = useState(readAuto);
  const [paused, setPaused] = useState(false);

  const cur = player?.current;
  const activeLines = new Set<number>(cur ? lineMap[cur.section]?.[cur.line] ?? [] : []);
  const chordLineIdx = cur ? lineMap[cur.section]?.[cur.line]?.[0] : undefined;
  const playing = !!player?.playing;
  const following = follow && auto && playing && !paused;

  // Latest beat and timeline for the scroll loop, without restarting it every frame.
  const live = useRef({ beat: 0, timeline: player?.timeline, lineMap, bpm: 100 });
  live.current = { beat: player?.beat ?? 0, timeline: player?.timeline, lineMap, bpm: (player?.timeline.tempo ?? 100) * (player?.tempoScale ?? 1) };

  // Text row -> beat where that line starts playing.
  const rowBeats = useMemo(() => {
    const m = new Map<number, number>();
    for (const l of player?.timeline.lines ?? []) {
      for (const r of lineMap[l.section]?.[l.line] ?? []) if (!m.has(r)) m.set(r, l.beat);
    }
    return m;
  }, [player?.timeline, lineMap]);

  /** Beat for a clicked row: its own line, or for a section heading the first line under it. */
  const beatForRow = (row: number): number | undefined => {
    if (rowBeats.has(row)) return rowBeats.get(row);
    if (!isSectionHeader(lines[row] ?? '')) return undefined;
    for (let r = row + 1; r < lines.length && !isSectionHeader(lines[r]); r++) if (rowBeats.has(r)) return rowBeats.get(r);
    return undefined;
  };

  // The pop-up is placed in the window, so it is dropped as soon as the page moves.
  useEffect(() => {
    if (!hover) return;
    const clear = () => setHover(null);
    window.addEventListener('scroll', clear, { passive: true, capture: true });
    return () => window.removeEventListener('scroll', clear, { capture: true });
  }, [hover]);

  const hoverProps = (chord: string, editable: boolean) => ({
    onMouseEnter: (e: React.MouseEvent<HTMLElement>) => {
      const r = e.currentTarget.getBoundingClientRect();
      setHover({ chord, x: r.left + r.width / 2, top: r.top, bottom: r.bottom, editable });
    },
    onMouseLeave: () => setHover(null),
  });

  // A new play starts following again.
  useEffect(() => {
    if (playing) setPaused(false);
  }, [playing]);

  // Scrolling by hand while playing pauses the follow.
  useEffect(() => {
    if (!follow || !auto || !playing) return;
    const stop = () => setPaused(true);
    const onKey = (e: KeyboardEvent) => {
      if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'].includes(e.key)) stop();
    };
    window.addEventListener('wheel', stop, { passive: true });
    window.addEventListener('touchmove', stop, { passive: true });
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('wheel', stop);
      window.removeEventListener('touchmove', stop);
      window.removeEventListener('keydown', onKey);
    };
  }, [follow, auto, playing]);

  // Glide: the playing point moves from one line's row to the next as the line plays,
  // and the window eases toward keeping that point at the same height on screen.
  useEffect(() => {
    if (!following) return;
    let raf = 0;
    const rowTop = (i: number | undefined) => {
      const el = i === undefined ? null : rowRefs.current[i];
      return el ? el.getBoundingClientRect().top + window.scrollY : null;
    };
    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
      last = now;
      const { beat, timeline, lineMap: map, bpm } = live.current;
      const tl = timeline?.lines ?? [];
      const k = tl.findIndex((l) => beat >= l.beat && beat < l.beat + l.dur);
      if (k >= 0) {
        const l = tl[k];
        const here = rowTop(map[l.section]?.[l.line]?.[0]);
        const nextLine = tl[k + 1];
        const there = nextLine ? rowTop(map[nextLine.section]?.[nextLine.line]?.[0]) : null;
        if (here !== null) {
          const f = Math.min(1, Math.max(0, (beat - l.beat) / Math.max(l.dur, 1e-6)));
          const point = there !== null && there > here ? here + (there - here) * f : here;
          const target = Math.max(0, point - window.innerHeight * ANCHOR);
          const gap = target - window.scrollY;
          // Never a jump. The page moves at the pace the music moves down the sheet at the
          // current tempo: up to twice that pace while it is behind (so it closes the gap at
          // the song's own pace), and at that pace when it has to come back up.
          // Only a seek far across the song may go quicker, and still smoothly.
          const dist = Math.abs(gap);
          const secs = (l.dur * 60) / Math.max(1, bpm);
          const pace = Math.max(MIN_PACE, (there !== null && there > here ? there - here : 0) / Math.max(secs, 1e-6)); // px per second
          const limit = dist > window.innerHeight * 2 ? dist / 3 : gap > 0 ? pace * 2 : pace;
          const speed = Math.min(dist * 2.5, limit);
          if (dist > 0.5) window.scrollTo(0, window.scrollY + Math.sign(gap) * Math.min(dist, speed * dt));
        }
      }
      raf = requestAnimationFrame(tick);
    };
    let last = performance.now();
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [following]);

  useEffect(() => {
    if (!picked) return;
    const close = (e: KeyboardEvent) => e.key === 'Escape' && setPicked(null);
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [picked]);

  return (
    <div
      className={cx(
        'sheet scrollbar-thin overflow-x-auto rounded-2xl border bg-slate-950/60 p-5 text-slate-200',
        follow && auto && playing ? 'cursor-pointer' : '',
        follow && auto && playing && paused ? 'border-amber-700/70' : 'border-slate-800',
      )}
      title={follow && auto && playing ? (paused ? 'Click a blank spot to continue scrolling' : 'Click a blank spot to pause scrolling') : undefined}
      onClick={(e) => {
        const target = e.target as HTMLElement;
        if (target.closest('button, a, input, select, textarea')) return;
        if (window.getSelection()?.toString()) return; // selecting lyrics is not a click
        // Clicking a line of the song (or a section heading) plays from there.
        const row = Number(target.closest<HTMLElement>('[data-row]')?.dataset.row ?? NaN);
        const beat = Number.isNaN(row) ? undefined : beatForRow(row);
        if (player && beat !== undefined) {
          if (playing) player.seek(beat);
          else player.play(beat);
          setPaused(false);
          return;
        }
        // Anywhere else (blank lines, margins) pauses or continues the scroll.
        if (follow && auto && playing) setPaused((p) => !p);
      }}
    >
      {(onSetLength || (follow && player)) && (
        <div className="no-print mb-3 flex flex-wrap items-center gap-3 font-sans text-xs text-slate-500">
          {onSetLength && (
            <span>
              Click a chord to set how long it lasts. In the text, <span className="font-mono text-slate-400">Bm7*2</span> means twice as long.
            </span>
          )}
          {follow && player && (
            <button
              type="button"
              onClick={() => {
                writeAuto(!auto);
                setAuto(!auto);
                setPaused(false);
              }}
              aria-pressed={auto}
              title="Scroll the sheet along with the music"
              className={cx(
                'ml-auto inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-medium',
                auto ? 'border-emerald-700 bg-emerald-500/10 text-emerald-300' : 'border-slate-700 text-slate-400 hover:text-slate-200',
              )}
            >
              <ScrollText className="h-3.5 w-3.5" /> Auto-scroll {auto ? 'on' : 'off'}
            </button>
          )}
        </div>
      )}
      {follow && auto && playing && (
        <button
          type="button"
          onClick={() => setPaused(!paused)}
          title={paused ? 'Continue scrolling with the music' : 'Hold the page still (the music keeps playing)'}
          className={cx(
            'no-print fixed bottom-6 left-1/2 z-40 inline-flex -translate-x-1/2 items-center gap-2 rounded-full px-4 py-2 font-sans text-sm font-semibold shadow-xl',
            paused ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400' : 'border border-slate-700 bg-slate-900/95 text-slate-200 hover:bg-slate-800',
          )}
        >
          {paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
          {paused ? 'Resume scroll' : 'Pause scroll'}
        </button>
      )}
      {hover && !picked && (
        <div
          role="tooltip"
          className="no-print pointer-events-none fixed z-50 -translate-x-1/2 rounded-xl border border-slate-700 bg-slate-900/95 px-3 pb-2 pt-3 font-sans shadow-2xl backdrop-blur"
          style={
            hover.top > 230
              ? { left: hover.x, top: hover.top - 8, transform: 'translate(-50%, -100%)' }
              : { left: hover.x, top: hover.bottom + 8 }
          }
        >
          <ChordDiagram chord={hover.chord} showPositions />
          {hover.editable && <div className="mt-1 text-center text-[10px] text-slate-500">Click to set its length</div>}
        </div>
      )}
      {blocks.map((block) => {
        const renderRow = (i: number) => {
        const line = lines[i];
        const header = isSectionHeader(line);
        const toks = header ? [] : chordTokens(line);
        const active = activeLines.has(i);
        let body: React.ReactNode = line || ' ';
        if (toks.length) {
          // Highlight the chord that is sounding.
          const parts: React.ReactNode[] = [];
          let pos = 0;
          toks.forEach((t, k) => {
            parts.push(line.slice(pos, t.start));
            const on = i === chordLineIdx && cur?.hit === k;
            const open = picked?.line === i && picked.hit === k;
            const len = t.len ?? 1;
            const label = (
              <>
                {t.text}
                {t.mark ? <span className={on ? 'text-slate-800' : 'text-emerald-300/60'}>{t.mark.replace('*', '×')}</span> : null}
              </>
            );
            parts.push(
              onSetLength ? (
                <span key={k} className="relative inline-block">
                  <button
                    type="button"
                    aria-label={`${t.text}: set how long this chord lasts`}
                    {...hoverProps(t.text, true)}
                    onClick={() => {
                      setHover(null);
                      setPicked(open ? null : { line: i, hit: k });
                    }}
                    className={cx(
                      'rounded font-semibold underline decoration-dotted decoration-emerald-700 underline-offset-4 hover:bg-emerald-500/15',
                      on ? 'bg-emerald-500 text-slate-950' : 'text-emerald-400',
                      open && 'ring-1 ring-emerald-400',
                    )}
                  >
                    {label}
                  </button>
                  {open && (
                    <span className="no-print absolute left-0 top-full z-30 mt-1 flex items-center gap-1 whitespace-nowrap rounded-lg border border-slate-700 bg-slate-900 p-1 font-sans text-xs shadow-xl">
                      <span className="px-1 text-slate-400" title="Multiples of the chord's normal length (normally one bar)">Length ×</span>
                      {LENGTHS.map((o) => (
                        <button
                          key={o.len}
                          type="button"
                          onClick={async () => {
                            setPicked(null);
                            if (Math.abs(o.len - len) > 1e-6) await onSetLength(i, k, o.len);
                          }}
                          className={cx(
                            'min-w-7 rounded-md px-2 py-1 font-semibold',
                            Math.abs(o.len - len) < 1e-6 ? 'bg-emerald-500 text-slate-950' : 'text-slate-200 hover:bg-slate-800',
                          )}
                        >
                          {o.label}
                        </button>
                      ))}
                    </span>
                  )}
                </span>
              ) : (
                <span key={k} {...hoverProps(t.text, false)} className={cx('cursor-help rounded font-semibold', on ? 'bg-emerald-500 text-slate-950' : 'text-emerald-400')}>{label}</span>
              ),
            );
            pos = t.end;
          });
          parts.push(line.slice(pos));
          body = parts;
        }
        return (
          <div
            key={i}
            data-row={i}
            title={player && !toks.length && beatForRow(i) !== undefined ? 'Click to play from here' : undefined}
            ref={(el) => {
              rowRefs.current[i] = el;
            }}
            className={cx(
              '-mx-2 rounded px-2 transition-colors',
              player && beatForRow(i) !== undefined && 'cursor-pointer hover:bg-slate-800/50',
              header && 'mt-3 font-semibold text-sky-300',
              active && 'bg-emerald-500/[0.07]',
              !toks.length && !header && /^\s*[A-Za-z ]+:\s/.test(line) && 'text-slate-500',
            )}
          >
            {body}
          </div>
        );
        };
        if (!block.chords.length) return renderRow(block.rows[0]);
        // A chord line and its lyrics, with that line's shapes level with it on the right.
        const sounding = block.rows[0] === chordLineIdx && cur ? chordTokens(lines[block.rows[0]])[cur.hit]?.text : undefined;
        return (
          <div key={`b${block.rows[0]}`} className="flex items-center gap-4 py-1.5">
            <div className="shrink-0 grow">{block.rows.map(renderRow)}</div>
            <div className="no-print hidden w-60 shrink-0 flex-wrap items-center gap-x-2 gap-y-1 whitespace-normal font-sans md:flex">
              {block.chords.map((c) => (
                <ChordDiagram key={c} chord={c} horizontal active={c === sounding} />
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
