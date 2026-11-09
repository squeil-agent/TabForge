import { ArrowDown, ArrowUp, Plus, X } from 'lucide-react';
import { SONG_PARTS, STRUCTURE_PRESETS } from '@shared/song/request.ts';
import { cx, Select } from './ui.tsx';

const PART_COLOR: Record<string, string> = {
  Verse: 'bg-sky-500/15 text-sky-200 ring-sky-500/30',
  Chorus: 'bg-emerald-500/15 text-emerald-200 ring-emerald-500/30',
  'Pre-Chorus': 'bg-teal-500/15 text-teal-200 ring-teal-500/30',
  Bridge: 'bg-violet-500/15 text-violet-200 ring-violet-500/30',
};

export function SongStructureSelector({
  type, parts, onChange,
}: { type: string; parts: string[]; onChange: (type: string, parts: string[]) => void }) {
  const setPreset = (value: string) => {
    if (value === 'custom') onChange('custom', parts);
    else onChange(value, STRUCTURE_PRESETS.find((p) => p.value === value)?.parts ?? parts);
  };
  // Every edit works on the list the user sees, so stale parts never come back.
  const edit = (next: string[]) => onChange('custom', next);
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= parts.length) return;
    const next = parts.slice();
    [next[i], next[j]] = [next[j], next[i]];
    edit(next);
  };

  return (
    <div className="space-y-3">
      <Select value={type} onChange={(e) => setPreset(e.target.value)}>
        {STRUCTURE_PRESETS.map((p) => (
          <option key={p.value} value={p.value}>{p.label}</option>
        ))}
        <option value="custom">Custom…</option>
      </Select>
      <ol className="flex flex-wrap gap-1.5">
        {parts.map((p, i) => (
          <li key={`${p}-${i}`} className={cx('group inline-flex items-center gap-0.5 rounded-lg py-1 pl-2.5 pr-1 text-xs font-medium ring-1 ring-inset', PART_COLOR[p] ?? 'bg-slate-800 text-slate-300 ring-slate-700')}>
            <span className="mr-1 text-[10px] opacity-50">{i + 1}</span>
            {p}
            <button type="button" aria-label={`Move ${p} earlier`} onClick={() => move(i, -1)} className="rounded p-0.5 opacity-40 hover:opacity-100"><ArrowUp className="h-3 w-3" /></button>
            <button type="button" aria-label={`Move ${p} later`} onClick={() => move(i, 1)} className="rounded p-0.5 opacity-40 hover:opacity-100"><ArrowDown className="h-3 w-3" /></button>
            <button type="button" aria-label={`Remove ${p}`} onClick={() => edit(parts.filter((_, k) => k !== i))} className="rounded p-0.5 opacity-40 hover:opacity-100 hover:text-rose-300"><X className="h-3 w-3" /></button>
          </li>
        ))}
        <li>
          <select
            aria-label="Add a part"
            value=""
            onChange={(e) => e.target.value && edit([...parts, e.target.value])}
            className="h-7 rounded-lg border border-dashed border-slate-600 bg-transparent px-2 text-xs text-slate-400 hover:border-emerald-500"
          >
            <option value="">+ Add part</option>
            {SONG_PARTS.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        </li>
      </ol>
      {parts.length === 0 && <p className="flex items-center gap-1 text-xs text-amber-300"><Plus className="h-3 w-3" /> Add at least one part.</p>}
    </div>
  );
}
