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