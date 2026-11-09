import { useState } from 'react';
import { FileText, Mic, Sparkles } from 'lucide-react';
import AudioUpload from './AudioUpload.tsx';
import { ManualUpload } from './ManualUpload.tsx';
import { SongWriter } from './SongWriter.tsx';
import { cx } from './ui.tsx';

type Method = 'ai' | 'audio' | 'manual';
const KEY = 'tabforge.createMethod';

const METHODS: { key: Method; label: string; blurb: string; icon: JSX.Element }[] = [
  { key: 'ai', label: 'Write with AI', blurb: 'Original song from your idea', icon: <Sparkles className="h-5 w-5" /> },
  { key: 'audio', label: 'From a recording', blurb: 'Chords and lyrics from audio', icon: <Mic className="h-5 w-5" /> },
  { key: 'manual', label: 'Import a tab', blurb: 'Paste a chord sheet', icon: <FileText className="h-5 w-5" /> },
];

function initial(): Method {
  try {
    const v = sessionStorage.getItem(KEY);
    if (v === 'ai' || v === 'audio' || v === 'manual') return v;
  } catch {
    /* ignore */
  }
  return 'ai';
}

export function CreateTab({ onCreated }: { onCreated: (songId: string) => void }) {
  const [method, setMethod] = useState<Method>(initial);
  const choose = (m: Method) => {
    setMethod(m);
    try {
      sessionStorage.setItem(KEY, m);
    } catch {
      /* ignore */
    }
  };
  return (
    <div className="space-y-8">
      <div className="mx-auto grid max-w-3xl gap-3 sm:grid-cols-3">
        {METHODS.map((m) => (
          <button
            key={m.key}
            onClick={() => choose(m.key)}
            className={cx(
              'flex items-center gap-3 rounded-2xl border p-4 text-left transition-colors',
              method === m.key ? 'border-emerald-500/60 bg-emerald-500/10' : 'border-slate-800 bg-slate-900/40 hover:border-slate-700',
            )}
          >
            <span className={cx('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl', method === m.key ? 'bg-emerald-500 text-slate-950' : 'bg-slate-800 text-slate-300')}>{m.icon}</span>
            <span>
              <span className="block text-sm font-semibold text-white">{m.label}</span>
              <span className="block text-xs text-slate-400">{m.blurb}</span>
            </span>
          </button>
        ))}
      </div>
      {method === 'ai' && <SongWriter onCreated={onCreated} />}
      {method === 'audio' && <div className="mx-auto max-w-3xl"><AudioUpload onCreated={onCreated} /></div>}
      {method === 'manual' && <div className="mx-auto max-w-3xl"><ManualUpload onCreated={onCreated} /></div>}
    </div>
  );
}
