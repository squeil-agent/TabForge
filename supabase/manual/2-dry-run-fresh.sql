-- DRY RUN of all 15 migrations on an empty database. Ends in ROLLBACK; nothing is kept.
BEGIN;

-- ===== migrations/20260215055819_create_guitar_tabs_schema.sql
/*
  # Guitar Tab Management System Schema

  ## Overview
  Creates tables for managing guitar tabs with multiple creation methods:
  audio upload, AI generation from prompts, and manual tab upload.

  ## New Tables
  
  ### `profiles`
  - `id` (uuid, primary key, references auth.users)
  - `username` (text, unique)
  - `email` (text)
  - `created_at` (timestamptz)
  - `updated_at` (timestamptz)
  Stores user profile information linked to Supabase auth.

  ### `songs`
  - `id` (uuid, primary key)
  - `title` (text, required)
  - `artist_id` (uuid, references profiles, required)
  - `description` (text)
  - `mood` (text)
  - `genre` (text)
  - `creation_method` (text, enum: 'audio_upload', 'ai_prompt', 'manual_upload')
  - `audio_url` (text, optional - for songs created from audio)
  - `created_at` (timestamptz)
  - `updated_at` (timestamptz)
  Stores song metadata with mood and genre for AI generation.

  ### `guitar_tabs`
  - `id` (uuid, primary key)
  - `song_id` (uuid, references songs, required)
  - `content` (text, required - the actual tab notation)
  - `status` (text, enum: 'draft', 'finalized')
  - `tuning` (text, default: 'Standard')
  - `difficulty` (text)
  - `created_at` (timestamptz)
  - `updated_at` (timestamptz)
  Stores guitar tab content with draft/finalized status.

  ## Security
  - Enable RLS on all tables
  - Users can only view their own profiles
  - Users can create songs and tabs
  - Users can view, update, and delete their own songs and tabs
  - All policies restricted to authenticated users
*/

-- Create profiles table
CREATE TABLE IF NOT EXISTS profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  username text UNIQUE,
  email text,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

-- Create songs table
CREATE TABLE IF NOT EXISTS songs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  artist_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  description text DEFAULT '',
  mood text DEFAULT '',
  genre text DEFAULT '',
  creation_method text NOT NULL CHECK (creation_method IN ('audio_upload', 'ai_prompt', 'manual_upload')),
  audio_url text,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

-- Create guitar_tabs table
CREATE TABLE IF NOT EXISTS guitar_tabs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  song_id uuid NOT NULL REFERENCES songs(id) ON DELETE CASCADE,
  content text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'finalized')),
  tuning text DEFAULT 'Standard',
  difficulty text DEFAULT '',
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

-- Enable RLS
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE songs ENABLE ROW LEVEL SECURITY;
ALTER TABLE guitar_tabs ENABLE ROW LEVEL SECURITY;

-- Profiles policies
CREATE POLICY "Users can view own profile"
  ON profiles FOR SELECT
  TO authenticated
  USING (auth.uid() = id);

CREATE POLICY "Users can insert own profile"
  ON profiles FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = id);

CREATE POLICY "Users can update own profile"
  ON profiles FOR UPDATE
  TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

-- Songs policies
CREATE POLICY "Users can view own songs"
  ON songs FOR SELECT
  TO authenticated
  USING (auth.uid() = artist_id);

CREATE POLICY "Users can create songs"
  ON songs FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = artist_id);

CREATE POLICY "Users can update own songs"
  ON songs FOR UPDATE
  TO authenticated
  USING (auth.uid() = artist_id)
  WITH CHECK (auth.uid() = artist_id);

CREATE POLICY "Users can delete own songs"
  ON songs FOR DELETE
  TO authenticated
  USING (auth.uid() = artist_id);

-- Guitar tabs policies
CREATE POLICY "Users can view tabs for own songs"
  ON guitar_tabs FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM songs
      WHERE songs.id = guitar_tabs.song_id
      AND songs.artist_id = auth.uid()
    )
  );

