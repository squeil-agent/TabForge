import { useState } from 'react';
import { Download, Printer } from 'lucide-react';
import { EXPORT_FORMATS, exportSong, type ExportInput } from '../lib/songView.ts';
import { errorMessage } from '../lib/supabase.ts';
import { Alert, Button } from './ui.tsx';

export function ExportMenu({ input }: { input: ExportInput }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="relative">
      <Button icon={<Download className="h-4 w-4" />} onClick={() => setOpen(!open)}>Export</Button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div className="absolute right-0 z-40 mt-2 w-64 rounded-xl border border-slate-700 bg-slate-900 p-1.5 shadow-2xl">
            {EXPORT_FORMATS.map((f) => (
              <button
                key={f.value}
                onClick={() => {
                  try {
                    exportSong(f.value, input);
                    setOpen(false);
                  } catch (e) {
                    setError(errorMessage(e, 'Export failed'));
                  }
                }}
                className="flex w-full flex-col rounded-lg px-3 py-2 text-left hover:bg-slate-800"
              >
                <span className="text-sm font-medium text-white">{f.label}</span>
                <span className="text-xs text-slate-500">{f.hint}</span>
              </button>
            ))}
            <button onClick={() => { setOpen(false); window.print(); }} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-slate-300 hover:bg-slate-800">
              <Printer className="h-4 w-4" /> Print chord sheet
            </button>
            {(input.view.transpose !== 0 || input.view.capo !== 0) && (
              <p className="px-3 pb-2 pt-1 text-[11px] text-slate-500">Exports use your current transpose and capo.</p>
            )}
          </div>
        </>
      )}
      {error && <div className="absolute right-0 z-40 mt-2 w-72"><Alert tone="error" onClose={() => setError(null)}>{error}</Alert></div>}
    </div>
  );
}
