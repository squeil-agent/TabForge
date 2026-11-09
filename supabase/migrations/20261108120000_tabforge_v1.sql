/*
  TabForge v1 — additive migration on top of the original 14 migrations.

  1. Songs carry their structured form (song_data) and musical facts for search.
  2. song_generations logs every AI call (tokens, cost) and backs the daily cap.
  3. Security:
     - profiles.role can no longer be set or changed by the user (was a self-promotion path).
     - handle_new_user() inserted into columns that do not exist (full_name, avatar_url);
       it now creates a customer profile with a unique username.
     - Admin checks go through is_admin(), a SECURITY DEFINER helper, so policies do not
       recurse through profiles/songs/guitar_tabs.
  4. Public gallery: signed-in users can browse public finalized tabs too, and a
     narrow public_gallery() function returns only the columns the gallery shows
     (including the author's username, which anon cannot read from profiles).
  5. Storage bucket limits match the upload spec (50 MB, audio types only).
*/

-- 1. Songs ------------------------------------------------------------------
ALTER TABLE songs ADD COLUMN IF NOT EXISTS song_data jsonb;
ALTER TABLE songs ADD COLUMN IF NOT EXISTS key_signature text;
ALTER TABLE songs ADD COLUMN IF NOT EXISTS tempo integer;
ALTER TABLE songs ADD COLUMN IF NOT EXISTS time_signature text;
ALTER TABLE songs ADD COLUMN IF NOT EXISTS language text DEFAULT 'en';
ALTER TABLE songs ADD COLUMN IF NOT EXISTS quality_report jsonb;
ALTER TABLE songs ADD COLUMN IF NOT EXISTS generation_request jsonb;

-- updated_at maintenance
CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS songs_touch ON songs;
CREATE TRIGGER songs_touch BEFORE UPDATE ON songs FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
DROP TRIGGER IF EXISTS guitar_tabs_touch ON guitar_tabs;
CREATE TRIGGER guitar_tabs_touch BEFORE UPDATE ON guitar_tabs FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
DROP TRIGGER IF EXISTS profiles_touch ON profiles;
CREATE TRIGGER profiles_touch BEFORE UPDATE ON profiles FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- 2. RLS helpers --------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND role = 'admin');
$$;

CREATE OR REPLACE FUNCTION public.song_is_public(p_song_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM guitar_tabs t
    WHERE t.song_id = p_song_id AND t.is_public = true AND t.status = 'finalized'
  );
$$;

CREATE OR REPLACE FUNCTION public.owns_song(p_song_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM songs s WHERE s.id = p_song_id AND s.artist_id = auth.uid());
$$;

