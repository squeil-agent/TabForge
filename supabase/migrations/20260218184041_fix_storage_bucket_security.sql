/*
  # Fix Storage Bucket Security Policies

  1. Changes
    - Updates audio-files bucket policies to restrict operations to file owners
    - Users can only upload/update/delete their own files
    - Files must be stored in user-specific folders: {user_id}/{filename}

  2. Security
    - Prevents users from deleting or modifying other users' files
    - Maintains authenticated-only access
    - Public read access for playback
*/

-- Drop existing overly-permissive policies
DROP POLICY IF EXISTS "Authenticated users can upload to audio-files" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can update audio-files" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can delete from audio-files" ON storage.objects;
DROP POLICY IF EXISTS "Public can read audio-files" ON storage.objects;

-- Create new secure policies
-- Users can only upload files to their own folder
CREATE POLICY "Users can upload to own folder in audio-files"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'audio-files' AND
    (storage.foldername(name))[1] = auth.uid()::text
  );

-- Users can only update their own files
CREATE POLICY "Users can update own files in audio-files"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'audio-files' AND
    (storage.foldername(name))[1] = auth.uid()::text
  );

-- Users can only delete their own files
CREATE POLICY "Users can delete own files from audio-files"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'audio-files' AND
    (storage.foldername(name))[1] = auth.uid()::text
  );

-- Public read access for all files (needed for playback)
CREATE POLICY "Public read access to audio-files"
  ON storage.objects FOR SELECT
  TO public
  USING (bucket_id = 'audio-files');