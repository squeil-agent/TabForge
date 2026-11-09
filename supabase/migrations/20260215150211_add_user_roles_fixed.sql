/*
  # Add User Roles

  ## Overview
  Adds role-based access control to the application with three user types:
  - admin: Full access to all features and user management
  - customer: Regular users who can create and manage their own tabs
  - public: Non-authenticated users with read-only access to public content

  ## Changes
  1. Add role column to profiles table
  2. Set default role to 'customer'
  3. Update RLS policies to respect roles
  4. Add public sharing flag to guitar tabs
  
  ## Security
  - Only admins can view all users' data
  - Customers can only view/edit their own data
  - Public users have read-only access to finalized, public tabs
*/

-- Add role column to profiles table
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'profiles' AND column_name = 'role'
  ) THEN
    ALTER TABLE profiles ADD COLUMN role text DEFAULT 'customer' CHECK (role IN ('admin', 'customer'));
  END IF;
END $$;

-- Add public sharing flag to guitar tabs
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'guitar_tabs' AND column_name = 'is_public'
  ) THEN
    ALTER TABLE guitar_tabs ADD COLUMN is_public boolean DEFAULT false;
  END IF;
END $$;

-- Update songs policies to allow admins to view all songs
DROP POLICY IF EXISTS "Users can view own songs" ON songs;
DROP POLICY IF EXISTS "Users can view own songs or admins can view all" ON songs;
CREATE POLICY "Users can view own songs or admins can view all"
  ON songs FOR SELECT
  TO authenticated
  USING (
    auth.uid() = artist_id OR
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role = 'admin'
    )
  );

-- Update guitar tabs policies to allow admins and public access
DROP POLICY IF EXISTS "Users can view tabs for own songs" ON guitar_tabs;
DROP POLICY IF EXISTS "Users can view tabs for own songs or admins can view all" ON guitar_tabs;
CREATE POLICY "Users can view tabs for own songs or admins can view all"
  ON guitar_tabs FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM songs
      WHERE songs.id = guitar_tabs.song_id
      AND (songs.artist_id = auth.uid() OR 
           EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.role = 'admin'))
    )
  );

-- Allow public users to view public finalized tabs
DROP POLICY IF EXISTS "Public can view finalized public tabs" ON guitar_tabs;
CREATE POLICY "Public can view finalized public tabs"
  ON guitar_tabs FOR SELECT
  TO anon
  USING (is_public = true AND status = 'finalized');

-- Allow public users to view songs with public tabs
DROP POLICY IF EXISTS "Public can view songs with public tabs" ON songs;
CREATE POLICY "Public can view songs with public tabs"
  ON songs FOR SELECT
  TO anon
  USING (
    EXISTS (
      SELECT 1 FROM guitar_tabs
      WHERE guitar_tabs.song_id = songs.id
      AND guitar_tabs.is_public = true
      AND guitar_tabs.status = 'finalized'
    )
  );

-- Create index for role queries
CREATE INDEX IF NOT EXISTS idx_profiles_role ON profiles(role);