CREATE POLICY "Users can create tabs for own songs"
  ON guitar_tabs FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM songs
      WHERE songs.id = guitar_tabs.song_id
      AND songs.artist_id = auth.uid()
    )
  );

CREATE POLICY "Users can update tabs for own songs"
  ON guitar_tabs FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM songs
      WHERE songs.id = guitar_tabs.song_id
      AND songs.artist_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM songs
      WHERE songs.id = guitar_tabs.song_id
      AND songs.artist_id = auth.uid()
    )
  );

CREATE POLICY "Users can delete tabs for own songs"
  ON guitar_tabs FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM songs
      WHERE songs.id = guitar_tabs.song_id
      AND songs.artist_id = auth.uid()
    )
  );

-- Create indexes for better query performance
CREATE INDEX IF NOT EXISTS idx_songs_artist_id ON songs(artist_id);
CREATE INDEX IF NOT EXISTS idx_guitar_tabs_song_id ON guitar_tabs(song_id);
CREATE INDEX IF NOT EXISTS idx_songs_created_at ON songs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_guitar_tabs_status ON guitar_tabs(status);

-- ===== migrations/20260215060207_setup_storage_bucket.sql
/*
  # Setup Storage Bucket for Audio Files

  ## Overview
  Creates a storage bucket for audio file uploads with proper RLS policies.

  ## New Storage Buckets
  
  ### `audio`
  Storage bucket for user-uploaded audio files used in tab generation.
  
  ## Security
  - Enable RLS on the storage bucket
  - Users can upload to their own folder
  - Users can read their own files
  - Users can delete their own files
*/

INSERT INTO storage.buckets (id, name, public)
VALUES ('audio', 'audio', true)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY "Users can upload audio to own folder"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'audio' AND
    (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY "Users can read own audio files"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'audio' AND
    (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY "Users can delete own audio files"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'audio' AND
    (storage.foldername(name))[1] = auth.uid()::text
  );

-- ===== migrations/20260215150211_add_user_roles_fixed.sql
/*
  # Add User Roles

  ## Overview
  Adds role-based access control to the application with three user types:
  - admin: Full access to all features and user management
  - customer: Regular users who can create and manage their own tabs
  - public: Non-authenticated users with read-only access to public content

  ## Changes
  1. Add role column to profiles table
  2. Set default role to 'customer'
  3. Update RLS policies to respect roles
  4. Add public sharing flag to guitar tabs
  
  ## Security
  - Only admins can view all users' data
  - Customers can only view/edit their own data
  - Public users have read-only access to finalized, public tabs
*/

-- Add role column to profiles table
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'profiles' AND column_name = 'role'
  ) THEN
    ALTER TABLE profiles ADD COLUMN role text DEFAULT 'customer' CHECK (role IN ('admin', 'customer'));
  END IF;
END $$;

-- Add public sharing flag to guitar tabs
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'guitar_tabs' AND column_name = 'is_public'
  ) THEN
    ALTER TABLE guitar_tabs ADD COLUMN is_public boolean DEFAULT false;
  END IF;
END $$;

-- Update songs policies to allow admins to view all songs
DROP POLICY IF EXISTS "Users can view own songs" ON songs;
DROP POLICY IF EXISTS "Users can view own songs or admins can view all" ON songs;
CREATE POLICY "Users can view own songs or admins can view all"
  ON songs FOR SELECT
  TO authenticated
  USING (
    auth.uid() = artist_id OR
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role = 'admin'
    )
  );

-- Update guitar tabs policies to allow admins and public access
DROP POLICY IF EXISTS "Users can view tabs for own songs" ON guitar_tabs;
DROP POLICY IF EXISTS "Users can view tabs for own songs or admins can view all" ON guitar_tabs;
CREATE POLICY "Users can view tabs for own songs or admins can view all"
  ON guitar_tabs FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM songs
      WHERE songs.id = guitar_tabs.song_id
      AND (songs.artist_id = auth.uid() OR 
           EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.role = 'admin'))
    )
  );

