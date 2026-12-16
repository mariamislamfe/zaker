-- ═══════════════════════════════════════════════════════════
-- Zaker social features: SOTD/SOTW/SOTM badges, streaks (+ restore with a SOTD),
-- notifications + nudges + phone push, boys-vs-girls battle, cat characters,
-- group prizes. Run once in the Supabase SQL Editor (safe to re-run).
-- Run AFTER faculties.sql and admin_lockdown.sql.
--
-- Times: every day/week/month is in Cairo time. Weeks start on Saturday.
-- Badges and prizes count only sessions recorded with the timer: manually added
-- sessions still show on the ranks, but cannot win anything. A manual session keeps
-- the streak only when it is added on the same day.
-- ═══════════════════════════════════════════════════════════

-- ── 0. Settings + time helpers ────────────────────────────────
CREATE TABLE IF NOT EXISTS public.zaker_settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
ALTER TABLE public.zaker_settings ENABLE ROW LEVEL SECURITY;   -- no policies: functions only

CREATE OR REPLACE FUNCTION public.cairo_today()
RETURNS DATE LANGUAGE sql STABLE AS $$
  SELECT (now() AT TIME ZONE 'Africa/Cairo')::date;
$$;

CREATE OR REPLACE FUNCTION public.cairo_start(d DATE)
RETURNS TIMESTAMPTZ LANGUAGE sql STABLE AS $$
  SELECT d::timestamp AT TIME ZONE 'Africa/Cairo';
$$;

-- Saturday on or before d.
CREATE OR REPLACE FUNCTION public.week_start(d DATE)
RETURNS DATE LANGUAGE sql IMMUTABLE AS $$
  SELECT d - ((EXTRACT(DOW FROM d)::int + 1) % 7);
$$;

CREATE OR REPLACE FUNCTION public.set_setting(p_key TEXT, p_value TEXT)
RETURNS VOID LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO zaker_settings (key, value) VALUES (p_key, p_value)
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;
$$;
REVOKE EXECUTE ON FUNCTION public.set_setting(TEXT, TEXT) FROM PUBLIC, anon, authenticated;

-- Badges start counting from the day this file is first run.
INSERT INTO public.zaker_settings (key, value) VALUES ('awards_start', public.cairo_today()::text)
ON CONFLICT (key) DO NOTHING;

-- Where new notifications are sent for phone push (both values are already public).
INSERT INTO public.zaker_settings (key, value) VALUES
  ('push_url', 'https://cqjmtttkrtptswvufaso.supabase.co/functions/v1/send-push'),
  ('push_key', 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImNxam10dHRrcnRwdHN3dnVmYXNvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzE0MjE0MzEsImV4cCI6MjA4Njk5NzQzMX0.cymSIYiKJcUFK3KCCvNpm_6nEgFPuv4zn8WfYBUelLQ')
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;

-- ── 1. Profiles: gender + character ───────────────────────────
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS gender       TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS character_id TEXT;

ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_gender_check;
ALTER TABLE public.profiles ADD  CONSTRAINT profiles_gender_check
  CHECK (gender IS NULL OR gender IN ('male', 'female'));

ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_character_check;
ALTER TABLE public.profiles ADD  CONSTRAINT profiles_character_check
  CHECK (character_id IS NULL OR character_id ~ '^[a-z0-9_]{1,32}$');

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
DECLARE
  v_level   TEXT := NULLIF(NEW.raw_user_meta_data->>'education_level', '');
  v_track   TEXT := NULLIF(NEW.raw_user_meta_data->>'hs_track', '');
  v_faculty TEXT := NULLIF(NEW.raw_user_meta_data->>'faculty', '');
  v_gender  TEXT := NULLIF(NEW.raw_user_meta_data->>'gender', '');
  v_char    TEXT := NULLIF(NEW.raw_user_meta_data->>'character_id', '');
BEGIN
  IF v_level  NOT IN ('high_school', 'university')    THEN v_level  := NULL; END IF;
  IF v_track  NOT IN ('national', 'stem', 'american') THEN v_track  := NULL; END IF;
  IF NOT public.is_valid_faculty(v_faculty)           THEN v_faculty := NULL; END IF;
  IF v_gender NOT IN ('male', 'female')               THEN v_gender := NULL; END IF;
  IF v_char !~ '^[a-z0-9_]{1,32}$'                    THEN v_char   := NULL; END IF;

  INSERT INTO public.profiles
    (id, username, full_name, nickname, education_level, hs_track, university, faculty, gender, character_id)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'username', split_part(NEW.email, '@', 1)),
    NEW.raw_user_meta_data->>'full_name',
    LEFT(NULLIF(BTRIM(NEW.raw_user_meta_data->>'nickname'), ''), 24),
    v_level,
    CASE WHEN v_level = 'high_school' THEN v_track ELSE NULL END,
    CASE WHEN v_level = 'university'  THEN NULLIF(BTRIM(NEW.raw_user_meta_data->>'university'), '') ELSE NULL END,
    CASE WHEN v_level = 'university'  THEN v_faculty ELSE NULL END,
    v_gender,
    v_char
  );
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- ── 2. Sessions: mark manual ones, keep times honest ──────────
-- A session inserted already "completed" was typed in by hand. Timer sessions
-- start now (server time) and cannot be moved later; no session can claim more
-- study time than its own start-to-end, or more than 16 hours.
-- created_at = when the row was saved; a manual session counts for the streak only
-- when it is saved on the same day it happened.
ALTER TABLE public.sessions ADD COLUMN IF NOT EXISTS is_manual  BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.sessions ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();

