import { useState } from 'react';
import { Compass, Guitar, Library, LogOut, PlusCircle, RotateCcw, Shield, UploadCloud } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { useUpload } from '../contexts/UploadContext.tsx';
import { CreateTab } from './CreateTab.tsx';
import { Gallery } from './Gallery.tsx';
import { TabEditor } from './TabEditor.tsx';
import { TabLibrary } from './TabLibrary.tsx';
import { TabViewer } from './TabViewer.tsx';
import { cx } from './ui.tsx';

export type Nav =
  | { view: 'library' }
  | { view: 'create' }
  | { view: 'discover' }
  | { view: 'song'; songId: string; mode: 'view' | 'edit' };

export function Dashboard({ onOpenAdmin }: { onOpenAdmin?: () => void }) {
  const { profile, signOut } = useAuth();
  const upload = useUpload();
  const [nav, setNavState] = useState<Nav>({ view: 'library' });

  const go = (next: Nav) => {
    if (!upload.confirmLeave()) return;
    if (upload.isUploading) upload.end();
    setNavState(next);
    window.scrollTo({ top: 0 });
  };

  const tabs: { key: Nav['view']; label: string; icon: JSX.Element }[] = [
    { key: 'library', label: 'My songs', icon: <Library className="h-4 w-4" /> },
    { key: 'create', label: 'Create', icon: <PlusCircle className="h-4 w-4" /> },
    { key: 'discover', label: 'Discover', icon: <Compass className="h-4 w-4" /> },
  ];

  return (
    <div className="min-h-screen">
      <header className="no-print sticky top-0 z-30 border-b border-slate-800/80 bg-slate-950/85 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-7xl items-center gap-4 px-4 sm:px-6">
          <button className="flex items-center gap-2" onClick={() => go({ view: 'library' })}>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500 text-slate-950"><Guitar className="h-5 w-5" /></span>
            <span className="hidden font-display text-xl text-white sm:inline">TabForge</span>
          </button>
          <nav className="ml-2 flex items-center gap-1">
            {tabs.map((t) => (
              <button
                key={t.key}
                onClick={() => go({ view: t.key } as Nav)}
                className={cx(
                  'flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                  nav.view === t.key ? 'bg-emerald-500/15 text-emerald-300' : 'text-slate-400 hover:bg-slate-800/70 hover:text-white',
                )}
              >
                {t.icon}
                <span className="hidden sm:inline">{t.label}</span>
              </button>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            {onOpenAdmin && (
              <button onClick={onOpenAdmin} className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs text-violet-300 hover:bg-violet-500/10">
                <Shield className="h-4 w-4" /> Admin
              </button>
            )}
            <span className="hidden text-sm text-slate-400 md:inline">{profile?.username}</span>
            <button
              onClick={() => window.location.reload()}
              title="Reload the app"
              className="rounded-lg p-2 text-slate-500 hover:bg-slate-800 hover:text-white"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
            <button onClick={() => upload.confirmLeave() && void signOut()} className="flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-sm text-slate-400 hover:bg-slate-800 hover:text-white">
              <LogOut className="h-4 w-4" /> <span className="hidden sm:inline">Sign out</span>
            </button>
          </div>
        </div>
        {upload.isUploading && (
          <div className="border-t border-amber-500/30 bg-amber-500/10">
            <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-2 text-sm text-amber-100 sm:px-6">
              <UploadCloud className="h-4 w-4 animate-pulse text-amber-400" />
              <span className="truncate">Analysing {upload.fileName}: {upload.status}</span>
              <div className="ml-auto h-1.5 w-32 overflow-hidden rounded-full bg-amber-900/50">
                <div className="h-full bg-amber-400 transition-all" style={{ width: `${upload.progress}%` }} />
              </div>
              <span className="hidden text-xs text-amber-300/80 md:inline">Stay on this page until it finishes</span>
            </div>
          </div>
        )}
      </header>

      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        {nav.view === 'library' && <TabLibrary onOpen={(songId, mode) => go({ view: 'song', songId, mode })} onCreate={() => go({ view: 'create' })} />}
        {nav.view === 'create' && <CreateTab onCreated={(songId) => setNavState({ view: 'song', songId, mode: 'view' })} />}
        {nav.view === 'discover' && <Gallery />}
        {nav.view === 'song' && nav.mode === 'view' && (
          <TabViewer songId={nav.songId} onBack={() => go({ view: 'library' })} onEdit={() => go({ view: 'song', songId: nav.songId, mode: 'edit' })} />
        )}
        {nav.view === 'song' && nav.mode === 'edit' && (
          <TabEditor songId={nav.songId} onBack={() => go({ view: 'song', songId: nav.songId, mode: 'view' })} onDeleted={() => go({ view: 'library' })} />
        )}
      </main>
    </div>
  );
}