-- Allow public users to view public finalized tabs
DROP POLICY IF EXISTS "Public can view finalized public tabs" ON guitar_tabs;
CREATE POLICY "Public can view finalized public tabs"
  ON guitar_tabs FOR SELECT
  TO anon
  USING (is_public = true AND status = 'finalized');

-- Allow public users to view songs with public tabs
DROP POLICY IF EXISTS "Public can view songs with public tabs" ON songs;
CREATE POLICY "Public can view songs with public tabs"
  ON songs FOR SELECT
  TO anon
  USING (
    EXISTS (
      SELECT 1 FROM guitar_tabs
      WHERE guitar_tabs.song_id = songs.id
      AND guitar_tabs.is_public = true
      AND guitar_tabs.status = 'finalized'
    )
  );

-- Create index for role queries
CREATE INDEX IF NOT EXISTS idx_profiles_role ON profiles(role);

-- ===== migrations/20260215164531_add_copyright_fields.sql
/*
  # Add Copyright and Licensing Fields

  1. Changes
    - Add `copyright_holder` column to store the name of the copyright owner
    - Add `copyright_year` column to store the copyright year (defaults to current year)
    - Add `license_type` column to store the selected license (defaults to "All Rights Reserved")
    - Add `is_published` column to indicate if the tab is ready for public distribution
    - Add `copyright_notice` column to store the formatted copyright text

  2. License Types Supported
    - "All Rights Reserved" - Full copyright protection
    - "CC BY" - Creative Commons Attribution
    - "CC BY-SA" - Creative Commons Attribution-ShareAlike
    - "CC BY-NC" - Creative Commons Attribution-NonCommercial
    - "CC BY-NC-SA" - Creative Commons Attribution-NonCommercial-ShareAlike
    - "Public Domain" - No copyright restrictions

  3. Notes
    - copyright_holder defaults to empty string (user should fill in)
    - copyright_year defaults to current year
    - is_published defaults to false (draft mode)
    - RLS policies remain unchanged (based on user_id and is_public)
*/

-- Add copyright holder field
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'guitar_tabs' AND column_name = 'copyright_holder'
  ) THEN
    ALTER TABLE guitar_tabs ADD COLUMN copyright_holder text DEFAULT '';
  END IF;
END $$;

-- Add copyright year field
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'guitar_tabs' AND column_name = 'copyright_year'
  ) THEN
    ALTER TABLE guitar_tabs ADD COLUMN copyright_year integer DEFAULT EXTRACT(YEAR FROM CURRENT_DATE);
  END IF;
END $$;

-- Add license type field
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'guitar_tabs' AND column_name = 'license_type'
  ) THEN
    ALTER TABLE guitar_tabs ADD COLUMN license_type text DEFAULT 'All Rights Reserved';
  END IF;
END $$;

-- Add is_published field
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'guitar_tabs' AND column_name = 'is_published'
  ) THEN
    ALTER TABLE guitar_tabs ADD COLUMN is_published boolean DEFAULT false;
  END IF;
END $$;

-- Add copyright notice field
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'guitar_tabs' AND column_name = 'copyright_notice'
  ) THEN
    ALTER TABLE guitar_tabs ADD COLUMN copyright_notice text DEFAULT '';
  END IF;
END $$;

-- ===== migrations/20260215165319_add_song_structure_fields.sql
/*
  # Add Song Structure Fields

  1. Changes
    - Add `song_structure_type` column to store predefined structure name or "custom"
    - Add `song_parts` column (JSON array) to store ordered list of song parts
    
  2. Supported Predefined Structures
    - "ABABCB" - Verse-Chorus-Verse-Chorus-Bridge-Chorus (most popular modern pop)
    - "ABABCB_PRE" - Verse-Pre_Chorus-Chorus-Verse-Pre_Chorus-Chorus-Bridge-Chorus
    - "AABA" - Verse-Verse-Bridge-Verse (American popular song form)
    - "ABAB" - Verse-Chorus (simplified form)
    - "custom" - User-defined arrangement
    
  3. Available Song Parts
    - Intro
    - Verse
    - Pre-Chorus
    - Chorus
    - Bridge
    - Hook
    - Outro
    
  4. Notes
    - song_structure_type defaults to "ABABCB" (most common)
    - song_parts stores JSON array like ["Intro", "Verse", "Chorus", "Verse", "Chorus", "Bridge", "Chorus", "Outro"]
    - If song_structure_type is predefined, song_parts is auto-generated
    - If song_structure_type is "custom", user provides song_parts array
*/

