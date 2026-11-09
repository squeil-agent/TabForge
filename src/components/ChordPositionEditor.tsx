import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { ArrowLeft, ArrowRight, Check, MoveHorizontal } from 'lucide-react';
import { chordLyricPairs, chordTokens, moveToken } from '@shared/music/chordTokens.ts';
import { Alert, Button, cx } from './ui.tsx';

export function ChordPositionEditor({ content, onChange, disabled }: { content: string; onChange: (next: string) => void; disabled?: boolean }) {
  const pairs = chordLyricPairs(content);
  const lines = content.split('\n');
  const [editing, setEditing] = useState<number | null>(null);
  const [selected, setSelected] = useState(0);
  const [blocked, setBlocked] = useState<string | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (editing !== null) boxRef.current?.focus();
  }, [editing]);

  if (!pairs.length) {
    return (
      <Alert tone="warning" title="Nothing to position yet">
        The position editor works on a chord line followed by a lyric line. Put chord names on their own line directly above the words.
      </Alert>
    );
  }

  function move(pairIdx: number, dir: -1 | 1) {
    const { chordLine } = pairs[pairIdx];
    const toks = chordTokens(lines[chordLine]);
    const res = moveToken(lines[chordLine], toks, selected, dir);
    if (!res) {
      setBlocked(dir < 0 ? 'Can’t move further left: another chord or the line start is in the way.' : 'Can’t move further right: another chord is in the way.');
      window.setTimeout(() => setBlocked(null), 1800);
      return;
    }
    const next = lines.slice();
    next[chordLine] = res.line;
    onChange(next.join('\n'));
  }

  function onKey(e: KeyboardEvent, pairIdx: number) {
    const toks = chordTokens(lines[pairs[pairIdx].chordLine]);
    if (e.key === 'ArrowLeft' || e.key === 'Backspace') {
      e.preventDefault();
      move(pairIdx, -1);
    } else if (e.key === 'ArrowRight' || e.key === ' ') {
      e.preventDefault();
      move(pairIdx, 1);
    } else if (e.key === 'Tab') {
      e.preventDefault();
      setSelected((s) => (e.shiftKey ? (s - 1 + toks.length) % toks.length : (s + 1) % toks.length));
    } else if (e.key === 'Enter' || e.key === 'Escape') {
      e.preventDefault();
      setEditing(null);
    }
  }

  return (
    <div className="space-y-3">
      <p className="text-xs text-slate-500">
        Pick a line, select a chord, then use ← → (or Backspace / Space) to slide it onto the right syllable. Tab picks the next chord, Enter finishes.
      </p>
      {blocked && <Alert tone="warning">{blocked}</Alert>}
      <div className="max-h-[28rem] space-y-2 overflow-auto pr-1">
        {pairs.map((p, i) => {
          const chordLine = lines[p.chordLine];
          const toks = chordTokens(chordLine);
          const isEditing = editing === i;
          const sel = toks[Math.min(selected, toks.length - 1)];
          return (
            <div key={p.chordLine} className={cx('rounded-xl border p-3', isEditing ? 'border-emerald-500/60 bg-emerald-500/5' : 'border-slate-800')}>
              <div
                ref={isEditing ? boxRef : undefined}
                tabIndex={isEditing ? 0 : -1}
                onKeyDown={(e) => isEditing && onKey(e, i)}
                className="sheet relative overflow-x-auto focus:outline-none"
              >
                <div className="relative">
                  {isEditing ? (
                    <div className="relative h-[1.55em]">
                      {toks.map((t, k) => (
                        <button
                          key={k}
                          type="button"
                          onClick={() => setSelected(k)}
                          style={{ left: `${t.start}ch` }}
                          className={cx('absolute top-0 rounded px-0 font-semibold', k === selected ? 'bg-emerald-500 text-slate-950' : 'text-emerald-400 hover:bg-slate-800')}
                        >
                          {t.text}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="text-emerald-400">{chordLine || ' '}</div>
                  )}
                  <div className="text-slate-200">{lines[p.lyricLine]}</div>
                  {isEditing && sel && <div className="pointer-events-none absolute bottom-0 top-0 w-px bg-emerald-400/70" style={{ left: `${sel.start}ch` }} />}
                </div>
              </div>
              <div className="mt-2 flex items-center gap-2">
                {isEditing ? (
                  <>
                    <Button size="sm" icon={<ArrowLeft className="h-4 w-4" />} onClick={() => move(i, -1)} disabled={disabled}>Left</Button>
                    <Button size="sm" icon={<ArrowRight className="h-4 w-4" />} onClick={() => move(i, 1)} disabled={disabled}>Right</Button>
                    <Button size="sm" variant="subtle" className="ml-auto" icon={<Check className="h-4 w-4" />} onClick={() => setEditing(null)}>Done</Button>
                  </>
                ) : (
                  <Button size="sm" variant="ghost" icon={<MoveHorizontal className="h-4 w-4" />} disabled={disabled} onClick={() => { setEditing(i); setSelected(0); }}>
                    Edit positions
                  </Button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
