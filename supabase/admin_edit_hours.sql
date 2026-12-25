-- Run after award_disqualify.sql. Safe to run more than once.
-- Lets the admin correct a student's study sessions (for example a timer left on overnight).
--  • Ranks, streaks, badges and the weekly battle follow the corrected time.
--  • The student cannot raise a corrected session again.
--  • The original time is kept, so a correction can be undone.
-- Group prizes that were already decided are not changed.

CREATE TABLE IF NOT EXISTS public.session_corrections (
  session_id       UUID PRIMARY KEY REFERENCES public.sessions(id) ON DELETE CASCADE,
  original_seconds INT NOT NULL,
  new_seconds      INT NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.session_corrections ENABLE ROW LEVEL SECURITY;   -- no policies: only the functions below
REVOKE ALL ON public.session_corrections FROM anon, authenticated;

-- Runs after sessions_guard (triggers fire in name order): a corrected session never goes above
-- the admin's number, and cannot be moved to another day.
CREATE OR REPLACE FUNCTION public.sessions_keep_correction()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_max INT;
BEGIN
  SELECT new_seconds INTO v_max FROM session_corrections WHERE session_id = OLD.id;
  IF FOUND THEN
    NEW.id := OLD.id;
    NEW.started_at := OLD.started_at;
    NEW.ended_at := OLD.ended_at;
    NEW.duration_seconds := LEAST(NEW.duration_seconds, v_max);
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.sessions_keep_correction() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS sessions_guard_correction ON public.sessions;
CREATE TRIGGER sessions_guard_correction BEFORE UPDATE ON public.sessions
  FOR EACH ROW EXECUTE FUNCTION public.sessions_keep_correction();

-- Finished day / week / month and battle week that contain the session, after its time changed.
CREATE OR REPLACE FUNCTION public.refresh_after_correction(p_user UUID, p_started TIMESTAMPTZ, p_delta INT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_day DATE := (p_started AT TIME ZONE 'Africa/Cairo')::date;
  k TEXT; v_from DATE; v_to DATE; v_holder UUID; w RECORD; v_gender TEXT;
BEGIN
  FOREACH k IN ARRAY ARRAY['day', 'week', 'month'] LOOP
    v_from := CASE k WHEN 'day' THEN v_day WHEN 'week' THEN week_start(v_day) ELSE date_trunc('month', v_day)::date END;
    v_to := award_period_end(k, v_from);
    SELECT a.user_id INTO v_holder FROM awards a WHERE a.kind = k AND a.period_start = v_from;
    CONTINUE WHEN v_holder IS NULL OR v_to > cairo_today();   -- never decided, or still running
    SELECT * INTO w FROM award_winner(k, v_from, v_to);
    -- only this student's win or loss may change an old award
    IF v_holder = p_user OR w.user_id = p_user THEN
      PERFORM recompute_award(k, v_from);
      UPDATE awards a SET total_seconds = w.total_seconds
      WHERE a.kind = k AND a.period_start = v_from AND a.user_id = w.user_id;
    END IF;
  END LOOP;

  SELECT gender INTO v_gender FROM profiles WHERE id = p_user;
  IF v_gender IS NOT NULL THEN
    UPDATE battle_results b
    SET female_seconds = GREATEST(0, b.female_seconds + CASE WHEN v_gender = 'female' THEN p_delta ELSE 0 END),
        male_seconds   = GREATEST(0, b.male_seconds   + CASE WHEN v_gender = 'male'   THEN p_delta ELSE 0 END)
    WHERE b.week_start = week_start(v_day);
    UPDATE battle_results b
    SET winner = CASE WHEN b.female_seconds > b.male_seconds THEN 'female'
                      WHEN b.male_seconds > b.female_seconds THEN 'male' ELSE 'tie' END
    WHERE b.week_start = week_start(v_day);
  END IF;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.refresh_after_correction(UUID, TIMESTAMPTZ, INT) FROM PUBLIC, anon, authenticated;

-- ── Admin actions ─────────────────────────────────────────────
DROP FUNCTION IF EXISTS public.admin_list_sessions(UUID, INT);
CREATE FUNCTION public.admin_list_sessions(p_user UUID, p_skip INT DEFAULT 0)
RETURNS TABLE (id UUID, subject TEXT, started_at TIMESTAMPTZ, ended_at TIMESTAMPTZ,
               duration_seconds INT, is_manual BOOLEAN, original_seconds INT)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT is_admin() THEN RAISE EXCEPTION 'Admins only'; END IF;
  RETURN QUERY
  SELECT s.id, sub.name::text, s.started_at, s.ended_at, s.duration_seconds, s.is_manual, c.original_seconds
  FROM sessions s
  LEFT JOIN subjects sub ON sub.id = s.subject_id
  LEFT JOIN session_corrections c ON c.session_id = s.id
  WHERE s.user_id = p_user AND s.status = 'completed'
  ORDER BY s.started_at DESC, s.id
  LIMIT 30 OFFSET GREATEST(COALESCE(p_skip, 0), 0);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.admin_list_sessions(UUID, INT) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.admin_list_sessions(UUID, INT) TO authenticated;

-- p_seconds = the correct study time; NULL = undo the correction. Returns the saved time.
DROP FUNCTION IF EXISTS public.admin_set_session_time(UUID, INT);
CREATE FUNCTION public.admin_set_session_time(p_session UUID, p_seconds INT)
RETURNS INT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s RECORD; v_target INT; v_new INT;
BEGIN
  IF NOT is_admin() THEN RAISE EXCEPTION 'Admins only'; END IF;
  SELECT * INTO s FROM sessions WHERE id = p_session AND status = 'completed' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Session not found'; END IF;
  PERFORM finalize_awards();   -- decide finished periods first, so they are corrected below

  IF p_seconds IS NULL THEN
    DELETE FROM session_corrections WHERE session_id = p_session RETURNING original_seconds INTO v_target;
    IF v_target IS NULL THEN RETURN s.duration_seconds; END IF;
  ELSE
    IF p_seconds < 0 OR p_seconds > 57600 THEN RAISE EXCEPTION 'Time must be between 0 and 16 hours'; END IF;
    IF s.ended_at IS NOT NULL AND p_seconds > EXTRACT(EPOCH FROM (s.ended_at - s.started_at)) + 120 THEN
      RAISE EXCEPTION 'Longer than the session itself';
    END IF;
    v_target := p_seconds;
    INSERT INTO session_corrections (session_id, original_seconds, new_seconds)
    VALUES (p_session, s.duration_seconds, p_seconds)
    ON CONFLICT (session_id) DO UPDATE SET new_seconds = EXCLUDED.new_seconds, updated_at = now();
  END IF;

  UPDATE sessions SET duration_seconds = v_target WHERE id = p_session RETURNING duration_seconds INTO v_new;
  IF v_new <> s.duration_seconds THEN
    PERFORM refresh_after_correction(s.user_id, s.started_at, v_new - s.duration_seconds);
  END IF;
  RETURN v_new;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.admin_set_session_time(UUID, INT) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.admin_set_session_time(UUID, INT) TO authenticated;
