import { Dices, PencilLine, Play, Repeat } from 'lucide-react';
import { keySpelling, parseKey, transposeChord } from '@shared/music/theory.ts';
import { beatsPerBar, type SongDoc, type SongSection } from '@shared/song/types.ts';
import type { PlayerView } from '../hooks/usePlayer.ts';
import { PATTERNS } from '@shared/music/patterns.ts';
import { cx, IconButton } from './ui.tsx';

const TYPE_STYLE: Record<string, string> = {
  verse: 'border-sky-500/30 text-sky-300',
  chorus: 'border-emerald-500/40 text-emerald-300',
  'pre-chorus': 'border-teal-500/30 text-teal-300',
  'post-chorus': 'border-emerald-500/30 text-emerald-300',
  bridge: 'border-violet-500/40 text-violet-300',
  hook: 'border-amber-500/40 text-amber-300',
};

interface Props {
  doc: SongDoc;
  /** Semitones the listener moved the song (display and sound). */
  transpose?: number;
  /** Show chords as shapes for this capo. */
  capo?: number;
  player?: PlayerView | null;
  onRewriteSection?: (section: SongSection) => void;
  onNewMelody?: (section: SongSection) => void;
  /** Set this section's accompaniment ('' = follow the song). */
  onSectionPicking?: (section: SongSection, id: string) => void;
  busySection?: string | null;
}

export function SongDocView({ doc, transpose = 0, capo = 0, player, onRewriteSection, onNewMelody, onSectionPicking, busySection }: Props) {
  const key = parseKey(doc.key);
  const spelling = key ? keySpelling({ ...key, tonicPc: (key.tonicPc + transpose + 12) % 12 }) : 'sharps';
  const shown = (chord: string) => transposeChord(chord, transpose - capo, spelling);
  const bpb = beatsPerBar(doc);

  // What is sounding now.
  const beat = player?.beat ?? -1;
  const cur = player?.current;
  const activeNote = player?.playing ? player.timeline.notes.find((n) => beat >= n.beat && beat < n.beat + n.dur) : undefined;

  return (
    <div className="space-y-5">
      {doc.sections.map((section, si) => {
        const isCurrent = cur?.section === si;
        const isBusy = busySection === section.id;
        return (
          <section
            key={section.id}
            className={cx(
              'rounded-2xl border bg-slate-900/40 p-4 transition-colors sm:p-5',
              isCurrent && player?.playing ? 'border-emerald-500/50 bg-emerald-500/[0.04]' : 'border-slate-800',
              isBusy && 'animate-pulse opacity-60',
            )}
          >
            <header className="mb-3 flex items-center gap-2">
              <span className={cx('rounded-md border px-2 py-0.5 text-xs font-semibold uppercase tracking-wide', TYPE_STYLE[section.type] ?? 'border-slate-600 text-slate-300')}>
                {section.label}
              </span>
              <span className="text-[11px] text-slate-600">{section.melody.register} · {section.melody.contour}</span>
              <div className="ml-auto flex items-center gap-0.5">
                {onSectionPicking && (
                  <select
                    aria-label={`Pattern for ${section.label}`}
                    value={section.picking ?? ''}
                    onChange={(e) => onSectionPicking(section, e.target.value)}
                    className="mr-1 h-7 max-w-[9rem] rounded-md border border-slate-700 bg-slate-950 px-1.5 text-[11px] text-slate-300"
                  >
                    <option value="">Song pattern</option>
                    {PATTERNS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                )}
                {player && (
                  <>
                    <IconButton label={`Play from ${section.label}`} onClick={() => player.playSection(si)}><Play className="h-4 w-4" /></IconButton>
                    <IconButton label={player.loopIndex === si ? 'Stop looping' : `Loop ${section.label}`} active={player.loopIndex === si} onClick={() => player.loopSection(player.loopIndex === si ? null : si)}>
                      <Repeat className="h-4 w-4" />
                    </IconButton>
                  </>
                )}
                {onNewMelody && section.lines.some((l) => l.lyric) && (
                  <IconButton label="Try a different melody here (free)" onClick={() => onNewMelody(section)}><Dices className="h-4 w-4" /></IconButton>
                )}
                {onRewriteSection && (
                  <IconButton label={`Rewrite ${section.label}`} onClick={() => onRewriteSection(section)} disabled={!!busySection}><PencilLine className="h-4 w-4" /></IconButton>
                )}
              </div>
            </header>
            <div className="space-y-3">
              {section.lines.map((line, li) => {
                const lineActive = isCurrent && cur?.line === li;
                if (!line.lyric.trim()) {
                  return (
                    <div key={li} className="flex flex-wrap items-center gap-1.5">
                      {line.chords.map((c, hi) => (
                        <span
                          key={hi}
                          className={cx(
                            'rounded-md px-2 py-1 font-mono text-sm',
                            lineActive && cur?.hit === hi ? 'bg-emerald-500 text-slate-950' : 'bg-slate-800 text-emerald-300',
                          )}
                        >
                          {shown(c.chord)}
                          <span className="ml-1 text-[10px] opacity-60">{c.beats >= bpb ? `${+(c.beats / bpb).toFixed(1)} bar` : `${c.beats} beat`}</span>
                        </span>
                      ))}
                    </div>
                  );
                }
                const words = line.lyric.split(/\s+/).filter(Boolean);
                const chordAt = new Map<number, number[]>();
                line.chords.forEach((c, hi) => chordAt.set(c.word, [...(chordAt.get(c.word) ?? []), hi]));
                const singingWord = activeNote && activeNote.section === si && activeNote.line === li ? activeNote.word : undefined;
                let wordIndex = -1;
                return (
                  <p key={li} className={cx('flex flex-wrap items-end gap-x-[0.35em] gap-y-1 text-[1.05rem] leading-tight', lineActive ? 'text-white' : 'text-slate-300')}>
                    {words.map((w, wi) => {
                      if (/[A-Za-z0-9]/.test(w)) wordIndex++;
                      const isWord = /[A-Za-z0-9]/.test(w);
                      const showHits = isWord ? chordAt.get(wordIndex) ?? [] : [];
                      const sung = isWord && singingWord === wordIndex;
                      return (
                        <span key={wi} className="inline-flex flex-col">
                          <span className="h-5 whitespace-nowrap font-mono text-sm font-semibold text-emerald-400">
                            {showHits.map((hi) => (
                              <span key={hi} className={cx('mr-1 rounded px-0.5', lineActive && cur?.hit === hi && 'bg-emerald-500 text-slate-950')}>{shown(line.chords[hi].chord)}</span>
                            ))}
                          </span>
                          <span className={cx('rounded px-0.5 transition-colors', sung && 'bg-emerald-500/25 text-emerald-100')}>{w}</span>
                        </span>
                      );
                    })}
                  </p>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}
