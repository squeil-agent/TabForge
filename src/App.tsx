import { useState } from 'react';
import { Guitar, Loader2, RefreshCw } from 'lucide-react';
import { AuthProvider, useAuth } from './contexts/AuthContext.tsx';
import { UploadProvider } from './contexts/UploadContext.tsx';
import { Auth } from './components/Auth.tsx';
import { Dashboard } from './components/Dashboard.tsx';
import { AdminDashboard } from './components/AdminDashboard.tsx';
import { PublicView } from './components/PublicView.tsx';
import { Alert, Button } from './components/ui.tsx';
import { supabaseConfigured } from './lib/supabase.ts';

function LoadingScreen() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4">
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-400">
        <Guitar className="h-7 w-7" />
      </div>
      <Loader2 className="h-5 w-5 animate-spin text-slate-500" />
    </div>
  );
}

function Gate() {
  const { loading, isGuest, user, profile, profileError, reloadProfile, signOut } = useAuth();
  const [adminAsUser, setAdminAsUser] = useState(false);

  if (!supabaseConfigured) {
    return (
      <div className="mx-auto max-w-lg p-8">
        <Alert tone="warning" title="TabForge is not connected to a database yet">
          Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in a local env file (see README), then restart the dev server.
        </Alert>
      </div>
    );
  }
  if (loading) return <LoadingScreen />;
  if (isGuest) return <PublicView />;
  if (!user) return <Auth />;
  if (!profile) {
    return (
      <div className="mx-auto max-w-lg space-y-4 p-8">
        <Alert tone="error" title="We couldn't load your profile">{profileError ?? 'Unknown error'}</Alert>
        <div className="flex gap-2">
          <Button variant="primary" icon={<RefreshCw className="h-4 w-4" />} onClick={() => void reloadProfile()}>Try again</Button>
          <Button variant="ghost" onClick={() => void signOut()}>Sign out</Button>
        </div>
      </div>
    );
  }
  if (profile.role === 'admin' && !adminAsUser) return <AdminDashboard onOpenStudio={() => setAdminAsUser(true)} />;
  return <Dashboard onOpenAdmin={profile.role === 'admin' ? () => setAdminAsUser(false) : undefined} />;
}

export default function App() {
  return (
    <AuthProvider>
      <UploadProvider>
        <Gate />
      </UploadProvider>
    </AuthProvider>
  );
}
