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