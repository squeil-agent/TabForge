import { useState, type FormEvent } from 'react';
import { Guitar, Music2, Sparkles, Waves } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { errorMessage } from '../lib/supabase.ts';
import { Alert, Button, Field, Input } from './ui.tsx';

export function Auth() {
  const { signIn, signUp, continueAsGuest } = useAuth();
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (mode === 'signup' && !/^[A-Za-z0-9_]{3,24}$/.test(username.trim())) {
      setError('Pick a username of 3–24 letters, numbers or underscores.');
      return;
    }
    if (password.length < 8) {
      setError('Use a password of at least 8 characters.');
      return;
    }
    setBusy(true);
    try {
      if (mode === 'signin') await signIn(email.trim(), password);
      else {
        const { needsConfirmation } = await signUp(email.trim(), password, username);
        if (needsConfirmation) {
          setNotice('Check your inbox to confirm your email, then sign in.');
          setMode('signin');
        }
      }
    } catch (err) {
      setError(errorMessage(err, mode === 'signin' ? 'Could not sign in' : 'Could not create the account'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="relative hidden flex-col justify-between overflow-hidden border-r border-slate-800 bg-slate-900/40 p-12 lg:flex">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500 text-slate-950">
            <Guitar className="h-5 w-5" />
          </div>
          <span className="font-display text-2xl text-white">TabForge</span>
        </div>
        <div>
          <h1 className="font-display text-5xl leading-tight text-white">
            Write songs you'll<br />
            <span className="text-emerald-400">want to play again.</span>
          </h1>
          <p className="mt-6 max-w-md text-lg text-slate-400">
            Describe an idea and get an original song with lyrics, chords, a melody you can hear, and a chart for your level.
          </p>
          <ul className="mt-10 space-y-4 text-slate-300">
            <li className="flex items-center gap-3"><Sparkles className="h-5 w-5 text-emerald-400" /> Original lyrics, written for your idea</li>
            <li className="flex items-center gap-3"><Music2 className="h-5 w-5 text-emerald-400" /> Listen before you save: guitar, melody, bass</li>
            <li className="flex items-center gap-3"><Waves className="h-5 w-5 text-emerald-400" /> Or turn a recording into a chord chart</li>
          </ul>
        </div>
        <p className="text-xs text-slate-600">Chord sheets · capo & transpose · MIDI · MusicXML</p>
      </div>

      <div className="flex items-center justify-center p-6">
        <div className="w-full max-w-sm animate-fade-up">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500 text-slate-950"><Guitar className="h-5 w-5" /></div>
            <span className="font-display text-2xl text-white">TabForge</span>
          </div>
          <h2 className="font-display text-3xl text-white">{mode === 'signin' ? 'Welcome back' : 'Create your account'}</h2>
          <p className="mt-2 text-sm text-slate-400">
            {mode === 'signin' ? 'Sign in to your song library.' : 'Free to start. Your songs stay private until you share them.'}
          </p>
          <form onSubmit={submit} className="mt-8 space-y-4">
            {mode === 'signup' && (
              <Field label="Username" hint="Shown on songs you make public">
                <Input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" required />
              </Field>
            )}
            <Field label="Email">
              <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
            </Field>
            <Field label="Password">
              <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={mode === 'signin' ? 'current-password' : 'new-password'} required />
            </Field>
            {error && <Alert tone="error">{error}</Alert>}
            {notice && <Alert tone="success">{notice}</Alert>}
            <Button type="submit" variant="primary" size="lg" className="w-full" loading={busy}>
              {mode === 'signin' ? 'Sign in' : 'Create account'}
            </Button>
          </form>
          <div className="mt-6 text-center text-sm text-slate-400">
            {mode === 'signin' ? 'New here?' : 'Already have an account?'}{' '}
            <button className="font-medium text-emerald-400 hover:text-emerald-300" onClick={() => { setMode(mode === 'signin' ? 'signup' : 'signin'); setError(null); }}>
              {mode === 'signin' ? 'Create an account' : 'Sign in'}
            </button>
          </div>
          <div className="my-6 flex items-center gap-3 text-xs text-slate-600">
            <div className="h-px flex-1 bg-slate-800" /> or <div className="h-px flex-1 bg-slate-800" />
          </div>
          <Button variant="ghost" className="w-full" onClick={continueAsGuest}>Browse public songs as a guest</Button>
        </div>
      </div>
    </div>
  );
}