-- Add song structure type field
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'songs' AND column_name = 'song_structure_type'
  ) THEN
    ALTER TABLE songs ADD COLUMN song_structure_type text DEFAULT 'ABABCB';
  END IF;
END $$;

-- Add song parts field (JSON array)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'songs' AND column_name = 'song_parts'
  ) THEN
    ALTER TABLE songs ADD COLUMN song_parts jsonb DEFAULT '["Intro", "Verse", "Chorus", "Verse", "Chorus", "Bridge", "Chorus", "Outro"]'::jsonb;
  END IF;
END $$;

-- ===== migrations/20260215183306_add_rhyme_structure_to_songs.sql
/*
  # Add Rhyme Structure Column to Songs Table

  1. Changes
    - Add `rhyme_structure` column to `songs` table with default value 'ABAB'
    - Column stores the user's chosen rhyme structure for lyric generation
    
  2. Details
    - Type: text with constraint to valid rhyme structures
    - Default: 'ABAB' (classic alternating rhyme)
    - NOT NULL to ensure all songs have a defined rhyme structure
    
  3. Notes
    - Existing songs will automatically receive the default 'ABAB' structure
    - Valid values: AAAA, AABB, ABAB, ABAAB, AABCCB, ABABCB, ABABCC, Random
*/

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'songs' AND column_name = 'rhyme_structure'
  ) THEN
    ALTER TABLE songs 
    ADD COLUMN rhyme_structure text DEFAULT 'ABAB' NOT NULL
    CHECK (rhyme_structure IN ('AAAA', 'AABB', 'ABAB', 'ABAAB', 'AABCCB', 'ABABCB', 'ABABCC', 'Random'));
  END IF;
END $$;

-- ===== migrations/20260215190111_add_multiple_moods_support.sql
/*
  # Add Multiple Moods with Percentages

  ## Description
  Adds support for songs to have multiple moods with weighted percentages,
  allowing more nuanced expression of song emotion and feel.

  ## Changes
  
  ### Modified Tables
  
  #### `songs`
  - Adds `moods` (jsonb) - Stores array of mood objects with name and percentage
    - Format: [{ "name": "Happy", "percentage": 60 }, { "name": "Energetic", "percentage": 40 }]
    - Replaces single `mood` field for more flexible mood description
  
  ## Notes
  - The original `mood` field is kept for backward compatibility
  - Frontend will use `moods` if available, otherwise fall back to `mood`
  - Percentages should add up to 100% (validated in UI)
*/

-- Add moods column to songs table
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'songs' AND column_name = 'moods'
  ) THEN
    ALTER TABLE songs ADD COLUMN moods jsonb DEFAULT '[]'::jsonb;
  END IF;
END $$;

-- Create index for querying moods
CREATE INDEX IF NOT EXISTS idx_songs_moods ON songs USING GIN (moods);

-- ===== migrations/20260215194959_add_none_partial_rhyme_structures.sql
/*
  # Add None and Partial Rhyme Structure Options

  1. Changes
    - Drop existing rhyme_structure check constraint
    - Add new check constraint including 'None' and 'Partial' values
    
  2. Details
    - 'None' enables description-focused composition without any rhyme structure
    - 'Partial' enables description-focused composition with subtle, sparse rhyme techniques
    - Maintains all existing rhyme structure options
    
  3. Notes
    - Existing songs are unaffected as their values remain valid
    - New options support sophisticated lyrical compositions without formal rhyme patterns
*/

