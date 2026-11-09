import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft, Check, ChevronDown, ChevronUp, AlertCircle, Dices, Gauge, History, Lightbulb, Minus, Plus, RefreshCw,
  Save, Sparkles, Wand2,
} from 'lucide-react';
import { canonicalChord, keySpelling, parseKey, transposeChord } from '@shared/music/theory.ts';
import { regenerateMelody } from '@shared/song/melody.ts';
import { bestCapo, fitDifficulty } from '@shared/song/normalize.ts';
import { qualityReport, type QualityReport } from '@shared/song/quality.ts';
import { renderSong } from '@shared/song/render.ts';
import { DIFFICULTIES, type Difficulty, type SongRequest } from '@shared/song/request.ts';
import type { SongDoc, SongSection } from '@shared/song/types.ts';
import { useAuth } from '../contexts/AuthContext.tsx';
import { usePlayer } from '../hooks/usePlayer.ts';
import { useSpaceToPlay } from '../hooks/useSpaceToPlay.ts';
import { reviseSong, type GenerationResult } from '../lib/songApi.ts';
import { contentHash } from '../lib/songView.ts';
import { errorMessage, supabase } from '../lib/supabase.ts';
import { ChordStrip } from './ChordDiagram.tsx';
import { PlayerBar } from './PlayerBar.tsx';
import { SongDocView } from './SongDocView.tsx';
import { Alert, Badge, Button, Card, cx, IconButton, Modal, Select, TextArea } from './ui.tsx';

const QUICK_REVISIONS = [
  'Make the chorus catchier and easier to sing',
  'More vivid, specific imagery in the verses',
  'Simpler, more conversational words',
  'Stronger rhymes',
  'Give the bridge a twist that changes the meaning of the hook',
  'More interesting chords, still playable',
  'Make it more hopeful',
  'Make it darker and more bittersweet',
  'Shorter: tighten every section',
];

