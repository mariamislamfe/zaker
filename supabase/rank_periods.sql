-- Run after ranks_streaks.sql. Safe to run more than once.
-- Ranks by calendar periods (Cairo time) instead of "the last 7 / 30 days":
--   day   = one day
--   week  = Saturday to Friday
--   month = a calendar month (January, February, …)
-- p_offset picks the period: 0 = the current one, -1 = the one before, and so on (up to 5 years back).
-- Students who studied in that period are shown; active students with 0 hours are shown too.
-- Also get_award_top (admin only): the top 3 for the award pictures.
-- The old get_ranked_students / get_group_leaderboard / get_university_ranking stay for older pages.

CREATE OR REPLACE FUNCTION public.rank_period_bounds(p_period TEXT, p_offset INT)
RETURNS TABLE (d_from DATE, d_to DATE)
LANGUAGE plpgsql STABLE SET search_path = public AS $$
DECLARE
  v_today DATE := cairo_today();
  v_off INT := LEAST(GREATEST(COALESCE(p_offset, 0), -1830), 0);
BEGIN
  IF p_period = 'day' THEN
    d_from := v_today + v_off;
    d_to := d_from + 1;
  ELSIF p_period = 'month' THEN
    d_from := (date_trunc('month', v_today) + make_interval(months => GREATEST(v_off, -60)))::date;
    d_to := (d_from + INTERVAL '1 month')::date;
  ELSE -- week
    d_from := week_start(v_today) + 7 * GREATEST(v_off, -260);
    d_to := d_from + 7;
  END IF;
  RETURN NEXT;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.rank_period_bounds(TEXT, INT) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.rank_period_bounds(TEXT, INT) TO authenticated;

