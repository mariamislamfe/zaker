-- Run after rank_periods.sql. Safe to run more than once.
-- Lets the admin disqualify a student from SOTD / SOTW / SOTM for one period (for example after
-- cheating). The award moves to the next student; "Restore" undoes it.
--  • A finished period: the badge is taken back and given to the next student, who gets a notification.
--  • The running period: the student is left out when that period is decided.
-- Group prizes are not affected.

CREATE TABLE IF NOT EXISTS public.award_exclusions (
  kind         TEXT NOT NULL CHECK (kind IN ('day', 'week', 'month')),
  period_start DATE NOT NULL,
  user_id      UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (kind, period_start, user_id)
);
ALTER TABLE public.award_exclusions ENABLE ROW LEVEL SECURITY;   -- no policies: only the functions below
REVOKE ALL ON public.award_exclusions FROM anon, authenticated;

-- End (exclusive) of a period, from its first day.
CREATE OR REPLACE FUNCTION public.award_period_end(p_kind TEXT, p_from DATE)
RETURNS DATE LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE p_kind WHEN 'day' THEN p_from + 1 WHEN 'week' THEN p_from + 7
         ELSE (p_from + INTERVAL '1 month')::date END;
$$;

-- The winner of a period, leaving out disqualified students (same order as period_winner).
CREATE OR REPLACE FUNCTION public.award_winner(p_kind TEXT, p_from DATE, p_to DATE)
RETURNS TABLE (user_id UUID, total_seconds BIGINT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT s.user_id, SUM(s.duration_seconds)::BIGINT
  FROM sessions s
  WHERE s.status = 'completed'
    AND s.started_at >= cairo_start(p_from) AND s.started_at < cairo_start(p_to)
    AND NOT EXISTS (SELECT 1 FROM award_exclusions x
                    WHERE x.kind = p_kind AND x.period_start = p_from AND x.user_id = s.user_id)
  GROUP BY s.user_id
  HAVING SUM(s.duration_seconds) > 0
  ORDER BY SUM(s.duration_seconds) DESC, MAX(COALESCE(s.ended_at, s.started_at)) ASC, s.user_id
  LIMIT 1;
$$;
REVOKE EXECUTE ON FUNCTION public.award_winner(TEXT, DATE, DATE) FROM PUBLIC, anon, authenticated;

-- Deciding a period now skips disqualified students. The notification key includes the student,
-- so a student who gets the award after a disqualification is notified too.
CREATE OR REPLACE FUNCTION public.award_period(p_kind TEXT, p_from DATE, p_to DATE)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  w RECORD;
  v_id UUID;
  v_title TEXT := CASE p_kind WHEN 'day' THEN 'Student of the Day' WHEN 'week' THEN 'Student of the Week' ELSE 'Student of the Month' END;
  v_short TEXT := CASE p_kind WHEN 'day' THEN 'SOTD' WHEN 'week' THEN 'SOTW' ELSE 'SOTM' END;
BEGIN
  SELECT * INTO w FROM award_winner(p_kind, p_from, p_to);
  IF w.user_id IS NULL THEN RETURN; END IF;
  INSERT INTO awards (kind, period_start, user_id, total_seconds)
  VALUES (p_kind, p_from, w.user_id, w.total_seconds)
  ON CONFLICT (kind, period_start) DO NOTHING
  RETURNING id INTO v_id;
  IF v_id IS NOT NULL THEN
    PERFORM notify(w.user_id, 'award', 'You are ' || v_title || '!',
      'You studied the most ' || CASE p_kind WHEN 'day' THEN 'on ' || to_char(p_from, 'FMDay DD Mon')
                                             WHEN 'week' THEN 'in the week of ' || to_char(p_from, 'DD Mon')
                                             ELSE 'in ' || to_char(p_from, 'FMMonth') END
      || ' (' || (w.total_seconds / 3600) || 'h ' || ((w.total_seconds % 3600) / 60) || 'm). '
      || v_short || ' is now next to your name.',
      '/social', NULL, 'award:' || p_kind || ':' || p_from || ':' || w.user_id);
  END IF;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.award_period(TEXT, DATE, DATE) FROM PUBLIC, anon, authenticated;

-- Re-decide a finished period after a disqualification or a restore.
CREATE OR REPLACE FUNCTION public.recompute_award(p_kind TEXT, p_from DATE)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_to DATE := award_period_end(p_kind, p_from);
  v_cur UUID; w RECORD;
BEGIN
  IF v_to > cairo_today() THEN RETURN; END IF;   -- still running: decided when it ends
  SELECT user_id INTO v_cur FROM awards WHERE kind = p_kind AND period_start = p_from;
  SELECT * INTO w FROM award_winner(p_kind, p_from, v_to);
  IF v_cur IS NOT DISTINCT FROM w.user_id THEN RETURN; END IF;
  IF v_cur IS NOT NULL THEN
    DELETE FROM awards WHERE kind = p_kind AND period_start = p_from;
    DELETE FROM notifications
    WHERE user_id = v_cur AND kind = 'award'
      AND dedupe_key IN ('award:' || p_kind || ':' || p_from, 'award:' || p_kind || ':' || p_from || ':' || v_cur);
  END IF;
  PERFORM award_period(p_kind, p_from, v_to);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.recompute_award(TEXT, DATE) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.award_check_period(p_kind TEXT, p_from DATE)
RETURNS VOID LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN
  IF p_kind NOT IN ('day', 'week', 'month') THEN RAISE EXCEPTION 'Unknown period'; END IF;
  IF p_from IS NULL
     OR (p_kind = 'week' AND EXTRACT(DOW FROM p_from) <> 6)          -- weeks start on Saturday
     OR (p_kind = 'month' AND EXTRACT(DAY FROM p_from) <> 1) THEN
    RAISE EXCEPTION 'Not the first day of a %', p_kind;
  END IF;
END;
$$;

-- ── Admin actions ─────────────────────────────────────────────
DROP FUNCTION IF EXISTS public.admin_disqualify_award(TEXT, DATE, UUID);
CREATE FUNCTION public.admin_disqualify_award(p_kind TEXT, p_period_start DATE, p_user UUID)
RETURNS TEXT  -- the new winner's name (finished periods), or NULL
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT is_admin() THEN RAISE EXCEPTION 'Admins only'; END IF;
  PERFORM award_check_period(p_kind, p_period_start);
  IF p_period_start > cairo_today() THEN RAISE EXCEPTION 'That period has not started'; END IF;
  INSERT INTO award_exclusions (kind, period_start, user_id) VALUES (p_kind, p_period_start, p_user)
  ON CONFLICT DO NOTHING;
  PERFORM recompute_award(p_kind, p_period_start);
  RETURN (SELECT display_name_of(a.user_id) FROM awards a WHERE a.kind = p_kind AND a.period_start = p_period_start);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.admin_disqualify_award(TEXT, DATE, UUID) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.admin_disqualify_award(TEXT, DATE, UUID) TO authenticated;

DROP FUNCTION IF EXISTS public.admin_restore_award(TEXT, DATE, UUID);
CREATE FUNCTION public.admin_restore_award(p_kind TEXT, p_period_start DATE, p_user UUID)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT is_admin() THEN RAISE EXCEPTION 'Admins only'; END IF;
  PERFORM award_check_period(p_kind, p_period_start);
  DELETE FROM award_exclusions WHERE kind = p_kind AND period_start = p_period_start AND user_id = p_user;
  PERFORM recompute_award(p_kind, p_period_start);
  RETURN (SELECT display_name_of(a.user_id) FROM awards a WHERE a.kind = p_kind AND a.period_start = p_period_start);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.admin_restore_award(TEXT, DATE, UUID) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.admin_restore_award(TEXT, DATE, UUID) TO authenticated;

DROP FUNCTION IF EXISTS public.admin_award_exclusions(TEXT, DATE);
CREATE FUNCTION public.admin_award_exclusions(p_kind TEXT, p_period_start DATE)
RETURNS TABLE (user_id UUID, name TEXT)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT is_admin() THEN RAISE EXCEPTION 'Admins only'; END IF;
  RETURN QUERY SELECT x.user_id, display_name_of(x.user_id)
  FROM award_exclusions x WHERE x.kind = p_kind AND x.period_start = p_period_start
  ORDER BY x.created_at;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.admin_award_exclusions(TEXT, DATE) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.admin_award_exclusions(TEXT, DATE) TO authenticated;

-- ── Top 3 and podium skip disqualified students ───────────────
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
    WHERE NOT EXISTS (SELECT 1 FROM award_exclusions x
                      WHERE x.kind = p_kind AND x.period_start = b.d_from AND x.user_id = s.user_id)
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

DROP FUNCTION IF EXISTS public.get_podium();
CREATE FUNCTION public.get_podium()
RETURNS TABLE (
  kind TEXT,
  holder_id UUID, holder_name TEXT, holder_character TEXT, holder_seconds BIGINT, holder_wins INT, holder_period DATE,
  leader_id UUID, leader_name TEXT, leader_character TEXT, leader_seconds BIGINT,
  period_from DATE, decided_at TIMESTAMPTZ
) LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_today DATE := cairo_today();
  v_month DATE := date_trunc('month', v_today)::date;
  k TEXT; v_from DATE; v_to DATE; v_prev DATE;
  a RECORD; w RECORD;
BEGIN
  IF NOT is_admin() THEN RAISE EXCEPTION 'Admins only'; END IF;
  PERFORM finalize_awards();
  FOREACH k IN ARRAY ARRAY['day', 'week', 'month'] LOOP
    IF k = 'day' THEN v_from := v_today; v_to := v_today + 1; v_prev := v_today - 1;
    ELSIF k = 'week' THEN v_from := week_start(v_today); v_to := v_from + 7; v_prev := v_from - 7;
    ELSE v_from := v_month; v_to := (v_month + INTERVAL '1 month')::date; v_prev := (v_month - INTERVAL '1 month')::date;
    END IF;

    SELECT aw.user_id, aw.total_seconds, aw.period_start INTO a
    FROM awards aw WHERE aw.kind = k AND aw.period_start = v_prev;
    SELECT * INTO w FROM award_winner(k, v_from, v_to);

    kind := k;
    holder_id := a.user_id;
    holder_name := CASE WHEN a.user_id IS NULL THEN NULL ELSE display_name_of(a.user_id) END;
    holder_character := (SELECT p.character_id FROM profiles p WHERE p.id = a.user_id);
    holder_seconds := a.total_seconds;
    holder_wins := (SELECT COUNT(*) FROM awards x WHERE x.kind = k AND x.user_id = a.user_id)::INT;
    holder_period := v_prev;
    leader_id := w.user_id;
    leader_name := CASE WHEN w.user_id IS NULL THEN NULL ELSE display_name_of(w.user_id) END;
    leader_character := (SELECT p.character_id FROM profiles p WHERE p.id = w.user_id);
    leader_seconds := w.total_seconds;
    period_from := v_from;
    decided_at := cairo_start(v_to);
    RETURN NEXT;
  END LOOP;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.get_podium() FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.get_podium() TO authenticated;
