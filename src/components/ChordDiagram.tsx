import { useRef } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { getChordShapes, shapeDifficulty } from '@shared/music/chordLibrary.ts';
import { PREVIEW_MODES, setPreviewMode, setVoicing, useSoundPrefs, voicingIndex, type PreviewMode } from '../lib/soundPrefs.ts';
import { cx, Segmented } from './ui.tsx';

const SIZES = {
  sm: { w: 60, h: 80, r: 4 },
  md: { w: 90, h: 120, r: 5 },
  lg: { w: 120, h: 160, r: 6 },
} as const;
/** Grid used when the diagram lies on its side next to a line of the sheet. */
const SIDE = { w: 72, h: 100, r: 4.5 };

export function ChordDiagram({
  chord, size = 'md', onPlay, active, showPositions = true, allowVoicings = false, horizontal = false,
}: {
  chord: string; size?: keyof typeof SIZES; onPlay?: (chord: string) => void; active?: boolean; showPositions?: boolean; allowVoicings?: boolean;
  /** Lay the neck on its side: nut at the left, low string at the bottom, name written up the left edge. */
  horizontal?: boolean;
}) {
  useSoundPrefs(); // re-render when the chosen voicing changes
  const shapes = getChordShapes(chord);
  const vi = Math.min(voicingIndex(chord), Math.max(0, shapes.length - 1));
  const shape = shapes[vi] ?? null;
  const cycle = (d: number) => {
    const next = (vi + d + shapes.length) % shapes.length;
    setVoicing(chord, next);
    onPlay?.(chord);
  };
  const { w, h, r } = horizontal ? SIDE : SIZES[size];
  const sideLabel = (
    <div className={cx('rotate-180 whitespace-nowrap text-xs font-semibold [writing-mode:vertical-rl]', active ? 'text-emerald-300' : 'text-white')}>{chord}</div>
  );
  if (horizontal && !shape) {
    return (
      <div className="flex items-center gap-1" title="No diagram for this chord">
        {sideLabel}
        <div style={{ width: h * 0.7, height: w }} className="flex items-center justify-center rounded-lg border border-dashed border-slate-700 text-[10px] text-slate-500">no shape</div>
      </div>
    );
  }
  const label = (
    <div className={cx('text-center font-semibold', size === 'sm' ? 'text-xs' : 'text-sm', active ? 'text-emerald-300' : 'text-white')}>{chord}</div>
  );
  if (!shape) {
    return (
      <div className="flex flex-col items-center gap-1" title="No diagram for this chord">
        {label}
        <div style={{ width: w, height: h * 0.7 }} className="flex items-center justify-center rounded-lg border border-dashed border-slate-700 text-[10px] text-slate-500">no shape</div>
      </div>
    );
  }
  // Grid geometry.
  const padX = w * 0.16;
  const top = h * 0.2;
  const bottom = h * 0.92;
  const gridW = w - padX * 2;
  const fretH = (bottom - top) / 5;
  const sx = (s: number) => padX + (gridW / 5) * s;
  const fy = (rel: number) => top + fretH * (rel - 0.5);
  const fontSmall = Math.max(7, r * 1.6);
  const difficulty = shapeDifficulty(shape);

  // On its side the whole grid is turned a quarter turn; text is turned back so it stays readable.
  const upright = (x: number, y: number) => (horizontal ? `rotate(90 ${x} ${y})` : undefined);
  const body = (
    <svg width={horizontal ? h : w} height={horizontal ? w : h} viewBox={horizontal ? `0 0 ${h} ${w}` : `0 0 ${w} ${h}`} role="img" aria-label={`${chord} chord diagram`}>
      <g transform={horizontal ? `translate(0 ${w}) rotate(-90)` : undefined}>
      {/* nut or base fret label */}
      {shape.baseFret === 1 ? (
        <rect x={sx(0) - 1} y={top - 3} width={gridW + 2} height={3.5} rx={1} className="fill-slate-200" />
      ) : horizontal ? (
        <text x={padX - 7} y={fy(1) + fontSmall / 3} textAnchor="middle" fontSize={fontSmall} transform={upright(padX - 7, fy(1))} className="fill-slate-400">{shape.baseFret}fr</text>
      ) : (
        <text x={padX - 4} y={fy(1) + fontSmall / 3} textAnchor="end" fontSize={fontSmall} className="fill-slate-400">{shape.baseFret}fr</text>
      )}
      {Array.from({ length: 6 }).map((_, f) => (
        <line key={`f${f}`} x1={sx(0)} x2={sx(5)} y1={top + fretH * f} y2={top + fretH * f} className="stroke-slate-600" strokeWidth={1} />
      ))}
      {Array.from({ length: 6 }).map((_, s) => (
        <line key={`s${s}`} x1={sx(s)} x2={sx(s)} y1={top} y2={bottom} className="stroke-slate-500" strokeWidth={s < 3 ? 1.3 : 1} />
      ))}
      {/* open / muted markers */}
      {shape.frets.map((f, s) =>
        f === null ? (
          <text key={`m${s}`} x={sx(s)} y={top - 6} textAnchor="middle" fontSize={fontSmall + 1} transform={upright(sx(s), top - 6 - fontSmall / 3)} className="fill-slate-500">×</text>
        ) : f === 0 ? (
          <circle key={`o${s}`} cx={sx(s)} cy={top - 8} r={r * 0.7} className="fill-none stroke-slate-300" strokeWidth={1.2} />
        ) : null,
      )}
      {/* barres */}
      {shape.barres.map((b, i) => {
        const rel = b.fret - shape.baseFret + 1;
        if (rel < 1 || rel > 5) return null;
        return <rect key={`b${i}`} x={sx(b.fromString) - r} y={fy(rel) - r} width={sx(b.toString) - sx(b.fromString) + r * 2} height={r * 2} rx={r} className="fill-emerald-400" />;
      })}
      {/* dots */}
      {shape.frets.map((f, s) => {
        if (f === null || f === 0) return null;
        const rel = f - shape.baseFret + 1;
        if (rel < 1 || rel > 5) return null;
        const inBarre = shape.barres.some((b) => b.fret === f && s >= b.fromString && s <= b.toString);
        return (
          <g key={`d${s}`}>
            {!inBarre && <circle cx={sx(s)} cy={fy(rel)} r={r} className="fill-emerald-400" />}
            {shape.fingers[s] > 0 && size !== 'sm' && (!inBarre || s === shape.barres[0]?.fromString) && (
              <text x={sx(s)} y={fy(rel) + r * 0.55} textAnchor="middle" fontSize={r * 1.5} fontWeight={700} transform={upright(sx(s), fy(rel))} className="fill-slate-950">{shape.fingers[s]}</text>
            )}
          </g>
        );
      })}
      </g>
    </svg>
  );

  if (horizontal) {
    return (
      <div className={cx('flex items-center gap-1 rounded-lg p-0.5 transition-colors', active && 'bg-emerald-500/10 ring-1 ring-emerald-500/40')}>
        {sideLabel}
        {body}
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center gap-1">
      {label}
      {onPlay ? (
        <button
          type="button"
          onClick={() => onPlay(chord)}
          title={`Hear ${chord}${difficulty !== 'easy' ? ` · ${difficulty}` : ''}`}
          className={cx('rounded-lg p-0.5 transition-colors hover:bg-slate-800', active && 'bg-emerald-500/10 ring-1 ring-emerald-500/40')}
        >
          {body}
        </button>
      ) : body}
      {allowVoicings && shapes.length > 1 && (
        <div className="flex items-center gap-1 text-[10px] text-slate-400">
          <button type="button" aria-label={`Previous ${chord} shape`} onClick={() => cycle(-1)} className="rounded px-1 hover:bg-slate-800 hover:text-white">‹</button>
          <span title="Other ways to play this chord; the player uses the one shown">{vi + 1}/{shapes.length}</span>
          <button type="button" aria-label={`Next ${chord} shape`} onClick={() => cycle(1)} className="rounded px-1 hover:bg-slate-800 hover:text-white">›</button>
        </div>
      )}
      {shape.bassLabel && <div className="text-[10px] text-amber-300">bass {shape.bassLabel}</div>}
      {shape.simplifiedFrom !== undefined && <div className="text-[10px] text-slate-500" title="No shape for the full chord; a simpler voicing is shown">simplified</div>}
      {showPositions && size !== 'sm' && <div className="font-mono text-[10px] tracking-widest text-slate-500">{shape.positions}</div>}
    </div>
  );
}

/** Horizontal strip of every chord in a song; arrows scroll by 200 px. */
export function ChordStrip({ chords, onPlay, activeChord, size = 'md' }: { chords: string[]; onPlay?: (c: string) => void; activeChord?: string; size?: 'sm' | 'md' }) {
  const ref = useRef<HTMLDivElement>(null);
  const prefs = useSoundPrefs();
  const scroll = (dx: number) => ref.current?.scrollBy({ left: dx, behavior: 'smooth' });
  if (!chords.length) return null;
  return (
    <div className="space-y-2">
    {onPlay && (
      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
        <span>Tap a chord to hear it as</span>
        <Segmented<PreviewMode> size="sm" value={prefs.preview} onChange={setPreviewMode} options={PREVIEW_MODES.map((m) => ({ value: m.value, label: m.label }))} />
        <span className="hidden sm:inline">· ‹ › under a diagram picks another shape</span>
      </div>
    )}
    <div className="relative">
      <button type="button" aria-label="Scroll chords left" onClick={() => scroll(-200)} className="absolute left-0 top-1/2 z-10 -translate-y-1/2 rounded-full bg-slate-900/90 p-1.5 text-slate-300 shadow hover:text-white">
        <ChevronLeft className="h-4 w-4" />
      </button>
      <div ref={ref} className="scrollbar-thin flex gap-3 overflow-x-auto px-8 pb-2">
        {chords.map((c) => (
          <div key={c} className="shrink-0">
            <ChordDiagram chord={c} size={size} onPlay={onPlay} active={activeChord === c} allowVoicings={!!onPlay} />
          </div>
        ))}
      </div>
      <button type="button" aria-label="Scroll chords right" onClick={() => scroll(200)} className="absolute right-0 top-1/2 z-10 -translate-y-1/2 rounded-full bg-slate-900/90 p-1.5 text-slate-300 shadow hover:text-white">
        <ChevronRight className="h-4 w-4" />
      </button>
    </div>
    </div>
  );
}
