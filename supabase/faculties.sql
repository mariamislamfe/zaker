-- ═══════════════════════════════════════════════════════════
-- All university faculties (not only medicine / engineering).
-- Run once in the Supabase SQL Editor (safe to re-run).
-- Keep the list in sync with FACULTIES in src/lib/education.ts.
-- ═══════════════════════════════════════════════════════════

-- One place that knows the allowed faculties: used by the column check and the signup trigger.
CREATE OR REPLACE FUNCTION public.is_valid_faculty(p TEXT)
RETURNS BOOLEAN
LANGUAGE sql IMMUTABLE AS $$
  SELECT p IN (
    'medicine', 'dentistry', 'pharmacy', 'physical_therapy',
    'nursing', 'veterinary', 'applied_health_sciences', 'engineering',
    'computer_science', 'artificial_intelligence', 'science', 'agriculture',
    'technology', 'commerce', 'business_administration', 'economics_political_science',
    'law', 'mass_communication', 'tourism_hotels', 'social_work',
    'arts', 'languages', 'archaeology', 'dar_al_uloom',
    'education', 'specific_education', 'early_childhood', 'physical_education',
    'home_economics', 'fine_arts', 'applied_arts', 'music_education',
    'islamic_studies', 'sharia_law', 'usul_al_din', 'arabic_language',
    'other'
  );
$$;

ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_faculty_check;
ALTER TABLE public.profiles ADD  CONSTRAINT profiles_faculty_check
  CHECK (faculty IS NULL OR public.is_valid_faculty(faculty));

-- Signup trigger: same as before, but accepts every faculty above.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
DECLARE
  v_level   TEXT := NULLIF(NEW.raw_user_meta_data->>'education_level', '');
  v_track   TEXT := NULLIF(NEW.raw_user_meta_data->>'hs_track', '');
  v_faculty TEXT := NULLIF(NEW.raw_user_meta_data->>'faculty', '');
BEGIN
  IF v_level NOT IN ('high_school', 'university')    THEN v_level := NULL; END IF;
  IF v_track NOT IN ('national', 'stem', 'american') THEN v_track := NULL; END IF;
  IF NOT public.is_valid_faculty(v_faculty)          THEN v_faculty := NULL; END IF;

  INSERT INTO public.profiles
    (id, username, full_name, nickname, education_level, hs_track, university, faculty)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'username', split_part(NEW.email, '@', 1)),
    NEW.raw_user_meta_data->>'full_name',
    LEFT(NULLIF(BTRIM(NEW.raw_user_meta_data->>'nickname'), ''), 24),
    v_level,
    CASE WHEN v_level = 'high_school' THEN v_track ELSE NULL END,
    CASE WHEN v_level = 'university'  THEN NULLIF(BTRIM(NEW.raw_user_meta_data->>'university'), '') ELSE NULL END,
    CASE WHEN v_level = 'university'  THEN v_faculty ELSE NULL END
  );
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;
