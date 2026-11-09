import { useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { MOODS, type MoodWeight } from '@shared/song/request.ts';
import { cx } from './ui.tsx';

/** Keep the blend at 100%, adjusting the first mood for rounding. */
export function balanceMoods(moods: MoodWeight[]): MoodWeight[] {
  if (!moods.length) return moods;
  const total = moods.reduce((n, m) => n + m.percentage, 0) || 1;
  const scaled = moods.map((m) => ({ ...m, percentage: Math.round((m.percentage / total) * 100) }));
  const diff = 100 - scaled.reduce((n, m) => n + m.percentage, 0);
  scaled[0].percentage += diff;
  return scaled;
}

export function MoodSelector({ value, onChange, max = 4 }: { value: MoodWeight[]; onChange: (m: MoodWeight[]) => void; max?: number }) {
  const [fine, setFine] = useState(false);
  const selected = new Set(value.map((m) => m.name));

  const toggle = (name: string) => {
    if (selected.has(name)) onChange(balanceMoods(value.filter((m) => m.name !== name)));
    else if (value.length < max) onChange(balanceMoods([...value, { name, percentage: value.length === 0 ? 100 : 25 }]));
  };

  const setPct = (name: string, pct: number) => onChange(balanceMoods(value.map((m) => (m.name === name ? { ...m, percentage: Math.max(1, pct) } : m))));

  return (
    <div>
      <div className="flex flex-wrap gap-1.5">
        {MOODS.map((m) => (
          <button
            type="button"
            key={m}
            onClick={() => toggle(m)}
            className={cx(
              'rounded-full px-3 py-1 text-xs font-medium capitalize ring-1 ring-inset transition-colors',
              selected.has(m) ? 'bg-emerald-500/20 text-emerald-200 ring-emerald-500/50' : 'text-slate-400 ring-slate-700 hover:text-white hover:ring-slate-500',
              !selected.has(m) && value.length >= max && 'opacity-40',
            )}
          >
            {m}
          </button>
        ))}
      </div>
      {value.length > 1 && (
        <button type="button" onClick={() => setFine(!fine)} className="mt-2 inline-flex items-center gap-1 text-xs text-slate-400 hover:text-emerald-300">
          <SlidersHorizontal className="h-3 w-3" /> {fine ? 'Hide blend' : 'Fine-tune the blend'}
          {!fine && <span className="text-slate-600">· {value.map((m) => `${m.name} ${m.percentage}%`).join(', ')}</span>}
        </button>
      )}
      {fine && value.length > 1 && (
        <div className="mt-3 space-y-2">
          {value.map((m) => (
            <div key={m.name} className="flex items-center gap-3 text-xs">
              <span className="w-24 capitalize text-slate-300">{m.name}</span>
              <input type="range" min={1} max={100} value={m.percentage} onChange={(e) => setPct(m.name, Number(e.target.value))} className="flex-1" />
              <span className="w-10 text-right tabular-nums text-slate-400">{m.percentage}%</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
