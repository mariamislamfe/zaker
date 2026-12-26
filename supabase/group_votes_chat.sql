-- Groups: prize suggestions + voting, sitting out a week, and group chat.
-- Run once in Supabase > SQL Editor, after the earlier files. Safe to run again.
--
-- The week (Cairo time):
--   Sat, Sun, Mon  any member suggests prizes and votes; the most votes wins
--   Tue 12:00 AM   voting closes and the prize is fixed
--   Wed 12:00 AM   last moment to sit out or come back in
--   Fri midnight   the week ends and the winner is decided (as before)
-- From Tuesday, suggestions and votes are for next week.

-- ── 1. Who may add themselves to a group ──────────────────────
-- Before: anyone who knew a group's id could insert themselves, even as its admin.
-- Now only the creator adds themselves directly; everyone else joins with the invite code.
CREATE OR REPLACE FUNCTION public.is_group_creator(p_group UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM groups WHERE id = p_group AND created_by = auth.uid());
$$;
DROP POLICY IF EXISTS "gm_insert"                ON public.group_members;
DROP POLICY IF EXISTS "group_members_own_insert" ON public.group_members;
CREATE POLICY "gm_insert" ON public.group_members FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id AND public.is_group_creator(group_id));

-- ── 2. Suggestions, votes, sitting out ────────────────────────
CREATE TABLE IF NOT EXISTS public.prize_options (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id   UUID NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  week_start DATE NOT NULL,
  title      TEXT NOT NULL CHECK (char_length(BTRIM(title)) BETWEEN 1 AND 80),
  amount_egp INTEGER NOT NULL CHECK (amount_egp BETWEEN 0 AND 100000),
  image_path TEXT CHECK (image_path IS NULL OR image_path ~ '^[0-9a-f-]{36}/[A-Za-z0-9._-]{1,100}$'),
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_prize_options_title ON public.prize_options (group_id, week_start, LOWER(title));
CREATE INDEX IF NOT EXISTS idx_prize_options_week ON public.prize_options (week_start);

-- one vote per member per week
CREATE TABLE IF NOT EXISTS public.prize_votes (
  group_id   UUID NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  week_start DATE NOT NULL,
  user_id    UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  option_id  UUID NOT NULL REFERENCES public.prize_options(id) ON DELETE CASCADE,
  PRIMARY KEY (group_id, week_start, user_id)
);
CREATE INDEX IF NOT EXISTS idx_prize_votes_option ON public.prize_votes (option_id);

CREATE TABLE IF NOT EXISTS public.prize_sitouts (
  group_id   UUID NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  week_start DATE NOT NULL,
  user_id    UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  PRIMARY KEY (group_id, week_start, user_id)
);

-- Read and written only through the functions below.
ALTER TABLE public.prize_options ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.prize_votes   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.prize_sitouts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.prize_options, public.prize_votes, public.prize_sitouts FROM anon, authenticated;

-- The week people are voting for now / the week they can still enter or sit out.
CREATE OR REPLACE FUNCTION public.prize_vote_week()
RETURNS DATE LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT CASE WHEN cairo_today() < week_start(cairo_today()) + 3 THEN week_start(cairo_today()) ELSE week_start(cairo_today()) + 7 END;
$$;
CREATE OR REPLACE FUNCTION public.prize_join_week()
RETURNS DATE LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT CASE WHEN cairo_today() < week_start(cairo_today()) + 4 THEN week_start(cairo_today()) ELSE week_start(cairo_today()) + 7 END;
$$;

-- When voting closes: the most voted suggestion becomes the week's prize. Ties go to the
-- one suggested first. Only votes of members who are playing count.
CREATE OR REPLACE FUNCTION public.lock_group_prizes()
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r RECORD; o RECORD; v_id UUID; v_group TEXT;
BEGIN
  FOR r IN
    SELECT DISTINCT po.group_id, po.week_start FROM prize_options po
    WHERE po.week_start + 3 <= cairo_today() AND po.week_start >= week_start(cairo_today()) - 7
      AND NOT EXISTS (SELECT 1 FROM group_prizes g WHERE g.group_id = po.group_id AND g.week_start = po.week_start)
  LOOP
    -- nobody is playing: no prize
    CONTINUE WHEN NOT EXISTS (
      SELECT 1 FROM group_members gm
      WHERE gm.group_id = r.group_id AND gm.joined_at < cairo_start(r.week_start + 3)
        AND NOT EXISTS (SELECT 1 FROM prize_sitouts s WHERE s.group_id = r.group_id AND s.week_start = r.week_start AND s.user_id = gm.user_id));

    SELECT po.* INTO o
    FROM prize_options po
    LEFT JOIN prize_votes v ON v.option_id = po.id
      AND is_group_member(po.group_id, v.user_id)
      AND NOT EXISTS (SELECT 1 FROM prize_sitouts s WHERE s.group_id = po.group_id AND s.week_start = po.week_start AND s.user_id = v.user_id)
    WHERE po.group_id = r.group_id AND po.week_start = r.week_start
    GROUP BY po.id
    ORDER BY COUNT(v.user_id) DESC, po.created_at, po.id
    LIMIT 1;

    v_id := NULL;
    INSERT INTO group_prizes (group_id, week_start, title, amount_egp, image_path, created_by)
    VALUES (o.group_id, o.week_start, o.title, o.amount_egp, o.image_path, o.created_by)
    ON CONFLICT (group_id, week_start) DO NOTHING
    RETURNING id INTO v_id;
    CONTINUE WHEN v_id IS NULL;

    INSERT INTO prize_participants (prize_id, user_id)
    SELECT v_id, gm.user_id FROM group_members gm
    WHERE gm.group_id = r.group_id AND gm.joined_at < cairo_start(r.week_start + 3)
      AND NOT EXISTS (SELECT 1 FROM prize_sitouts s WHERE s.group_id = r.group_id AND s.week_start = r.week_start AND s.user_id = gm.user_id)
    ON CONFLICT DO NOTHING;

    SELECT name INTO v_group FROM groups WHERE id = r.group_id;
    PERFORM notify(pp.user_id, 'prize', 'This week in ' || v_group || ': ' || o.title,
      'The vote is over. ' || o.amount_egp || ' EGP for the winner, split between the others. Want to skip this week? Sit out before Tuesday ends.',
      '/groups', NULL, 'prize-new:' || v_id || ':' || pp.user_id)
    FROM prize_participants pp WHERE pp.prize_id = v_id AND r.week_start + 4 > cairo_today();
  END LOOP;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.lock_group_prizes() FROM PUBLIC, anon, authenticated;

-- Any member suggests a prize; it also takes their vote if they have not voted yet.
CREATE OR REPLACE FUNCTION public.suggest_prize(p_group UUID, p_title TEXT, p_amount INTEGER, p_image_path TEXT DEFAULT NULL)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_me UUID := auth.uid();
  v_week DATE := prize_vote_week();
  v_title TEXT := BTRIM(regexp_replace(COALESCE(p_title, ''), '[[:cntrl:]]', ' ', 'g'));
  v_id UUID; v_group TEXT;
BEGIN
  IF v_me IS NULL OR NOT is_group_member(p_group, v_me) THEN RAISE EXCEPTION 'Only group members can suggest a prize'; END IF;
  IF char_length(v_title) NOT BETWEEN 1 AND 80 THEN RAISE EXCEPTION 'Prize name must be 1 to 80 characters'; END IF;
  IF p_amount IS NULL OR p_amount NOT BETWEEN 0 AND 100000 THEN RAISE EXCEPTION 'Amount must be between 0 and 100,000 EGP'; END IF;
  IF p_image_path IS NOT NULL AND split_part(p_image_path, '/', 1) <> p_group::text THEN RAISE EXCEPTION 'Invalid image'; END IF;
  IF EXISTS (SELECT 1 FROM prize_sitouts WHERE group_id = p_group AND week_start = v_week AND user_id = v_me) THEN
    RAISE EXCEPTION 'You are sitting this week out. Join it to suggest a prize';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('prize_options:' || p_group::text));
  IF (SELECT COUNT(*) FROM prize_options WHERE group_id = p_group AND week_start = v_week AND created_by = v_me) >= 3 THEN
    RAISE EXCEPTION 'You can suggest up to 3 prizes a week';
  END IF;
  IF (SELECT COUNT(*) FROM prize_options WHERE group_id = p_group AND week_start = v_week) >= 12 THEN
    RAISE EXCEPTION 'This week already has 12 suggestions. Vote for one of them';
  END IF;
  IF EXISTS (SELECT 1 FROM prize_options WHERE group_id = p_group AND week_start = v_week AND LOWER(title) = LOWER(v_title)) THEN
    RAISE EXCEPTION 'Someone already suggested that. Vote for it instead';
  END IF;

  INSERT INTO prize_options (group_id, week_start, title, amount_egp, image_path, created_by)
  VALUES (p_group, v_week, v_title, p_amount, p_image_path, v_me) RETURNING id INTO v_id;
  INSERT INTO prize_votes (group_id, week_start, user_id, option_id) VALUES (p_group, v_week, v_me, v_id)
  ON CONFLICT DO NOTHING;

  -- one notification per member per week, for the first suggestion only
  SELECT name INTO v_group FROM groups WHERE id = p_group;
  PERFORM notify(gm.user_id, 'prize', 'Vote for the prize in ' || v_group,
    display_name_of(v_me) || ' suggested "' || v_title || '" (' || p_amount || ' EGP). Vote or suggest your own before Monday ends.',
    '/groups', v_me, 'prize-vote:' || p_group || ':' || v_week || ':' || gm.user_id)
  FROM group_members gm WHERE gm.group_id = p_group AND gm.user_id <> v_me;
  RETURN v_id;
