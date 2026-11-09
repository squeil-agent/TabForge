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