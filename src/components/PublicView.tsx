import { Guitar, LogIn } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { Gallery } from './Gallery.tsx';
import { Button } from './ui.tsx';

/** Guest mode: browse public finalized songs; no saving, audio or export. */
export function PublicView() {
  const { leaveGuest } = useAuth();
  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-slate-950/85 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-7xl items-center gap-3 px-4 sm:px-6">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500 text-slate-950"><Guitar className="h-5 w-5" /></span>
          <span className="font-display text-xl text-white">TabForge</span>
          <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[11px] text-slate-400">Guest</span>
          <Button variant="primary" size="sm" className="ml-auto" icon={<LogIn className="h-4 w-4" />} onClick={leaveGuest}>Sign in to create</Button>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <Gallery mode="public" />
      </main>
    </div>
  );
}