-- ── Students ──────────────────────────────────────────────────
DROP FUNCTION IF EXISTS public.rank_students(TEXT, INT, TEXT, TEXT, TEXT, TEXT);
CREATE FUNCTION public.rank_students(
  p_period TEXT DEFAULT 'week', p_offset INT DEFAULT 0,
  p_level TEXT DEFAULT NULL, p_track TEXT DEFAULT NULL,
  p_university TEXT DEFAULT NULL, p_faculty TEXT DEFAULT NULL
)
RETURNS TABLE (
  user_id UUID, display_name TEXT, education_level TEXT, hs_track TEXT, university TEXT,
  faculty TEXT, character_id TEXT, total_seconds BIGINT, rank BIGINT, streak INT
) AS $$
  WITH b AS (SELECT * FROM public.rank_period_bounds(p_period, p_offset)),
  totals AS (
    SELECT p.id, COALESCE(NULLIF(BTRIM(p.nickname), ''), p.username) AS display_name,
           p.education_level, p.hs_track, p.university, p.faculty, p.character_id,
           COALESCE(SUM(s.duration_seconds), 0)::BIGINT AS total_seconds
    FROM b CROSS JOIN public.profiles p
    LEFT JOIN public.sessions s
      ON s.user_id = p.id AND s.status = 'completed'
     AND s.started_at >= public.cairo_start(b.d_from)
     AND s.started_at <  public.cairo_start(b.d_to)
    WHERE (p_level IS NULL OR p.education_level = p_level)
      AND (p_track IS NULL OR p.hs_track = p_track)
      AND (p_university IS NULL OR LOWER(BTRIM(p.university)) = LOWER(BTRIM(p_university)))
      AND (p_faculty IS NULL OR p.faculty = p_faculty)
    GROUP BY p.id
    HAVING COALESCE(SUM(s.duration_seconds), 0) > 0 OR public.is_active_student(p.id)
  ),
  ranked AS (SELECT t.*, RANK() OVER (ORDER BY t.total_seconds DESC) AS rank FROM totals t),
  shown AS (SELECT r.* FROM ranked r WHERE r.rank <= 100 OR r.id = auth.uid())
  SELECT r.id, r.display_name, r.education_level, r.hs_track, r.university, r.faculty, r.character_id,
         r.total_seconds, r.rank, public.current_streak_of(r.id)
  FROM shown r
  ORDER BY r.rank, r.display_name;
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public;
REVOKE EXECUTE ON FUNCTION public.rank_students(TEXT, INT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.rank_students(TEXT, INT, TEXT, TEXT, TEXT, TEXT) TO authenticated;

-- ── A group (members only; every member is shown) ─────────────
DROP FUNCTION IF EXISTS public.rank_group(UUID, TEXT, INT);
CREATE FUNCTION public.rank_group(p_group_id UUID, p_period TEXT DEFAULT 'week', p_offset INT DEFAULT 0)
RETURNS TABLE (
  user_id UUID, display_name TEXT, education_level TEXT, hs_track TEXT, university TEXT,
  faculty TEXT, character_id TEXT, total_seconds BIGINT, rank BIGINT, streak INT
) AS $$
  WITH b AS (SELECT * FROM public.rank_period_bounds(p_period, p_offset)),
  totals AS (
    SELECT p.id, COALESCE(NULLIF(BTRIM(p.nickname), ''), p.username) AS display_name,
           p.education_level, p.hs_track, p.university, p.faculty, p.character_id,
           COALESCE(SUM(s.duration_seconds), 0)::BIGINT AS total_seconds
    FROM b CROSS JOIN public.group_members gm
    JOIN public.profiles p ON p.id = gm.user_id
    LEFT JOIN public.sessions s
      ON s.user_id = gm.user_id AND s.status = 'completed'
     AND s.started_at >= public.cairo_start(b.d_from)
     AND s.started_at <  public.cairo_start(b.d_to)
    WHERE gm.group_id = p_group_id
      AND public.is_group_member(p_group_id, auth.uid())
    GROUP BY p.id
  )
  SELECT t.id, t.display_name, t.education_level, t.hs_track, t.university, t.faculty, t.character_id,
         t.total_seconds, RANK() OVER (ORDER BY t.total_seconds DESC) AS rank, public.current_streak_of(t.id)
  FROM totals t
  ORDER BY rank, t.display_name;
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public;
REVOKE EXECUTE ON FUNCTION public.rank_group(UUID, TEXT, INT) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.rank_group(UUID, TEXT, INT) TO authenticated;

-- ── Universities ──────────────────────────────────────────────
DROP FUNCTION IF EXISTS public.rank_universities(TEXT, INT, TEXT);
CREATE FUNCTION public.rank_universities(p_period TEXT DEFAULT 'week', p_offset INT DEFAULT 0, p_faculty TEXT DEFAULT NULL)
RETURNS TABLE (
  university TEXT, student_count BIGINT, total_seconds BIGINT, avg_seconds BIGINT, rank BIGINT
) AS $$
  WITH b AS (SELECT * FROM public.rank_period_bounds(p_period, p_offset)),
  per_student AS (
    SELECT p.id, LOWER(BTRIM(p.university)) AS uni_key, BTRIM(p.university) AS uni_name,
           COALESCE(SUM(s.duration_seconds), 0)::BIGINT AS secs
    FROM b CROSS JOIN public.profiles p
    LEFT JOIN public.sessions s
      ON s.user_id = p.id AND s.status = 'completed'
     AND s.started_at >= public.cairo_start(b.d_from)
     AND s.started_at <  public.cairo_start(b.d_to)
    WHERE p.education_level = 'university'
      AND NULLIF(BTRIM(p.university), '') IS NOT NULL
      AND (p_faculty IS NULL OR p.faculty = p_faculty)
    GROUP BY p.id
    HAVING COALESCE(SUM(s.duration_seconds), 0) > 0 OR public.is_active_student(p.id)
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
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public;
REVOKE EXECUTE ON FUNCTION public.rank_universities(TEXT, INT, TEXT) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.rank_universities(TEXT, INT, TEXT) TO authenticated;

-- ── Admin: top 3 of a day / week / month, for the award pictures ──
-- p_offset -1 = the last finished period (the winners), 0 = the running one (leading so far).
-- Same order as period_winner: most study first, ties to whoever reached it first.
DROP FUNCTION IF EXISTS public.get_award_top(TEXT, INT);
CREATE FUNCTION public.get_award_top(p_kind TEXT, p_offset INT DEFAULT -1)
RETURNS TABLE (place INT, user_id UUID, name TEXT, character_id TEXT, total_seconds BIGINT, wins INT, period_from DATE)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT is_admin() THEN RAISE EXCEPTION 'Admins only'; END IF;
  IF p_kind NOT IN ('day', 'week', 'month') THEN RAISE EXCEPTION 'Unknown period'; END IF;
  RETURN QUERY
  WITH b AS (SELECT * FROM rank_period_bounds(p_kind, LEAST(p_offset, 0))),
  t AS (
    SELECT s.user_id AS uid, SUM(s.duration_seconds)::BIGINT AS secs,
           MAX(COALESCE(s.ended_at, s.started_at)) AS last_at
    FROM b JOIN sessions s
      ON s.status = 'completed'
     AND s.started_at >= cairo_start(b.d_from) AND s.started_at < cairo_start(b.d_to)
    GROUP BY s.user_id
    HAVING SUM(s.duration_seconds) > 0
  )
  SELECT (ROW_NUMBER() OVER (ORDER BY t.secs DESC, t.last_at ASC, t.uid))::INT,
         t.uid, display_name_of(t.uid), p.character_id, t.secs,
         (SELECT COUNT(*) FROM awards a WHERE a.kind = p_kind AND a.user_id = t.uid)::INT,
         (SELECT d_from FROM b)
  FROM t LEFT JOIN profiles p ON p.id = t.uid
  ORDER BY 1
  LIMIT 3;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.get_award_top(TEXT, INT) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.get_award_top(TEXT, INT) TO authenticated;
