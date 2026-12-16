-- Ranks v2 — run after social_features.sql. Safe to run more than once.
--  • Every rank row carries the student's current streak (days in a row with 30+ minutes).
--  • Students with no study in the last 30 days are left out of the student and university ranks.
--    (Group boards still list every member: they are the group's own people.)

-- Current streak only (the full streak_info also works out restores; this is the same count).
CREATE OR REPLACE FUNCTION public.current_streak_of(p_user UUID)
RETURNS INT LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT current_streak FROM streak_info(p_user);
$$;
REVOKE EXECUTE ON FUNCTION public.current_streak_of(UUID) FROM PUBLIC, anon, authenticated;

-- Studied (a completed session) in the last 30 days.
CREATE OR REPLACE FUNCTION public.is_active_student(p_user UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM sessions s
    WHERE s.user_id = p_user AND s.status = 'completed'
      AND s.started_at >= cairo_start(cairo_today() - 29)
  );
$$;
REVOKE EXECUTE ON FUNCTION public.is_active_student(UUID) FROM PUBLIC, anon, authenticated;

DROP FUNCTION IF EXISTS public.get_ranked_students(INTEGER, TEXT, TEXT, TEXT, TEXT);
CREATE FUNCTION public.get_ranked_students(
  p_days INTEGER DEFAULT 7, p_level TEXT DEFAULT NULL, p_track TEXT DEFAULT NULL,
  p_university TEXT DEFAULT NULL, p_faculty TEXT DEFAULT NULL
)
RETURNS TABLE (
  user_id UUID, display_name TEXT, education_level TEXT, hs_track TEXT, university TEXT,
  faculty TEXT, character_id TEXT, total_seconds BIGINT, rank BIGINT, streak INT
) AS $$
  WITH totals AS (
    SELECT p.id, COALESCE(NULLIF(BTRIM(p.nickname), ''), p.username) AS display_name,
           p.education_level, p.hs_track, p.university, p.faculty, p.character_id,
           COALESCE(SUM(s.duration_seconds), 0)::BIGINT AS total_seconds
    FROM public.profiles p
    LEFT JOIN public.sessions s
      ON s.user_id = p.id AND s.status = 'completed'
     AND s.started_at >= public.cairo_start(public.cairo_today() - (GREATEST(p_days, 1) - 1))
    WHERE (p_level IS NULL OR p.education_level = p_level)
      AND (p_track IS NULL OR p.hs_track = p_track)
      AND (p_university IS NULL OR LOWER(BTRIM(p.university)) = LOWER(BTRIM(p_university)))
      AND (p_faculty IS NULL OR p.faculty = p_faculty)
      AND public.is_active_student(p.id)
    GROUP BY p.id
  ),
  ranked AS (SELECT t.*, RANK() OVER (ORDER BY t.total_seconds DESC) AS rank FROM totals t),
  shown AS (SELECT r.* FROM ranked r WHERE r.rank <= 100 OR r.id = auth.uid())
  SELECT r.id, r.display_name, r.education_level, r.hs_track, r.university, r.faculty, r.character_id,
         r.total_seconds, r.rank, public.current_streak_of(r.id)
  FROM shown r
  ORDER BY r.rank, r.display_name;
$$ LANGUAGE sql SECURITY DEFINER SET search_path = public;
REVOKE EXECUTE ON FUNCTION public.get_ranked_students(INTEGER, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.get_ranked_students(INTEGER, TEXT, TEXT, TEXT, TEXT) TO authenticated;

DROP FUNCTION IF EXISTS public.get_group_leaderboard(UUID, INTEGER);
CREATE FUNCTION public.get_group_leaderboard(p_group_id UUID, days_back INTEGER DEFAULT 7)
RETURNS TABLE (
  user_id UUID, display_name TEXT, education_level TEXT, hs_track TEXT, university TEXT,
  faculty TEXT, character_id TEXT, total_seconds BIGINT, rank BIGINT, streak INT
) AS $$
  WITH totals AS (
    SELECT p.id, COALESCE(NULLIF(BTRIM(p.nickname), ''), p.username) AS display_name,
           p.education_level, p.hs_track, p.university, p.faculty, p.character_id,
           COALESCE(SUM(s.duration_seconds), 0)::BIGINT AS total_seconds
    FROM public.group_members gm
    JOIN public.profiles p ON p.id = gm.user_id
    LEFT JOIN public.sessions s
      ON s.user_id = gm.user_id AND s.status = 'completed'
     AND s.started_at >= public.cairo_start(public.cairo_today() - (GREATEST(days_back, 1) - 1))
    WHERE gm.group_id = p_group_id
      AND public.is_group_member(p_group_id, auth.uid())
    GROUP BY p.id
  )
  SELECT t.id, t.display_name, t.education_level, t.hs_track, t.university, t.faculty, t.character_id,
         t.total_seconds, RANK() OVER (ORDER BY t.total_seconds DESC) AS rank, public.current_streak_of(t.id)
  FROM totals t
  ORDER BY rank, t.display_name;
$$ LANGUAGE sql SECURITY DEFINER SET search_path = public;
REVOKE EXECUTE ON FUNCTION public.get_group_leaderboard(UUID, INTEGER) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.get_group_leaderboard(UUID, INTEGER) TO authenticated;

-- Universities: only students who studied in the last 30 days count (and in the averages).
CREATE OR REPLACE FUNCTION public.get_university_ranking(
  p_days    INTEGER DEFAULT 7,
  p_faculty TEXT    DEFAULT NULL
)
RETURNS TABLE (
  university TEXT, student_count BIGINT, total_seconds BIGINT, avg_seconds BIGINT, rank BIGINT
) AS $$
  WITH per_student AS (
    SELECT p.id, LOWER(BTRIM(p.university)) AS uni_key, BTRIM(p.university) AS uni_name,
           COALESCE(SUM(s.duration_seconds), 0)::BIGINT AS secs
    FROM public.profiles p
    LEFT JOIN public.sessions s
      ON s.user_id = p.id AND s.status = 'completed'
     AND s.started_at >= public.cairo_start(public.cairo_today() - (GREATEST(p_days, 1) - 1))
    WHERE p.education_level = 'university'
      AND NULLIF(BTRIM(p.university), '') IS NOT NULL
      AND (p_faculty IS NULL OR p.faculty = p_faculty)
      AND public.is_active_student(p.id)
    GROUP BY p.id
  ),
  per_uni AS (
    SELECT MIN(uni_name) AS university, COUNT(*)::BIGINT AS student_count,
           SUM(secs)::BIGINT AS total_seconds, (SUM(secs) / COUNT(*))::BIGINT AS avg_seconds
    FROM per_student GROUP BY uni_key
  )
  SELECT u.university, u.student_count, u.total_seconds, u.avg_seconds,
         RANK() OVER (ORDER BY u.total_seconds DESC) AS rank
  FROM per_uni u
  ORDER BY rank, u.university;
$$ LANGUAGE sql SECURITY DEFINER SET search_path = public;
