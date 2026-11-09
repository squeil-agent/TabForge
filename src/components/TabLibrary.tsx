import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, Edit3, Eye, FileText, Globe, Lock, Mic, Music, Search, ShieldCheck, Sparkles, Trash2 } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { errorMessage, firstTab, supabase, type CreationMethod, type SongWithTab } from '../lib/supabase.ts';
import { docForTab, EXPORT_FORMATS, exportSong, type ExportFormat } from '../lib/songView.ts';
import { Alert, Badge, Button, Card, EmptyState, IconButton, Input, Modal, Segmented } from './ui.tsx';

const METHOD: Record<CreationMethod, { label: string; icon: JSX.Element; tone: 'emerald' | 'sky' | 'slate' }> = {
  ai_prompt: { label: 'Written with AI', icon: <Sparkles className="h-3 w-3" />, tone: 'emerald' },
  audio_upload: { label: 'From audio', icon: <Mic className="h-3 w-3" />, tone: 'sky' },
  manual_upload: { label: 'Imported', icon: <FileText className="h-3 w-3" />, tone: 'slate' },
};

type Filter = 'all' | 'draft' | 'finalized' | 'public';

export function TabLibrary({ onOpen, onCreate }: { onOpen: (songId: string, mode: 'view' | 'edit') => void; onCreate: () => void }) {
  const { user, profile } = useAuth();
  const [songs, setSongs] = useState<SongWithTab[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [deleting, setDeleting] = useState<SongWithTab | null>(null);
  const [busyDelete, setBusyDelete] = useState(false);
  const [exportFor, setExportFor] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!user) return;
    setError(null);
    const { data, error: e } = await supabase
      .from('songs')
      .select('*, guitar_tabs(*)')
      .eq('artist_id', user.id)
      .order('updated_at', { ascending: false });
    if (e) {
      setError(errorMessage(e, 'Could not load your songs'));
      setSongs([]);
      return;
    }
    setSongs((data ?? []) as unknown as SongWithTab[]);
  }, [user]);

  useEffect(() => {
    void load();
  }, [load]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (songs ?? []).filter((s) => {
      const t = firstTab(s);
      if (filter === 'draft' && t?.status !== 'draft') return false;
      if (filter === 'finalized' && t?.status !== 'finalized') return false;
      if (filter === 'public' && !t?.is_public) return false;
      if (!q) return true;
      return [s.title, s.genre, s.mood, s.description, s.key_signature].some((x) => x?.toLowerCase().includes(q));
    });
  }, [songs, query, filter]);

  async function confirmDelete() {
    if (!deleting) return;
    setBusyDelete(true);
    const { error: e } = await supabase.from('songs').delete().eq('id', deleting.id);
    setBusyDelete(false);
    if (e) {
      setError(errorMessage(e, 'Could not delete the song'));
      return;
    }
    if (deleting.audio_url && user) {
      // Best effort: remove the uploaded audio too.
      const path = deleting.audio_url.split('/audio-files/')[1];
      if (path?.startsWith(`${user.id}/`)) await supabase.storage.from('audio-files').remove([decodeURIComponent(path)]);
    }
    setDeleting(null);
    setSongs((xs) => xs?.filter((s) => s.id !== deleting.id) ?? null);
  }

  function doExport(song: SongWithTab, format: ExportFormat) {
    const tab = firstTab(song);
    if (!tab) return;
    try {
      exportSong(format, {
        title: song.title,
        content: tab.content,
        doc: docForTab(tab.content, song.title, song.song_data),
        view: { transpose: 0, capo: 0 },
        copyrightNotice: tab.copyright_notice,
        author: profile?.username,
      });
      setExportFor(null);
    } catch (e) {
      setError(errorMessage(e, 'Export failed'));
    }
  }

  if (songs === null) {
    return (
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="h-44 animate-pulse rounded-2xl border border-slate-800 bg-slate-900/50" />
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-3xl text-white">My songs</h1>
          <p className="mt-1 text-sm text-slate-400">{songs.length} song{songs.length === 1 ? '' : 's'} in your library</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <Input placeholder="Search title, genre, key…" value={query} onChange={(e) => setQuery(e.target.value)} className="w-56 pl-9" />
          </div>
          <Segmented<Filter>
            size="sm"
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all', label: 'All' },
              { value: 'draft', label: 'Drafts' },
              { value: 'finalized', label: 'Final' },
              { value: 'public', label: 'Public' },
            ]}
          />
        </div>
      </div>

      {error && <Alert tone="error" onClose={() => setError(null)}>{error} <button className="underline" onClick={() => void load()}>Retry</button></Alert>}

      {songs.length === 0 && !error ? (
        <EmptyState
          icon={<Music className="h-6 w-6" />}
          title="Your first song is one idea away"
          action={<Button variant="primary" icon={<Sparkles className="h-4 w-4" />} onClick={onCreate}>Write a song</Button>}
        >
          Describe a feeling, a memory or a story. TabForge writes the words and chords, plays it back, and gives you a chart for your level.
        </EmptyState>
      ) : visible.length === 0 ? (
        <p className="py-12 text-center text-sm text-slate-500">No songs match.</p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {visible.map((song) => {
            const tab = firstTab(song);
            const method = METHOD[song.creation_method];
            const score = song.quality_report?.score;
            return (
              <Card key={song.id} className="group flex flex-col p-5 transition-colors hover:border-slate-700">
                <button className="text-left" onClick={() => onOpen(song.id, 'view')}>
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="line-clamp-2 font-display text-lg leading-snug text-white group-hover:text-emerald-300">{song.title}</h3>
                    {score !== undefined && <span className="shrink-0 rounded-md bg-slate-800 px-1.5 py-0.5 text-[11px] text-slate-400" title="Song health score">{score}</span>}
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    {[song.key_signature && `Key ${song.key_signature}`, song.tempo && `${song.tempo} BPM`, tab?.tuning !== 'Standard' && tab?.tuning, tab?.difficulty].filter(Boolean).join(' · ') || 'No details yet'}
                  </p>
                  {song.description && <p className="mt-2 line-clamp-2 text-sm text-slate-400">{song.description}</p>}
                </button>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  <Badge tone={method.tone} icon={method.icon}>{method.label}</Badge>
                  <Badge tone={tab?.status === 'finalized' ? 'emerald' : 'amber'}>{tab?.status === 'finalized' ? 'Finalized' : 'Draft'}</Badge>
                  <Badge tone={tab?.is_public ? 'sky' : 'slate'} icon={tab?.is_public ? <Globe className="h-3 w-3" /> : <Lock className="h-3 w-3" />}>{tab?.is_public ? 'Public' : 'Private'}</Badge>
                  {tab?.is_published && <Badge tone="violet" icon={<ShieldCheck className="h-3 w-3" />}>Published</Badge>}
                  {song.genre && <Badge>{song.genre}</Badge>}
                </div>
                <div className="mt-auto flex items-center justify-between pt-4">
                  <span className="text-[11px] text-slate-600">{new Date(song.created_at).toLocaleDateString()}</span>
                  <div className="flex items-center gap-0.5">
                    <IconButton label="Open" onClick={() => onOpen(song.id, 'view')}><Eye className="h-4 w-4" /></IconButton>
                    <IconButton label="Edit" onClick={() => onOpen(song.id, 'edit')} disabled={tab?.status === 'finalized'}><Edit3 className="h-4 w-4" /></IconButton>
                    <IconButton label="Export" onClick={() => setExportFor(song.id)}><Download className="h-4 w-4" /></IconButton>
                    <IconButton label="Delete" onClick={() => setDeleting(song)} className="hover:!text-rose-400"><Trash2 className="h-4 w-4" /></IconButton>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Modal
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title="Delete this song?"
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleting(null)}>Keep it</Button>
            <Button variant="danger" loading={busyDelete} onClick={() => void confirmDelete()}>Delete forever</Button>
          </>
        }
      >
        <p className="text-sm text-slate-300">
          “{deleting?.title}” and its tab will be removed{deleting?.audio_url ? ', along with the uploaded audio' : ''}. This can't be undone.
        </p>
      </Modal>

      <Modal open={!!exportFor} onClose={() => setExportFor(null)} title="Download">
        <div className="grid gap-2">
          {EXPORT_FORMATS.map((f) => (
            <button
              key={f.value}
              onClick={() => {
                const s = songs.find((x) => x.id === exportFor);
                if (s) doExport(s, f.value);
              }}
              className="flex items-center justify-between rounded-xl border border-slate-800 px-4 py-3 text-left hover:border-emerald-500/50 hover:bg-emerald-500/5"
            >
              <span className="font-medium text-white">{f.label}</span>
              <span className="text-xs text-slate-500">{f.hint}</span>
            </button>
          ))}
        </div>
      </Modal>
    </div>
  );
}
