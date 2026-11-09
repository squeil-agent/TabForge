/*
  # Add Stem Separation API Support

  1. Changes to `songs` table
    - Add `separation_method` enum column (frequency_based, api_based)
    - Add `processing_status` enum column (pending, processing, completed, failed)
    - Add `vocal_track_url` text column for separated vocal audio
    - Add `instrumental_track_url` text column for separated instrumental audio
    - Add `processing_error` text column for error messages
    - Add `api_processing_started_at` timestamp
    - Add `api_processing_completed_at` timestamp

  2. Purpose
    - Enable dual-tier processing: fast/free frequency-based vs slow/accurate API-based
    - Track async processing status for API-based separation
    - Store URLs to separated audio files in Supabase storage

  3. Notes
    - Default separation_method is 'frequency_based' for backward compatibility
    - API-based separation will be optional premium feature
    - Supports integration with commercial APIs (Replicate, LALAL.AI, etc.)
*/

-- Create enum types for separation tracking
DO $$ 
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'separation_method_enum') THEN
    CREATE TYPE separation_method_enum AS ENUM ('frequency_based', 'api_based');
  END IF;
END $$;

DO $$ 
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'processing_status_enum') THEN
    CREATE TYPE processing_status_enum AS ENUM ('pending', 'processing', 'completed', 'failed');
  END IF;
END $$;

-- Add new columns to songs table
DO $$
BEGIN
  -- Separation method
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_name = 'songs' AND column_name = 'separation_method'
  ) THEN
    ALTER TABLE songs ADD COLUMN separation_method separation_method_enum DEFAULT 'frequency_based';
  END IF;

  -- Processing status
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_name = 'songs' AND column_name = 'processing_status'
  ) THEN
    ALTER TABLE songs ADD COLUMN processing_status processing_status_enum DEFAULT 'completed';
  END IF;

  -- Vocal track URL
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_name = 'songs' AND column_name = 'vocal_track_url'
  ) THEN
    ALTER TABLE songs ADD COLUMN vocal_track_url text;
  END IF;

  -- Instrumental track URL
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_name = 'songs' AND column_name = 'instrumental_track_url'
  ) THEN
    ALTER TABLE songs ADD COLUMN instrumental_track_url text;
  END IF;

  -- Processing error
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_name = 'songs' AND column_name = 'processing_error'
  ) THEN
    ALTER TABLE songs ADD COLUMN processing_error text;
  END IF;

  -- Processing timestamps
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_name = 'songs' AND column_name = 'api_processing_started_at'
  ) THEN
    ALTER TABLE songs ADD COLUMN api_processing_started_at timestamptz;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_name = 'songs' AND column_name = 'api_processing_completed_at'
  ) THEN
    ALTER TABLE songs ADD COLUMN api_processing_completed_at timestamptz;
  END IF;
END $$;

-- Add index for efficient querying of processing status
CREATE INDEX IF NOT EXISTS idx_songs_processing_status ON songs(processing_status) WHERE processing_status IN ('pending', 'processing');