END;
$$;

-- Vote, or move your vote. Voting for the same one again takes the vote back.
CREATE OR REPLACE FUNCTION public.vote_prize(p_option UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_me UUID := auth.uid(); o RECORD;
BEGIN
  SELECT * INTO o FROM prize_options WHERE id = p_option;
  IF v_me IS NULL OR o.id IS NULL OR NOT is_group_member(o.group_id, v_me) THEN RAISE EXCEPTION 'Suggestion not found'; END IF;
  IF o.week_start <> prize_vote_week() THEN RAISE EXCEPTION 'Voting for that week is closed'; END IF;
  IF EXISTS (SELECT 1 FROM prize_sitouts WHERE group_id = o.group_id AND week_start = o.week_start AND user_id = v_me) THEN
    RAISE EXCEPTION 'You are sitting this week out. Join it to vote';
  END IF;
  DELETE FROM prize_votes WHERE group_id = o.group_id AND week_start = o.week_start AND user_id = v_me AND option_id = p_option;
  IF NOT FOUND THEN
    INSERT INTO prize_votes (group_id, week_start, user_id, option_id) VALUES (o.group_id, o.week_start, v_me, p_option)
    ON CONFLICT (group_id, week_start, user_id) DO UPDATE SET option_id = EXCLUDED.option_id;
  END IF;
END;
$$;

-- Take a suggestion away while voting is open: whoever suggested it, or the group owner.
CREATE OR REPLACE FUNCTION public.remove_prize_option(p_option UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_me UUID := auth.uid(); o RECORD;
BEGIN
  SELECT * INTO o FROM prize_options WHERE id = p_option;
  IF v_me IS NULL OR o.id IS NULL OR NOT is_group_member(o.group_id, v_me) THEN RAISE EXCEPTION 'Suggestion not found'; END IF;
  IF o.created_by IS DISTINCT FROM v_me AND NOT is_group_owner(o.group_id, v_me) THEN
    RAISE EXCEPTION 'Only the member who suggested it or the group owner can remove it';
  END IF;
  IF o.week_start <> prize_vote_week() THEN RAISE EXCEPTION 'Voting for that week is closed'; END IF;
  DELETE FROM prize_options WHERE id = p_option;
END;
$$;

-- Enter (TRUE) or sit out (FALSE) the week that is still open. Sitting out also drops your vote.
CREATE OR REPLACE FUNCTION public.set_prize_in(p_group UUID, p_in BOOLEAN)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_me UUID := auth.uid(); v_week DATE := prize_join_week(); v_prize UUID;
BEGIN
  IF v_me IS NULL OR NOT is_group_member(p_group, v_me) THEN RAISE EXCEPTION 'Only group members can do that'; END IF;
  IF p_in IS NULL THEN RAISE EXCEPTION 'Choose in or out'; END IF;
  SELECT id INTO v_prize FROM group_prizes
  WHERE group_id = p_group AND week_start = v_week AND finalized_at IS NULL FOR UPDATE;
  IF p_in THEN
    DELETE FROM prize_sitouts WHERE group_id = p_group AND week_start = v_week AND user_id = v_me;
    IF v_prize IS NOT NULL THEN
      INSERT INTO prize_participants (prize_id, user_id) VALUES (v_prize, v_me) ON CONFLICT DO NOTHING;
    END IF;
  ELSE
    INSERT INTO prize_sitouts (group_id, week_start, user_id) VALUES (p_group, v_week, v_me) ON CONFLICT DO NOTHING;
    IF v_week = prize_vote_week() THEN
      DELETE FROM prize_votes WHERE group_id = p_group AND week_start = v_week AND user_id = v_me;
    END IF;
    IF v_prize IS NOT NULL THEN
      DELETE FROM prize_participants WHERE prize_id = v_prize AND user_id = v_me;
    END IF;
  END IF;
END;
$$;

-- Everything the prize tab shows, for members only.
CREATE OR REPLACE FUNCTION public.get_prize_round(p_group UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_me UUID := auth.uid();
  v_vote DATE := prize_vote_week();
  v_join DATE := prize_join_week();
  v_prize UUID;
BEGIN
  IF v_me IS NULL OR NOT is_group_member(p_group, v_me) THEN RAISE EXCEPTION 'Only group members can see this'; END IF;
  PERFORM lock_group_prizes();   -- in case the hourly job has not run yet
  SELECT id INTO v_prize FROM group_prizes WHERE group_id = p_group AND week_start = v_join;
  RETURN jsonb_build_object(
    'this_week', week_start(cairo_today()),
    'vote_week', v_vote, 'vote_closes_at', cairo_start(v_vote + 3),
    'join_week', v_join, 'join_closes_at', cairo_start(v_join + 4),
    'can_vote', NOT EXISTS (SELECT 1 FROM prize_sitouts WHERE group_id = p_group AND week_start = v_vote AND user_id = v_me),
    'members', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', m.user_id, 'name', m.name, 'in', m.playing) ORDER BY m.playing DESC, m.name)
      FROM (
        SELECT gm.user_id, display_name_of(gm.user_id) AS name,
          CASE WHEN v_prize IS NOT NULL
            THEN EXISTS (SELECT 1 FROM prize_participants pp WHERE pp.prize_id = v_prize AND pp.user_id = gm.user_id)
            ELSE NOT EXISTS (SELECT 1 FROM prize_sitouts s WHERE s.group_id = p_group AND s.week_start = v_join AND s.user_id = gm.user_id)
          END AS playing
        FROM group_members gm WHERE gm.group_id = p_group
      ) m), '[]'::jsonb),
    'options', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', x.id, 'title', x.title, 'amount_egp', x.amount_egp, 'image_path', x.image_path,
          'by_id', x.created_by, 'by_name', x.by_name, 'votes', x.votes, 'my_vote', x.my_vote)
        ORDER BY x.votes DESC, x.created_at, x.id)
      FROM (
        SELECT po.*, display_name_of(po.created_by) AS by_name,
          (SELECT COUNT(*) FROM prize_votes v WHERE v.option_id = po.id AND is_group_member(p_group, v.user_id)) AS votes,
          EXISTS (SELECT 1 FROM prize_votes v WHERE v.option_id = po.id AND v.user_id = v_me) AS my_vote
        FROM prize_options po WHERE po.group_id = p_group AND po.week_start = v_vote
      ) x), '[]'::jsonb));
