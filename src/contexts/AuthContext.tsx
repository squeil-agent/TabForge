import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { errorMessage, supabase, type Profile } from '../lib/supabase.ts';

interface AuthApi {
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  /** Set when the profile could not be loaded (shown instead of silently downgrading). */
  profileError: string | null;
  loading: boolean;
  isGuest: boolean;
  signUp: (email: string, password: string, username: string) => Promise<{ needsConfirmation: boolean }>;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  continueAsGuest: () => void;
  leaveGuest: () => void;
  reloadProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthApi | null>(null);

async function fetchProfile(user: User): Promise<Profile> {
  const { data, error } = await supabase.from('profiles').select('*').eq('id', user.id).maybeSingle();
  if (error) throw error;
  if (data) return data as Profile;
  // No row yet (older account, or the sign-up trigger was missing). Create one;
  // the database forces role = customer whatever the client sends.
  const base = (user.user_metadata?.username as string | undefined) || user.email?.split('@')[0] || 'player';
  const { data: created, error: insertError } = await supabase
    .from('profiles')
    .upsert({ id: user.id, email: user.email ?? null, username: `${base}${Math.floor(Math.random() * 1000)}` }, { onConflict: 'id' })
    .select('*')
    .single();
  if (insertError) throw insertError;
  return created as Profile;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [isGuest, setIsGuest] = useState(false);

  const loadProfile = useCallback(async (s: Session | null) => {
    if (!s?.user) {
      setProfile(null);
      setProfileError(null);
      return;
    }
    try {
      setProfile(await fetchProfile(s.user));
      setProfileError(null);
    } catch (e) {
      setProfile(null);
      setProfileError(errorMessage(e, 'Could not load your profile'));
    }
  }, []);

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(async ({ data }) => {
      if (!active) return;
      setSession(data.session);
      await loadProfile(data.session);
      if (active) setLoading(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => {
      setSession(s);
      if (s) setIsGuest(false);
      // Defer the query out of the auth callback (supabase-js recommendation).
      setTimeout(() => void loadProfile(s), 0);
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [loadProfile]);

  const signUp = useCallback(async (email: string, password: string, username: string) => {
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { username: username.trim() } },
    });
    if (error) throw error;
    return { needsConfirmation: !data.session };
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
  }, []);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    setProfile(null);
  }, []);

  const value = useMemo<AuthApi>(
    () => ({
      session,
      user: session?.user ?? null,
      profile,
      profileError,
      loading,
      isGuest,
      signUp,
      signIn,
      signOut,
      continueAsGuest: () => setIsGuest(true),
      leaveGuest: () => setIsGuest(false),
      reloadProfile: () => loadProfile(session),
    }),
    [session, profile, profileError, loading, isGuest, signUp, signIn, signOut, loadProfile],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthApi {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
