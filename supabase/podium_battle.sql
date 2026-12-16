-- Podium + weekly Females vs Males battle. Run after social_features.sql. Safe to run more than once.
--  • Manually added sessions now count for SOTD / SOTW / SOTM and group prizes (as well as timer ones).
--  • The Females vs Males battle runs Saturday to Friday (Cairo). Each finished week is recorded once,
--    so the board can show how many weeks each team has won (×N) and a table of past weeks.
--  • get_podium(): who holds SOTD / SOTW / SOTM now, who is leading the running day / week / month,
--    and when each one is decided (for the countdowns).

-- ── 1. Manual sessions count ──────────────────────────────────
CREATE OR REPLACE FUNCTION public.period_winner(p_from TIMESTAMPTZ, p_to TIMESTAMPTZ, p_users UUID[] DEFAULT NULL)
RETURNS TABLE (user_id UUID, total_seconds BIGINT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT s.user_id, SUM(s.duration_seconds)::BIGINT
  FROM sessions s
  WHERE s.status = 'completed'
    AND s.started_at >= p_from AND s.started_at < p_to
    -- nothing from before badges existed
    AND s.started_at >= COALESCE((SELECT cairo_start(z.value::date) FROM zaker_settings z WHERE z.key = 'awards_start'), p_from)
    AND (p_users IS NULL OR s.user_id = ANY (p_users))
  GROUP BY s.user_id
  HAVING SUM(s.duration_seconds) > 0
  -- ties go to whoever reached the total first
  ORDER BY SUM(s.duration_seconds) DESC, MAX(COALESCE(s.ended_at, s.started_at)) ASC, s.user_id
  LIMIT 1;
$$;
REVOKE EXECUTE ON FUNCTION public.period_winner(TIMESTAMPTZ, TIMESTAMPTZ, UUID[]) FROM PUBLIC, anon, authenticated;

-- ── 2. Weekly battle ──────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.battle_results (
  week_start     DATE PRIMARY KEY,                 -- Saturday
  winner         TEXT NOT NULL CHECK (winner IN ('female', 'male', 'tie')),
  female_seconds BIGINT NOT NULL,
  male_seconds   BIGINT NOT NULL,
  female_count   INT NOT NULL,
  male_count     INT NOT NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.battle_results ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "battle_results_read" ON public.battle_results;
CREATE POLICY "battle_results_read" ON public.battle_results FOR SELECT TO authenticated USING (TRUE);
REVOKE ALL ON public.battle_results FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.battle_results FROM authenticated;

-- Study time per team between two instants.
CREATE OR REPLACE FUNCTION public.battle_totals(p_from TIMESTAMPTZ, p_to TIMESTAMPTZ)
RETURNS TABLE (female_seconds BIGINT, male_seconds BIGINT, female_count INT, male_count INT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH per AS (
    SELECT p.gender, s.user_id, SUM(s.duration_seconds) AS secs
    FROM sessions s JOIN profiles p ON p.id = s.user_id
    WHERE s.status = 'completed' AND p.gender IS NOT NULL
      AND s.started_at >= p_from AND s.started_at < p_to
    GROUP BY p.gender, s.user_id
  )
  SELECT COALESCE(SUM(secs) FILTER (WHERE gender = 'female'), 0)::BIGINT,
         COALESCE(SUM(secs) FILTER (WHERE gender = 'male'), 0)::BIGINT,
         (COUNT(*) FILTER (WHERE gender = 'female'))::INT,
         (COUNT(*) FILTER (WHERE gender = 'male'))::INT
  FROM per;
$$;
REVOKE EXECUTE ON FUNCTION public.battle_totals(TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;

-- Record every finished week that is not recorded yet (from the week badges started).
CREATE OR REPLACE FUNCTION public.finalize_battles()
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_today DATE := cairo_today();
  v_start DATE := (SELECT value::date FROM zaker_settings WHERE key = 'awards_start');
  d DATE;
  t RECORD;
BEGIN
  IF v_start IS NULL THEN RETURN; END IF;
  d := COALESCE((SELECT MAX(week_start) + 7 FROM battle_results), week_start(v_start));
  WHILE d + 7 <= v_today LOOP
    SELECT * INTO t FROM battle_totals(cairo_start(d), cairo_start(d + 7));
    IF t.female_seconds + t.male_seconds > 0 THEN
      INSERT INTO battle_results (week_start, winner, female_seconds, male_seconds, female_count, male_count)
      VALUES (d,
              CASE WHEN t.female_seconds > t.male_seconds THEN 'female'
                   WHEN t.male_seconds > t.female_seconds THEN 'male' ELSE 'tie' END,
              t.female_seconds, t.male_seconds, t.female_count, t.male_count)
      ON CONFLICT (week_start) DO NOTHING;
    END IF;
    d := d + 7;
  END LOOP;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.finalize_battles() FROM PUBLIC, anon, authenticated;

-- This week so far + how many weeks each team has won.
CREATE OR REPLACE FUNCTION public.get_weekly_battle()
RETURNS TABLE (
  week_start DATE, ends_at TIMESTAMPTZ,
  female_seconds BIGINT, male_seconds BIGINT, female_count INT, male_count INT,
  female_wins INT, male_wins INT
) LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_week DATE := week_start(cairo_today());
BEGIN
  PERFORM finalize_awards();
  RETURN QUERY
  SELECT v_week, cairo_start(v_week + 7), t.female_seconds, t.male_seconds, t.female_count, t.male_count,
         (SELECT COUNT(*) FROM battle_results b WHERE b.winner = 'female')::INT,
         (SELECT COUNT(*) FROM battle_results b WHERE b.winner = 'male')::INT
  FROM battle_totals(cairo_start(v_week), cairo_start(v_week + 7)) t;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.get_weekly_battle() FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.get_weekly_battle() TO authenticated;

-- finalize_awards now also records finished battle weeks (same body as before + one line).
CREATE OR REPLACE FUNCTION public.finalize_awards()
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_today DATE := cairo_today();
  v_start DATE := (SELECT value::date FROM zaker_settings WHERE key = 'awards_start');
  d DATE;
BEGIN
  IF v_start IS NULL THEN RETURN; END IF;
  IF NOT pg_try_advisory_xact_lock(hashtext('zaker_finalize_awards')) THEN RETURN; END IF;

  d := COALESCE((SELECT value::date FROM zaker_settings WHERE key = 'done_day') + 1, v_start);
  WHILE d < v_today LOOP
    PERFORM award_period('day', d, d + 1);
    PERFORM set_setting('done_day', d::text);
    d := d + 1;
  END LOOP;

  d := COALESCE((SELECT value::date FROM zaker_settings WHERE key = 'done_week') + 7, week_start(v_start));
  WHILE d + 7 <= v_today LOOP
    PERFORM award_period('week', d, d + 7);
    PERFORM set_setting('done_week', d::text);
    d := d + 7;
  END LOOP;

  d := COALESCE(((SELECT value::date FROM zaker_settings WHERE key = 'done_month') + INTERVAL '1 month')::date,
                date_trunc('month', v_start)::date);
  WHILE (d + INTERVAL '1 month')::date <= v_today LOOP
    PERFORM award_period('month', d, (d + INTERVAL '1 month')::date);
    PERFORM set_setting('done_month', d::text);
    d := (d + INTERVAL '1 month')::date;
  END LOOP;

  PERFORM finalize_group_prizes();
  PERFORM finalize_battles();
END;
$$;
REVOKE EXECUTE ON FUNCTION public.finalize_awards() FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.finalize_awards() TO authenticated;

-- ── 3. Podium ─────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.get_podium()
RETURNS TABLE (
  kind TEXT,
  holder_id UUID, holder_name TEXT, holder_character TEXT, holder_seconds BIGINT, holder_wins INT, holder_period DATE,
  leader_id UUID, leader_name TEXT, leader_character TEXT, leader_seconds BIGINT,
  decided_at TIMESTAMPTZ
) LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_today DATE := cairo_today();
  v_month DATE := date_trunc('month', v_today)::date;
  k TEXT; v_from DATE; v_to DATE; v_prev DATE;
  a RECORD; w RECORD;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  PERFORM finalize_awards();
  FOREACH k IN ARRAY ARRAY['day', 'week', 'month'] LOOP
    IF k = 'day' THEN v_from := v_today; v_to := v_today + 1; v_prev := v_today - 1;
    ELSIF k = 'week' THEN v_from := week_start(v_today); v_to := v_from + 7; v_prev := v_from - 7;
    ELSE v_from := v_month; v_to := (v_month + INTERVAL '1 month')::date; v_prev := (v_month - INTERVAL '1 month')::date;
    END IF;

    SELECT aw.user_id, aw.total_seconds, aw.period_start INTO a
    FROM awards aw WHERE aw.kind = k AND aw.period_start = v_prev;
    SELECT * INTO w FROM period_winner(cairo_start(v_from), cairo_start(v_to));

    kind := k;
    holder_id := a.user_id;
    holder_name := CASE WHEN a.user_id IS NULL THEN NULL ELSE display_name_of(a.user_id) END;
    holder_character := (SELECT p.character_id FROM profiles p WHERE p.id = a.user_id);
    holder_seconds := a.total_seconds;
    holder_wins := (SELECT COUNT(*) FROM awards x WHERE x.kind = k AND x.user_id = a.user_id)::INT;
    holder_period := a.period_start;
    leader_id := w.user_id;
    leader_name := CASE WHEN w.user_id IS NULL THEN NULL ELSE display_name_of(w.user_id) END;
    leader_character := (SELECT p.character_id FROM profiles p WHERE p.id = w.user_id);
    leader_seconds := w.total_seconds;
    decided_at := cairo_start(v_to);
    RETURN NEXT;
  END LOOP;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.get_podium() FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.get_podium() TO authenticated;