ALTER TABLE songs 
DROP CONSTRAINT IF EXISTS songs_rhyme_structure_check;

ALTER TABLE songs
ADD CONSTRAINT songs_rhyme_structure_check 
CHECK (rhyme_structure IN ('None', 'Partial', 'AAAA', 'AABB', 'ABAB', 'ABAAB', 'AABCCB', 'ABABCB', 'ABABCC', 'Random'));

-- ===== migrations/20260215213005_add_reading_level_field.sql
/*
  # Add Reading Level Field

  1. Changes
    - Add `reading_level` column to songs table to store selected reading level
    
  2. Reading Levels
    - "elementary" - Grades 1-3: Very simple words, short sentences
    - "middle_school" - Grades 4-6: Simple vocabulary, clear sentences (default)
    - "high_school" - Grades 7-12: More complex vocabulary, varied structure
    - "adult" - Advanced vocabulary, complex themes
    
  3. Notes
    - Defaults to "middle_school" (6th grade level as requested)
    - This affects vocabulary complexity in generated lyrics
*/

-- Add reading level field
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'songs' AND column_name = 'reading_level'
  ) THEN
    ALTER TABLE songs ADD COLUMN reading_level text DEFAULT 'middle_school';
  END IF;
END $$;


-- ===== migrations/20260217161307_add_stem_separation_api_support.sql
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

-- ===== migrations/20260217200706_add_pedal_tone_detection.sql
/*
  # Add Pedal Tone Detection Support

  1. Changes
    - Add `pedal_tone_notes` jsonb column to guitar_tabs table to store detected pedal tones
    - This will store an array of objects containing:
      - bassnote: The sustained bass note (e.g., "G")
      - sections: Array of section indices where this pedal tone is detected
      - startTime: Optional start timestamp
      - endTime: Optional end timestamp
    
  2. Purpose
    - Enable separation of pedal tones from chord names for cleaner tab display
    - Store information about sustained bass notes for musical context
    - Allow auto-generation of tab header notes about pedal tones
*/

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'guitar_tabs' AND column_name = 'pedal_tone_notes'
  ) THEN
    ALTER TABLE guitar_tabs ADD COLUMN pedal_tone_notes jsonb DEFAULT '[]'::jsonb;
  END IF;
END $$;

-- ===== migrations/20260218091655_create_audio_files_bucket.sql
/*
  # Create audio-files Storage Bucket

  ## Overview
  Creates the audio-files storage bucket for testing and general audio file uploads.

  ## New Storage Buckets
  
  ### `audio-files`
  Public storage bucket for audio file uploads during testing and processing.
  
  ## Security
  - Public bucket for easy testing access
  - Authenticated users can upload files
  - Anyone can read files (for testing purposes)
*/

INSERT INTO storage.buckets (id, name, public)
VALUES ('audio-files', 'audio-files', true)
ON CONFLICT (id) DO NOTHING;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies 
    WHERE schemaname = 'storage' 
    AND tablename = 'objects' 
    AND policyname = 'Authenticated users can upload to audio-files'
  ) THEN
    CREATE POLICY "Authenticated users can upload to audio-files"
      ON storage.objects FOR INSERT
      TO authenticated
      WITH CHECK (bucket_id = 'audio-files');
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies 
    WHERE schemaname = 'storage' 
    AND tablename = 'objects' 
    AND policyname = 'Anyone can read audio-files'
  ) THEN
    CREATE POLICY "Anyone can read audio-files"
      ON storage.objects FOR SELECT
      TO public
      USING (bucket_id = 'audio-files');
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies 
    WHERE schemaname = 'storage' 
    AND tablename = 'objects' 
    AND policyname = 'Authenticated users can delete from audio-files'
  ) THEN
    CREATE POLICY "Authenticated users can delete from audio-files"
      ON storage.objects FOR DELETE
      TO authenticated
      USING (bucket_id = 'audio-files');
  END IF;
END $$;