-- Older sessions: we cannot tell which were typed in, so treat them as saved when they happened.
DROP TRIGGER IF EXISTS sessions_guard ON public.sessions;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.zaker_settings WHERE key = 'sessions_backfilled') THEN
    UPDATE public.sessions SET created_at = COALESCE(started_at, created_at);
    INSERT INTO public.zaker_settings (key, value) VALUES ('sessions_backfilled', now()::text);
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.sessions_guard()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.created_at := now();
    NEW.is_manual := (NEW.status = 'completed');
    IF NOT NEW.is_manual THEN
      NEW.started_at := now();                        -- the timer starts now, by the server's clock
    END IF;
  ELSE
    NEW.created_at := OLD.created_at;
    NEW.is_manual  := OLD.is_manual;
    IF NOT OLD.is_manual THEN
      NEW.started_at := OLD.started_at;
      IF NEW.status = 'completed' AND OLD.status IS DISTINCT FROM 'completed' THEN
        NEW.ended_at := now();                        -- the timer stops now, by the server's clock
      ELSIF OLD.status = 'completed' THEN
        NEW.ended_at := OLD.ended_at;
      END IF;
    END IF;
  END IF;

  NEW.duration_seconds := GREATEST(0, LEAST(COALESCE(NEW.duration_seconds, 0), 57600));
  IF NEW.ended_at IS NOT NULL AND NEW.started_at IS NOT NULL THEN
    NEW.duration_seconds := LEAST(
      NEW.duration_seconds,
      GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (NEW.ended_at - NEW.started_at)))::int + 120)
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS sessions_guard ON public.sessions;
CREATE TRIGGER sessions_guard BEFORE INSERT OR UPDATE ON public.sessions
  FOR EACH ROW EXECUTE FUNCTION public.sessions_guard();

-- ── 3. Notifications (+ phone push) ───────────────────────────
CREATE TABLE IF NOT EXISTS public.notifications (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL CHECK (kind IN ('nudge', 'award', 'streak', 'prize')),
  title       TEXT NOT NULL,
  body        TEXT,
  link        TEXT,
  actor_id    UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  dedupe_key  TEXT UNIQUE,
  read_at     TIMESTAMPTZ,
  pushed_at   TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_notifications_user  ON public.notifications (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_actor ON public.notifications (actor_id, created_at DESC);

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "notifications_own_read"   ON public.notifications;
DROP POLICY IF EXISTS "notifications_own_update" ON public.notifications;
DROP POLICY IF EXISTS "notifications_own_delete" ON public.notifications;
CREATE POLICY "notifications_own_read"   ON public.notifications FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY "notifications_own_update" ON public.notifications FOR UPDATE TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
CREATE POLICY "notifications_own_delete" ON public.notifications FOR DELETE TO authenticated USING (user_id = auth.uid());
-- Students may only mark their notifications read; everything else is written by the functions below.
REVOKE INSERT, UPDATE ON public.notifications FROM anon, authenticated;
GRANT  UPDATE (read_at) ON public.notifications TO authenticated;

DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
EXCEPTION WHEN OTHERS THEN NULL;   -- already added, or no realtime here
END $$;

CREATE OR REPLACE FUNCTION public.notify(
  p_user UUID, p_kind TEXT, p_title TEXT, p_body TEXT, p_link TEXT,
  p_actor UUID DEFAULT NULL, p_dedupe TEXT DEFAULT NULL
) RETURNS VOID LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO notifications (user_id, kind, title, body, link, actor_id, dedupe_key)
  VALUES (p_user, p_kind, p_title, p_body, p_link, p_actor, p_dedupe)
  ON CONFLICT (dedupe_key) DO NOTHING;
$$;
REVOKE EXECUTE ON FUNCTION public.notify(UUID, TEXT, TEXT, TEXT, TEXT, UUID, TEXT) FROM PUBLIC, anon, authenticated;

-- Phone push: each new notification asks the send-push Edge Function to deliver it.
-- The function only pushes a notification that is real, recent and not pushed yet.
DO $$ BEGIN
  CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;
EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'pg_net is not available: phone push stays off (%).', SQLERRM;
END $$;

CREATE OR REPLACE FUNCTION public.push_new_notification()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_url TEXT := (SELECT value FROM zaker_settings WHERE key = 'push_url');
  v_key TEXT := (SELECT value FROM zaker_settings WHERE key = 'push_key');
BEGIN
  IF v_url IS NOT NULL THEN
    BEGIN
      PERFORM net.http_post(
        url     := v_url,
        body    := jsonb_build_object('id', NEW.id),
        headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_key)
      );
    EXCEPTION WHEN OTHERS THEN NULL;   -- push is best effort; never block the notification
    END;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS notifications_push ON public.notifications;
CREATE TRIGGER notifications_push AFTER INSERT ON public.notifications
  FOR EACH ROW EXECUTE FUNCTION public.push_new_notification();

CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  endpoint    TEXT NOT NULL UNIQUE,
  p256dh      TEXT NOT NULL,
  auth        TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "push_own_read"   ON public.push_subscriptions;
DROP POLICY IF EXISTS "push_own_delete" ON public.push_subscriptions;
CREATE POLICY "push_own_read"   ON public.push_subscriptions FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY "push_own_delete" ON public.push_subscriptions FOR DELETE TO authenticated USING (user_id = auth.uid());
REVOKE INSERT, UPDATE ON public.push_subscriptions FROM anon, authenticated;

-- Saves this browser's push address for the signed-in student (a browser belongs to
-- whoever signed in last). Only real push services are accepted.
CREATE OR REPLACE FUNCTION public.save_push_subscription(p_endpoint TEXT, p_p256dh TEXT, p_auth TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_me UUID := auth.uid();
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  IF p_endpoint !~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9.-]+\.notify\.windows\.com|web\.push\.apple\.com|[a-z0-9.-]+\.push\.apple\.com)/'
     OR char_length(p_endpoint) > 1000 OR char_length(p_p256dh) > 200 OR char_length(p_auth) > 100 THEN
    RAISE EXCEPTION 'Unsupported push service';
  END IF;
  DELETE FROM push_subscriptions WHERE endpoint = p_endpoint;
  INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth) VALUES (v_me, p_endpoint, p_p256dh, p_auth);
  -- keep the newest 5 devices per student
  DELETE FROM push_subscriptions WHERE user_id = v_me AND id NOT IN (
    SELECT id FROM push_subscriptions WHERE user_id = v_me ORDER BY created_at DESC LIMIT 5);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.save_push_subscription(TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.save_push_subscription(TEXT, TEXT, TEXT) TO authenticated;

-- ── 4. Shared helpers ─────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.display_name_of(p_user UUID)
RETURNS TEXT LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(NULLIF(BTRIM(nickname), ''), username) FROM profiles WHERE id = p_user;
$$;

CREATE OR REPLACE FUNCTION public.is_group_member(p_group UUID, p_user UUID DEFAULT auth.uid())
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM group_members WHERE group_id = p_group AND user_id = p_user);
$$;

