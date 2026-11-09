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