-- ===== migrations/20260218184029_add_auto_profile_creation_trigger.sql
/*
  # Add Automatic Profile Creation Trigger

  1. Changes
    - Creates a trigger function to automatically create profiles when users sign up
    - Adds trigger to auth.users table (on INSERT)
    - Ensures every new user gets a profile record automatically

  2. Security
    - Uses SECURITY DEFINER to allow function to bypass RLS
    - Only runs on user creation, no update/delete operations
*/

-- Create function to handle new user profile creation
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name, avatar_url)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'full_name', ''),
    COALESCE(NEW.raw_user_meta_data->>'avatar_url', '')
  );
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Create trigger to automatically create profile on user signup
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ===== migrations/20260218184041_fix_storage_bucket_security.sql
/*
  # Fix Storage Bucket Security Policies

  1. Changes
    - Updates audio-files bucket policies to restrict operations to file owners
    - Users can only upload/update/delete their own files
    - Files must be stored in user-specific folders: {user_id}/{filename}

  2. Security
    - Prevents users from deleting or modifying other users' files
    - Maintains authenticated-only access
    - Public read access for playback
*/

-- Drop existing overly-permissive policies
DROP POLICY IF EXISTS "Authenticated users can upload to audio-files" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can update audio-files" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can delete from audio-files" ON storage.objects;
DROP POLICY IF EXISTS "Public can read audio-files" ON storage.objects;

-- Create new secure policies
-- Users can only upload files to their own folder
CREATE POLICY "Users can upload to own folder in audio-files"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'audio-files' AND
    (storage.foldername(name))[1] = auth.uid()::text
  );

-- Users can only update their own files
CREATE POLICY "Users can update own files in audio-files"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'audio-files' AND
    (storage.foldername(name))[1] = auth.uid()::text
  );

-- Users can only delete their own files
CREATE POLICY "Users can delete own files from audio-files"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'audio-files' AND
    (storage.foldername(name))[1] = auth.uid()::text
  );

-- Public read access for all files (needed for playback)
CREATE POLICY "Public read access to audio-files"
  ON storage.objects FOR SELECT
  TO public
  USING (bucket_id = 'audio-files');

-- ===== migrations/20261108120000_tabforge_v1.sql
/*
  TabForge v1 — additive migration on top of the original 14 migrations.

  1. Songs carry their structured form (song_data) and musical facts for search.
  2. song_generations logs every AI call (tokens, cost) and backs the daily cap.
  3. Security:
     - profiles.role can no longer be set or changed by the user (was a self-promotion path).
     - handle_new_user() inserted into columns that do not exist (full_name, avatar_url);
       it now creates a customer profile with a unique username.
     - Admin checks go through is_admin(), a SECURITY DEFINER helper, so policies do not
       recurse through profiles/songs/guitar_tabs.
  4. Public gallery: signed-in users can browse public finalized tabs too, and a
     narrow public_gallery() function returns only the columns the gallery shows
     (including the author's username, which anon cannot read from profiles).
  5. Storage bucket limits match the upload spec (50 MB, audio types only).
*/

-- 1. Songs ------------------------------------------------------------------
ALTER TABLE songs ADD COLUMN IF NOT EXISTS song_data jsonb;
ALTER TABLE songs ADD COLUMN IF NOT EXISTS key_signature text;
ALTER TABLE songs ADD COLUMN IF NOT EXISTS tempo integer;
ALTER TABLE songs ADD COLUMN IF NOT EXISTS time_signature text;
ALTER TABLE songs ADD COLUMN IF NOT EXISTS language text DEFAULT 'en';
ALTER TABLE songs ADD COLUMN IF NOT EXISTS quality_report jsonb;
ALTER TABLE songs ADD COLUMN IF NOT EXISTS generation_request jsonb;

