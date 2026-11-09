import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Edit3, Globe, Lock, Minus, Plus, RotateCcw, ShieldCheck } from 'lucide-react';
import { chordTokens, chordsUsed, setChordLength } from '@shared/music/chordTokens.ts';
import { parseTabWithMap } from '@shared/song/parse.ts';
import { useAuth } from '../contexts/AuthContext.tsx';
import { usePlayer } from '../hooks/usePlayer.ts';
import { useSpaceToPlay } from '../hooks/useSpaceToPlay.ts';
import { displayContent, docForTab, headerCapo, soundingKey, syncDoc } from '../lib/songView.ts';
import { errorMessage, firstTab, supabase, type SongWithTab } from '../lib/supabase.ts';
import { ChordStrip } from './ChordDiagram.tsx';
import { ExportMenu } from './ExportMenu.tsx';
import { PlayerBar } from './PlayerBar.tsx';
import { SongSheet } from './SongSheet.tsx';
import StemSeparationStatus from './StemSeparationStatus.tsx';
import { Alert, Badge, Button, Card, IconButton, Spinner } from './ui.tsx';
import { QualityPanel } from './SongStudio.tsx';

export type ViewerMode = 'owner' | 'reader' | 'public';

function Stepper({ label, value, min, max, onChange, format }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void; format: (v: number) => string }) {
  return (
    <div>
      <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</div>
      <div className="flex items-center gap-1">
        <IconButton label={`${label} down`} onClick={() => onChange(value - 1)} disabled={value <= min}><Minus className="h-4 w-4" /></IconButton>
        <span className="w-24 text-center text-sm tabular-nums text-white">{format(value)}</span>
        <IconButton label={`${label} up`} onClick={() => onChange(value + 1)} disabled={value >= max}><Plus className="h-4 w-4" /></IconButton>
      </div>
    </div>
  );
}

