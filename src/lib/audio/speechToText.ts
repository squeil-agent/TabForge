// Speech-to-text through the transcribe-deepgram edge function, plus phantom-word
// cleaning (vocal-isolation AC 6–11, 15). The Deepgram key never reaches the browser.
import { TIMEOUTS } from './timeouts.ts';
import { invokeEdge } from './edge.ts';
import type { WordTimestamp } from './types.ts';

export interface TranscriptResult {
  transcript: string;
  words: WordTimestamp[];
  duration: number | null;
  confidence: number | null;
  language: string;
}

/** Where the audio comes from. The edge function only accepts the caller's own audio. */
export type TranscriptSource =
  | { audioPath: string }
  | { vocalPredictionId: string };

export async function transcribe(source: TranscriptSource, language: string, signal?: AbortSignal): Promise<TranscriptResult> {
  const data = await invokeEdge<Partial<TranscriptResult> & { error?: string }>(
    'transcribe-deepgram',
    { ...source, language },
    TIMEOUTS.transcribeClientMs,
    signal,
  );
  if (data?.error) throw new Error(data.error);
  const words = Array.isArray(data?.words) ? data.words.filter(validWord) : [];
  return {
    transcript: typeof data?.transcript === 'string' ? data.transcript : '',
    words,
    duration: typeof data?.duration === 'number' ? data.duration : null,
    confidence: typeof data?.confidence === 'number' ? data.confidence : null,
    language: typeof data?.language === 'string' ? data.language : language,
  };
}

function validWord(w: unknown): w is WordTimestamp {
  const x = w as WordTimestamp;
  return !!x && typeof x.word === 'string' && Number.isFinite(x.start) && Number.isFinite(x.end) && x.end >= x.start;
}


export { cleanPhantomWords } from './phantomWords.ts';
