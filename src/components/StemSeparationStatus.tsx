// High-quality (API) stem separation panel. Renders only for songs with
// separation_method = 'api_based'. While the job runs it calls check-stem-separation every
// 5 s (which advances the job and records completion), stops on completed/failed, and then
// offers the vocal and instrumental tracks. The instrumental is mixed here from the
// non-vocal stems the first time it is needed (see check-stem-separation for why).
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { CheckCircle2, Layers, Loader2, Mic, RefreshCw, XCircle } from 'lucide-react';
import { supabase, errorMessage, type ProcessingStatus, type SeparationMethod } from '../lib/supabase.ts';
import { buildInstrumentalTrack, checkStemSeparation } from '../lib/audio/stemJobs.ts';
import { isCancelled } from '../lib/audio/edge.ts';
import { TIMEOUTS } from '../lib/audio/timeouts.ts';
import { Button, Card } from './ui.tsx';

interface Props {
  songId: string;
  onChange?: () => void;
}

interface State {
  artistId: string;
  method: SeparationMethod | null;
  status: ProcessingStatus | null;
  vocalUrl: string | null;
  instrumentalUrl: string | null;
  error: string | null;
  startedAt: string | null;
}

const TERMINAL: ProcessingStatus[] = ['completed', 'failed'];

export default function StemSeparationStatus({ songId, onChange }: Props) {
  const [state, setState] = useState<State | null>(null);
  const [pollError, setPollError] = useState<string | null>(null);
  const [mixing, setMixing] = useState<'idle' | 'running' | 'failed'>('idle');
  const [mixError, setMixError] = useState<string | null>(null);
  const [stems, setStems] = useState<Record<string, string>>({});
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  // Load the row once per song.
  useEffect(() => {
    let alive = true;
    setState(null);
    setMixing('idle');
    (async () => {
      const { data, error } = await supabase
        .from('songs')
        .select('artist_id, separation_method, processing_status, vocal_track_url, instrumental_track_url, processing_error, api_processing_started_at')
        .eq('id', songId)
        .maybeSingle();
      if (!alive) return;
      if (error || !data) {
        setPollError(error ? errorMessage(error) : null);
        return;
      }
      setState({
        artistId: data.artist_id,
        method: data.separation_method,
        status: data.processing_status,
        vocalUrl: data.vocal_track_url,
        instrumentalUrl: data.instrumental_track_url,
        error: data.processing_error,
        startedAt: data.api_processing_started_at,
      });
    })();
    return () => {
      alive = false;
    };
  }, [songId]);

  const isApi = state?.method === 'api_based';
  const running = isApi && !!state?.status && !TERMINAL.includes(state.status);

  // Poll every 5 s while running. A chained timeout (not setInterval) so a slow call that is
  // copying stems never overlaps the next one.
  useEffect(() => {
    if (!running) return;
    const ctrl = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      try {
        const res = await checkStemSeparation(songId, ctrl.signal);
        if (ctrl.signal.aborted) return;
        setPollError(null);
        if (res.stems) setStems(res.stems);
        setState((s) => (s ? { ...s, status: res.status, vocalUrl: res.vocalUrl ?? s.vocalUrl, instrumentalUrl: res.instrumentalUrl ?? s.instrumentalUrl, error: res.error ?? null } : s));
        if (TERMINAL.includes(res.status)) {
          onChangeRef.current?.();
          return;
        }
      } catch (e) {
        if (isCancelled(e) || ctrl.signal.aborted) return;
        setPollError(e instanceof Error ? e.message : 'Status check failed; retrying');
      }
      timer = setTimeout(tick, TIMEOUTS.stemPollIntervalMs);
    };
    timer = setTimeout(tick, 1_000);
    return () => {
      ctrl.abort();
      clearTimeout(timer);
    };
  }, [running, songId]);

  const mix = useCallback(async () => {
    if (!state) return;
    setMixing('running');
    setMixError(null);
    try {
      const accompaniment = Object.entries(stems)
        .filter(([name]) => !['vocals', 'instrumental', 'accompaniment', 'no_vocals'].includes(name))
        .map(([, url]) => url);
      const url = await buildInstrumentalTrack(state.artistId, songId, accompaniment);
      setState((s) => (s ? { ...s, instrumentalUrl: url } : s));
      setMixing('idle');
      onChangeRef.current?.();
    } catch (e) {
      setMixing('failed');
      setMixError(e instanceof Error ? e.message : 'Mixing failed');
    }
  }, [state, stems, songId]);

  // Build the instrumental once, automatically, when the stems are in but no mix exists.
  const needsMix = isApi && state?.status === 'completed' && !!state.vocalUrl && !state.instrumentalUrl;
  useEffect(() => {
    if (needsMix && mixing === 'idle') void mix();
  }, [needsMix, mixing, mix]);

  if (!state || !isApi) return null;

  if (state.status === 'failed') {
    return (
      <Card className="border-rose-500/30 p-4">
        <div className="flex gap-3">
          <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-400" />
          <div className="text-sm">
            <p className="font-medium text-rose-200">High-quality separation did not finish</p>
            <p className="mt-1 text-rose-100/80">{state.error || 'The separation service reported a failure.'}</p>
            <p className="mt-2 text-xs text-slate-400">
              Your tab and the original recording are unaffected. Frequency filtering in the browser is still available for new uploads.
            </p>
          </div>
        </div>
      </Card>
    );
  }

  if (state.status === 'completed') {
    return (
      <Card className="p-4">
        <div className="flex items-center gap-2 text-sm font-medium text-emerald-300">
          <CheckCircle2 className="h-4 w-4" /> Separated tracks
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Track icon={<Mic className="h-4 w-4" />} label="Vocals" url={state.vocalUrl} />
          {state.instrumentalUrl ? (
            <Track icon={<Layers className="h-4 w-4" />} label="Instrumental (bass + drums + other)" url={state.instrumentalUrl} />
          ) : (
            <div className="rounded-xl border border-slate-800 bg-slate-950/50 p-3 text-sm text-slate-400">
              <div className="mb-1 flex items-center gap-2 text-slate-300">
                <Layers className="h-4 w-4" /> Instrumental
              </div>
              {mixing === 'failed' ? (
                <div className="space-y-2">
                  <p className="text-rose-300">{mixError}</p>
                  <Button size="sm" icon={<RefreshCw className="h-3.5 w-3.5" />} onClick={() => setMixing('idle')}>Try again</Button>
                </div>
              ) : (
                <p className="flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin text-emerald-400" /> Mixing the bass, drums and other stems…</p>
              )}
            </div>
          )}
        </div>
      </Card>
    );
  }

  return (
    <Card className="p-4">
      <div className="flex gap-3">
        <Loader2 className="mt-0.5 h-5 w-5 shrink-0 animate-spin text-emerald-400" />
        <div className="text-sm">
          <p className="font-medium text-slate-100">High-quality separation in progress</p>
          <p className="mt-1 text-slate-400">
            Demucs is splitting the recording into vocals, bass, drums and other. This usually takes about 30–90 seconds, longer for long songs.
            You can keep working; the tracks will appear here.
          </p>
          {pollError && <p className="mt-2 text-xs text-amber-300">{pollError}</p>}
        </div>
      </div>
    </Card>
  );
}

function Track({ icon, label, url }: { icon: ReactNode; label: string; url: string | null }) {
  if (!url) return null;
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-950/50 p-3">
      <div className="mb-2 flex items-center gap-2 text-sm text-slate-300">{icon} {label}</div>
      <audio controls preload="none" className="h-9 w-full" src={url}>
        Your browser cannot play this audio.
      </audio>
    </div>
  );
}
