import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, CheckCircle2, Eye, Lock, Minus, Plus, RotateCcw, Save, Sparkles, Trash2, Wand2 } from 'lucide-react';
import { setChordLength, updateChordsUsedLine } from '@shared/music/chordTokens.ts';
import { PATTERNS } from '@shared/music/patterns.ts';
import { TUNINGS } from '@shared/music/theory.ts';
import { renderSong } from '@shared/song/render.ts';
import { DEFAULT_REQUEST, DIFFICULTIES, READING_LEVELS, STRUCTURE_PRESETS, type Difficulty, type MoodWeight, type SongRequest } from '@shared/song/request.ts';
import { useAuth } from '../contexts/AuthContext.tsx';
import { usePlayer } from '../hooks/usePlayer.ts';
import { reviseSong } from '../lib/songApi.ts';
import { displayContent, docForTab, headerCapo, syncDoc, contentHash } from '../lib/songView.ts';
import { errorMessage, firstTab, supabase, type SongWithTab } from '../lib/supabase.ts';
import { ChordManipulationTools } from './ChordManipulationTools.tsx';
import { ChordPositionEditor } from './ChordPositionEditor.tsx';
import { ExportMenu } from './ExportMenu.tsx';
import { MoodSelector } from './MoodSelector.tsx';
import { PlayerBar } from './PlayerBar.tsx';
import { SongSheet } from './SongSheet.tsx';
import { SongStructureSelector } from './SongStructureSelector.tsx';
import { Alert, Button, Card, Field, IconButton, Input, Modal, Segmented, Select, Spinner, TextArea } from './ui.tsx';

const LICENSES = ['All Rights Reserved', 'CC BY', 'CC BY-SA', 'CC BY-NC', 'CC BY-NC-SA', 'Public Domain'];

/** Rewrite the "SONG STRUCTURE:" header. Returns null when the header is missing. */
export function updateStructureLine(content: string, parts: string[]): string | null {
  const re = /^\s*song structure\s*:.*$/im;
  if (!re.test(content)) return null;
  return content.replace(re, `SONG STRUCTURE: ${parts.join(' - ')}`);
}

interface Form {
  title: string;
  description: string;
  genre: string;
  content: string;
  tuning: string;
  difficulty: string;
  readingLevel: string;
  holder: string;
  year: string;
  license: string;
  isPublished: boolean;
  isPublic: boolean;
  structureType: string;
  parts: string[];
  moods: MoodWeight[];
  picking: string;
}

function formFrom(song: SongWithTab): Form {
  const tab = firstTab(song)!;
  return {
    title: song.title,
    description: song.description ?? '',
    genre: song.genre ?? '',
    content: tab.content,
    tuning: tab.tuning ?? 'Standard',
    difficulty: tab.difficulty || 'Intermediate',
    readingLevel: song.reading_level ?? 'middle_school',
    holder: tab.copyright_holder ?? '',
    year: String(tab.copyright_year ?? new Date().getFullYear()),
    license: tab.license_type ?? 'All Rights Reserved',
    isPublished: tab.is_published,
    isPublic: tab.is_public,
    structureType: song.song_structure_type ?? 'ABABCB',
    parts: song.song_parts ?? STRUCTURE_PRESETS[0].parts,
    moods: song.moods ?? [],
    picking: song.song_data?.picking ?? 'strum',
  };
}

type Panel = 'text' | 'positions' | 'tools';

