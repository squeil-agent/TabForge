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