export function TabViewer({ songId, mode = 'owner', onBack, onEdit, author }: { songId: string; mode?: ViewerMode; onBack: () => void; onEdit?: () => void; author?: string }) {
  const { profile } = useAuth();
  const [song, setSong] = useState<SongWithTab | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [transpose, setTranspose] = useState(0);
  const [capo, setCapo] = useState<number | null>(null);

  const load = useCallback(async () => {
    setError(null);
    const { data, error: e } = await supabase.from('songs').select('*, guitar_tabs(*)').eq('id', songId).maybeSingle();
    if (e) return setError(errorMessage(e, 'Could not load the song'));
    if (!data) return setError('This song does not exist or is not shared with you.');
    setSong(data as unknown as SongWithTab);
  }, [songId]);

  useEffect(() => {
    void load();
  }, [load]);

  const tab = song ? firstTab(song) : undefined;
  const storedCapo = tab ? headerCapo(tab.content) : 0;
  const view = { transpose, capo: capo ?? storedCapo };
  const doc = useMemo(() => (song && tab ? docForTab(tab.content, song.title, song.song_data) : null), [song, tab]);
  const shown = useMemo(() => (tab && doc ? displayContent(tab.content, doc.key, view) : ''), [tab, doc, view.transpose, view.capo]); // eslint-disable-line react-hooks/exhaustive-deps
  const canListen = mode !== 'public';
  const player = usePlayer(canListen ? doc : null, transpose, tab?.tuning ?? 'Standard');
  useSpaceToPlay(player?.toggle);
  const chords = useMemo(() => chordsUsed(shown.split('\n').filter((l) => !/^\s*chords used\s*:/i.test(l)).join('\n')), [shown]);

  if (error) return <div className="space-y-4"><Button variant="ghost" icon={<ArrowLeft className="h-4 w-4" />} onClick={onBack}>Back</Button><Alert tone="error">{error}</Alert></div>;
  if (!song || !tab || !doc) return <Spinner label="Loading song…" />;

  const shift = transpose !== 0 || view.capo !== storedCapo;
  const isOwner = mode === 'owner';

  /** Change one chord's length in the saved tab (the sheet shows the same lines and chords in the same order). */
  const setLength = async (lineIndex: number, hit: number, len: number) => {
    setError(null);
    let content: string;
    try {
      content = setChordLength(tab.content, lineIndex, hit, len);
    } catch (e) {
      return setError(errorMessage(e, 'Could not change that chord'));
    }
    const songData = syncDoc(content, song.title, song.song_data);
    const previous = song;
    setSong({ ...song, song_data: songData, guitar_tabs: [{ ...tab, content }] });
    const { error: e1 } = await supabase.from('guitar_tabs').update({ content }).eq('id', tab.id);
    const { error: e2 } = e1 ? { error: null } : await supabase.from('songs').update({ song_data: songData }).eq('id', song.id);
    if (e1 || e2) {
      setSong(previous);
      setError(errorMessage(e1 ?? e2, 'Could not save the new chord length'));
    }
  };
  const activeChordShape = player?.current ? chordsAtCursor(shown, player.current) : undefined;

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="sm" icon={<ArrowLeft className="h-4 w-4" />} onClick={onBack}>Back</Button>
        <div className="ml-auto flex items-center gap-2">
          {isOwner && onEdit && tab.status === 'draft' && <Button icon={<Edit3 className="h-4 w-4" />} onClick={onEdit}>Edit</Button>}
          {isOwner && onEdit && tab.status === 'finalized' && (
            <Button
              icon={<RotateCcw className="h-4 w-4" />}
              title="Make the tab editable again (it leaves the public gallery until finalized again)"
              onClick={async () => {
                const { error: e } = await supabase.from('guitar_tabs').update({ status: 'draft' }).eq('id', tab.id);
                if (e) setError(errorMessage(e, 'Could not reopen the tab'));
                else onEdit();
              }}
            >
              Reopen to edit
            </Button>
          )}
          {mode !== 'public' && (
            <ExportMenu input={{ title: song.title, content: tab.content, doc, view, copyrightNotice: tab.copyright_notice, author: author ?? profile?.username }} />
          )}
        </div>
      </div>

      <div>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-display text-4xl text-white">{song.title}</h1>
          <Badge tone={tab.status === 'finalized' ? 'emerald' : 'amber'}>{tab.status === 'finalized' ? 'Finalized' : 'Draft'}</Badge>
          {isOwner && <Badge tone={tab.is_public ? 'sky' : 'slate'} icon={tab.is_public ? <Globe className="h-3 w-3" /> : <Lock className="h-3 w-3" />}>{tab.is_public ? 'Public' : 'Private'}</Badge>}
        </div>
        {author && <p className="mt-1 text-sm text-slate-400">by {author}</p>}
        {song.description && <p className="mt-2 max-w-3xl text-slate-400">{song.description}</p>}
        <div className="mt-3 flex flex-wrap gap-1.5 text-xs">
          <Badge tone="emerald">Sounds in {soundingKey(doc.key, transpose)}</Badge>
          <Badge>{tab.tuning ?? 'Standard'} tuning</Badge>
          {tab.difficulty && <Badge>{tab.difficulty}</Badge>}
          {song.genre && <Badge>{song.genre}</Badge>}
          {song.mood && <Badge>{song.mood}</Badge>}
          {song.reading_level && <Badge>{song.reading_level.replace('_', ' ')} words</Badge>}
          <Badge>{doc.tempo} BPM</Badge>
        </div>
        {tab.copyright_notice && (
          <p className="mt-3 flex items-center gap-1.5 text-xs text-slate-500">
            {tab.is_published && <ShieldCheck className="h-3.5 w-3.5 text-violet-400" />}
            {tab.copyright_notice}{tab.is_published && ' · published and protected'}
          </p>
        )}
      </div>

      <div className="no-print flex flex-wrap items-end gap-6 rounded-2xl border border-slate-800 bg-slate-900/50 px-4 py-3">
        <Stepper label="Transpose" value={transpose} min={-11} max={11} onChange={setTranspose} format={(v) => (v === 0 ? 'Original' : `${v > 0 ? '+' : ''}${v}`)} />
        <Stepper label="Capo" value={view.capo} min={0} max={12} onChange={(v) => setCapo(v)} format={(v) => (v === 0 ? 'None' : `Fret ${v}`)} />
        {shift && (
          <div className="flex items-center gap-2 rounded-lg bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
            {transpose !== 0 && <span>Sounds {Math.abs(transpose)} semitone{Math.abs(transpose) > 1 ? 's' : ''} {transpose > 0 ? 'higher' : 'lower'}.</span>}
            {view.capo !== storedCapo && <span>Shapes for capo {view.capo || 'none'}.</span>}
            <button className="inline-flex items-center gap-1 font-medium text-amber-100 hover:underline" onClick={() => { setTranspose(0); setCapo(null); }}>
              <RotateCcw className="h-3 w-3" /> Reset
            </button>
          </div>
        )}
      </div>

      {player ? (
        <div className="sticky top-[4.5rem] z-20"><PlayerBar player={player} /></div>
      ) : (
        <Alert tone="info">Sign in to listen to songs and download them.</Alert>
      )}

      <Card className="no-print p-4">
        <ChordStrip chords={chords} onPlay={player?.strum} activeChord={activeChordShape} />
      </Card>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <SongSheet content={shown} player={player} onSetLength={isOwner && tab.status === 'draft' ? setLength : undefined} />
        <div className="no-print space-y-4">
          {song.quality_report && isOwner && <QualityPanel report={song.quality_report} />}
          {song.audio_url && mode !== 'public' && (
            <Card className="space-y-2 p-4">
              <div className="text-xs font-semibold uppercase tracking-wide text-slate-400">Original recording</div>
              <audio controls preload="none" src={song.audio_url} className="w-full" />
              <p className="text-[11px] text-slate-500">Not synced with the sheet.</p>
            </Card>
          )}
          {song.separation_method === 'api_based' && mode !== 'public' && <StemSeparationStatus songId={song.id} onChange={() => void load()} />}
          {doc.notes?.length ? (
            <Card className="p-4">
              <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Playing notes</div>
              <ul className="list-disc space-y-1 pl-4 text-sm text-slate-300">{doc.notes.map((n) => <li key={n}>{n}</li>)}</ul>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/** Chord name (as shown in the sheet) under the player's cursor. */
function chordsAtCursor(content: string, cur: { section: number; line: number; hit: number }): string | undefined {
  const idx = parseTabWithMap(content).lineMap[cur.section]?.[cur.line]?.[0];
  if (idx === undefined) return undefined;
  return chordTokens(content.split(/\n/)[idx] ?? '')[cur.hit]?.text;
}
