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