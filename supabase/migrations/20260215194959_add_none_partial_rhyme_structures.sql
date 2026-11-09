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