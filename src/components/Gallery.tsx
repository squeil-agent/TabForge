import { useCallback, useEffect, useState } from 'react';
import { Compass, Search, ShieldCheck } from 'lucide-react';
import { errorMessage, supabase, type GalleryRow } from '../lib/supabase.ts';
import { TabViewer, type ViewerMode } from './TabViewer.tsx';
import { Alert, Badge, Button, Card, EmptyState, Input } from './ui.tsx';

const PAGE = 24;

export function Gallery({ mode = 'reader' }: { mode?: ViewerMode }) {
  const [rows, setRows] = useState<GalleryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [more, setMore] = useState(true);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<GalleryRow | null>(null);

  const fetchPage = useCallback(async (offset: number, q: string) => {
    setLoading(true);
    setError(null);
    const { data, error: e } = await supabase.rpc('public_gallery', { p_limit: PAGE, p_offset: offset, p_search: q || null });
    setLoading(false);
    if (e) {
      setError(errorMessage(e, 'Could not load public songs'));
      return;
    }
    const list = (data ?? []) as GalleryRow[];
    setRows((prev) => (offset === 0 ? list : [...prev, ...list]));
    setMore(list.length === PAGE);
  }, []);

  useEffect(() => {
    void fetchPage(0, query);
  }, [fetchPage, query]);

  if (open) return <TabViewer songId={open.song_id} mode={mode} author={open.author} onBack={() => setOpen(null)} />;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-3xl text-white">Discover</h1>
          <p className="mt-1 text-sm text-slate-400">Songs players have finished and chosen to share.</p>
        </div>
        <form onSubmit={(e) => { e.preventDefault(); setQuery(search.trim()); }} className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search title or genre" className="w-64 pl-9" />
        </form>
      </div>

      {error && <Alert tone="error">{error} <button className="underline" onClick={() => void fetchPage(0, query)}>Retry</button></Alert>}

      {!error && !loading && rows.length === 0 ? (
        <EmptyState icon={<Compass className="h-6 w-6" />} title={query ? 'No matches' : 'No public songs yet'}>
          {query ? 'Try another search.' : 'When players finalize a song and make it public, it shows up here.'}
        </EmptyState>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {rows.map((r) => (
            <Card key={r.tab_id} className="flex flex-col p-5 transition-colors hover:border-slate-700">
              <button className="text-left" onClick={() => setOpen(r)}>
                <h3 className="font-display text-lg text-white hover:text-emerald-300">{r.title}</h3>
                <p className="text-xs text-slate-500">by {r.author}</p>
                {r.description && <p className="mt-2 line-clamp-2 text-sm text-slate-400">{r.description}</p>}
              </button>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {r.key_signature && <Badge tone="emerald">Key {r.key_signature}</Badge>}
                {r.difficulty && <Badge>{r.difficulty}</Badge>}
                {r.genre && <Badge>{r.genre}</Badge>}
                {r.mood && <Badge>{r.mood}</Badge>}
                {r.is_published && <Badge tone="violet" icon={<ShieldCheck className="h-3 w-3" />}>Published</Badge>}
              </div>
              <div className="mt-auto pt-4">
                <Button size="sm" variant="subtle" onClick={() => setOpen(r)}>Open</Button>
              </div>
            </Card>
          ))}
          {loading && Array.from({ length: 3 }).map((_, i) => <div key={i} className="h-40 animate-pulse rounded-2xl border border-slate-800 bg-slate-900/50" />)}
        </div>
      )}
      {more && !loading && rows.length > 0 && (
        <div className="flex justify-center"><Button onClick={() => void fetchPage(rows.length, query)}>Load more</Button></div>
      )}
    </div>
  );
}
