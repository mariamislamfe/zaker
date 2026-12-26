-- Removing members from groups: the group's creator in their own group, Zaker's admin in any.
-- Run once in Supabase > SQL Editor, after group_votes_chat.sql. Safe to run again.
--
-- A removed student cannot come back with the invite code until someone allows them again.

CREATE TABLE IF NOT EXISTS public.group_removed (
  group_id   UUID NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  user_id    UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  removed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (group_id, user_id)
);
ALTER TABLE public.group_removed ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.group_removed FROM anon, authenticated;   -- only through the functions below

CREATE OR REPLACE FUNCTION public.can_manage_group(p_group UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT auth.uid() IS NOT NULL AND (is_admin() OR is_group_creator(p_group));
$$;

-- Whoever leaves or is removed also leaves the undecided prize and loses their open vote.
CREATE OR REPLACE FUNCTION public.on_group_member_gone()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  DELETE FROM prize_votes WHERE group_id = OLD.group_id AND user_id = OLD.user_id AND week_start = prize_vote_week();
  DELETE FROM prize_participants pp USING group_prizes p
  WHERE pp.prize_id = p.id AND p.group_id = OLD.group_id AND p.finalized_at IS NULL AND pp.user_id = OLD.user_id;
  RETURN OLD;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.on_group_member_gone() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS group_member_gone ON public.group_members;
CREATE TRIGGER group_member_gone AFTER DELETE ON public.group_members
  FOR EACH ROW EXECUTE FUNCTION public.on_group_member_gone();

CREATE OR REPLACE FUNCTION public.get_group_members(p_group UUID)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_manage BOOLEAN := can_manage_group(p_group); v_creator UUID;
BEGIN
  IF auth.uid() IS NULL OR NOT (v_manage OR is_group_member(p_group, auth.uid())) THEN
    RAISE EXCEPTION 'Only group members can see this';
  END IF;
  SELECT created_by INTO v_creator FROM groups WHERE id = p_group;
  RETURN jsonb_build_object(
    'can_manage', v_manage,
    'members', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', gm.user_id, 'name', display_name_of(gm.user_id), 'character_id', p.character_id,
        'is_creator', gm.user_id IS NOT DISTINCT FROM v_creator, 'joined_at', gm.joined_at)
        ORDER BY (gm.user_id IS NOT DISTINCT FROM v_creator) DESC, gm.joined_at)
      FROM group_members gm JOIN profiles p ON p.id = gm.user_id WHERE gm.group_id = p_group), '[]'::jsonb),
    -- who was removed: only for those who can let them back
    'removed', CASE WHEN v_manage THEN COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', r.user_id, 'name', display_name_of(r.user_id)) ORDER BY r.removed_at DESC)
      FROM group_removed r WHERE r.group_id = p_group), '[]'::jsonb) ELSE '[]'::jsonb END);
END;
$$;

CREATE OR REPLACE FUNCTION public.remove_group_member(p_group UUID, p_user UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT can_manage_group(p_group) THEN RAISE EXCEPTION 'Only the group creator can remove members'; END IF;
  IF EXISTS (SELECT 1 FROM groups WHERE id = p_group AND created_by = p_user) THEN
    RAISE EXCEPTION 'The group creator cannot be removed';
  END IF;
  IF NOT is_group_member(p_group, p_user) THEN RAISE EXCEPTION 'They are not in this group'; END IF;
  INSERT INTO group_removed (group_id, user_id) VALUES (p_group, p_user) ON CONFLICT DO NOTHING;
  DELETE FROM group_members WHERE group_id = p_group AND user_id = p_user;
END;
$$;

-- They are not added back by this: it only makes the invite code work for them again.
CREATE OR REPLACE FUNCTION public.allow_group_member(p_group UUID, p_user UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT can_manage_group(p_group) THEN RAISE EXCEPTION 'Only the group creator can do that'; END IF;
  DELETE FROM group_removed WHERE group_id = p_group AND user_id = p_user;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_list_groups()
RETURNS TABLE (id UUID, name TEXT, creator TEXT, member_count INT)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT is_admin() THEN RAISE EXCEPTION 'Admins only'; END IF;
  RETURN QUERY
    SELECT g.id, g.name::text, display_name_of(g.created_by), (SELECT COUNT(*)::int FROM group_members gm WHERE gm.group_id = g.id)
    FROM groups g ORDER BY 4 DESC, 2;
END;
$$;

-- Same as before, plus: a removed student is refused.
CREATE OR REPLACE FUNCTION public.join_group_by_code(p_code TEXT)
RETURNS JSON LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_group public.groups%ROWTYPE; v_uid UUID := auth.uid();
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  SELECT * INTO v_group FROM groups WHERE invite_code = UPPER(TRIM(p_code)) LIMIT 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'invalid_code' USING HINT = 'No group with that invite code'; END IF;
  IF EXISTS (SELECT 1 FROM group_removed WHERE group_id = v_group.id AND user_id = v_uid) THEN
    RAISE EXCEPTION 'removed_from_group';
  END IF;
  INSERT INTO group_members (group_id, user_id, role) VALUES (v_group.id, v_uid, 'member')
  ON CONFLICT (group_id, user_id) DO NOTHING;
  RETURN row_to_json(v_group);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.can_manage_group(UUID), public.get_group_members(UUID), public.remove_group_member(UUID, UUID),
  public.allow_group_member(UUID, UUID), public.admin_list_groups(), public.join_group_by_code(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_group_members(UUID), public.remove_group_member(UUID, UUID),
  public.allow_group_member(UUID, UUID), public.admin_list_groups(), public.join_group_by_code(TEXT) TO authenticated;
