import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Dice5, Loader2, Sparkles, X } from 'lucide-react';
import {
  DEFAULT_REQUEST, DIFFICULTIES, GENRES, READING_LEVELS, RHYME_STRUCTURES, type PointOfView, type SongRequest,
} from '@shared/song/request.ts';
import { useAuth } from '../contexts/AuthContext.tsx';
import { writeSong, type GenerationResult } from '../lib/songApi.ts';
import { errorMessage } from '../lib/supabase.ts';
import { MoodSelector } from './MoodSelector.tsx';
import { SongStructureSelector } from './SongStructureSelector.tsx';
import { SongStudio } from './SongStudio.tsx';
import { Alert, Button, Card, cx, Field, Input, Segmented, Select, TextArea } from './ui.tsx';

const STARTERS = [
  'My dad teaching me to drive in his old truck, and what he was really trying to say',
  'Two friends who drifted apart meet again at a gas station at 2 a.m.',
  'A love song for someone who works the night shift',
  'Leaving the town you grew up in, and the one thing you forgot to pack',
  'A funny song about a cat who thinks it owns the house',
  'Learning to forgive yourself after a year that went wrong',
  'The last summer before everything changed',
  'A lullaby for a newborn, from a nervous first-time parent',
];

const STAGES = ['Finding the hook…', 'Sketching the story…', 'Writing verse one…', 'Building the chorus…', 'Choosing chords…', 'Checking rhymes and prosody…', 'Polishing…'];

const STORAGE_KEY = 'tabforge.lastRequest';

function loadSaved(): SongRequest {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return { ...DEFAULT_REQUEST, ...JSON.parse(raw), idea: '', title: undefined, mustInclude: undefined };
  } catch {
    /* private mode or bad data */
  }
  return DEFAULT_REQUEST;
}

