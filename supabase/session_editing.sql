-- Run after admin_edit_hours.sql. Safe to run more than once.
--  • Students can edit a finished session's time up or down (16 hours at most) and its subject.
--    A session the admin corrected still cannot go above the admin's number.
--  • server_now(): lets every device show the same running time, even if its own clock is wrong.

CREATE OR REPLACE FUNCTION public.server_now()
RETURNS TIMESTAMPTZ LANGUAGE sql STABLE AS $$ SELECT now() $$;
REVOKE EXECUTE ON FUNCTION public.server_now() FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.server_now() TO authenticated;

-- Same guard as social_features.sql, except: a finished session may be edited past its
-- start-to-end time, and cannot be reopened (two devices may act at the same moment).
CREATE OR REPLACE FUNCTION public.sessions_guard()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE v_edit BOOLEAN := FALSE;   -- editing a session that was already finished
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.created_at := now();
    NEW.is_manual := (NEW.status = 'completed');
    IF NOT NEW.is_manual THEN
      NEW.started_at := now();                        -- the timer starts now, by the server's clock
    END IF;
  ELSE
    v_edit := OLD.status = 'completed';
    IF v_edit THEN NEW.status := 'completed'; END IF;
    NEW.created_at := OLD.created_at;
    NEW.is_manual  := OLD.is_manual;
    IF NOT OLD.is_manual THEN
      NEW.started_at := OLD.started_at;
      IF v_edit THEN
        NEW.ended_at := OLD.ended_at;
      ELSIF NEW.status = 'completed' THEN
        NEW.ended_at := now();                        -- the timer stops now, by the server's clock
      END IF;
    END IF;
  END IF;

  NEW.duration_seconds := GREATEST(0, LEAST(COALESCE(NEW.duration_seconds, 0), 57600));
  IF v_edit THEN
    IF OLD.is_manual AND NEW.duration_seconds IS DISTINCT FROM OLD.duration_seconds THEN
      NEW.ended_at := NEW.started_at + make_interval(secs => NEW.duration_seconds);
    END IF;
  ELSIF NEW.ended_at IS NOT NULL AND NEW.started_at IS NOT NULL THEN
    NEW.duration_seconds := LEAST(
      NEW.duration_seconds,
      GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (NEW.ended_at - NEW.started_at)))::int + 120)
    );
  END IF;
  RETURN NEW;
END;
$$;

-- Same as admin_edit_hours.sql, except the limit also allows anything up to the session's
-- current time, so a session the student made longer can still be reduced step by step.
CREATE OR REPLACE FUNCTION public.admin_set_session_time(p_session UUID, p_seconds INT)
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
    IF p_seconds > s.duration_seconds AND s.ended_at IS NOT NULL AND p_seconds > EXTRACT(EPOCH FROM (s.ended_at - s.started_at)) + 120 THEN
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
