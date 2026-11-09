import { FunctionsHttpError } from '@supabase/supabase-js';
import { generateMelody } from '@shared/song/melody.ts';
import type { QualityReport } from '@shared/song/quality.ts';
import type { ReviseRequest, SongRequest } from '@shared/song/request.ts';
import type { SongDoc } from '@shared/song/types.ts';
import { supabase } from './supabase.ts';

export interface GenerationResult {
  song: SongDoc;
  report: QualityReport;
  writerNote: string;
  seed: { lens: string; anchor: string | null } | null;
  usage: { model: string; inputTokens: number; outputTokens: number; calls: number; costUsd: number };
  remainingToday: number;
}

async function invoke(body: unknown, signal?: AbortSignal): Promise<GenerationResult> {
  const { data, error } = await supabase.functions.invoke('generate-song', { body, signal } as Parameters<typeof supabase.functions.invoke>[1]);
  if (error) {
    if (error instanceof FunctionsHttpError) {
      let message = 'The song writer could not finish. Please try again.';
      try {
        const payload = await error.context.json();
        if (payload?.error) message = payload.error;
      } catch {
        /* keep default */
      }
      throw new Error(message);
    }
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
    throw new Error('Could not reach the song writer. Check your connection and try again.');
  }
  const result = data as GenerationResult;
  // The tune is written locally (free, instant, repeatable).
  result.song = generateMelody(result.song);
  return result;
}

export function writeSong(request: SongRequest, signal?: AbortSignal): Promise<GenerationResult> {
  return invoke({ mode: 'create', request }, signal);
}

export function reviseSong(song: SongDoc, revise: ReviseRequest, request: SongRequest, signal?: AbortSignal): Promise<GenerationResult> {
  return invoke({ mode: 'revise', song, revise, request }, signal).then((r) => {
    // Keep the tune of sections the revision did not touch.
    if (revise.sectionId) {
      const before = new Map(song.sections.map((s) => [s.id, s]));
      r.song.sections = r.song.sections.map((s) => {
        const old = before.get(s.id);
        const same = old && JSON.stringify(old.lines.map((l) => [l.lyric, l.chords])) === JSON.stringify(s.lines.map((l) => [l.lyric, l.chords]));
        return same ? old! : s;
      });
    }
    return r;
  });
}
