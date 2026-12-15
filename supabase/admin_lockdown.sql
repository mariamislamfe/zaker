-- ═══════════════════════════════════════════════════════════
-- Lock admin features to the admin account, checked by the database.
-- Run once in the Supabase SQL Editor (safe to re-run).
--
-- Before this file:
--   * admin_get_user_study_stats / admin_get_total_study_seconds could be
--     called by anyone, even logged out (every student's full name + hours).
--   * any signed-in student could create, edit or delete admin messages
--     (e.g. send a broadcast to everyone) and read messages meant for others.
-- ═══════════════════════════════════════════════════════════

-- The admin is identified by the email in the signed-in user's token.
-- Keep in step with ADMIN_EMAIL in src/pages/AdminPage.tsx and Sidebar.tsx.
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql STABLE AS $$
  SELECT COALESCE(LOWER(auth.jwt() ->> 'email') = 'mariamislam.stem26@gmail.com', FALSE);
$$;

-- ── Admin stats: refuse everyone but the admin ───────────────
CREATE OR REPLACE FUNCTION public.admin_get_total_study_seconds()
RETURNS BIGINT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  RETURN (SELECT COALESCE(SUM(duration_seconds), 0)::BIGINT FROM sessions WHERE status = 'completed');
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_get_user_study_stats()
RETURNS TABLE(
  user_id       UUID,
  username      TEXT,
  full_name     TEXT,
  total_seconds BIGINT,
  session_count BIGINT
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT
      p.id,
      p.username,
      p.full_name,
      COALESCE(SUM(s.duration_seconds), 0)::BIGINT,
      COUNT(s.id)::BIGINT
    FROM profiles p
    LEFT JOIN sessions s ON s.user_id = p.id AND s.status = 'completed'
    GROUP BY p.id, p.username, p.full_name
    ORDER BY 4 DESC;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.admin_get_total_study_seconds() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_get_user_study_stats()    FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.admin_get_total_study_seconds() TO authenticated;
GRANT  EXECUTE ON FUNCTION public.admin_get_user_study_stats()    TO authenticated;

-- ── Admin messages: students read theirs, only the admin writes ──
DROP POLICY IF EXISTS "admin full access" ON public.admin_messages;
CREATE POLICY "admin full access"
  ON public.admin_messages FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());
