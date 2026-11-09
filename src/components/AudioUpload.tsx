// Create a draft tab from a recording: upload, analyse in a worker, optionally isolate the
// vocal and transcribe the lyrics, build the SongDoc, save song + tab. Any failure or cancel
// removes the uploaded files and any rows already written.
import { useCallback, useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { AudioWaveform, CheckCircle2, Circle, FileAudio, Loader2, MinusCircle, Music2, RotateCcw, Upload, X, XCircle } from 'lucide-react';
import { renderSong } from '@shared/song/render.ts';
import { supabase, errorMessage, type SeparationMethod } from '../lib/supabase.ts';
import { useUpload } from '../contexts/UploadContext.tsx';
import { useAudioWorker, type AnalysisProgress, type AnalyzeOutput } from '../hooks/useAudioWorker.ts';
import { contentHash } from '../lib/songView.ts';
import { buildSongFromAnalysis, type BuildSongInput } from '../lib/audio/buildSong.ts';
import { isolateVocalsWithApi } from '../lib/audio/apiVocalIsolation.ts';
import { cleanPhantomWords, transcribe, type TranscriptSource } from '../lib/audio/speechToText.ts';
import { vocalFilteredWav } from '../lib/audio/vocalIsolation.ts';
import { startStemSeparation } from '../lib/audio/stemJobs.ts';
import { CancelledError, isCancelled } from '../lib/audio/edge.ts';
import { audioContentType, audioUploadPath, publicAudioUrl, removeAudio, uploadAudio, validateAudioFile } from '../lib/audio/storage.ts';
import { MAX_UPLOAD_BYTES } from '../lib/audio/timeouts.ts';
import type { WordTimestamp } from '../lib/audio/types.ts';
import { Alert, Badge, Button, Card, Field, Input, Segmented, Select, cx } from './ui.tsx';

interface Props {
  onCreated: (songId: string) => void;
}

type StepId = 'upload' | 'analyze' | 'vocals' | 'lyrics' | 'save' | 'stems';
type StepState = 'pending' | 'active' | 'done' | 'skipped' | 'failed';

interface Step {
  id: StepId;
  label: string;
  state: StepState;
  note?: string;
}

const LANGUAGES: { value: string; label: string }[] = [
  { value: 'en', label: 'English' },
  { value: 'es', label: 'Spanish' },
  { value: 'fr', label: 'French' },
  { value: 'de', label: 'German' },
  { value: 'it', label: 'Italian' },
  { value: 'pt', label: 'Portuguese' },
  { value: 'nl', label: 'Dutch' },
  { value: 'sv', label: 'Swedish' },
  { value: 'ru', label: 'Russian' },
  { value: 'hi', label: 'Hindi' },
  { value: 'ja', label: 'Japanese' },
  { value: 'ko', label: 'Korean' },
  { value: 'zh', label: 'Chinese' },
];

const ACCEPT = '.mp3,.wav,.ogg,audio/mpeg,audio/mp3,audio/wav,audio/x-wav,audio/wave,audio/ogg';

/** Share of the overall bar each step ends at. */
const STEP_END: Record<StepId, number> = { upload: 0, analyze: 70, vocals: 80, lyrics: 90, save: 98, stems: 100 };

function titleFromFile(name: string): string {
  const base = name.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
  return base ? base.charAt(0).toUpperCase() + base.slice(1) : 'Untitled recording';
}

function formatBytes(n: number): string {
  return n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
}

class StepError extends Error {
  constructor(readonly step: StepId, message: string) {
    super(message);
  }
}

export default function AudioUpload({ onCreated }: Props) {
  const upload = useUpload();
  const progressRef = useRef<((p: AnalysisProgress) => void) | null>(null);
  const { analyzeAudio, cancel: cancelWorker } = useAudioWorker({ onProgress: (p) => progressRef.current?.(p) });

  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [title, setTitle] = useState('');
  const [genre, setGenre] = useState('');
  const [separation, setSeparation] = useState<SeparationMethod>('frequency_based');
  const [transcribeLyrics, setTranscribeLyrics] = useState(true);
  const [isolateVocals, setIsolateVocals] = useState(true);
  const [language, setLanguage] = useState('en');

  const [phase, setPhase] = useState<'idle' | 'running' | 'error' | 'done'>('idle');
  const [steps, setSteps] = useState<Step[]>([]);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<{ message: string; step?: StepId } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const ctrlRef = useRef<AbortController | null>(null);
  const uploadRef = useRef(upload);
  uploadRef.current = upload;

  // Leaving the screen mid-run cancels it (the context's guard asks first).
  useEffect(
    () => () => {
      ctrlRef.current?.abort();
    },
    [],
  );

  const pick = useCallback((f: File | null | undefined) => {
    if (!f) return;
    const problem = validateAudioFile(f);
    setFileError(problem);
    setError(null);
    setPhase('idle');
    if (problem) {
      setFile(null);
      return;
    }
    setFile(f);
    setTitle((t) => t || titleFromFile(f.name));
  }, []);

  const onDrop = (e: DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    setDragging(false);
    pick(e.dataTransfer.files?.[0]);
  };

  const setStep = useCallback((id: StepId, state: StepState, note?: string) => {
    setSteps((list) => list.map((s) => (s.id === id ? { ...s, state, note: note ?? (state === 'active' ? s.note : note) } : s)));
  }, []);

  const report = useCallback((label: string, pct: number) => {
    const p = Math.max(0, Math.min(100, Math.round(pct)));
    setProgress(p);
    uploadRef.current.update(label, p);
  }, []);

  const run = useCallback(
    async (opts: { lyrics: boolean }) => {
      if (!file) return;
      const problem = validateAudioFile(file);
      if (problem) {
        setFileError(problem);
        return;
      }
      const contentType = audioContentType(file)!;
      const ctrl = new AbortController();
      ctrlRef.current = ctrl;
      const signal = ctrl.signal;
      const created: { paths: string[]; pending: Promise<unknown>[]; songId: string | null } = { paths: [], pending: [], songId: null };
      const songTitle = title.trim() || titleFromFile(file.name);
      const wantsVocals = opts.lyrics && isolateVocals;

      setError(null);
      setPhase('running');
      setProgress(0);
      setSteps([
        { id: 'upload', label: 'Upload the recording', state: 'pending' },
        { id: 'analyze', label: 'Analyse notes, chords, key and tempo', state: 'pending' },
        { id: 'vocals', label: 'Isolate the vocal', state: wantsVocals ? 'pending' : 'skipped', note: wantsVocals ? undefined : opts.lyrics ? 'Off: transcribing the full mix' : 'Not needed' },
        { id: 'lyrics', label: 'Transcribe the lyrics', state: opts.lyrics ? 'pending' : 'skipped', note: opts.lyrics ? undefined : 'Off: placeholder lyric lines' },
        { id: 'save', label: 'Build the tab and save it', state: 'pending' },
        ...(separation === 'api_based' ? [{ id: 'stems' as const, label: 'Start high-quality separation', state: 'pending' as const }] : []),
      ]);
      upload.begin(file.name);

      let current: StepId = 'upload';
      try {
        const { data: auth, error: authError } = await supabase.auth.getUser();
        if (authError || !auth.user) throw new StepError('upload', 'Sign in to upload audio.');
        const userId = auth.user.id;

        // 1 + 2. Upload and analysis run side by side.
        const path = audioUploadPath(userId, file.name);
        created.paths.push(path);
        setStep('upload', 'active', formatBytes(file.size));
        setStep('analyze', 'active', 'Starting…');
        report('Uploading and analysing', 1);
        const uploading = uploadAudio(path, file, contentType).then(
          () => setStep('upload', 'done', formatBytes(file.size)),
          (e: unknown) => {
            throw new StepError('upload', e instanceof Error ? e.message : 'Upload failed');
          },
        );
        created.pending.push(uploading.catch(() => undefined));
        progressRef.current = (p) => {
          setStep('analyze', 'active', `${p.label} · ${p.percent}%`);
          report(p.label, (p.percent / 100) * STEP_END.analyze);
        };
        const analysing: Promise<AnalyzeOutput> = analyzeAudio(file, { guitarFocus: separation === 'frequency_based' });
        const onAbort = () => cancelWorker();
        signal.addEventListener('abort', onAbort, { once: true });

        let analysis: AnalyzeOutput;
        try {
          current = 'analyze';
          [, analysis] = await Promise.all([uploading, analysing]);
        } catch (e) {
          cancelWorker();
          if (e instanceof StepError) throw e;
          if (isCancelled(e)) throw e;
          throw new StepError('analyze', e instanceof Error ? e.message : 'Analysis failed');
        } finally {
          signal.removeEventListener('abort', onAbort);
          progressRef.current = null;
        }
        if (signal.aborted) throw new CancelledError();
        setStep('analyze', 'done', `${analysis.result.key} · ${analysis.result.tempo} BPM · ${new Set(analysis.result.chords.map((c) => c.chord)).size} chords`);
        report('Analysis complete', STEP_END.analyze);

        // 3 + 4. Lyrics.
        let words: WordTimestamp[] | null = null;
        let lyricSource: BuildSongInput['lyricSource'] = 'mix';
        if (opts.lyrics) {
          let source: TranscriptSource = { audioPath: path };
          if (wantsVocals) {
            current = 'vocals';
            setStep('vocals', 'active', 'Asking the vocal-isolation service…');
            report('Isolating the vocal', STEP_END.analyze + 2);
            const outcome = await isolateVocalsWithApi(path, signal, (text) => setStep('vocals', 'active', text));
            if (outcome.kind === 'isolated') {
              source = { vocalPredictionId: outcome.predictionId };
              lyricSource = 'vocal_stem';
              setStep('vocals', 'done', 'Vocal track isolated');
            } else {
              // Not an error: fall back to a vocal-range filter in the browser.
              setStep('vocals', 'active', 'Service unavailable: filtering the vocal range in the browser…');
              try {
                const wav = await vocalFilteredWav(analysis.audio);
                if (wav.size > MAX_UPLOAD_BYTES) throw new Error('filtered audio too large');
                const tmp = `${userId}/tmp/${Date.now()}-vocal-filter.wav`;
                created.paths.push(tmp);
                await uploadAudio(tmp, wav, 'audio/wav');
                source = { audioPath: tmp };
                lyricSource = 'filtered_mix';
                setStep('vocals', 'skipped', `${outcome.reason} Used a browser vocal-range filter instead.`);
              } catch (e) {
                if (isCancelled(e)) throw e;
                setStep('vocals', 'skipped', `${outcome.reason} Using the full mix.`);
              }
            }
            if (signal.aborted) throw new CancelledError();
          }

          current = 'lyrics';
          setStep('lyrics', 'active', 'Listening for words…');
          report('Transcribing the lyrics', STEP_END.vocals);
          const t = await transcribe(source, language, signal);
          words = cleanPhantomWords(t.words, language);
          const removed = t.words.length - words.length;
          setStep('lyrics', 'done', words.length
            ? `${words.length} words${removed > 0 ? ` (${removed} hallucinated words removed)` : ''}`
            : 'No singing detected: placeholder lyric lines');
          // The filtered copy was only for transcription.
          const tmp = 'audioPath' in source && source.audioPath !== path ? source.audioPath : null;
          if (tmp) {
            void removeAudio([tmp]);
            created.paths = created.paths.filter((p) => p !== tmp);
          }
        }

        // 5. Build and save.
        current = 'save';
        setStep('save', 'active', 'Placing chords on the words…');
        report('Building the tab', STEP_END.lyrics);
        const built = buildSongFromAnalysis({ analysis: analysis.result, words, title: songTitle, lyricSource });
        const content = renderSong(built.doc);
        const r = analysis.result;
        const description = [
          `Transcribed from audio: key of ${r.key}, ${r.tempo} BPM, ${built.chordsUsed.length} chords (${built.chordsUsed.slice(0, 8).join(' ')}).`,
          built.placeholderLyrics ? 'Lyrics are placeholders.' : lyricSource === 'vocal_stem' ? 'Lyrics transcribed from the isolated vocal.' : 'Lyrics transcribed from the mix.',
        ].join(' ');

        if (signal.aborted) throw new CancelledError();
        const { data: songRow, error: songError } = await supabase
          .from('songs')
          .insert({
            title: songTitle,
            artist_id: userId,
            creation_method: 'audio_upload',
            audio_url: publicAudioUrl(path),
            song_data: { ...built.doc, sourceHash: contentHash(content) },
            key_signature: r.key,
            tempo: r.tempo,
            time_signature: `${r.timeSignature[0]}/${r.timeSignature[1]}`,
            separation_method: separation,
            processing_status: separation === 'api_based' ? 'pending' : 'completed',
            description,
            genre: genre.trim() || r.genre,
            mood: r.mood,
            language,
          })
          .select('id')
          .single();
        if (songError || !songRow) throw new StepError('save', `Saving the song failed: ${errorMessage(songError)}`);
        created.songId = songRow.id;

        const { error: tabError } = await supabase.from('guitar_tabs').insert({
          song_id: songRow.id,
          content,
          status: 'draft',
          tuning: 'Standard',
          pedal_tone_notes: built.pedalTones as unknown[],
        });
        if (tabError) throw new StepError('save', `Saving the tab failed: ${errorMessage(tabError)}`);
        if (signal.aborted) throw new CancelledError();
        setStep('save', 'done', built.placeholderLyrics ? 'Draft saved with placeholder lyrics' : 'Draft saved');

        // 6. API separation starts after the song exists; a failure here does not undo the tab.
        if (separation === 'api_based') {
          current = 'stems';
          setStep('stems', 'active', 'Starting Demucs…');
          report('Starting high-quality separation', STEP_END.save);
          try {
            await startStemSeparation(songRow.id, path, signal);
            setStep('stems', 'done', 'Running. The tracks appear on the tab when ready.');
          } catch (e) {
            const message = e instanceof Error ? e.message : 'Could not start separation';
            await supabase.from('songs').update({ processing_status: 'failed', processing_error: message }).eq('id', songRow.id).eq('artist_id', userId);
            setStep('stems', 'failed', `${message} Your tab is saved.`);
          }
        }

        report('Done', 100);
        setPhase('done');
        upload.end();
        ctrlRef.current = null;
        onCreated(songRow.id);
      } catch (e) {
        cancelWorker();
        // Clean up: wait for any upload still in flight, then delete files and rows.
        const songId = created.songId;
        const paths = created.paths.slice();
        void (async () => {
          await Promise.all(created.pending);
          if (songId) {
            const { error: delError } = await supabase.from('songs').delete().eq('id', songId);
            if (delError) console.warn('[TabForge] Could not remove the partial song', delError.message);
          }
          await removeAudio(paths);
        })();
        upload.end();
        ctrlRef.current = null;
        if (isCancelled(e) || signal.aborted) {
          setPhase('idle');
          setSteps([]);
          setProgress(0);
          return;
        }
        const step = e instanceof StepError ? e.step : current;
        const message = e instanceof Error ? e.message : 'Something went wrong';
        setStep(step, 'failed', message);
        setError({ message, step });
        setPhase('error');
      }
    },
    [file, title, genre, separation, isolateVocals, language, upload, analyzeAudio, cancelWorker, setStep, report, onCreated],
  );

  const cancel = () => {
    ctrlRef.current?.abort();
    cancelWorker();
  };

  const running = phase === 'running';

  return (
    <Card className="overflow-hidden">
      <div className="border-b border-slate-800 px-5 py-4">
        <div className="flex items-center gap-2">
          <AudioWaveform className="h-5 w-5 text-emerald-400" />
          <h2 className="font-display text-lg text-white">Tab from a recording</h2>
        </div>
        <p className="mt-1 text-sm text-slate-400">
          Upload a song and TabForge drafts a chord chart: chords, key and tempo from the audio, and the lyrics if someone is singing.
          It is a starting point. Expect to fix some chords by ear.
        </p>
      </div>

      <div className="space-y-5 px-5 py-5">
        {!running && (
          <>
            <label
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
              className={cx(
                'flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-10 text-center transition-colors',
                dragging ? 'border-emerald-400 bg-emerald-500/10' : 'border-slate-700 hover:border-slate-500 hover:bg-slate-800/30',
              )}
            >
              <input ref={inputRef} type="file" accept={ACCEPT} className="sr-only" onChange={(e) => pick(e.target.files?.[0])} />
              {file ? (
                <div className="flex items-center gap-3 text-left">
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-300">
                    <FileAudio className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-slate-100">{file.name}</div>
                    <div className="text-xs text-slate-500">{formatBytes(file.size)} · click or drop to replace</div>
                  </div>
                  <button
                    type="button"
                    aria-label="Remove file"
                    className="ml-2 rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
                    onClick={(e) => {
                      e.preventDefault();
                      setFile(null);
                      setTitle('');
                      if (inputRef.current) inputRef.current.value = '';
                    }}
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ) : (
                <>
                  <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/10 text-emerald-400">
                    <Upload className="h-6 w-6" />
                  </div>
                  <div className="text-sm font-medium text-slate-200">Drop an audio file here, or click to choose one</div>
                  <div className="mt-1 text-xs text-slate-500">MP3, WAV or OGG · up to {MAX_UPLOAD_BYTES / 1024 / 1024} MB · up to 15 minutes</div>
                </>
              )}
            </label>
            {fileError && <Alert tone="error">{fileError}</Alert>}

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Title">
                <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Song title" maxLength={120} />
              </Field>
              <Field label="Genre" hint="Optional. Left empty, a rough guess from tempo and feel is used.">
                <Input value={genre} onChange={(e) => setGenre(e.target.value)} placeholder="e.g. Folk" maxLength={40} />
              </Field>
            </div>

            <Field label="Separation">
              <Segmented
                value={separation}
                onChange={setSeparation}
                options={[
                  { value: 'frequency_based', label: 'Frequency filter (free)' },
                  { value: 'api_based', label: 'Demucs stems (API)' },
                ]}
              />
              <p className="mt-2 text-xs leading-relaxed text-slate-400">
                {separation === 'frequency_based'
                  ? 'Runs in your browser. Before note detection the mix is filtered toward the guitar range. This is filtering, not separation: the voice and other instruments still come through, just quieter.'
                  : 'After your tab is saved, the Demucs model on Replicate splits the recording into vocals, bass, drums and other, so you can play the vocal and the instrumental on their own. Runs on a server and takes about 30–90 seconds. Chord detection still runs in your browser on the full mix.'}
              </p>
            </Field>

            <div className="rounded-xl border border-slate-800 bg-slate-950/40 p-4">
              <Toggle checked={transcribeLyrics} onChange={setTranscribeLyrics} label="Transcribe the lyrics">
                Speech recognition finds the sung words and their timing, so chords land on the right words. Off: the chart gets placeholder lyric lines.
              </Toggle>
              <div className={cx('mt-3 grid gap-4 sm:grid-cols-2', !transcribeLyrics && 'pointer-events-none opacity-40')}>
                <Toggle checked={isolateVocals} onChange={setIsolateVocals} label="Isolate the vocal first">
                  Clearer words. Uses a vocal-separation service when it is set up, otherwise a vocal-range filter in your browser.
                </Toggle>
                <Field label="Language">
                  <Select value={language} onChange={(e) => setLanguage(e.target.value)} disabled={!transcribeLyrics}>
                    {LANGUAGES.map((l) => (
                      <option key={l.value} value={l.value}>{l.label}</option>
                    ))}
                  </Select>
                </Field>
              </div>
            </div>
          </>
        )}

        {steps.length > 0 && (
          <div className="space-y-4">
            <div>
              <div className="mb-1.5 flex items-center justify-between text-xs text-slate-400">
                <span>{running ? upload.status || 'Working…' : phase === 'error' ? 'Stopped' : 'Finished'}</span>
                <span>{progress}%</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-slate-800" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}>
                <div className={cx('h-full rounded-full transition-[width] duration-500', phase === 'error' ? 'bg-rose-500' : 'bg-emerald-500')} style={{ width: `${progress}%` }} />
              </div>
            </div>
            <ol className="space-y-2">
              {steps.map((s) => (
                <li key={s.id} className="flex items-start gap-3 rounded-lg px-1 py-1">
                  <StepIcon state={s.state} />
                  <div className="min-w-0 flex-1">
                    <div className={cx('text-sm', s.state === 'pending' ? 'text-slate-500' : 'text-slate-200')}>
                      {s.label}
                      {s.state === 'skipped' && <span className="ml-2"><Badge tone="slate">skipped</Badge></span>}
                    </div>
                    {s.note && <div className={cx('mt-0.5 text-xs', s.state === 'failed' ? 'text-rose-300' : 'text-slate-500')}>{s.note}</div>}
                  </div>
                </li>
              ))}
            </ol>
          </div>
        )}

        {phase === 'error' && error && (
          <Alert tone="error" title="The tab was not created">
            {error.message} Nothing was saved; the uploaded file has been removed.
          </Alert>
        )}

        <div className="flex flex-wrap items-center gap-2">
          {running ? (
            <Button variant="danger" icon={<XCircle className="h-4 w-4" />} onClick={cancel}>Cancel</Button>
          ) : phase === 'error' ? (
            <>
              <Button variant="primary" icon={<RotateCcw className="h-4 w-4" />} onClick={() => void run({ lyrics: transcribeLyrics })} disabled={!file}>Try again</Button>
              {transcribeLyrics && (error?.step === 'lyrics' || error?.step === 'vocals') && (
                <Button icon={<Music2 className="h-4 w-4" />} onClick={() => void run({ lyrics: false })}>Try again without lyrics</Button>
              )}
              <Button variant="ghost" onClick={() => { setPhase('idle'); setSteps([]); setError(null); }}>Change settings</Button>
            </>
          ) : (
            <Button variant="primary" size="lg" icon={<AudioWaveform className="h-4 w-4" />} disabled={!file || upload.isUploading} onClick={() => void run({ lyrics: transcribeLyrics })}>
              Create tab
            </Button>
          )}
          {running && <span className="text-xs text-slate-500">Keep this page open until it finishes.</span>}
        </div>
      </div>
    </Card>
  );
}

function StepIcon({ state }: { state: StepState }) {
  const cls = 'mt-0.5 h-4 w-4 shrink-0';
  if (state === 'active') return <Loader2 className={cx(cls, 'animate-spin text-emerald-400')} />;
  if (state === 'done') return <CheckCircle2 className={cx(cls, 'text-emerald-400')} />;
  if (state === 'failed') return <XCircle className={cx(cls, 'text-rose-400')} />;
  if (state === 'skipped') return <MinusCircle className={cx(cls, 'text-slate-500')} />;
  return <Circle className={cx(cls, 'text-slate-600')} />;
}

function Toggle({ checked, onChange, label, children }: { checked: boolean; onChange: (v: boolean) => void; label: string; children?: ReactNode }) {
  return (
    <label className="flex cursor-pointer items-start gap-3">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-4 w-4 rounded border-slate-600 bg-slate-900 text-emerald-500 focus:ring-emerald-500" />
      <span>
        <span className="block text-sm font-medium text-slate-200">{label}</span>
        {children && <span className="mt-0.5 block text-xs text-slate-500">{children}</span>}
      </span>
    </label>
  );
}