END;
$$;

REVOKE EXECUTE ON FUNCTION public.suggest_prize(UUID, TEXT, INTEGER, TEXT), public.vote_prize(UUID), public.remove_prize_option(UUID),
  public.set_prize_in(UUID, BOOLEAN), public.get_prize_round(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.suggest_prize(UUID, TEXT, INTEGER, TEXT), public.vote_prize(UUID), public.remove_prize_option(UUID),
  public.set_prize_in(UUID, BOOLEAN), public.get_prize_round(UUID) TO authenticated;

-- The old "owner sets the prize" functions would skip the vote.
REVOKE EXECUTE ON FUNCTION public.set_group_prize(UUID, TEXT, INTEGER, TEXT), public.join_group_prize(UUID), public.remove_group_prize(UUID)
  FROM PUBLIC, anon, authenticated;

-- A prize an owner already set for a week that is still being voted on becomes the first suggestion.
INSERT INTO public.prize_options (group_id, week_start, title, amount_egp, image_path, created_by, created_at)
SELECT p.group_id, p.week_start, p.title, p.amount_egp, p.image_path, p.created_by, p.created_at
FROM public.group_prizes p
WHERE p.finalized_at IS NULL AND p.week_start = public.prize_vote_week()
ON CONFLICT DO NOTHING;
INSERT INTO public.prize_votes (group_id, week_start, user_id, option_id)
SELECT o.group_id, o.week_start, o.created_by, o.id
FROM public.prize_options o JOIN public.group_prizes p ON p.group_id = o.group_id AND p.week_start = o.week_start AND LOWER(p.title) = LOWER(o.title)
WHERE p.finalized_at IS NULL AND o.week_start = public.prize_vote_week() AND o.created_by IS NOT NULL
ON CONFLICT DO NOTHING;
DELETE FROM public.group_prizes WHERE finalized_at IS NULL AND week_start = public.prize_vote_week();

-- Deciding awards also fixes the voted prizes first.
DO $$ BEGIN
  IF to_regprocedure('public.finalize_group_prizes_core()') IS NULL THEN
    ALTER FUNCTION public.finalize_group_prizes() RENAME TO finalize_group_prizes_core;
  END IF;
END $$;
CREATE OR REPLACE FUNCTION public.finalize_group_prizes()
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM lock_group_prizes();
  PERFORM finalize_group_prizes_core();
END;
$$;
REVOKE EXECUTE ON FUNCTION public.finalize_group_prizes(), public.finalize_group_prizes_core() FROM PUBLIC, anon, authenticated;

-- Any member can add a picture to their suggestion (still 2 MB, images only).
DO $$ BEGIN
  DROP POLICY IF EXISTS "prize_images_owner_insert"  ON storage.objects;
  DROP POLICY IF EXISTS "prize_images_member_insert" ON storage.objects;
  CREATE POLICY "prize_images_member_insert" ON storage.objects FOR INSERT TO authenticated
    WITH CHECK (bucket_id = 'prize-images'
      AND (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      AND public.is_group_member(((storage.foldername(name))[1])::uuid));
EXCEPTION WHEN undefined_table OR invalid_schema_name OR undefined_function THEN
  RAISE NOTICE 'Storage is not available here: prize pictures stay off.';
END $$;

-- ── 3. Group chat ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.group_messages (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id   UUID NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  user_id    UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  body       TEXT NOT NULL CHECK (char_length(body) <= 1000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ            -- the text is wiped when a message is deleted
);
CREATE INDEX IF NOT EXISTS idx_group_messages_group ON public.group_messages (group_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_group_messages_user  ON public.group_messages (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.group_chat_reads (
  group_id     UUID NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  user_id      UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  last_read_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (group_id, user_id)
);

ALTER TABLE public.group_messages   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.group_chat_reads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.group_messages, public.group_chat_reads FROM anon, authenticated;
GRANT SELECT ON public.group_messages TO authenticated;
DROP POLICY IF EXISTS "messages_member_read" ON public.group_messages;
CREATE POLICY "messages_member_read" ON public.group_messages FOR SELECT TO authenticated
  USING (public.is_group_member(group_id));

CREATE OR REPLACE FUNCTION public.send_group_message(p_group UUID, p_body TEXT)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_me UUID := auth.uid(); v_body TEXT := BTRIM(COALESCE(p_body, ''), E' \t\r\n'); v_id UUID;
BEGIN
  IF v_me IS NULL OR NOT is_group_member(p_group, v_me) THEN RAISE EXCEPTION 'Only group members can write here'; END IF;
  IF v_body = '' THEN RAISE EXCEPTION 'Write a message first'; END IF;
  IF char_length(v_body) > 1000 THEN RAISE EXCEPTION 'That message is too long (1,000 characters max)'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('chat:' || v_me::text));
  IF (SELECT COUNT(*) FROM group_messages WHERE user_id = v_me AND created_at > now() - INTERVAL '1 minute') >= 20 THEN
    RAISE EXCEPTION 'You are sending too fast. Wait a minute';
  END IF;
  INSERT INTO group_messages (group_id, user_id, body) VALUES (p_group, v_me, v_body) RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

-- Delete your own message; the group owner can delete anyone's.
CREATE OR REPLACE FUNCTION public.delete_group_message(p_message UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_me UUID := auth.uid(); m RECORD;
BEGIN
  SELECT * INTO m FROM group_messages WHERE id = p_message;
  IF v_me IS NULL OR m.id IS NULL OR NOT is_group_member(m.group_id, v_me) THEN RAISE EXCEPTION 'Message not found'; END IF;
  IF m.user_id <> v_me AND NOT is_group_owner(m.group_id, v_me) THEN RAISE EXCEPTION 'You can only delete your own messages'; END IF;
  UPDATE group_messages SET body = '', deleted_at = COALESCE(deleted_at, now()) WHERE id = p_message;
END;
$$;

CREATE OR REPLACE FUNCTION public.mark_group_read(p_group UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT is_group_member(p_group, auth.uid()) THEN RETURN; END IF;
  INSERT INTO group_chat_reads (group_id, user_id) VALUES (p_group, auth.uid())
  ON CONFLICT (group_id, user_id) DO UPDATE SET last_read_at = now();
END;
$$;

CREATE OR REPLACE FUNCTION public.get_group_unread()
RETURNS TABLE (group_id UUID, unread INT) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT gm.group_id, COUNT(*)::INT
  FROM group_members gm
  JOIN group_messages m ON m.group_id = gm.group_id AND m.user_id <> gm.user_id AND m.deleted_at IS NULL
  LEFT JOIN group_chat_reads r ON r.group_id = gm.group_id AND r.user_id = gm.user_id
  WHERE gm.user_id = auth.uid() AND m.created_at > COALESCE(r.last_read_at, gm.joined_at)
  GROUP BY gm.group_id;
$$;

REVOKE EXECUTE ON FUNCTION public.send_group_message(UUID, TEXT), public.delete_group_message(UUID), public.mark_group_read(UUID),
  public.get_group_unread() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.send_group_message(UUID, TEXT), public.delete_group_message(UUID), public.mark_group_read(UUID),
  public.get_group_unread() TO authenticated;

DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.group_messages;
EXCEPTION WHEN OTHERS THEN NULL;   -- already added, or no realtime here
END $$;
