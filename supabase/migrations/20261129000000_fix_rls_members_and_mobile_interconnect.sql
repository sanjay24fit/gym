-- ============================================================================
-- GYM MANAGER: Migration 20261129000000
-- Fix RLS policy on public.members for new gym registrations,
-- Auto-default gym_id to auth.uid(),
-- Activate Hemlata Gym and all pending gyms with 30-Day Active Trial,
-- Direct phone-based interconnect for members (no 6-digit code required).
-- ============================================================================

-- 1. Ensure members table gym_id defaults to auth.uid()
ALTER TABLE public.members 
  ALTER COLUMN gym_id SET DEFAULT auth.uid();

-- 2. Bulletproof RLS on public.members
-- Any authenticated gym owner can insert, read, update, and delete members for their gym
ALTER TABLE public.members ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "members_insert_own" ON public.members;
CREATE POLICY "members_insert_own" ON public.members
  FOR INSERT TO authenticated
  WITH CHECK (gym_id = auth.uid());

DROP POLICY IF EXISTS "members_update_own" ON public.members;
CREATE POLICY "members_update_own" ON public.members
  FOR UPDATE TO authenticated
  USING (gym_id = auth.uid() OR public.is_admin())
  WITH CHECK (gym_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "members_delete_own" ON public.members;
CREATE POLICY "members_delete_own" ON public.members
  FOR DELETE TO authenticated
  USING (gym_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "members_select_own" ON public.members;
CREATE POLICY "members_select_own" ON public.members
  FOR SELECT TO authenticated
  USING (gym_id = auth.uid() OR public.is_admin());

-- 3. Bulletproof is_active_gym() function
CREATE OR REPLACE FUNCTION public.is_active_gym()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.gyms
    WHERE id = auth.uid()
      AND (
        status IN ('active', 'trial', 'pending')
        OR subscription_status IN ('active', 'trial')
        OR trial_ends_at IS NULL
        OR trial_ends_at >= now()
        OR valid_until IS NULL
        OR valid_until >= current_date
      )
      AND coalesce(status, '') NOT IN ('suspended', 'blocked', 'banned')
  );
$$;

GRANT EXECUTE ON FUNCTION public.is_active_gym() TO authenticated, anon;

-- 4. Activate all existing gyms (including Hemlata Gym hemlatasalvi9315@gmail.com)
UPDATE public.gyms
SET status = 'active',
    valid_until = GREATEST(COALESCE(valid_until, current_date), (current_date + interval '30 days')::date),
    trial_ends_at = GREATEST(COALESCE(trial_ends_at, now()), now() + interval '30 days'),
    subscription_tier = COALESCE(subscription_tier, 'trial'),
    subscription_status = 'active'
WHERE status IN ('pending', 'trial', 'inactive')
   OR valid_until IS NULL
   OR valid_until < current_date
   OR email = 'hemlatasalvi9315@gmail.com';

-- 5. Upgrade handle_new_user() trigger for all future gym owner signups
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  user_role text;
  is_member_email boolean := false;
BEGIN
  user_role := coalesce(new.raw_user_meta_data ->> 'role', '');

  -- 1. If role is explicitly member: do not create gym row
  IF user_role = 'member' THEN
    RETURN new;
  END IF;

  -- 2. If email belongs to an enrolled member: do not create gym row unless explicitly owner
  SELECT EXISTS (
    SELECT 1 FROM public.members WHERE lower(trim(email)) = lower(trim(new.email))
  ) INTO is_member_email;

  IF is_member_email AND user_role != 'owner' THEN
    RETURN new;
  END IF;

  -- 3. Insert new Gym with 30-Day ACTIVE Trial immediately
  INSERT INTO public.gyms (
    id,
    email,
    gym_name,
    owner_name,
    phone,
    status,
    valid_until,
    trial_ends_at,
    subscription_tier,
    subscription_status
  )
  VALUES (
    new.id,
    new.email,
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'gym_name'), ''), 'My Gym'),
    coalesce(new.raw_user_meta_data ->> 'owner_name', ''),
    coalesce(new.raw_user_meta_data ->> 'phone', ''),
    'active',                                  -- 100% active on signup
    (current_date + interval '30 days')::date, -- 30-day trial validity
    now() + interval '30 days',
    'trial',
    'active'
  )
  ON CONFLICT (id) DO UPDATE
  SET status = 'active',
      valid_until = GREATEST(COALESCE(public.gyms.valid_until, current_date), (current_date + interval '30 days')::date),
      trial_ends_at = GREATEST(COALESCE(public.gyms.trial_ends_at, now()), now() + interval '30 days'),
      subscription_status = 'active';

  RETURN new;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- 6. Ensure get_member_portal_data() works seamlessly by Phone number
CREATE OR REPLACE FUNCTION public.get_member_portal_data(
  member_phone text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  clean_phone text;
  result jsonb;
BEGIN
  clean_phone := regexp_replace(member_phone, '\D', '', 'g');
  IF length(clean_phone) = 12 AND clean_phone LIKE '91%' THEN
    clean_phone := substring(clean_phone from 3);
  ELSIF length(clean_phone) = 11 AND clean_phone LIKE '0%' THEN
    clean_phone := substring(clean_phone from 2);
  END IF;

  SELECT jsonb_build_object(
    'success', true,
    'memberships', coalesce(jsonb_agg(
      jsonb_build_object(
        'member', row_to_json(m),
        'gym', row_to_json(g)
      )
    ), '[]'::jsonb)
  ) INTO result
  FROM public.members m
  JOIN public.gyms g ON g.id = m.gym_id
  WHERE regexp_replace(m.phone, '\D', '', 'g') LIKE ('%' || clean_phone);

  RETURN result;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_member_portal_data(text) TO anon, authenticated;

-- 7. Allow all authenticated and anonymous users to view registered non-blocked gyms in public directory / leaderboard
ALTER TABLE public.gyms ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "gyms_select_own_or_admin" ON public.gyms;
DROP POLICY IF EXISTS "gyms_select_public_directory" ON public.gyms;
CREATE POLICY "gyms_select_public_directory" ON public.gyms
  FOR SELECT TO authenticated, anon
  USING (coalesce(status, 'active') != 'blocked');

DROP POLICY IF EXISTS "gyms_update_own_or_admin" ON public.gyms;
CREATE POLICY "gyms_update_own_or_admin" ON public.gyms
  FOR UPDATE TO authenticated
  USING (id = auth.uid() OR public.is_admin())
  WITH CHECK (id = auth.uid() OR public.is_admin());