CREATE OR REPLACE FUNCTION public.is_group_owner(p_group UUID, p_user UUID DEFAULT auth.uid())
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM groups WHERE id = p_group AND created_by = p_user)
      OR EXISTS (SELECT 1 FROM group_members WHERE group_id = p_group AND user_id = p_user AND role = 'admin');
$$;

-- Top timer-study student between two instants (optionally among some users). Ties go to
-- whoever reached the total first.
CREATE OR REPLACE FUNCTION public.period_winner(p_from TIMESTAMPTZ, p_to TIMESTAMPTZ, p_users UUID[] DEFAULT NULL)
RETURNS TABLE (user_id UUID, total_seconds BIGINT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT s.user_id, SUM(s.duration_seconds)::BIGINT
  FROM sessions s
  WHERE s.status = 'completed' AND NOT s.is_manual
    AND s.started_at >= p_from AND s.started_at < p_to
    -- nothing from before badges existed (older sessions are not marked manual or timer)
    AND s.started_at >= COALESCE((SELECT cairo_start(z.value::date) FROM zaker_settings z WHERE z.key = 'awards_start'), p_from)
    AND (p_users IS NULL OR s.user_id = ANY (p_users))
  GROUP BY s.user_id
  HAVING SUM(s.duration_seconds) > 0
  ORDER BY SUM(s.duration_seconds) DESC, MAX(COALESCE(s.ended_at, s.started_at)) ASC, s.user_id
  LIMIT 1;
$$;
REVOKE EXECUTE ON FUNCTION public.period_winner(TIMESTAMPTZ, TIMESTAMPTZ, UUID[]) FROM PUBLIC, anon, authenticated;

-- ── 5. Awards: SOTD / SOTW / SOTM ─────────────────────────────
CREATE TABLE IF NOT EXISTS public.awards (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kind          TEXT NOT NULL CHECK (kind IN ('day', 'week', 'month')),
  period_start  DATE NOT NULL,
  user_id       UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  total_seconds BIGINT NOT NULL,
  spent_at      TIMESTAMPTZ,          -- a SOTD spent on restoring a streak
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (kind, period_start)
);
CREATE INDEX IF NOT EXISTS idx_awards_user ON public.awards (user_id, kind);
ALTER TABLE public.awards ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "awards_read" ON public.awards;
CREATE POLICY "awards_read" ON public.awards FOR SELECT TO authenticated USING (TRUE);
REVOKE INSERT, UPDATE, DELETE ON public.awards FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.award_period(p_kind TEXT, p_from DATE, p_to DATE)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  w RECORD;
  v_id UUID;
  v_title TEXT := CASE p_kind WHEN 'day' THEN 'Student of the Day' WHEN 'week' THEN 'Student of the Week' ELSE 'Student of the Month' END;
  v_short TEXT := CASE p_kind WHEN 'day' THEN 'SOTD' WHEN 'week' THEN 'SOTW' ELSE 'SOTM' END;
BEGIN
  SELECT * INTO w FROM period_winner(cairo_start(p_from), cairo_start(p_to));
  IF w.user_id IS NULL THEN RETURN; END IF;
  INSERT INTO awards (kind, period_start, user_id, total_seconds)
  VALUES (p_kind, p_from, w.user_id, w.total_seconds)
  ON CONFLICT (kind, period_start) DO NOTHING
  RETURNING id INTO v_id;
  IF v_id IS NOT NULL THEN
    PERFORM notify(w.user_id, 'award', 'You are ' || v_title || '!',
      'You studied the most ' || CASE p_kind WHEN 'day' THEN 'yesterday' WHEN 'week' THEN 'last week' ELSE 'last month' END
      || ' (' || (w.total_seconds / 3600) || 'h ' || ((w.total_seconds % 3600) / 60) || 'm). '
      || v_short || ' is now next to your name.',
      '/social', NULL, 'award:' || p_kind || ':' || p_from);
  END IF;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.award_period(TEXT, DATE, DATE) FROM PUBLIC, anon, authenticated;

-- ── 6. Group prizes ───────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.group_prizes (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id       UUID NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  week_start     DATE NOT NULL,
  title          TEXT NOT NULL CHECK (char_length(BTRIM(title)) BETWEEN 1 AND 80),
  amount_egp     INTEGER NOT NULL CHECK (amount_egp BETWEEN 0 AND 100000),
  image_path     TEXT CHECK (image_path IS NULL OR image_path ~ '^[0-9a-f-]{36}/[A-Za-z0-9._-]{1,100}$'),
  created_by     UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  winner_id      UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  winner_seconds BIGINT,
  share_egp      NUMERIC(10, 2),
  finalized_at   TIMESTAMPTZ,
  UNIQUE (group_id, week_start)
);

-- Who plays for a prize: the group's members when the prize was set (so nobody can
-- join on the last day to win, or be charged for a week they were not in).
CREATE TABLE IF NOT EXISTS public.prize_participants (
  prize_id UUID NOT NULL REFERENCES public.group_prizes(id) ON DELETE CASCADE,
  user_id  UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  PRIMARY KEY (prize_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.prize_payments (
  prize_id     UUID NOT NULL REFERENCES public.group_prizes(id) ON DELETE CASCADE,
  payer_id     UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  amount_egp   NUMERIC(10, 2) NOT NULL,
  paid_at      TIMESTAMPTZ,       -- the payer says they sent it
  confirmed_at TIMESTAMPTZ,       -- the winner says they got it
  PRIMARY KEY (prize_id, payer_id)
);

ALTER TABLE public.group_prizes       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.prize_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.prize_payments     ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "prizes_member_read"       ON public.group_prizes;
DROP POLICY IF EXISTS "participants_member_read" ON public.prize_participants;
DROP POLICY IF EXISTS "payments_member_read"     ON public.prize_payments;
CREATE POLICY "prizes_member_read" ON public.group_prizes FOR SELECT TO authenticated
  USING (public.is_group_member(group_id));
CREATE POLICY "participants_member_read" ON public.prize_participants FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.group_prizes p WHERE p.id = prize_id AND public.is_group_member(p.group_id)));
CREATE POLICY "payments_member_read" ON public.prize_payments FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.group_prizes p WHERE p.id = prize_id AND public.is_group_member(p.group_id)));
REVOKE INSERT, UPDATE, DELETE ON public.group_prizes, public.prize_participants, public.prize_payments FROM anon, authenticated;