/** Move a whole song (chords, key, melody) by n semitones. */
export function shiftDoc(doc: SongDoc, n: number): SongDoc {
  if (!n) return doc;
  const key = parseKey(doc.key);
  const spelling = key ? keySpelling({ ...key, tonicPc: (key.tonicPc + n + 120) % 12 }) : 'sharps';
  const keyRoot = /^([A-G][#b]?)(.*)$/.exec(doc.key);
  return {
    ...doc,
    key: keyRoot ? transposeChord(keyRoot[1], n, spelling) + keyRoot[2] : doc.key,
    sections: doc.sections.map((s) => ({
      ...s,
      lines: s.lines.map((l) => ({
        ...l,
        chords: l.chords.map((c) => ({ ...c, chord: transposeChord(c.chord, n, spelling) })),
        melody: l.melody?.map((m) => ({ ...m, midi: m.midi + n })),
      })),
    })),
  };
}

function uniqueChords(doc: SongDoc, capo: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const s of doc.sections) for (const l of s.lines) for (const c of l.chords) {
    const shape = transposeChord(c.chord, -capo);
    const k = canonicalChord(shape) ?? shape;
    if (!seen.has(k)) {
      seen.add(k);
      out.push(shape);
    }
  }
  return out;
}

export function QualityPanel({ report }: { report: QualityReport }) {
  const [open, setOpen] = useState(false);
  const failing = report.checks.filter((c) => !c.ok);
  return (
    <Card className="p-4">
      <button className="flex w-full items-center gap-3 text-left" onClick={() => setOpen(!open)}>
        <div className={cx('flex h-11 w-11 items-center justify-center rounded-xl font-display text-lg', report.score >= 80 ? 'bg-emerald-500/15 text-emerald-300' : report.score >= 60 ? 'bg-amber-500/15 text-amber-300' : 'bg-rose-500/15 text-rose-300')}>
          {report.score}
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold text-white">Song health</div>
          <div className="truncate text-xs text-slate-400">{failing.length ? `${failing.length} thing${failing.length > 1 ? 's' : ''} to look at` : 'Every craft check passes'}</div>
        </div>
        {open ? <ChevronUp className="h-4 w-4 text-slate-500" /> : <ChevronDown className="h-4 w-4 text-slate-500" />}
      </button>
      {open && (
        <ul className="mt-4 space-y-2">
          {report.checks.map((c) => (
            <li key={c.id} className="flex gap-2 text-xs">
              {c.ok ? <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" /> : <AlertCircle className={cx('mt-0.5 h-3.5 w-3.5 shrink-0', c.severity === 'hard' ? 'text-rose-400' : 'text-amber-400')} />}
              <div>
                <div className="text-slate-200">{c.label}</div>
                <div className="text-slate-500">{c.detail}</div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

interface Props {
  initial: GenerationResult;
  request: SongRequest;
  onBack: () => void;
  onAnotherTake: () => void;
  takingAnother: boolean;
  takes: GenerationResult[];
  onSaved: (songId: string) => void;
}

export function SongStudio({ initial, request, onBack, onAnotherTake, takingAnother, takes, onSaved }: Props) {
  const { user, profile } = useAuth();
  const [base, setBase] = useState<GenerationResult>(initial);
  const [doc, setDoc] = useState<SongDoc>(initial.song);
  const [voiceShift, setVoiceShift] = useState(0);
  const [difficulty, setDifficulty] = useState<Difficulty>(request.difficulty);
  const [revising, setRevising] = useState<{ section: SongSection | null } | null>(null);
  const [instruction, setInstruction] = useState('');
  const [busySection, setBusySection] = useState<string | null>(null);
  const [busyAll, setBusyAll] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [remaining, setRemaining] = useState(initial.remainingToday);

  // A new take replaces the working copy.
  useEffect(() => {
    setBase(initial);
    setDoc(initial.song);
    setVoiceShift(0);
    setDifficulty(request.difficulty);
    setRemaining(initial.remainingToday);
  }, [initial, request.difficulty]);

  const sounding = useMemo(() => shiftDoc(doc, voiceShift), [doc, voiceShift]);
  const player = usePlayer(sounding);
  useSpaceToPlay(player?.toggle);
  const report = useMemo(() => qualityReport(doc, request), [doc, request]);
  const chords = useMemo(() => uniqueChords(sounding, sounding.capo), [sounding]);
  const activeChord = player?.current ? transposeChord(player.timeline.chords.find((c) => c.section === player.current!.section && c.line === player.current!.line && c.hit === player.current!.hit)?.chord ?? '', -sounding.capo) : undefined;

  function changeDifficulty(d: Difficulty) {
    setDifficulty(d);
    // Re-fit from the take as written (fitting only ever simplifies).
    const fresh: SongDoc = JSON.parse(JSON.stringify(base.song));
    fresh.capo = 0;
    const fitted = fitDifficulty(fresh, d);
    // Keep the current tune.
    fitted.sections.forEach((s, si) => s.lines.forEach((l, li) => (l.melody = doc.sections[si]?.lines[li]?.melody ?? l.melody)));
    setDoc(fitted);
  }

  function setCapo(capo: number) {
    setDoc({ ...doc, capo: Math.max(0, Math.min(9, capo)) });
  }

  async function runRevision(text: string, section: SongSection | null) {
    if (!text.trim()) return;
    setRevising(null);
    setInstruction('');
    setError(null);
    if (section) setBusySection(section.id);
    else setBusyAll(true);
    try {
      const r = await reviseSong(doc, { instruction: text, sectionId: section?.id }, { ...request, difficulty });
      setBase(r);
      setDoc({ ...r.song, capo: r.song.capo });
      setRemaining(r.remainingToday);
    } catch (e) {
      setError(errorMessage(e, 'The revision did not go through'));
    } finally {
      setBusySection(null);
      setBusyAll(false);
    }
  }

  async function save() {
    if (!user) return;
    setSaving(true);
    setError(null);
    const final = shiftDoc(doc, voiceShift);
    const content = renderSong(final, { artist: profile?.username ?? undefined });
    const songData: SongDoc = { ...final, sourceHash: contentHash(content) };
    const topMood = [...request.moods].sort((a, b) => b.percentage - a.percentage)[0]?.name ?? '';
    const { data: song, error: e1 } = await supabase
      .from('songs')
      .insert({
        title: final.title,
        artist_id: user.id,
        description: final.theme ?? request.idea.slice(0, 280),
        mood: topMood,
        moods: request.moods,
        genre: request.genres.join(', '),
        creation_method: 'ai_prompt',
        song_structure_type: request.structureType,
        song_parts: request.structure,
        rhyme_structure: request.rhymeScheme,
        reading_level: request.readingLevel,
        song_data: songData,
        key_signature: final.key,
        tempo: final.tempo,
        time_signature: `${final.timeSignature[0]}/${final.timeSignature[1]}`,
        language: request.language ?? 'en',
        quality_report: qualityReport(final, request),
        generation_request: { ...request, difficulty },
      })
      .select('id')
      .single();
    if (e1 || !song) {
      setSaving(false);
      setError(errorMessage(e1, 'Could not save the song'));
      return;
    }
    const { error: e2 } = await supabase.from('guitar_tabs').insert({
      song_id: song.id,
      content,
      status: 'draft',
      tuning: 'Standard',
      difficulty,
      is_public: false,
      copyright_holder: profile?.username ?? '',
      copyright_year: new Date().getFullYear(),
      license_type: 'All Rights Reserved',
      copyright_notice: `© ${new Date().getFullYear()} ${profile?.username ?? ''}. All Rights Reserved`.trim(),
    });
    if (e2) {
      // Do not leave a song without its tab.
      await supabase.from('songs').delete().eq('id', song.id);
      setSaving(false);
      setError(errorMessage(e2, 'Could not save the tab'));
      return;
    }
    setSaving(false);
    onSaved(song.id);
  }

  const takeIndex = takes.indexOf(initial);
  const capoAdvice = useMemo(() => bestCapo(sounding.sections.flatMap((s) => s.lines.flatMap((l) => l.chords.map((c) => c.chord))), 7), [sounding]);

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="min-w-0 space-y-5">
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="ghost" size="sm" icon={<ArrowLeft className="h-4 w-4" />} onClick={onBack}>Edit the brief</Button>
          {takes.length > 1 && (
            <Badge tone="slate" icon={<History className="h-3 w-3" />}>Take {takeIndex + 1} of {takes.length}</Badge>
          )}
          <span className="ml-auto text-xs text-slate-500">{remaining} AI songs left today</span>
        </div>

        <div>
          <input
            value={doc.title}
            onChange={(e) => setDoc({ ...doc, title: e.target.value })}
            aria-label="Song title"
            className="w-full bg-transparent font-display text-4xl text-white focus:outline-none"
          />
          {doc.theme && <p className="mt-1 text-slate-400">{doc.theme}</p>}
          <div className="mt-3 flex flex-wrap gap-1.5">
            <Badge tone="emerald">Key {shiftDoc(doc, voiceShift).key}</Badge>
            <Badge>{doc.tempo} BPM</Badge>
            <Badge>{doc.timeSignature.join('/')}</Badge>
            <Badge>{doc.feel}</Badge>
            {sounding.capo > 0 && <Badge tone="amber">Capo {sounding.capo}</Badge>}
            <Badge tone="sky">Strum {doc.strum.split('').join(' ')}</Badge>
          </div>
        </div>

        {base.writerNote && (
          <div className="flex gap-3 rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-4 text-sm text-emerald-100/90">
            <Lightbulb className="h-4 w-4 shrink-0 text-emerald-400" />
            <p>{base.writerNote}</p>
          </div>
        )}

        {error && <Alert tone="error" onClose={() => setError(null)}>{error}</Alert>}

        <div className="sticky top-[4.5rem] z-20">{player && <PlayerBar player={player} pattern={{ value: doc.picking ?? 'strum', onChange: (id) => setDoc({ ...doc, picking: id }) }} />}</div>

        <Card className="p-4">
          <ChordStrip chords={chords} onPlay={player?.strum} activeChord={activeChord} />
        </Card>

        <div className={cx(busyAll && 'pointer-events-none animate-pulse opacity-50')}>
          <SongDocView
            doc={sounding}
            capo={sounding.capo}
            player={player}
            busySection={busySection}
            onRewriteSection={(section) => setRevising({ section })}
            onNewMelody={(section) => setDoc(regenerateMelody(doc, section.id))}
            onSectionPicking={(section, id) => setDoc({ ...doc, sections: doc.sections.map((s) => (s.id === section.id ? { ...s, picking: id || undefined } : s)) })}
          />
        </div>
        {doc.notes?.length ? (
          <Card className="p-4">
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Playing notes</h3>
            <ul className="list-disc space-y-1 pl-5 text-sm text-slate-300">{doc.notes.map((n) => <li key={n}>{n}</li>)}</ul>
          </Card>
        ) : null}
      </div>

      <aside className="space-y-4 lg:sticky lg:top-[4.5rem] lg:self-start">
        <Card className="space-y-3 p-4">
          <Button variant="primary" size="lg" className="w-full" icon={<Save className="h-4 w-4" />} loading={saving} onClick={() => void save()}>
            Save to my songs
          </Button>
          <div className="grid grid-cols-2 gap-2">
            <Button size="sm" icon={<Wand2 className="h-4 w-4" />} onClick={() => setRevising({ section: null })} disabled={busyAll || !!busySection}>Revise…</Button>
            <Button size="sm" icon={<RefreshCw className={cx('h-4 w-4', takingAnother && 'animate-spin')} />} onClick={onAnotherTake} disabled={takingAnother}>Another take</Button>
          </div>
          <Button size="sm" variant="ghost" className="w-full" icon={<Dices className="h-4 w-4" />} onClick={() => setDoc(regenerateMelody(doc))}>New melody (free)</Button>
        </Card>

        <Card className="space-y-4 p-4">
          <div>
            <div className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-400">Fit to your voice</div>
            <div className="flex items-center gap-2">
              <IconButton label="Lower a semitone" onClick={() => setVoiceShift(voiceShift - 1)} disabled={voiceShift <= -7}><Minus className="h-4 w-4" /></IconButton>
              <div className="flex-1 text-center text-sm text-white">{voiceShift === 0 ? 'Original key' : `${voiceShift > 0 ? '+' : ''}${voiceShift} semitone${Math.abs(voiceShift) > 1 ? 's' : ''}`}</div>
              <IconButton label="Raise a semitone" onClick={() => setVoiceShift(voiceShift + 1)} disabled={voiceShift >= 7}><Plus className="h-4 w-4" /></IconButton>
            </div>
          </div>
          <div>
            <div className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-400">Guitar level</div>
            <Select value={difficulty} onChange={(e) => changeDifficulty(e.target.value as Difficulty)}>
              {DIFFICULTIES.map((d) => <option key={d.value} value={d.value}>{d.value} — {d.blurb}</option>)}
            </Select>
          </div>
          <div>
            <div className="mb-1.5 flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-slate-400">
              Capo
              {capoAdvice.capo !== sounding.capo && (
                <button className="normal-case text-emerald-400 hover:text-emerald-300" onClick={() => setCapo(capoAdvice.capo)}>
                  <Gauge className="mr-1 inline h-3 w-3" />Easiest: {capoAdvice.capo || 'none'}
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <IconButton label="Capo down" onClick={() => setCapo(doc.capo - 1)} disabled={doc.capo <= 0}><Minus className="h-4 w-4" /></IconButton>
              <div className="flex-1 text-center text-sm text-white">{doc.capo ? `Fret ${doc.capo}` : 'No capo'}</div>
              <IconButton label="Capo up" onClick={() => setCapo(doc.capo + 1)} disabled={doc.capo >= 9}><Plus className="h-4 w-4" /></IconButton>
            </div>
            <p className="mt-1 text-[11px] text-slate-500">The song sounds the same; only the shapes you play change.</p>
          </div>
        </Card>

        <QualityPanel report={report} />

        <p className="px-1 text-[11px] leading-relaxed text-slate-600">
          Lyrics and chords are written fresh for you. The melody and sound are a synth sketch made in your browser.
          {base.usage && ` This take used ${base.usage.calls} call${base.usage.calls > 1 ? 's' : ''} (about $${base.usage.costUsd.toFixed(3)}).`}
        </p>
      </aside>

      <Modal
        open={!!revising}
        onClose={() => setRevising(null)}
        title={revising?.section ? `Rewrite ${revising.section.label}` : 'Revise the song'}
        footer={
          <>
            <Button variant="ghost" onClick={() => setRevising(null)}>Cancel</Button>
            <Button variant="primary" icon={<Sparkles className="h-4 w-4" />} disabled={!instruction.trim()} onClick={() => void runRevision(instruction, revising?.section ?? null)}>Rewrite</Button>
          </>
        }
      >
        <div className="space-y-3">
          <TextArea rows={3} autoFocus value={instruction} onChange={(e) => setInstruction(e.target.value)} placeholder={revising?.section ? 'What should change in this section?' : 'What should change?'} />
          <div className="flex flex-wrap gap-1.5">
            {QUICK_REVISIONS.map((q) => (
              <button key={q} type="button" onClick={() => setInstruction(q)} className="rounded-full border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:border-emerald-500/60 hover:text-white">{q}</button>
            ))}
          </div>
          {revising?.section && <p className="text-xs text-slate-500">Only this section changes; every other line stays exactly as it is.</p>}
        </div>
      </Modal>
    </div>
  );
}
