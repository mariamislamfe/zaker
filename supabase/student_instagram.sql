-- Safe to run more than once. Needs admin_lockdown.sql (is_admin).
-- Students' Instagram usernames. Kept out of "profiles", which anyone can read:
-- only the student and the admin can read a row here.

CREATE TABLE IF NOT EXISTS public.student_instagram (
  user_id    UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  username   TEXT CHECK (username ~ '^[a-z0-9._]{1,30}$'),   -- NULL = "I don't have Instagram"
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.student_instagram ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.student_instagram FROM anon, authenticated;
GRANT SELECT ON public.student_instagram TO authenticated;
GRANT INSERT (user_id, username), UPDATE (user_id, username) ON public.student_instagram TO authenticated;

DROP POLICY IF EXISTS "student_instagram_read"   ON public.student_instagram;
DROP POLICY IF EXISTS "student_instagram_insert" ON public.student_instagram;
DROP POLICY IF EXISTS "student_instagram_update" ON public.student_instagram;
CREATE POLICY "student_instagram_read"   ON public.student_instagram FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_admin());
CREATE POLICY "student_instagram_insert" ON public.student_instagram FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());
CREATE POLICY "student_instagram_update" ON public.student_instagram FOR UPDATE TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

-- Signup: copy the answer from the sign-up form. Anything wrong here must never stop a signup:
-- the student is simply asked again inside the app.
CREATE OR REPLACE FUNCTION public.save_signup_instagram()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_name TEXT := NULLIF(LOWER(BTRIM(NEW.raw_user_meta_data->>'instagram')), '');
BEGIN
  IF v_name IS NOT NULL OR NEW.raw_user_meta_data->>'instagram_none' = 'true' THEN
    INSERT INTO student_instagram (user_id, username) VALUES (NEW.id, v_name)
    ON CONFLICT (user_id) DO NOTHING;
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.save_signup_instagram() FROM PUBLIC, anon, authenticated;

-- Triggers fire in name order, so this one runs after on_auth_user_created has made the profile.
DROP TRIGGER IF EXISTS on_auth_user_created_instagram ON auth.users;
CREATE TRIGGER on_auth_user_created_instagram AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.save_signup_instagram();

-- Anyone who signed up with the new form before this file was run.
INSERT INTO public.student_instagram (user_id, username)
SELECT p.id, NULLIF(LOWER(BTRIM(u.raw_user_meta_data->>'instagram')), '')
FROM auth.users u JOIN public.profiles p ON p.id = u.id
WHERE LOWER(BTRIM(u.raw_user_meta_data->>'instagram')) ~ '^[a-z0-9._]{1,30}$'
   OR u.raw_user_meta_data->>'instagram_none' = 'true'
ON CONFLICT (user_id) DO NOTHING;
