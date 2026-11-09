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