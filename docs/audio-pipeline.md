# Audio pipeline

Recording in, draft tab out. Entry point: `src/components/AudioUpload.tsx`.

## Stages

| # | Stage | Where | Notes |
|---|---|---|---|
| 1 | Validate | browser | MP3 / WAV / OGG (`audio/mpeg`, `audio/wav`, `audio/x-wav`, `audio/ogg`), at most 50 MB, at most 15 minutes after decoding. |
| 2 | Upload | browser → storage | `audio-files/{user.id}/{Date.now()}-{safe-name}`. Runs alongside analysis. |
| 3 | Analyse | `useAudioWorker` + `audioAnalysis.worker.ts` | 10 loading → 20 model → 40 decoding → 60 notes → 75 chords → 95 finalizing. Decoding runs on the main thread (no Web Audio in workers), to mono 44.1 kHz, then 22.05 kHz for basic-pitch. With *frequency filter* chosen, notes are detected on a guitar-range filtered copy. Chords: 0.5 s / 0.1 s windows, F1 matching against the shared chord library, cleanup, key (major and minor), tempo, mood. |
| 4 | Isolate vocal (optional) | `isolate-vocals`, `check-vocal-isolation` | Replicate Spleeter. When it is not configured or fails, the function answers 200 with `skipVocalIsolation: true` and the browser applies a vocal-range filter instead. A skip is shown as skipped, not as an error. |
| 5 | Transcribe (optional) | `transcribe-deepgram` | Deepgram nova-2 on the best audio (vocal stem, else filtered mix, else full mix). Language setting, default `en`. Phantom words are removed in `phantomWords.ts`. |
| 6 | Build + save | browser | `buildSongFromAnalysis` → SongDoc (whole bars, chords on words); `renderSong` → tab text; insert `songs` and `guitar_tabs` (draft). No words → placeholder lines, noted in the tab. |
| 7 | API stems (optional) | `separate-stems-api`, then `check-stem-separation` polled by `StemSeparationStatus` every 5 s | htdemucs. Stems are copied to `audio-files/{user.id}/stems/{songId}/`; the instrumental (sum of all non-vocal stems) is mixed in the browser and saved as `instrumental.wav`. |

Any failure or cancel before stage 7 deletes the uploaded files and any rows already written. A failure to *start* stage 7 marks the song `failed` but keeps the tab.

## Time limits (one set)

Defined in `src/lib/audio/timeouts.ts`; edge functions repeat their values and `timeouts.test.ts` checks they match.

| Limit | Value |
|---|---|
| Read file | 60 s |
| Model load | 120 s |
| Decode | 120 s |
| Note detection | 15 min |
| Chord analysis | 120 s |
| Whole analysis | 20 min |
| Storage upload | 300 s |
| Replicate create (edge) / browser wait | 45 s / 60 s |
| Replicate status (edge, 504 on timeout) / browser wait | 15 s / 25 s |
| Vocal isolation, total | 8 min (poll every 4 s) |
| Deepgram: open source / upload + transcribe (edge) | 20 s / 120 s |
| Transcription, browser wait | 160 s |
| Stem copy, per stem (edge) | 60 s |
| Stem job maximum (then cancelled, marked failed) | 30 min |

Worker stages are stopped by terminating the worker. `decodeAudioData` cannot be aborted; its timeout stops waiting and discards the result. The storage client cannot abort an upload, so a timed-out upload is removed if it lands later.

The 120 s Deepgram limit fits the 150 s wall-clock limit of Supabase's free plan; audio is streamed from storage to Deepgram, so a 15-minute file does not sit in function memory.

## Secrets

Edge-function secrets only (Supabase → Edge Functions → Secrets). Nothing in the browser and no `VITE_` variable holds a key.

- `DEEPGRAM_API_KEY`: transcription.
- `REPLICATE_API_TOKEN`: vocal isolation and stems. Without it, vocal isolation is skipped and API stems fail with a clear message.

`VITE_BASIC_PITCH_MODEL_URL` (optional, not a secret) points at a self-hosted copy of the basic-pitch model (`node_modules/@spotify/basic-pitch/model/*` copied to `public/basic-pitch/`, then `/basic-pitch/model.json`). Default: the pinned package on unpkg.

## Models (checked on replicate.com, 2026-11-08)

- Spleeter: `soykertje/spleeter` `cd128044253523c86abfd743dea680c88559ad975ccd72378c8433f067ab5d0a`. Input `audio` only; output `{ vocals, accompaniment }`.
- Demucs: `cjwbw/demucs` `25a173108cff36ef9f80f854c162d01df9e6528be175794b81158fa03836d953`. Inputs `audio`, `model_name: htdemucs`, `output_format: mp3`; output `{ vocals, bass, drums, other }` (`guitar`, `piano` optional). No instrumental output.
- Replicate deletes prediction outputs after one hour, so stems are copied to storage.

## Known limits

- Chords come from detected notes. Expect wrong qualities (sus vs major, 7ths) and occasional wrong roots on dense mixes; the tab says so.
- Frequency filtering is filtering, not separation. The voice and other instruments still come through.
- Time signature is assumed 4/4. Tempo comes from onset intervals and can land on half or double time.
- Lyrics from speech recognition miss and mishear sung words, worst on the full mix.
- Pedal tones are reported only from slash chords; a held bass under root-position chords is not detected.
- There is no column for the stem prediction id; after a reload `check-stem-separation` finds the job by the song's audio URL among recent predictions.
- The in-browser instrumental mix is mono WAV, at a lower sample rate for long songs so it stays under the 50 MB bucket limit.
- Not implemented, so not claimed: frequency tolerance tuning, inversion detection beyond a clear slash bass, Deepgram music detection.
- Debugging: `localStorage.setItem('tabforge:alignment-report', '1')` prints a chord/word alignment table to the console. It never appears in the UI.