export function SongWriter({ onCreated }: { onCreated: (songId: string) => void }) {
  const { profile } = useAuth();
  const [req, setReq] = useState<SongRequest>(loadSaved);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [takes, setTakes] = useState<GenerationResult[]>([]);
  const [active, setActive] = useState<GenerationResult | null>(null);
  const [sentRequest, setSentRequest] = useState<SongRequest | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const set = <K extends keyof SongRequest>(k: K, v: SongRequest[K]) => setReq((r) => ({ ...r, [k]: v }));

  useEffect(() => {
    if (!busy) return;
    const started = Date.now();
    const id = window.setInterval(() => {
      const s = Math.floor((Date.now() - started) / 1000);
      setElapsed(s);
      setStage(Math.min(STAGES.length - 1, Math.floor(s / 6)));
    }, 500);
    return () => window.clearInterval(id);
  }, [busy]);

  async function generate(request: SongRequest = req) {
    if (!request.structure.length) {
      setError('Add at least one part to the structure.');
      return;
    }
    setError(null);
    setBusy(true);
    setStage(0);
    setElapsed(0);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(request));
    } catch {
      /* ignore */
    }
    try {
      const r = await writeSong(request, ctrl.signal);
      setTakes((t) => [...t, r]);
      setActive(r);
      setSentRequest(request);
    } catch (e) {
      if ((e as DOMException).name !== 'AbortError') setError(errorMessage(e, 'The song could not be written'));
    } finally {
      setBusy(false);
      abortRef.current = null;
    }
  }

  if (active && sentRequest) {
    return (
      <div className="space-y-4">
        {takes.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-xs text-slate-500">Takes:</span>
            {takes.map((t, i) => (
              <button key={i} onClick={() => setActive(t)} className={cx('rounded-lg px-2.5 py-1 text-xs', t === active ? 'bg-emerald-500 text-slate-950' : 'bg-slate-800 text-slate-300 hover:bg-slate-700')}>
                {i + 1}. {t.song.title}
              </button>
            ))}
          </div>
        )}
        {error && <Alert tone="error" onClose={() => setError(null)}>{error}</Alert>}
        <SongStudio
          initial={active}
          request={sentRequest}
          takes={takes}
          takingAnother={busy}
          onBack={() => setActive(null)}
          onAnotherTake={() => void generate(sentRequest)}
          onSaved={onCreated}
        />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Card className="overflow-hidden">
        <div className="space-y-5 p-5 sm:p-6">
          <Field label="What's the song about?">
            <TextArea
              rows={4}
              value={req.idea}
              onChange={(e) => set('idea', e.target.value)}
              placeholder="A person, a moment, a feeling, a story. The more specific, the better the song."
              className="text-base"
            />
          </Field>
          <div className="flex flex-wrap gap-1.5">
            {STARTERS.slice(0, 5).map((s) => (
              <button key={s} type="button" onClick={() => set('idea', s)} className="rounded-full border border-slate-700 px-3 py-1 text-xs text-slate-400 hover:border-emerald-500/60 hover:text-white">
                {s.length > 48 ? `${s.slice(0, 46)}…` : s}
              </button>
            ))}
            <button type="button" onClick={() => set('idea', STARTERS[Math.floor(Math.random() * STARTERS.length)])} className="inline-flex items-center gap-1 rounded-full border border-dashed border-slate-600 px-3 py-1 text-xs text-slate-400 hover:text-white">
              <Dice5 className="h-3 w-3" /> Random idea
            </button>
          </div>

          <Field label="Genre (up to 3)">
            <div className="flex flex-wrap gap-1.5">
              {GENRES.map((g) => {
                const on = req.genres.includes(g);
                return (
                  <button
                    key={g}
                    type="button"
                    onClick={() => set('genres', on ? req.genres.filter((x) => x !== g) : req.genres.length < 3 ? [...req.genres, g] : req.genres)}
                    className={cx('rounded-full px-3 py-1 text-xs font-medium capitalize ring-1 ring-inset', on ? 'bg-sky-500/20 text-sky-200 ring-sky-500/50' : 'text-slate-400 ring-slate-700 hover:text-white')}
                  >
                    {g}
                  </button>
                );
              })}
            </div>
          </Field>

          <Field label="Mood">
            <MoodSelector value={req.moods} onChange={(m) => set('moods', m)} />
          </Field>

          <Field label="Your guitar level">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {DIFFICULTIES.map((d) => (
                <button
                  key={d.value}
                  type="button"
                  onClick={() => set('difficulty', d.value)}
                  className={cx('rounded-xl border p-3 text-left transition-colors', req.difficulty === d.value ? 'border-emerald-500 bg-emerald-500/10' : 'border-slate-800 hover:border-slate-600')}
                >
                  <div className="text-sm font-semibold text-white">{d.value}</div>
                  <div className="mt-0.5 text-[11px] leading-snug text-slate-400">{d.blurb}</div>
                </button>
              ))}
            </div>
          </Field>
        </div>

        <button type="button" onClick={() => setMore(!more)} className="flex w-full items-center justify-between border-t border-slate-800 bg-slate-900/40 px-6 py-3 text-sm text-slate-300 hover:text-white">
          <span>Song shape, rhyme, words and more</span>
          {more ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </button>
        {more && (
          <div className="grid gap-5 border-t border-slate-800 p-5 sm:grid-cols-2 sm:p-6">
            <Field label="Title" hint="Leave empty and the writer finds one">
              <Input value={req.title ?? ''} onChange={(e) => set('title', e.target.value || undefined)} />
            </Field>
            <Field label="Point of view">
              <Segmented<PointOfView>
                size="sm"
                value={req.pointOfView}
                onChange={(v) => set('pointOfView', v)}
                options={[{ value: 'any', label: 'Any' }, { value: 'first', label: 'I' }, { value: 'second', label: 'You' }, { value: 'third', label: 'They' }]}
              />
            </Field>
            <Field label="Structure" className="sm:col-span-2">
              <SongStructureSelector type={req.structureType} parts={req.structure} onChange={(t, p) => setReq((r) => ({ ...r, structureType: t, structure: p }))} />
            </Field>
            <Field label="Rhyme scheme">
              <Select value={req.rhymeScheme} onChange={(e) => set('rhymeScheme', e.target.value as SongRequest['rhymeScheme'])}>
                {RHYME_STRUCTURES.map((r) => <option key={r.value} value={r.value}>{r.value} — {r.blurb}</option>)}
              </Select>
            </Field>
            <Field label="Words">
              <Select value={req.readingLevel} onChange={(e) => set('readingLevel', e.target.value as SongRequest['readingLevel'])}>
                {READING_LEVELS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
              </Select>
            </Field>
            <Field label="Key" hint="Empty = best key for the mood">
              <Input value={req.key ?? ''} onChange={(e) => set('key', e.target.value || undefined)} placeholder="e.g. G, Em, D dorian" />
            </Field>
            <Field label="Tempo (BPM)">
              <Input type="number" min={50} max={200} value={req.tempo ?? ''} onChange={(e) => set('tempo', e.target.value ? Number(e.target.value) : undefined)} placeholder="Writer's choice" />
            </Field>
            <Field label="Time signature">
              <Select value={req.timeSignature ?? ''} onChange={(e) => set('timeSignature', e.target.value || undefined)}>
                <option value="">Writer's choice</option>
                {['4/4', '3/4', '6/8', '12/8'].map((t) => <option key={t}>{t}</option>)}
              </Select>
            </Field>
            <Field label="Language">
              <Input value={req.language ?? ''} onChange={(e) => set('language', e.target.value || undefined)} placeholder="English" />
            </Field>
            <Field label="Vibe or era" hint="e.g. 70s Laurel Canyon, campfire, modern Nashville. No artist copying." className="sm:col-span-2">
              <Input value={req.vibe ?? ''} onChange={(e) => set('vibe', e.target.value || undefined)} />
            </Field>
            <Field label="Must include" hint="Names, places, details to work in" className="sm:col-span-2">
              <Input value={req.mustInclude ?? ''} onChange={(e) => set('mustInclude', e.target.value || undefined)} placeholder="e.g. Route 9, a blue Chevy, the word 'lighthouse'" />
            </Field>
            <Field label="Familiar ↔ Bold" className="sm:col-span-2" hint="Bold takes more creative risks in angle and imagery">
              <input type="range" min={0} max={100} value={Math.round(req.adventurousness * 100)} onChange={(e) => set('adventurousness', Number(e.target.value) / 100)} className="w-full" />
            </Field>
          </div>
        )}
      </Card>

      {error && <Alert tone="error" onClose={() => setError(null)}>{error}</Alert>}

      {busy ? (
        <Card className="flex items-center gap-4 p-5">
          <Loader2 className="h-6 w-6 shrink-0 animate-spin text-emerald-400" />
          <div className="flex-1">
            <div className="font-medium text-white">{STAGES[stage]}</div>
            <div className="text-xs text-slate-500">{elapsed}s · a full song usually takes 30–90 seconds</div>
          </div>
          <Button variant="ghost" size="sm" icon={<X className="h-4 w-4" />} onClick={() => abortRef.current?.abort()}>Stop waiting</Button>
        </Card>
      ) : (
        <div className="flex flex-col items-center gap-2">
          <Button variant="primary" size="lg" className="w-full sm:w-auto sm:px-10" icon={<Sparkles className="h-5 w-5" />} onClick={() => void generate()}>
            {req.idea.trim() ? 'Write my song' : 'Surprise me'}
          </Button>
          <p className="text-xs text-slate-500">Written for {profile?.username ?? 'you'}. You can listen, revise and change the key before saving.</p>
        </div>
      )}
    </div>
  );
}