-- Set (or change) this week's prize. Group owner/admins only, until the week ends.
CREATE OR REPLACE FUNCTION public.set_group_prize(p_group UUID, p_title TEXT, p_amount INTEGER, p_image_path TEXT DEFAULT NULL)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_me    UUID := auth.uid();
  v_week  DATE := week_start(cairo_today());
  v_title TEXT := BTRIM(regexp_replace(COALESCE(p_title, ''), '[[:cntrl:]]', ' ', 'g'));
  v_id    UUID;
  v_new   BOOLEAN := FALSE;
  v_group TEXT;
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  IF NOT is_group_owner(p_group, v_me) THEN RAISE EXCEPTION 'Only the group owner can set the prize'; END IF;
  IF char_length(v_title) NOT BETWEEN 1 AND 80 THEN RAISE EXCEPTION 'Prize name must be 1 to 80 characters'; END IF;
  IF p_amount IS NULL OR p_amount NOT BETWEEN 0 AND 100000 THEN RAISE EXCEPTION 'Amount must be between 0 and 100,000 EGP'; END IF;
  IF p_image_path IS NOT NULL AND split_part(p_image_path, '/', 1) <> p_group::text THEN
    RAISE EXCEPTION 'Invalid image';
  END IF;

  SELECT id INTO v_id FROM group_prizes WHERE group_id = p_group AND week_start = v_week;
  IF v_id IS NULL THEN
    INSERT INTO group_prizes (group_id, week_start, title, amount_egp, image_path, created_by)
    VALUES (p_group, v_week, v_title, p_amount, p_image_path, v_me)
    RETURNING id INTO v_id;
    INSERT INTO prize_participants (prize_id, user_id)
      SELECT v_id, gm.user_id FROM group_members gm WHERE gm.group_id = p_group
    ON CONFLICT DO NOTHING;
    v_new := TRUE;
  ELSE
    UPDATE group_prizes SET title = v_title, amount_egp = p_amount, image_path = p_image_path
    WHERE id = v_id AND finalized_at IS NULL;
  END IF;

  IF v_new THEN
    SELECT name INTO v_group FROM groups WHERE id = p_group;
    PERFORM notify(pp.user_id, 'prize', 'New prize in ' || v_group || ': ' || v_title,
      'Most study time this week wins ' || p_amount || ' EGP, split between the rest of the group.',
      '/social', v_me, 'prize-new:' || v_id || ':' || pp.user_id)
    FROM prize_participants pp WHERE pp.prize_id = v_id AND pp.user_id <> v_me;
  END IF;
  RETURN v_id;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.set_group_prize(UUID, TEXT, INTEGER, TEXT) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.set_group_prize(UUID, TEXT, INTEGER, TEXT) TO authenticated;

