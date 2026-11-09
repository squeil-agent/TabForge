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