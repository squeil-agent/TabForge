import { useCallback, useEffect, useState } from 'react';
import { Activity, DollarSign, FileMusic, Guitar, LogOut, Music, Shield, Users } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { errorMessage, supabase } from '../lib/supabase.ts';
import { TabViewer } from './TabViewer.tsx';
import { Alert, Badge, Button, Card, EmptyState, Segmented, Spinner } from './ui.tsx';

const PAGE = 50;

interface UserRow { id: string; username: string | null; email: string | null; role: string; created_at: string }
interface SongAdminRow {
  id: string; title: string; genre: string | null; mood: string | null; created_at: string; creation_method: string;
  profiles: { username: string | null } | null;
  guitar_tabs: { id: string; status: string; is_public: boolean; tuning: string | null; difficulty: string | null }[];
}
interface GenRow { id: string; user_id: string; mode: string; model: string; input_tokens: number; output_tokens: number; cost_usd: number; status: string; error: string | null; duration_ms: number | null; created_at: string }

type TabKey = 'users' | 'songs' | 'usage';

function usePaged<T>(fetcher: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>) {
  const [rows, setRows] = useState<T[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const load = useCallback(async (offset: number) => {
    setLoading(true);
    setError(null);
    const { data, error: e } = await fetcher(offset, offset + PAGE - 1);
    setLoading(false);
    if (e) return setError(errorMessage(e, 'Could not load'));
    const list = data ?? [];
    setRows((prev) => (offset === 0 ? list : [...prev, ...list]));
    setMore(list.length === PAGE);
  }, [fetcher]);
  useEffect(() => {
    void load(0);
  }, [load]);
  return { rows, loading, error, more, loadMore: () => void load(rows.length), reload: () => void load(0) };
}

function ListState({ loading, error, empty, onRetry, children }: { loading: boolean; error: string | null; empty: boolean; onRetry: () => void; children: React.ReactNode }) {
  if (error) return <Alert tone="error">{error} <button className="underline" onClick={onRetry}>Retry</button></Alert>;
  if (loading && empty) return <Spinner label="Loading…" />;
  if (empty) return <EmptyState icon={<Music className="h-6 w-6" />} title="Nothing here yet" />;
  return <>{children}</>;
}

export function AdminDashboard({ onOpenStudio }: { onOpenStudio: () => void }) {
  const { signOut, profile } = useAuth();
  const [stats, setStats] = useState<Record<string, number> | null>(null);
  const [statsError, setStatsError] = useState<string | null>(null);
  const [tab, setTab] = useState<TabKey>('users');
  const [viewing, setViewing] = useState<{ id: string; author: string } | null>(null);

  useEffect(() => {
    supabase.rpc('admin_stats').then(({ data, error }) => {
      if (error) setStatsError(errorMessage(error, 'Could not load stats'));
      else setStats(data as Record<string, number>);
    });
  }, []);

  const users = usePaged<UserRow>(useCallback((from, to) =>
    supabase.from('profiles').select('id, username, email, role, created_at').order('created_at', { ascending: false }).range(from, to) as unknown as PromiseLike<{ data: UserRow[] | null; error: unknown }>, []));
  const songs = usePaged<SongAdminRow>(useCallback((from, to) =>
    supabase.from('songs').select('id, title, genre, mood, created_at, creation_method, profiles(username), guitar_tabs(id, status, is_public, tuning, difficulty)').order('created_at', { ascending: false }).range(from, to) as unknown as PromiseLike<{ data: SongAdminRow[] | null; error: unknown }>, []));
  const usage = usePaged<GenRow>(useCallback((from, to) =>
    supabase.from('song_generations').select('*').order('created_at', { ascending: false }).range(from, to) as unknown as PromiseLike<{ data: GenRow[] | null; error: unknown }>, []));

  const cards = [
    { label: 'Users', value: stats?.users, icon: <Users className="h-5 w-5" /> },
    { label: 'Songs', value: stats?.songs, icon: <Music className="h-5 w-5" /> },
    { label: 'Tabs', value: stats?.tabs, icon: <FileMusic className="h-5 w-5" /> },
    { label: 'Admins', value: stats?.admins, icon: <Shield className="h-5 w-5" /> },
    { label: 'AI songs (30d)', value: stats?.generations_30d, icon: <Activity className="h-5 w-5" /> },
    { label: 'AI cost (30d)', value: stats ? `$${Number(stats.ai_cost_30d).toFixed(2)}` : undefined, icon: <DollarSign className="h-5 w-5" /> },
  ];

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-slate-950/85 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-7xl items-center gap-3 px-4 sm:px-6">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-500 text-white"><Shield className="h-5 w-5" /></span>
          <span className="font-display text-xl text-white">TabForge admin</span>
          <div className="ml-auto flex items-center gap-2">
            <Button size="sm" icon={<Guitar className="h-4 w-4" />} onClick={onOpenStudio}>My studio</Button>
            <span className="hidden text-sm text-slate-400 sm:inline">{profile?.username}</span>
            <Button size="sm" variant="ghost" icon={<LogOut className="h-4 w-4" />} onClick={() => void signOut()}>Sign out</Button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6">
        {viewing ? (
          <TabViewer songId={viewing.id} mode="reader" author={viewing.author} onBack={() => setViewing(null)} />
        ) : (
          <>
            {statsError && <Alert tone="error">{statsError}</Alert>}
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
              {cards.map((c) => (
                <Card key={c.label} className="p-4">
                  <div className="flex items-center gap-2 text-slate-400">{c.icon}<span className="text-xs">{c.label}</span></div>
                  <div className="mt-2 font-display text-2xl text-white">{c.value ?? '—'}</div>
                </Card>
              ))}
            </div>
            <Segmented<TabKey> value={tab} onChange={setTab} options={[{ value: 'users', label: 'Users' }, { value: 'songs', label: 'All songs' }, { value: 'usage', label: 'AI usage' }]} />

            {tab === 'users' && (
              <ListState loading={users.loading} error={users.error} empty={!users.rows.length} onRetry={users.reload}>
                <Card className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="text-left text-xs uppercase tracking-wide text-slate-500">
                      <tr><th className="px-4 py-3">Username</th><th className="px-4 py-3">Email</th><th className="px-4 py-3">Role</th><th className="px-4 py-3">Joined</th></tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800">
                      {users.rows.map((u) => (
                        <tr key={u.id}>
                          <td className="px-4 py-3 text-white">{u.username ?? '—'}</td>
                          <td className="px-4 py-3 text-slate-400">{u.email}</td>
                          <td className="px-4 py-3"><Badge tone={u.role === 'admin' ? 'violet' : 'slate'}>{u.role}</Badge></td>
                          <td className="px-4 py-3 text-slate-500">{new Date(u.created_at).toLocaleDateString()}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </Card>
                {users.more && <Button onClick={users.loadMore}>Load more</Button>}
              </ListState>
            )}

            {tab === 'songs' && (
              <ListState loading={songs.loading} error={songs.error} empty={!songs.rows.length} onRetry={songs.reload}>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {songs.rows.map((s) => {
                    const t = s.guitar_tabs?.[0];
                    const author = s.profiles?.username ?? 'Unknown author';
                    return (
                      <Card key={s.id} className="p-4">
                        <div className="font-display text-lg text-white">{s.title}</div>
                        <div className="text-xs text-slate-500">by {author} · {new Date(s.created_at).toLocaleDateString()}</div>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {t && <Badge tone={t.status === 'finalized' ? 'emerald' : 'amber'}>{t.status}</Badge>}
                          {t?.is_public && <Badge tone="sky">public</Badge>}
                          {s.genre && <Badge>{s.genre}</Badge>}
                          {s.mood && <Badge>{s.mood}</Badge>}
                          {t?.tuning && <Badge>{t.tuning}</Badge>}
                          {t?.difficulty && <Badge>{t.difficulty}</Badge>}
                        </div>
                        <Button size="sm" variant="subtle" className="mt-3" disabled={!t} onClick={() => setViewing({ id: s.id, author })}>View tab</Button>
                      </Card>
                    );
                  })}
                </div>
                {songs.more && <Button onClick={songs.loadMore}>Load more</Button>}
              </ListState>
            )}

            {tab === 'usage' && (
              <ListState loading={usage.loading} error={usage.error} empty={!usage.rows.length} onRetry={usage.reload}>
                <Card className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="text-left text-xs uppercase tracking-wide text-slate-500">
                      <tr><th className="px-4 py-3">When</th><th className="px-4 py-3">Mode</th><th className="px-4 py-3">Model</th><th className="px-4 py-3">Tokens in/out</th><th className="px-4 py-3">Cost</th><th className="px-4 py-3">Time</th><th className="px-4 py-3">Status</th></tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800">
                      {usage.rows.map((g) => (
                        <tr key={g.id} title={g.error ?? ''}>
                          <td className="px-4 py-3 text-slate-400">{new Date(g.created_at).toLocaleString()}</td>
                          <td className="px-4 py-3">{g.mode}</td>
                          <td className="px-4 py-3 font-mono text-xs text-slate-400">{g.model}</td>
                          <td className="px-4 py-3 tabular-nums text-slate-400">{g.input_tokens.toLocaleString()} / {g.output_tokens.toLocaleString()}</td>
                          <td className="px-4 py-3 tabular-nums">${Number(g.cost_usd).toFixed(3)}</td>
                          <td className="px-4 py-3 tabular-nums text-slate-500">{g.duration_ms ? `${(g.duration_ms / 1000).toFixed(0)}s` : '—'}</td>
                          <td className="px-4 py-3"><Badge tone={g.status === 'ok' ? 'emerald' : 'rose'}>{g.status}</Badge></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </Card>
                {usage.more && <Button onClick={usage.loadMore}>Load more</Button>}
              </ListState>
            )}
          </>
        )}
      </main>
    </div>
  );
}
