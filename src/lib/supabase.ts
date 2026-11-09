import { createClient } from '@supabase/supabase-js';
import type { SongDoc } from '@shared/song/types.ts';
import type { QualityReport } from '@shared/song/quality.ts';
import type { MoodWeight, SongRequest } from '@shared/song/request.ts';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const supabaseConfigured = Boolean(url && anonKey);

export const supabase = createClient<Database>(url ?? 'http://localhost:54321', anonKey ?? 'missing-anon-key', {
  auth: { persistSession: true, autoRefreshToken: true },
});

export type Role = 'admin' | 'customer';
export type CreationMethod = 'audio_upload' | 'ai_prompt' | 'manual_upload';
export type TabStatus = 'draft' | 'finalized';
export type ProcessingStatus = 'pending' | 'processing' | 'completed' | 'failed';
export type SeparationMethod = 'frequency_based' | 'api_based';

export type Profile = {
  id: string;
  username: string | null;
  email: string | null;
  role: Role;
  created_at: string;
  updated_at: string;
};

export type SongRow = {
  id: string;
  title: string;
  artist_id: string;
  description: string | null;
  mood: string | null;
  genre: string | null;
  creation_method: CreationMethod;
  audio_url: string | null;
  song_structure_type: string | null;
  song_parts: string[] | null;
  rhyme_structure: string;
  moods: MoodWeight[] | null;
  reading_level: string | null;
  separation_method: SeparationMethod | null;
  processing_status: ProcessingStatus | null;
  vocal_track_url: string | null;
  instrumental_track_url: string | null;
  processing_error: string | null;
  api_processing_started_at: string | null;
  api_processing_completed_at: string | null;
  song_data: SongDoc | null;
  key_signature: string | null;
  tempo: number | null;
  time_signature: string | null;
  language: string | null;
  quality_report: QualityReport | null;
  generation_request: SongRequest | null;
  created_at: string;
  updated_at: string;
};

export type TabRow = {
  id: string;
  song_id: string;
  content: string;
  status: TabStatus;
  tuning: string | null;
  difficulty: string | null;
  is_public: boolean;
  copyright_holder: string | null;
  copyright_year: number | null;
  license_type: string | null;
  is_published: boolean;
  copyright_notice: string | null;
  pedal_tone_notes: unknown[] | null;
  created_at: string;
  updated_at: string;
};

export type GenerationRow = {
  id: string;
  user_id: string;
  mode: 'create' | 'revise';
  model: string;
  input_tokens: number;
  output_tokens: number;
  api_calls: number;
  cost_usd: number;
  status: 'ok' | 'error';
  error: string | null;
  duration_ms: number | null;
  created_at: string;
};

export type GalleryRow = {
  tab_id: string;
  song_id: string;
  title: string;
  author: string;
  description: string | null;
  genre: string | null;
  mood: string | null;
  difficulty: string | null;
  tuning: string | null;
  key_signature: string | null;
  is_published: boolean;
  creation_method: CreationMethod;
  updated_at: string;
};

type Table<Row, Required extends keyof Row = never> = {
  Row: Row;
  Insert: Partial<Row> & Pick<Row, Required>;
  Update: Partial<Row>;
  Relationships: [];
};

export interface Database {
  public: {
    Tables: {
      profiles: Table<Profile, 'id'>;
      songs: Table<SongRow, 'title' | 'artist_id' | 'creation_method'>;
      guitar_tabs: Table<TabRow, 'song_id'>;
      song_generations: Table<GenerationRow, 'user_id' | 'mode' | 'model' | 'status'>;
    };
    Views: Record<string, never>;
    Functions: {
      public_gallery: { Args: { p_limit?: number; p_offset?: number; p_search?: string | null }; Returns: GalleryRow[] };
      admin_stats: { Args: Record<string, never>; Returns: Record<string, number> };
      is_admin: { Args: Record<string, never>; Returns: boolean };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}

/** A song with its (single) tab, as most screens use it. */
export type SongWithTab = SongRow & { guitar_tabs: TabRow[] };

export function firstTab(song: SongWithTab): TabRow | undefined {
  return song.guitar_tabs?.[0];
}

/** Readable message for a Supabase/PostgREST error. */
export function errorMessage(error: unknown, fallback = 'Something went wrong'): string {
  if (!error) return fallback;
  if (typeof error === 'string') return error;
  if (error instanceof Error) return error.message || fallback;
  const e = error as { message?: string; details?: string };
  return e.message || e.details || fallback;
}
