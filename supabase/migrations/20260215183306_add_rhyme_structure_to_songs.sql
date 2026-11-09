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