-- A member who joined after the prize was set can still join this week's prize.
CREATE OR REPLACE FUNCTION public.join_group_prize(p_prize UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_me UUID := auth.uid(); v_p RECORD;
BEGIN
  SELECT * INTO v_p FROM group_prizes WHERE id = p_prize;
  IF v_p.id IS NULL OR NOT is_group_member(v_p.group_id, v_me) THEN RAISE EXCEPTION 'Prize not found'; END IF;
  IF v_p.finalized_at IS NOT NULL OR v_p.week_start <> week_start(cairo_today()) THEN RAISE EXCEPTION 'This prize is closed'; END IF;
  INSERT INTO prize_participants (prize_id, user_id) VALUES (p_prize, v_me) ON CONFLICT DO NOTHING;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.join_group_prize(UUID) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.join_group_prize(UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.remove_group_prize(p_prize UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_p RECORD;
BEGIN
  SELECT * INTO v_p FROM group_prizes WHERE id = p_prize;
  IF v_p.id IS NULL OR NOT is_group_owner(v_p.group_id) THEN RAISE EXCEPTION 'Only the group owner can remove the prize'; END IF;
  IF v_p.finalized_at IS NOT NULL THEN RAISE EXCEPTION 'This prize is already decided'; END IF;
  DELETE FROM group_prizes WHERE id = p_prize;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.remove_group_prize(UUID) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.remove_group_prize(UUID) TO authenticated;

-- When a prize week ends: pick the winner among participants still in the group,
-- split the amount between the others, and tell everyone.
CREATE OR REPLACE FUNCTION public.finalize_group_prizes()
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  p RECORD; w RECORD;
  v_users UUID[]; v_payers INT; v_share NUMERIC(10, 2);
  v_winner_name TEXT; v_group TEXT;
BEGIN
  FOR p IN SELECT * FROM group_prizes
           WHERE finalized_at IS NULL AND week_start + 7 <= cairo_today()
           FOR UPDATE SKIP LOCKED
  LOOP
    SELECT array_agg(pp.user_id) INTO v_users
    FROM prize_participants pp
    JOIN group_members gm ON gm.user_id = pp.user_id AND gm.group_id = p.group_id
    WHERE pp.prize_id = p.id;

    SELECT * INTO w FROM period_winner(cairo_start(p.week_start), cairo_start(p.week_start + 7), COALESCE(v_users, '{}'));
    SELECT name INTO v_group FROM groups WHERE id = p.group_id;

    IF w.user_id IS NULL THEN
      UPDATE group_prizes SET finalized_at = now() WHERE id = p.id;
      CONTINUE;
    END IF;

    v_payers := COALESCE(array_length(v_users, 1), 1) - 1;
    v_share  := CASE WHEN v_payers > 0 THEN ROUND(p.amount_egp::numeric / v_payers, 2) ELSE 0 END;
    v_winner_name := display_name_of(w.user_id);

    UPDATE group_prizes
    SET winner_id = w.user_id, winner_seconds = w.total_seconds, share_egp = v_share, finalized_at = now()
    WHERE id = p.id;

    IF v_payers > 0 AND p.amount_egp > 0 THEN
      INSERT INTO prize_payments (prize_id, payer_id, amount_egp)
      SELECT p.id, u, v_share FROM unnest(v_users) u WHERE u <> w.user_id
      ON CONFLICT DO NOTHING;
    END IF;

    PERFORM notify(w.user_id, 'prize', 'You won "' || p.title || '" in ' || v_group || '!',
      CASE WHEN v_payers > 0 AND p.amount_egp > 0
        THEN 'Each of the other ' || v_payers || ' members owes you ' || v_share || ' EGP.'
        ELSE 'You studied the most this week.' END,
      '/social', NULL, 'prize-won:' || p.id);
    IF v_payers > 0 AND p.amount_egp > 0 THEN
      PERFORM notify(u, 'prize', v_winner_name || ' won "' || p.title || '" in ' || v_group,
        'Your share: ' || v_share || ' EGP. Send it to ' || v_winner_name || ', then mark it paid in Zaker.',
        '/social', w.user_id, 'prize-owe:' || p.id || ':' || u)
      FROM unnest(v_users) u WHERE u <> w.user_id;
    END IF;
  END LOOP;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.finalize_group_prizes() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.mark_prize_paid(p_prize UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_me UUID := auth.uid(); v_p RECORD; v_amount NUMERIC;
BEGIN
  UPDATE prize_payments SET paid_at = COALESCE(paid_at, now())
  WHERE prize_id = p_prize AND payer_id = v_me
  RETURNING amount_egp INTO v_amount;
  IF v_amount IS NULL THEN RAISE EXCEPTION 'Nothing to pay for this prize'; END IF;
  SELECT * INTO v_p FROM group_prizes WHERE id = p_prize;
  PERFORM notify(v_p.winner_id, 'prize', display_name_of(v_me) || ' says they paid you ' || v_amount || ' EGP',
    'For "' || v_p.title || '". Confirm it in the group when you get it.', '/social', v_me,
    'prize-paid:' || p_prize || ':' || v_me);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.mark_prize_paid(UUID) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.mark_prize_paid(UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.confirm_prize_payment(p_prize UUID, p_payer UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM group_prizes WHERE id = p_prize AND winner_id = auth.uid()) THEN
    RAISE EXCEPTION 'Only the winner can confirm payments';
  END IF;
  UPDATE prize_payments SET confirmed_at = COALESCE(confirmed_at, now()), paid_at = COALESCE(paid_at, now())
  WHERE prize_id = p_prize AND payer_id = p_payer;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.confirm_prize_payment(UUID, UUID) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.confirm_prize_payment(UUID, UUID) TO authenticated;

-- Prize pictures: public to view; only the group's owner/admins upload, 2 MB, images only.
DO $$ BEGIN
  INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  VALUES ('prize-images', 'prize-images', TRUE, 2097152, ARRAY['image/webp', 'image/jpeg', 'image/png'])
  ON CONFLICT (id) DO UPDATE SET public = TRUE, file_size_limit = 2097152,
    allowed_mime_types = ARRAY['image/webp', 'image/jpeg', 'image/png'];

  DROP POLICY IF EXISTS "prize_images_owner_insert" ON storage.objects;
  DROP POLICY IF EXISTS "prize_images_owner_delete" ON storage.objects;
  CREATE POLICY "prize_images_owner_insert" ON storage.objects FOR INSERT TO authenticated
    WITH CHECK (bucket_id = 'prize-images'
      AND (storage.foldername(name))[1] ~ '^[0-9a-f-]{36}$'
      AND public.is_group_owner(((storage.foldername(name))[1])::uuid));
  CREATE POLICY "prize_images_owner_delete" ON storage.objects FOR DELETE TO authenticated
    USING (bucket_id = 'prize-images'
      AND (storage.foldername(name))[1] ~ '^[0-9a-f-]{36}$'
      AND public.is_group_owner(((storage.foldername(name))[1])::uuid));
EXCEPTION WHEN undefined_table OR invalid_schema_name OR undefined_function THEN
  RAISE NOTICE 'Storage is not available here: prize pictures stay off.';
END $$;

-- ── 7. Deciding badges + prizes ───────────────────────────────
-- Safe to call any time: it only decides periods that have ended and are not decided yet.
CREATE OR REPLACE FUNCTION public.finalize_awards()
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_today DATE := cairo_today();
  v_start DATE := (SELECT value::date FROM zaker_settings WHERE key = 'awards_start');
  d DATE;
BEGIN
  IF v_start IS NULL THEN RETURN; END IF;
  IF NOT pg_try_advisory_xact_lock(hashtext('zaker_finalize_awards')) THEN RETURN; END IF;

  -- days
  d := COALESCE((SELECT value::date FROM zaker_settings WHERE key = 'done_day') + 1, v_start);
  WHILE d < v_today LOOP
    PERFORM award_period('day', d, d + 1);
    PERFORM set_setting('done_day', d::text);
    d := d + 1;
  END LOOP;

  -- weeks (Saturday to Friday)
  d := COALESCE((SELECT value::date FROM zaker_settings WHERE key = 'done_week') + 7, week_start(v_start));
  WHILE d + 7 <= v_today LOOP
    PERFORM award_period('week', d, d + 7);
    PERFORM set_setting('done_week', d::text);
    d := d + 7;
  END LOOP;

  -- months
  d := COALESCE(((SELECT value::date FROM zaker_settings WHERE key = 'done_month') + INTERVAL '1 month')::date,
                date_trunc('month', v_start)::date);
  WHILE (d + INTERVAL '1 month')::date <= v_today LOOP
    PERFORM award_period('month', d, (d + INTERVAL '1 month')::date);
    PERFORM set_setting('done_month', d::text);
    d := (d + INTERVAL '1 month')::date;
  END LOOP;

  PERFORM finalize_group_prizes();
END;
$$;
REVOKE EXECUTE ON FUNCTION public.finalize_awards() FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.finalize_awards() TO authenticated;

-- Everyone with a badge: counts (spent SOTDs left out) and whether they hold the latest one.
CREATE OR REPLACE FUNCTION public.get_badge_board()
RETURNS TABLE (
  user_id UUID, display_name TEXT, character_id TEXT,
  sotd INT, sotw INT, sotm INT,
  current_day BOOLEAN, current_week BOOLEAN, current_month BOOLEAN
) LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_today DATE := cairo_today();
BEGIN
  PERFORM finalize_awards();
  RETURN QUERY
  SELECT a.user_id,
         display_name_of(a.user_id),
         (SELECT p.character_id FROM profiles p WHERE p.id = a.user_id),
         (COUNT(*) FILTER (WHERE a.kind = 'day' AND a.spent_at IS NULL))::INT,
         (COUNT(*) FILTER (WHERE a.kind = 'week'))::INT,
         (COUNT(*) FILTER (WHERE a.kind = 'month'))::INT,
         COALESCE(BOOL_OR(a.kind = 'day'   AND a.period_start = v_today - 1), FALSE),
         COALESCE(BOOL_OR(a.kind = 'week'  AND a.period_start = week_start(v_today) - 7), FALSE),
         COALESCE(BOOL_OR(a.kind = 'month' AND a.period_start = (date_trunc('month', v_today) - INTERVAL '1 month')::date), FALSE)
  FROM awards a
  GROUP BY a.user_id;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.get_badge_board() FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.get_badge_board() TO authenticated;

-- ── 8. Streaks ────────────────────────────────────────────────
-- A day counts when the student studied 30 minutes or more (Cairo time), or restored it.
CREATE TABLE IF NOT EXISTS public.streak_restores (
  user_id    UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  day        DATE NOT NULL,
  award_id   UUID REFERENCES public.awards(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, day)
);
ALTER TABLE public.streak_restores ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "streak_restores_own_read" ON public.streak_restores;
CREATE POLICY "streak_restores_own_read" ON public.streak_restores FOR SELECT TO authenticated USING (user_id = auth.uid());
REVOKE INSERT, UPDATE, DELETE ON public.streak_restores FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.streak_info(p_user UUID)
RETURNS TABLE (
  current_streak INT, today_seconds BIGINT, today_done BOOLEAN,
  missed_days DATE[], streak_before_gap INT, sotd_available INT
) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_today DATE := cairo_today();
  v_days  DATE[];
  d DATE; n INT := 0; m INT := 0;
  v_missed DATE[] := '{}';
BEGIN
  SELECT COALESCE(array_agg(x.day), '{}') INTO v_days FROM (
    SELECT (s.started_at AT TIME ZONE 'Africa/Cairo')::date AS day
    FROM sessions s
    WHERE s.user_id = p_user AND s.status = 'completed' AND s.started_at >= cairo_start(v_today - 400)
      AND (NOT s.is_manual
           OR (s.created_at AT TIME ZONE 'Africa/Cairo')::date = (s.started_at AT TIME ZONE 'Africa/Cairo')::date)
    GROUP BY 1 HAVING SUM(s.duration_seconds) >= 1800
    UNION
    SELECT r.day FROM streak_restores r WHERE r.user_id = p_user
  ) x;

  today_seconds := COALESCE((
    SELECT SUM(s.duration_seconds) FROM sessions s
    WHERE s.user_id = p_user AND s.status = 'completed' AND s.started_at >= cairo_start(v_today)), 0);
  today_done := v_today = ANY (v_days);

  d := CASE WHEN today_done THEN v_today ELSE v_today - 1 END;
  WHILE d = ANY (v_days) LOOP n := n + 1; d := d - 1; END LOOP;
  current_streak := n;

  -- Broken streak: up to 3 missed days right before today, with a streak before them.
  IF n = 0 THEN
    d := v_today - 1;
    WHILE NOT (d = ANY (v_days)) AND COALESCE(array_length(v_missed, 1), 0) < 3 LOOP
      v_missed := v_missed || d; d := d - 1;
    END LOOP;
    IF d = ANY (v_days) THEN
      WHILE d = ANY (v_days) LOOP m := m + 1; d := d - 1; END LOOP;
    ELSE
      v_missed := '{}';
    END IF;
  END IF;
  missed_days := v_missed;
  streak_before_gap := m;
  sotd_available := (SELECT COUNT(*) FROM awards a WHERE a.user_id = p_user AND a.kind = 'day' AND a.spent_at IS NULL);
  RETURN NEXT;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.streak_info(UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_my_streak()
RETURNS TABLE (
  current_streak INT, today_seconds BIGINT, today_done BOOLEAN,
  missed_days DATE[], streak_before_gap INT, sotd_available INT
) LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  SELECT * FROM streak_info(auth.uid());
$$;
REVOKE EXECUTE ON FUNCTION public.get_my_streak() FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.get_my_streak() TO authenticated;

-- Spend one SOTD per missed day to bring a broken streak back.
CREATE OR REPLACE FUNCTION public.restore_streak()
RETURNS INT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_me UUID := auth.uid();
  i RECORD; d DATE; v_award UUID; v_cost INT;
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('restore_streak:' || v_me));
  SELECT * INTO i FROM streak_info(v_me);
  v_cost := COALESCE(array_length(i.missed_days, 1), 0);
  IF i.current_streak > 0 OR v_cost = 0 THEN RAISE EXCEPTION 'There is no broken streak to restore'; END IF;
  IF i.sotd_available < v_cost THEN
    RAISE EXCEPTION 'You need % SOTD to restore this streak (you have %)', v_cost, i.sotd_available;
  END IF;
  FOREACH d IN ARRAY i.missed_days LOOP
    SELECT id INTO v_award FROM awards
    WHERE user_id = v_me AND kind = 'day' AND spent_at IS NULL
    ORDER BY period_start LIMIT 1 FOR UPDATE;
    UPDATE awards SET spent_at = now() WHERE id = v_award;
    INSERT INTO streak_restores (user_id, day, award_id) VALUES (v_me, d, v_award);
  END LOOP;
  RETURN i.streak_before_gap + v_cost;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.restore_streak() FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.restore_streak() TO authenticated;

-- Evening reminder for students on a streak of 2+ days who have not studied 30 minutes today.
CREATE OR REPLACE FUNCTION public.send_streak_reminders()
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r RECORD; i RECORD; v_today DATE := cairo_today();
BEGIN
  FOR r IN SELECT DISTINCT s.user_id FROM sessions s
           WHERE s.status = 'completed' AND s.started_at >= cairo_start(v_today - 1) AND s.started_at < cairo_start(v_today)
  LOOP
    SELECT * INTO i FROM streak_info(r.user_id);
    IF NOT i.today_done AND i.current_streak >= 2 THEN
      PERFORM notify(r.user_id, 'streak', 'Your ' || i.current_streak || '-day streak ends at midnight',
        'Study 30 minutes today to keep it.', '/', NULL, 'streak:' || r.user_id || ':' || v_today);
    END IF;
  END LOOP;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.send_streak_reminders() FROM PUBLIC, anon, authenticated;

-- ── 9. Nudges ─────────────────────────────────────────────────
-- Nudge someone you share a group with, with an optional short message.
CREATE OR REPLACE FUNCTION public.send_nudge(p_to UUID, p_message TEXT DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_me  UUID := auth.uid();
  v_msg TEXT := NULLIF(BTRIM(regexp_replace(COALESCE(p_message, ''), '[[:cntrl:]]', ' ', 'g')), '');
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  IF p_to IS NULL OR p_to = v_me THEN RAISE EXCEPTION 'You cannot nudge yourself'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM group_members a JOIN group_members b ON a.group_id = b.group_id
    WHERE a.user_id = v_me AND b.user_id = p_to
  ) THEN
    RAISE EXCEPTION 'You can only nudge people in your groups';
  END IF;
  IF char_length(v_msg) > 120 THEN RAISE EXCEPTION 'Message is too long (120 characters max)'; END IF;
  IF EXISTS (SELECT 1 FROM notifications WHERE kind = 'nudge' AND actor_id = v_me AND user_id = p_to
             AND created_at > now() - INTERVAL '10 minutes') THEN
    RAISE EXCEPTION 'You nudged them a few minutes ago. Try again in 10 minutes.';
  END IF;
  IF (SELECT COUNT(*) FROM notifications WHERE kind = 'nudge' AND actor_id = v_me
      AND created_at > now() - INTERVAL '1 day') >= 40 THEN
    RAISE EXCEPTION 'That is enough nudges for today.';
  END IF;
  PERFORM notify(p_to, 'nudge', display_name_of(v_me) || ' nudged you',
    COALESCE(v_msg, 'Time to study!'), '/', v_me, NULL);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.send_nudge(UUID, TEXT) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.send_nudge(UUID, TEXT) TO authenticated;

-- ── 10. Boys vs girls ─────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.get_gender_battle(p_days INTEGER DEFAULT 7)
RETURNS TABLE (girls_seconds BIGINT, boys_seconds BIGINT, girls_count BIGINT, boys_count BIGINT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH per AS (
    SELECT p.gender, s.user_id, SUM(s.duration_seconds) AS secs
    FROM sessions s JOIN profiles p ON p.id = s.user_id
    WHERE s.status = 'completed' AND p.gender IS NOT NULL
      AND s.started_at >= cairo_start(cairo_today() - (GREATEST(p_days, 1) - 1))
    GROUP BY p.gender, s.user_id
  )
  SELECT COALESCE(SUM(secs) FILTER (WHERE gender = 'female'), 0)::BIGINT,
         COALESCE(SUM(secs) FILTER (WHERE gender = 'male'), 0)::BIGINT,
         COUNT(*) FILTER (WHERE gender = 'female'),
         COUNT(*) FILTER (WHERE gender = 'male')
  FROM per;
$$;
REVOKE EXECUTE ON FUNCTION public.get_gender_battle(INTEGER) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.get_gender_battle(INTEGER) TO authenticated;

-- ── 11. Ranks now return each student's character ─────────────
DROP FUNCTION IF EXISTS public.get_ranked_students(INTEGER, TEXT, TEXT, TEXT, TEXT);
CREATE FUNCTION public.get_ranked_students(
  p_days INTEGER DEFAULT 7, p_level TEXT DEFAULT NULL, p_track TEXT DEFAULT NULL,
  p_university TEXT DEFAULT NULL, p_faculty TEXT DEFAULT NULL
)
RETURNS TABLE (
  user_id UUID, display_name TEXT, education_level TEXT, hs_track TEXT, university TEXT,
  faculty TEXT, character_id TEXT, total_seconds BIGINT, rank BIGINT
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
    GROUP BY p.id
  ),
  ranked AS (SELECT t.*, RANK() OVER (ORDER BY t.total_seconds DESC) AS rank FROM totals t)
  SELECT r.id, r.display_name, r.education_level, r.hs_track, r.university, r.faculty, r.character_id, r.total_seconds, r.rank
  FROM ranked r
  WHERE r.rank <= 100 OR r.id = auth.uid()
  ORDER BY r.rank, r.display_name;
$$ LANGUAGE sql SECURITY DEFINER SET search_path = public;

DROP FUNCTION IF EXISTS public.get_group_leaderboard(UUID, INTEGER);
CREATE FUNCTION public.get_group_leaderboard(p_group_id UUID, days_back INTEGER DEFAULT 7)
RETURNS TABLE (
  user_id UUID, display_name TEXT, education_level TEXT, hs_track TEXT, university TEXT,
  faculty TEXT, character_id TEXT, total_seconds BIGINT, rank BIGINT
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
    GROUP BY p.id
  )
  SELECT t.id, t.display_name, t.education_level, t.hs_track, t.university, t.faculty, t.character_id,
         t.total_seconds, RANK() OVER (ORDER BY t.total_seconds DESC) AS rank
  FROM totals t
  ORDER BY rank, t.display_name;
$$ LANGUAGE sql SECURITY DEFINER SET search_path = public;

-- Visitors (not signed in) get nothing from the new tables.
REVOKE ALL ON public.zaker_settings, public.notifications, public.push_subscriptions, public.awards,
  public.group_prizes, public.prize_participants, public.prize_payments, public.streak_restores FROM anon;
REVOKE ALL ON public.zaker_settings FROM authenticated;

-- ── 12. Hourly job (needs pg_cron; without it, badges are still decided when someone opens Rank) ──
CREATE OR REPLACE FUNCTION public.run_hourly_jobs()
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM finalize_awards();
  IF EXTRACT(HOUR FROM now() AT TIME ZONE 'Africa/Cairo') = 20 THEN
    PERFORM send_streak_reminders();
  END IF;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.run_hourly_jobs() FROM PUBLIC, anon, authenticated;

DO $$ BEGIN
  CREATE EXTENSION IF NOT EXISTS pg_cron;
  PERFORM cron.schedule('zaker-hourly', '2 * * * *', 'SELECT public.run_hourly_jobs()');
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'pg_cron is not available (%): enable it in Database > Extensions, then run this file again.', SQLERRM;
END $$;