-- updated_at maintenance
CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS songs_touch ON songs;
CREATE TRIGGER songs_touch BEFORE UPDATE ON songs FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
DROP TRIGGER IF EXISTS guitar_tabs_touch ON guitar_tabs;
CREATE TRIGGER guitar_tabs_touch BEFORE UPDATE ON guitar_tabs FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
DROP TRIGGER IF EXISTS profiles_touch ON profiles;
CREATE TRIGGER profiles_touch BEFORE UPDATE ON profiles FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- 2. RLS helpers --------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND role = 'admin');
$$;

CREATE OR REPLACE FUNCTION public.song_is_public(p_song_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM guitar_tabs t
    WHERE t.song_id = p_song_id AND t.is_public = true AND t.status = 'finalized'
  );
$$;

CREATE OR REPLACE FUNCTION public.owns_song(p_song_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM songs s WHERE s.id = p_song_id AND s.artist_id = auth.uid());
$$;

REVOKE ALL ON FUNCTION public.is_admin() FROM public;
REVOKE ALL ON FUNCTION public.song_is_public(uuid) FROM public;
REVOKE ALL ON FUNCTION public.owns_song(uuid) FROM public;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.song_is_public(uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.owns_song(uuid) TO authenticated;

-- 3. Profiles: role is server-controlled -------------------------------------
CREATE OR REPLACE FUNCTION public.guard_profile_role()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  -- Requests from the browser run as anon/authenticated. Only the service role,
  -- the dashboard SQL editor (postgres) or this trigger chain may set a role.
  IF coalesce(auth.role(), '') IN ('anon', 'authenticated') THEN
    IF TG_OP = 'INSERT' THEN
      NEW.role := 'customer';
    ELSIF NEW.role IS DISTINCT FROM OLD.role THEN
      RAISE EXCEPTION 'role can only be changed by an administrator' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS profiles_guard_role ON profiles;
CREATE TRIGGER profiles_guard_role BEFORE INSERT OR UPDATE ON profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_profile_role();

UPDATE profiles SET role = 'customer' WHERE role IS NULL;
ALTER TABLE profiles ALTER COLUMN role SET DEFAULT 'customer';

-- Admins can read every profile (for the admin dashboard).
DROP POLICY IF EXISTS "Admins can view all profiles" ON profiles;
CREATE POLICY "Admins can view all profiles"
  ON profiles FOR SELECT TO authenticated
  USING (public.is_admin());

-- Fixed sign-up trigger.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  base text;
  candidate text;
  n int := 0;
BEGIN
  base := lower(regexp_replace(
    coalesce(nullif(NEW.raw_user_meta_data->>'username', ''), split_part(NEW.email, '@', 1), 'player'),
    '[^a-zA-Z0-9_]+', '', 'g'));
  IF base = '' THEN base := 'player'; END IF;
  base := left(base, 24);
  candidate := base;
  WHILE EXISTS (SELECT 1 FROM profiles WHERE username = candidate) LOOP
    n := n + 1;
    candidate := base || n::text;
  END LOOP;
  INSERT INTO profiles (id, email, username, role)
  VALUES (NEW.id, NEW.email, candidate, 'customer')
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- 4. Songs / tabs policies through helpers -----------------------------------
DROP POLICY IF EXISTS "Users can view own songs or admins can view all" ON songs;
CREATE POLICY "Users can view own songs or admins can view all"
  ON songs FOR SELECT TO authenticated
  USING (auth.uid() = artist_id OR public.is_admin());

DROP POLICY IF EXISTS "Signed-in users can view public songs" ON songs;
CREATE POLICY "Signed-in users can view public songs"
  ON songs FOR SELECT TO authenticated
  USING (public.song_is_public(id));

DROP POLICY IF EXISTS "Public can view songs with public tabs" ON songs;
CREATE POLICY "Public can view songs with public tabs"
  ON songs FOR SELECT TO anon
  USING (public.song_is_public(id));

DROP POLICY IF EXISTS "Users can view tabs for own songs or admins can view all" ON guitar_tabs;
CREATE POLICY "Users can view tabs for own songs or admins can view all"
  ON guitar_tabs FOR SELECT TO authenticated
  USING (public.owns_song(song_id) OR public.is_admin());

DROP POLICY IF EXISTS "Signed-in users can view public tabs" ON guitar_tabs;
CREATE POLICY "Signed-in users can view public tabs"
  ON guitar_tabs FOR SELECT TO authenticated
  USING (is_public = true AND status = 'finalized');

-- 5. Generation log -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS song_generations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  mode text NOT NULL CHECK (mode IN ('create', 'revise')),
  model text NOT NULL,
  input_tokens integer NOT NULL DEFAULT 0,
  output_tokens integer NOT NULL DEFAULT 0,
  api_calls integer NOT NULL DEFAULT 0,
  cost_usd numeric(10, 5) NOT NULL DEFAULT 0,
  status text NOT NULL CHECK (status IN ('ok', 'error')),
  error text,
  duration_ms integer,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_song_generations_user_time ON song_generations (user_id, created_at DESC);
ALTER TABLE song_generations ENABLE ROW LEVEL SECURITY;

-- Users read their own usage; only the edge function (service role) writes.
DROP POLICY IF EXISTS "Users can view own generations" ON song_generations;
CREATE POLICY "Users can view own generations"
  ON song_generations FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_admin());