REVOKE ALL ON FUNCTION public.is_admin() FROM public;
REVOKE ALL ON FUNCTION public.song_is_public(uuid) FROM public;
REVOKE ALL ON FUNCTION public.owns_song(uuid) FROM public;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.song_is_public(uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.owns_song(uuid) TO authenticated;

-- 3. Profiles: role is server-controlled -------------------------------------
CREATE OR REPLACE FUNCTION public.guard_profile_role()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  -- Requests from the browser run as anon/authenticated. Only the service role,
  -- the dashboard SQL editor (postgres) or this trigger chain may set a role.
  IF coalesce(auth.role(), '') IN ('anon', 'authenticated') THEN
    IF TG_OP = 'INSERT' THEN
      NEW.role := 'customer';
    ELSIF NEW.role IS DISTINCT FROM OLD.role THEN
      RAISE EXCEPTION 'role can only be changed by an administrator' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS profiles_guard_role ON profiles;
CREATE TRIGGER profiles_guard_role BEFORE INSERT OR UPDATE ON profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_profile_role();

UPDATE profiles SET role = 'customer' WHERE role IS NULL;
ALTER TABLE profiles ALTER COLUMN role SET DEFAULT 'customer';

-- Admins can read every profile (for the admin dashboard).
DROP POLICY IF EXISTS "Admins can view all profiles" ON profiles;
CREATE POLICY "Admins can view all profiles"
  ON profiles FOR SELECT TO authenticated
  USING (public.is_admin());

-- Fixed sign-up trigger.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  base text;
  candidate text;
  n int := 0;
BEGIN
  base := lower(regexp_replace(
    coalesce(nullif(NEW.raw_user_meta_data->>'username', ''), split_part(NEW.email, '@', 1), 'player'),
    '[^a-zA-Z0-9_]+', '', 'g'));
  IF base = '' THEN base := 'player'; END IF;
  base := left(base, 24);
  candidate := base;
  WHILE EXISTS (SELECT 1 FROM profiles WHERE username = candidate) LOOP
    n := n + 1;
    candidate := base || n::text;
  END LOOP;
  INSERT INTO profiles (id, email, username, role)
  VALUES (NEW.id, NEW.email, candidate, 'customer')
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- 4. Songs / tabs policies through helpers -----------------------------------
DROP POLICY IF EXISTS "Users can view own songs or admins can view all" ON songs;
CREATE POLICY "Users can view own songs or admins can view all"
  ON songs FOR SELECT TO authenticated
  USING (auth.uid() = artist_id OR public.is_admin());

DROP POLICY IF EXISTS "Signed-in users can view public songs" ON songs;
CREATE POLICY "Signed-in users can view public songs"
  ON songs FOR SELECT TO authenticated
  USING (public.song_is_public(id));

DROP POLICY IF EXISTS "Public can view songs with public tabs" ON songs;
CREATE POLICY "Public can view songs with public tabs"
  ON songs FOR SELECT TO anon
  USING (public.song_is_public(id));

DROP POLICY IF EXISTS "Users can view tabs for own songs or admins can view all" ON guitar_tabs;
CREATE POLICY "Users can view tabs for own songs or admins can view all"
  ON guitar_tabs FOR SELECT TO authenticated
  USING (public.owns_song(song_id) OR public.is_admin());

DROP POLICY IF EXISTS "Signed-in users can view public tabs" ON guitar_tabs;
CREATE POLICY "Signed-in users can view public tabs"
  ON guitar_tabs FOR SELECT TO authenticated
  USING (is_public = true AND status = 'finalized');

-- 5. Generation log -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS song_generations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  mode text NOT NULL CHECK (mode IN ('create', 'revise')),
  model text NOT NULL,
  input_tokens integer NOT NULL DEFAULT 0,
  output_tokens integer NOT NULL DEFAULT 0,
  api_calls integer NOT NULL DEFAULT 0,
  cost_usd numeric(10, 5) NOT NULL DEFAULT 0,
  status text NOT NULL CHECK (status IN ('ok', 'error')),
  error text,
  duration_ms integer,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_song_generations_user_time ON song_generations (user_id, created_at DESC);
ALTER TABLE song_generations ENABLE ROW LEVEL SECURITY;

-- Users read their own usage; only the edge function (service role) writes.
DROP POLICY IF EXISTS "Users can view own generations" ON song_generations;
CREATE POLICY "Users can view own generations"
  ON song_generations FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_admin());
GRANT SELECT ON song_generations TO authenticated;

-- 6. Public gallery -------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.public_gallery(p_limit int DEFAULT 24, p_offset int DEFAULT 0, p_search text DEFAULT NULL)
RETURNS TABLE (
  tab_id uuid, song_id uuid, title text, author text, description text, genre text, mood text,
  difficulty text, tuning text, key_signature text, is_published boolean, creation_method text, updated_at timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT t.id, s.id, s.title, coalesce(p.username, 'Unknown author'), s.description, s.genre, s.mood,
         t.difficulty, t.tuning, s.key_signature, t.is_published, s.creation_method, t.updated_at
  FROM guitar_tabs t
  JOIN songs s ON s.id = t.song_id
  LEFT JOIN profiles p ON p.id = s.artist_id
  WHERE t.is_public = true AND t.status = 'finalized'
    AND (p_search IS NULL OR p_search = '' OR s.title ILIKE '%' || p_search || '%' OR s.genre ILIKE '%' || p_search || '%')
  ORDER BY t.updated_at DESC
  LIMIT least(greatest(p_limit, 1), 100) OFFSET greatest(p_offset, 0);
$$;
REVOKE ALL ON FUNCTION public.public_gallery(int, int, text) FROM public;
GRANT EXECUTE ON FUNCTION public.public_gallery(int, int, text) TO anon, authenticated;

-- 7. Admin stats ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_stats()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'admins only' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object(
    'users', (SELECT count(*) FROM profiles),
    'admins', (SELECT count(*) FROM profiles WHERE role = 'admin'),
    'songs', (SELECT count(*) FROM songs),
    'tabs', (SELECT count(*) FROM guitar_tabs),
    'public_tabs', (SELECT count(*) FROM guitar_tabs WHERE is_public AND status = 'finalized'),
    'generations_30d', (SELECT count(*) FROM song_generations WHERE created_at > now() - interval '30 days'),
    'ai_cost_30d', (SELECT coalesce(sum(cost_usd), 0) FROM song_generations WHERE created_at > now() - interval '30 days')
  );
END $$;
REVOKE ALL ON FUNCTION public.admin_stats() FROM public;
GRANT EXECUTE ON FUNCTION public.admin_stats() TO authenticated;

-- 8. Storage limits ---------------------------------------------------------------
UPDATE storage.buckets
SET file_size_limit = 52428800,
    allowed_mime_types = ARRAY['audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/x-wav', 'audio/wave', 'audio/ogg']
WHERE id = 'audio-files';
