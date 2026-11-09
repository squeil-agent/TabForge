import { useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, Replace, Trash2 } from 'lucide-react';
import { chordCounts, countChord, deleteChord, replaceChord, shiftChord, updateChordsUsedLine } from '@shared/music/chordTokens.ts';
import { parseChord } from '@shared/music/theory.ts';
import { Alert, Button, Field, Input, Modal, Select } from './ui.tsx';

export function ChordManipulationTools({ content, onChange, disabled }: { content: string; onChange: (next: string) => void; disabled?: boolean }) {
  const counts = useMemo(() => chordCounts(content), [content]);
  const [selected, setSelected] = useState('');
  const [replacement, setReplacement] = useState('');
  const [confirm, setConfirm] = useState<{ kind: 'replace' | 'delete'; chord: string; to?: string; count: number } | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const current = selected || counts[0]?.chord || '';
  const apply = (next: string, note: string) => {
    onChange(updateChordsUsedLine(next));
    setMessage(note);
    window.setTimeout(() => setMessage(null), 2500);
  };

  if (!counts.length) return <p className="text-sm text-slate-500">No chords found in this tab yet.</p>;

  return (
    <div className="space-y-4">
      <div>
        <div className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-400">Most used</div>
        <div className="flex flex-wrap gap-1.5">
          {counts.slice(0, 6).map((c) => (
            <button
              key={c.chord}
              type="button"
              onClick={() => setSelected(c.chord)}
              className={`rounded-lg px-2.5 py-1 font-mono text-sm ${current === c.chord ? 'bg-emerald-500 text-slate-950' : 'bg-slate-800 text-emerald-300 hover:bg-slate-700'}`}
            >
              {c.chord} <span className="text-[10px] opacity-60">×{c.count}</span>
            </button>
          ))}
        </div>
      </div>

      <Field label="Chord">
        <Select value={current} onChange={(e) => setSelected(e.target.value)}>
          {counts.map((c) => <option key={c.chord} value={c.chord}>{c.chord} ({c.count})</option>)}
        </Select>
      </Field>

      <div className="flex items-end gap-2">
        <Field label="Replace every one with" className="flex-1">
          <Input value={replacement} onChange={(e) => setReplacement(e.target.value)} placeholder="e.g. G7" />
        </Field>
        <Button
          icon={<Replace className="h-4 w-4" />}
          disabled={disabled || !replacement.trim()}
          onClick={() => {
            if (!parseChord(replacement.trim())) return setMessage(`"${replacement}" is not a chord name`);
            setConfirm({ kind: 'replace', chord: current, to: replacement.trim(), count: countChord(content, current) });
          }}
        >
          Replace
        </Button>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={disabled} icon={<ArrowLeft className="h-4 w-4" />} onClick={() => {
          const r = shiftChord(content, current, -1);
          apply(r.content, `Moved ${r.moved} ${current} left${r.blocked ? `, ${r.blocked} blocked` : ''}`);
        }}>Shift left</Button>
        <Button size="sm" disabled={disabled} icon={<ArrowRight className="h-4 w-4" />} onClick={() => {
          const r = shiftChord(content, current, 1);
          apply(r.content, `Moved ${r.moved} ${current} right${r.blocked ? `, ${r.blocked} blocked` : ''}`);
        }}>Shift right</Button>
        <Button size="sm" variant="ghost" className="hover:!text-rose-300" disabled={disabled} icon={<Trash2 className="h-4 w-4" />} onClick={() => setConfirm({ kind: 'delete', chord: current, count: countChord(content, current) })}>
          Delete
        </Button>
      </div>

      {message && <Alert tone="info">{message}</Alert>}

      <ul className="space-y-1 text-xs text-slate-500">
        <li><b className="text-slate-400">Replace</b> swaps every copy of the chord. Lyrics are never touched.</li>
        <li><b className="text-slate-400">Shift</b> moves the chord one letter left or right over the words, unless another chord is in the way.</li>
        <li><b className="text-slate-400">Delete</b> removes the chord everywhere; the other chords stay where they are.</li>
      </ul>

      <Modal
        open={!!confirm}
        onClose={() => setConfirm(null)}
        title={confirm?.kind === 'delete' ? `Delete ${confirm.chord}?` : `Replace ${confirm?.chord}?`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirm(null)}>Cancel</Button>
            <Button
              variant={confirm?.kind === 'delete' ? 'danger' : 'primary'}
              onClick={() => {
                if (!confirm) return;
                if (confirm.kind === 'delete') apply(deleteChord(content, confirm.chord), `Deleted ${confirm.count} × ${confirm.chord}`);
                else apply(replaceChord(content, confirm.chord, confirm.to!), `Replaced ${confirm.count} × ${confirm.chord} with ${confirm.to}`);
                setConfirm(null);
                setSelected('');
              }}
            >
              {confirm?.kind === 'delete' ? 'Delete' : 'Replace'} {confirm?.count}
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-300">
          {confirm?.kind === 'delete'
            ? `This removes all ${confirm.count} ${confirm.chord} chord${confirm.count === 1 ? '' : 's'} from the tab.`
            : `This changes all ${confirm?.count} ${confirm?.chord} chord${confirm?.count === 1 ? '' : 's'} to ${confirm?.to}.`}
        </p>
      </Modal>
    </div>
  );
}