GRANT SELECT ON song_generations TO authenticated;

-- 6. Public gallery -------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.public_gallery(p_limit int DEFAULT 24, p_offset int DEFAULT 0, p_search text DEFAULT NULL)
RETURNS TABLE (
  tab_id uuid, song_id uuid, title text, author text, description text, genre text, mood text,
  difficulty text, tuning text, key_signature text, is_published boolean, creation_method text, updated_at timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT t.id, s.id, s.title, coalesce(p.username, 'Unknown author'), s.description, s.genre, s.mood,
         t.difficulty, t.tuning, s.key_signature, t.is_published, s.creation_method, t.updated_at
  FROM guitar_tabs t
  JOIN songs s ON s.id = t.song_id
  LEFT JOIN profiles p ON p.id = s.artist_id
  WHERE t.is_public = true AND t.status = 'finalized'
    AND (p_search IS NULL OR p_search = '' OR s.title ILIKE '%' || p_search || '%' OR s.genre ILIKE '%' || p_search || '%')
  ORDER BY t.updated_at DESC
  LIMIT least(greatest(p_limit, 1), 100) OFFSET greatest(p_offset, 0);
$$;
REVOKE ALL ON FUNCTION public.public_gallery(int, int, text) FROM public;
GRANT EXECUTE ON FUNCTION public.public_gallery(int, int, text) TO anon, authenticated;

-- 7. Admin stats ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_stats()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'admins only' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object(
    'users', (SELECT count(*) FROM profiles),
    'admins', (SELECT count(*) FROM profiles WHERE role = 'admin'),
    'songs', (SELECT count(*) FROM songs),
    'tabs', (SELECT count(*) FROM guitar_tabs),
    'public_tabs', (SELECT count(*) FROM guitar_tabs WHERE is_public AND status = 'finalized'),
    'generations_30d', (SELECT count(*) FROM song_generations WHERE created_at > now() - interval '30 days'),
    'ai_cost_30d', (SELECT coalesce(sum(cost_usd), 0) FROM song_generations WHERE created_at > now() - interval '30 days')
  );
END $$;
REVOKE ALL ON FUNCTION public.admin_stats() FROM public;
GRANT EXECUTE ON FUNCTION public.admin_stats() TO authenticated;

-- 8. Storage limits ---------------------------------------------------------------
UPDATE storage.buckets
SET file_size_limit = 52428800,
    allowed_mime_types = ARRAY['audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/x-wav', 'audio/wave', 'audio/ogg']
WHERE id = 'audio-files';

SELECT (SELECT count(*) FROM information_schema.tables WHERE table_schema='public') AS public_tables, (SELECT count(*) FROM pg_policies WHERE schemaname='public') AS policies, (SELECT count(*) FROM storage.buckets) AS buckets;
ROLLBACK;
