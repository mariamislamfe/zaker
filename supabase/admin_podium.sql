-- Run after podium_battle.sql. Safe to run more than once.
--  • SOTD / SOTW / SOTM look at the whole day / week (Sat–Fri) / month. Before, sessions from before
--    the day the badges were switched on were left out, so December only counted from that day.
--  • The podium (get_podium) is for the admin only.
--  • Students who have not picked a team get a notification asking them to pick Females or Males.

-- ── 1. Whole periods ──────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.period_winner(p_from TIMESTAMPTZ, p_to TIMESTAMPTZ, p_users UUID[] DEFAULT NULL)
RETURNS TABLE (user_id UUID, total_seconds BIGINT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT s.user_id, SUM(s.duration_seconds)::BIGINT
  FROM sessions s
  WHERE s.status = 'completed'
    AND s.started_at >= p_from AND s.started_at < p_to
    AND (p_users IS NULL OR s.user_id = ANY (p_users))
  GROUP BY s.user_id
  HAVING SUM(s.duration_seconds) > 0
  -- ties go to whoever reached the total first
  ORDER BY SUM(s.duration_seconds) DESC, MAX(COALESCE(s.ended_at, s.started_at)) ASC, s.user_id
  LIMIT 1;
$$;
REVOKE EXECUTE ON FUNCTION public.period_winner(TIMESTAMPTZ, TIMESTAMPTZ, UUID[]) FROM PUBLIC, anon, authenticated;

-- ── 2. Podium: admin only ─────────────────────────────────────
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
    SELECT * INTO w FROM period_winner(cairo_start(v_from), cairo_start(v_to));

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

-- ── 3. "Pick your team" notification ──────────────────────────
ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_kind_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_kind_check
  CHECK (kind IN ('nudge', 'award', 'streak', 'prize', 'team'));

-- Once per student (the dedupe key stops repeats when this file runs again).
SELECT public.notify(p.id, 'team', 'Pick your team: Females or Males',
  'Your study time counts for your team in the weekly battle on the Rank page. Tap to choose.',
  '/social', NULL, 'team:pick:' || p.id)
FROM public.profiles p
WHERE p.gender IS NULL;