export function TabEditor({ songId, onBack, onDeleted }: { songId: string; onBack: () => void; onDeleted: () => void }) {
  const { profile } = useAuth();
  const [song, setSong] = useState<SongWithTab | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [saved, setSaved] = useState<Form | null>(null);
  const [panel, setPanel] = useState<Panel>('text');
  const [transpose, setTranspose] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmFinal, setConfirmFinal] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [aiText, setAiText] = useState('');
  const [aiBusy, setAiBusy] = useState(false);

  const load = useCallback(async () => {
    const { data, error: e } = await supabase.from('songs').select('*, guitar_tabs(*)').eq('id', songId).maybeSingle();
    if (e || !data) return setError(errorMessage(e, 'Could not load the song'));
    const s = data as unknown as SongWithTab;
    if (!firstTab(s)) return setError('This song has no tab.');
    setSong(s);
    const f = formFrom(s);
    setForm(f);
    setSaved(f);
  }, [songId]);

  useEffect(() => {
    void load();
  }, [load]);

  const dirty = !!form && !!saved && JSON.stringify(form) !== JSON.stringify(saved);
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);

  const doc = useMemo(() => (form && song ? { ...docForTab(form.content, form.title, song.song_data), picking: form.picking } : null), [form, song]);
  const preview = useMemo(() => (form && doc && transpose ? displayContent(form.content, doc.key, { transpose, capo: headerCapo(form.content) }) : null), [form, doc, transpose]);
  const player = usePlayer(doc, transpose, form?.tuning ?? 'Standard');

  if (error && !form) return <div className="space-y-4"><Button variant="ghost" icon={<ArrowLeft className="h-4 w-4" />} onClick={onBack}>Back</Button><Alert tone="error">{error}</Alert></div>;
  if (!song || !form || !doc) return <Spinner label="Loading editor…" />;
  const tab = firstTab(song)!;
  const locked = tab.status === 'finalized';

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => (f ? { ...f, [k]: v } : f));

  function setStructure(type: string, parts: string[]) {
    setForm((f) => {
      if (!f) return f;
      const updated = updateStructureLine(f.content, parts);
      if (updated === null) setNotice('This tab has no “SONG STRUCTURE:” line, so only the song details were updated.');
      return { ...f, structureType: type, parts, content: updated ?? f.content };
    });
  }

  async function save(finalize = false): Promise<boolean> {
    if (!form) return false;
    const year = Number(form.year);
    if (!Number.isInteger(year) || year < 1900 || year > new Date().getFullYear() + 1) {
      setError('Copyright year must be a valid year.');
      return false;
    }
    if (!form.title.trim()) {
      setError('The song needs a title.');
      return false;
    }
    setSaving(true);
    setError(null);
    const content = updateChordsUsedLine(form.content);
    const songData = { ...syncDoc(content, form.title, song!.song_data), picking: form.picking };
    const notice = form.holder.trim() ? `© ${year} ${form.holder.trim()}. ${form.license}` : '';
    const { error: e1 } = await supabase.from('guitar_tabs').update({
      content,
      tuning: form.tuning,
      difficulty: form.difficulty,
      is_public: form.isPublic,
      copyright_holder: form.holder.trim(),
      copyright_year: year,
      license_type: form.license,
      is_published: form.isPublished,
      copyright_notice: notice,
      ...(finalize ? { status: 'finalized' as const } : {}),
    }).eq('id', tab.id);
    if (e1) {
      setSaving(false);
      setError(errorMessage(e1, 'Could not save the tab'));
      return false;
    }
    const topMood = [...form.moods].sort((a, b) => b.percentage - a.percentage)[0]?.name ?? song!.mood ?? '';
    const { error: e2 } = await supabase.from('songs').update({
      title: form.title.trim(),
      description: form.description,
      genre: form.genre,
      song_structure_type: form.structureType,
      song_parts: form.parts,
      reading_level: form.readingLevel,
      moods: form.moods,
      mood: topMood,
      song_data: songData,
      key_signature: songData.key,
      tempo: songData.tempo,
    }).eq('id', song!.id);
    setSaving(false);
    if (e2) {
      setError(errorMessage(e2, 'The tab saved, but the song details did not'));
      return false;
    }
    const next = { ...form, content };
    setForm(next);
    setSaved(next);
    setSong({ ...song!, song_data: songData, title: form.title.trim(), guitar_tabs: [{ ...tab, content, status: finalize ? 'finalized' : tab.status }] });
    setNotice(finalize ? 'Finalized. The tab is now read-only.' : 'Saved.');
    window.setTimeout(() => setNotice(null), 2500);
    return true;
  }

  function commitTranspose() {
    if (!preview) return;
    // Bake the shift in: chords move and the key line follows.
    set('content', updateChordsUsedLine(preview));
    setTranspose(0);
    setNotice('Transposition written into the tab. Save to keep it.');
  }

  async function aiRevise() {
    if (!form || !doc || !aiText.trim()) return;
    setAiBusy(true);
    setError(null);
    try {
      const request: SongRequest = {
        ...DEFAULT_REQUEST,
        ...(song!.generation_request ?? {}),
        difficulty: (form.difficulty as Difficulty) || 'Intermediate',
        readingLevel: (form.readingLevel as SongRequest['readingLevel']) || 'middle_school',
        rhymeScheme: (song!.rhyme_structure as SongRequest['rhymeScheme']) || 'ABAB',
        structure: form.parts,
      };
      const r = await reviseSong({ ...doc, capo: headerCapo(form.content) }, { instruction: aiText }, request);
      const content = renderSong(r.song, { artist: profile?.username ?? undefined });
      setForm({ ...form, content, title: r.song.title || form.title });
      setSong({ ...song!, song_data: { ...r.song, sourceHash: contentHash(content) } });
      setAiOpen(false);
      setAiText('');
      setNotice('The writer revised the song. Listen, then save to keep it.');
    } catch (e) {
      setError(errorMessage(e, 'The revision did not go through'));
    } finally {
      setAiBusy(false);
    }
  }

  async function reopen() {
    const { error: e } = await supabase.from('guitar_tabs').update({ status: 'draft' }).eq('id', tab.id);
    if (e) return setError(errorMessage(e, 'Could not reopen the tab'));
    await load();
  }

  async function remove() {
    const { error: e } = await supabase.from('songs').delete().eq('id', song!.id);
    if (e) return setError(errorMessage(e, 'Could not delete'));
    onDeleted();
  }

  const back = () => {
    if (dirty && !window.confirm('You have unsaved changes. Leave without saving?')) return;
    onBack();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="sm" icon={<ArrowLeft className="h-4 w-4" />} onClick={back}>Back to song</Button>
        {dirty && <span className="text-xs text-amber-300">Unsaved changes</span>}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <ExportMenu input={{ title: form.title, content: form.content, doc, view: { transpose: 0, capo: headerCapo(form.content) }, copyrightNotice: tab.copyright_notice, author: profile?.username }} />
          {!locked && <Button icon={<Wand2 className="h-4 w-4" />} onClick={() => setAiOpen(true)}>AI revise</Button>}
          {!locked && <Button variant="primary" icon={<Save className="h-4 w-4" />} loading={saving} onClick={() => void save()}>Save draft</Button>}
          {!locked && <Button variant="subtle" icon={<CheckCircle2 className="h-4 w-4" />} onClick={() => setConfirmFinal(true)}>Finalize</Button>}
          {locked && <Button icon={<RotateCcw className="h-4 w-4" />} onClick={() => void reopen()}>Reopen for editing</Button>}
        </div>
      </div>

      {locked && <Alert tone="info" title="This tab is finalized">It's read-only. Reopen it to make changes; while reopened it is hidden from the public gallery.</Alert>}
      {error && <Alert tone="error" onClose={() => setError(null)}>{error}</Alert>}
      {notice && <Alert tone="success" onClose={() => setNotice(null)}>{notice}</Alert>}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-4">
          <Input value={form.title} onChange={(e) => set('title', e.target.value)} disabled={locked} aria-label="Title" className="!h-14 font-display !text-2xl" />
          {player && <PlayerBar player={player} compact />}
          <div className="flex flex-wrap items-center gap-3">
            <Segmented<Panel>
              value={panel}
              onChange={setPanel}
              options={[{ value: 'text', label: 'Text' }, { value: 'positions', label: 'Chord positions' }, { value: 'tools', label: 'Chord tools' }]}
            />
            <div className="ml-auto flex items-center gap-1 rounded-lg border border-slate-800 px-2 py-1 text-xs text-slate-400">
              Transpose
              <IconButton label="Down a semitone" onClick={() => setTranspose(transpose - 1)} disabled={locked || transpose <= -11}><Minus className="h-3.5 w-3.5" /></IconButton>
              <span className="w-8 text-center tabular-nums text-white">{transpose > 0 ? `+${transpose}` : transpose}</span>
              <IconButton label="Up a semitone" onClick={() => setTranspose(transpose + 1)} disabled={locked || transpose >= 11}><Plus className="h-3.5 w-3.5" /></IconButton>
            </div>
          </div>
          {preview ? (
            <div className="space-y-3">
              <Alert tone="warning" title={`Previewing ${transpose > 0 ? '+' : ''}${transpose} semitones`}>
                Editing is paused while you preview.{' '}
                <button className="font-semibold underline" onClick={commitTranspose}>Commit to the tab</button> or{' '}
                <button className="font-semibold underline" onClick={() => setTranspose(0)}>reset</button>.
              </Alert>
              <SongSheet content={preview} player={player} />
            </div>
          ) : panel === 'text' ? (
            <TextArea
              value={form.content}
              onChange={(e) => set('content', e.target.value)}
              rows={28}
              spellCheck={false}
              disabled={locked}
              className="sheet !whitespace-pre text-sm"
            />
          ) : panel === 'positions' ? (
            <Card className="p-4"><ChordPositionEditor content={form.content} onChange={(c) => set('content', c)} disabled={locked} /></Card>
          ) : (
            <Card className="p-4"><ChordManipulationTools content={form.content} onChange={(c) => set('content', c)} disabled={locked} /></Card>
          )}
          {!preview && panel === 'text' && (
            <p className="text-xs text-slate-500">
              Chord lengths: each chord lasts one bar. Write <span className="font-mono text-slate-400">Bm7*2</span> for two bars,{' '}
              <span className="font-mono text-slate-400">D*1/2</span> for half a bar, or click a chord in the preview below.
            </p>
          )}
          {!preview && panel === 'text' && (
            <details className="rounded-xl border border-slate-800 p-3">
              <summary className="flex cursor-pointer items-center gap-2 text-sm text-slate-400"><Eye className="h-4 w-4" /> Preview with playback highlight</summary>
              <div className="mt-3">
                <SongSheet
                  content={form.content}
                  player={player}
                  onSetLength={locked ? undefined : (line, hit, len) => set('content', setChordLength(form.content, line, hit, len))}
                />
              </div>
            </details>
          )}
        </div>

        <div className="space-y-4">
          <Card className="space-y-4 p-4">
            <Field label="Description"><TextArea rows={2} value={form.description} onChange={(e) => set('description', e.target.value)} disabled={locked} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Tuning"><Select value={form.tuning} onChange={(e) => set('tuning', e.target.value)} disabled={locked}>{Object.keys(TUNINGS).map((t) => <option key={t}>{t}</option>)}</Select></Field>
              <Field label="Difficulty"><Select value={form.difficulty} onChange={(e) => set('difficulty', e.target.value)} disabled={locked}>{DIFFICULTIES.map((d) => <option key={d.value}>{d.value}</option>)}</Select></Field>
              <Field label="Words"><Select value={form.readingLevel} onChange={(e) => set('readingLevel', e.target.value)} disabled={locked}>{READING_LEVELS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}</Select></Field>
              <Field label="Genre"><Input value={form.genre} onChange={(e) => set('genre', e.target.value)} disabled={locked} /></Field>
            </div>
            <Field label="Accompaniment" hint={PATTERNS.find((p) => p.id === form.picking)?.blurb}>
              <Select value={form.picking} onChange={(e) => set('picking', e.target.value)} disabled={locked}>
                {PATTERNS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </Select>
            </Field>
          </Card>
          <Card className="space-y-3 p-4">
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-400">Structure</div>
            <SongStructureSelector type={form.structureType} parts={form.parts} onChange={setStructure} />
          </Card>
          <Card className="space-y-3 p-4">
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-400">Moods</div>
            <MoodSelector value={form.moods} onChange={(m) => set('moods', m)} />
          </Card>
          <Card className="space-y-3 p-4">
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-400">Sharing & copyright</div>
            <div className="grid grid-cols-[1fr_90px] gap-3">
              <Field label="Holder"><Input value={form.holder} onChange={(e) => set('holder', e.target.value)} disabled={locked} /></Field>
              <Field label="Year"><Input inputMode="numeric" value={form.year} onChange={(e) => set('year', e.target.value.replace(/\D/g, '').slice(0, 4))} disabled={locked} /></Field>
            </div>
            <Field label="License"><Select value={form.license} onChange={(e) => set('license', e.target.value)} disabled={locked}>{LICENSES.map((l) => <option key={l}>{l}</option>)}</Select></Field>
            <label className="flex items-center gap-2 text-sm text-slate-300"><input type="checkbox" checked={form.isPublished} onChange={(e) => set('isPublished', e.target.checked)} disabled={locked} /> Published (show copyright as protected)</label>
            <label className="flex items-center gap-2 text-sm text-slate-300"><input type="checkbox" checked={form.isPublic} onChange={(e) => set('isPublic', e.target.checked)} disabled={locked} /> Public (appears in Discover once finalized)</label>
            {form.holder && <p className="text-xs text-slate-500">© {form.year} {form.holder}. {form.license}</p>}
          </Card>
          <Button variant="ghost" className="w-full hover:!text-rose-300" icon={<Trash2 className="h-4 w-4" />} onClick={() => setConfirmDelete(true)}>Delete song</Button>
        </div>
      </div>

      <Modal open={confirmFinal} onClose={() => setConfirmFinal(false)} title="Finalize this tab?"
        footer={<><Button variant="ghost" onClick={() => setConfirmFinal(false)}>Not yet</Button><Button variant="primary" icon={<Lock className="h-4 w-4" />} onClick={async () => { setConfirmFinal(false); await save(true); }}>Save & finalize</Button></>}>
        <p className="text-sm text-slate-300">Your changes are saved and the tab becomes read-only. {form.isPublic && 'Because it is public, it will appear in Discover.'} You can reopen it later.</p>
      </Modal>
      <Modal open={confirmDelete} onClose={() => setConfirmDelete(false)} title="Delete this song?"
        footer={<><Button variant="ghost" onClick={() => setConfirmDelete(false)}>Keep it</Button><Button variant="danger" onClick={() => void remove()}>Delete forever</Button></>}>
        <p className="text-sm text-slate-300">“{form.title}” and its tab will be removed. This can't be undone.</p>
      </Modal>
      <Modal open={aiOpen} onClose={() => setAiOpen(false)} title="Ask the writer to revise"
        footer={<><Button variant="ghost" onClick={() => setAiOpen(false)}>Cancel</Button><Button variant="primary" loading={aiBusy} icon={<Sparkles className="h-4 w-4" />} disabled={!aiText.trim()} onClick={() => void aiRevise()}>Revise</Button></>}>
        <div className="space-y-2">
          <TextArea rows={3} autoFocus value={aiText} onChange={(e) => setAiText(e.target.value)} placeholder="e.g. Rewrite verse 2 so it happens ten years later; keep the chorus" />
          <p className="text-xs text-slate-500">The tab text is replaced with the revised song (your unsaved edits are included in what the writer sees). Nothing is saved until you press Save.</p>
        </div>
      </Modal>
    </div>
  );
}
