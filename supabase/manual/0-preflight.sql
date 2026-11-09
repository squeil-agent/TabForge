-- TabForge v1: PREFLIGHT. Read-only. Shows what is in the database today.
SELECT 'tables' AS check, string_agg(table_name, ', ' ORDER BY table_name) AS result
  FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('songs','guitar_tabs','profiles','song_generations')
UNION ALL SELECT 'missing columns', coalesce(string_agg(want, ', '), 'none') FROM (
  SELECT t || '.' || c AS want FROM (VALUES
    ('songs','artist_id'),('songs','updated_at'),('songs','title'),('songs','description'),('songs','genre'),('songs','mood'),('songs','creation_method'),
    ('guitar_tabs','song_id'),('guitar_tabs','is_public'),('guitar_tabs','status'),('guitar_tabs','is_published'),('guitar_tabs','difficulty'),('guitar_tabs','tuning'),('guitar_tabs','updated_at'),
    ('profiles','id'),('profiles','email'),('profiles','username'),('profiles','role'),('profiles','updated_at')) v(t, c)
  WHERE NOT EXISTS (SELECT 1 FROM information_schema.columns ic WHERE ic.table_schema = 'public' AND ic.table_name = v.t AND ic.column_name = v.c)) m
UNION ALL SELECT 'row counts', format('profiles %s, songs %s, tabs %s', (SELECT count(*) FROM profiles), (SELECT count(*) FROM songs), (SELECT count(*) FROM guitar_tabs))
UNION ALL SELECT 'roles', (SELECT string_agg(format('%s=%s', coalesce(role, 'null'), n), ', ') FROM (SELECT role, count(*) n FROM profiles GROUP BY role) r)
UNION ALL SELECT 'audio bucket', coalesce((SELECT format('%s, limit %s', id, file_size_limit) FROM storage.buckets WHERE id = 'audio-files'), 'missing')
UNION ALL SELECT 'policies on songs/tabs/profiles', (SELECT string_agg(format('%s: %s (%s)', tablename, policyname, cmd), E'\n' ORDER BY tablename, policyname) FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('songs','guitar_tabs','profiles'));
