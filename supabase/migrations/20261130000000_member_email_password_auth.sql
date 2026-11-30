-- ============================================================================
-- MIGRATION: 20261130000000_member_email_password_auth.sql
-- DESCRIPTION: Member Email + Password Authentication & Dashboard Interconnect
-- 1. Enforces that only emails registered in public.members can authenticate/signup.
-- 2. Upgrades check_member_email_eligible() RPC for strict pre-flight checks.
-- 3. Upgrades link_member_auth_user() RPC to bind auth.users to members rows.
-- 4. Updates public.members SELECT policy to allow authenticated members to read their own rows.
-- ============================================================================

-- 1. Index on lower(trim(email)) for instant lookup
CREATE INDEX IF NOT EXISTS idx_members_lower_email ON public.members (lower(trim(email)));

-- 2. RPC: check_member_email_eligible(member_email text)
-- Returns eligible: true ONLY if the email exists in public.members for an active gym.
CREATE OR REPLACE FUNCTION public.check_member_email_eligible(member_email text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  clean_email text;
  matching_count int := 0;
BEGIN
  clean_email := lower(trim(coalesce(member_email, '')));

  IF clean_email = '' OR clean_email NOT LIKE '%@%.%' THEN
    RETURN jsonb_build_object(
      'eligible', false,
      'error', 'Please enter a valid email address.'
    );
  END IF;

  SELECT count(*)
  INTO matching_count
  FROM public.members m
  JOIN public.gyms g ON g.id = m.gym_id
  WHERE lower(trim(m.email)) = clean_email
    AND (g.status IS NULL OR g.status != 'blocked');

  IF matching_count = 0 THEN
    RETURN jsonb_build_object(
      'eligible', false,
      'error', 'This email address is not registered with any Gym. Please ask your gym owner to add your email in their gym dashboard.'
    );
  END IF;

  RETURN jsonb_build_object(
    'eligible', true,
    'count', matching_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.check_member_email_eligible(text) FROM public;
GRANT EXECUTE ON FUNCTION public.check_member_email_eligible(text) TO anon, authenticated, service_role;

-- 3. RPC: link_member_auth_user()
-- Automatically binds the current auth.uid() to all matching member rows.
CREATE OR REPLACE FUNCTION public.link_member_auth_user()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  uid uuid := auth.uid();
  uemail text;
  linked_count int := 0;
BEGIN
  IF uid IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Not authenticated');
  END IF;

  SELECT lower(trim(email)) FROM auth.users WHERE id = uid INTO uemail;
  IF uemail IS NULL OR uemail = '' THEN
    RETURN jsonb_build_object('success', false, 'error', 'No email found on auth user');
  END IF;

  UPDATE public.members
  SET user_id = uid
  WHERE lower(trim(email)) = uemail
    AND (user_id IS NULL OR user_id = uid);

  GET DIAGNOSTICS linked_count = ROW_COUNT;

  RETURN jsonb_build_object(
    'success', true,
    'linked_count', linked_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.link_member_auth_user() FROM public;
GRANT EXECUTE ON FUNCTION public.link_member_auth_user() TO authenticated, service_role;

-- 4. RPC: get_member_portal_data_by_email(member_email text)
CREATE OR REPLACE FUNCTION public.get_member_portal_data_by_email(member_email text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  clean_email text;
  memberships jsonb;
BEGIN
  clean_email := lower(trim(coalesce(member_email, '')));
  IF clean_email = '' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Email is required');
  END IF;

  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'member', jsonb_build_object(
          'id', m.id,
          'gym_id', m.gym_id,
          'name', m.name,
          'phone', m.phone,
          'email', m.email,
          'plan', m.plan,
          'facility', coalesce(m.facility, 'Gym & Fitness'),
          'personal_trainer', coalesce(m.personal_trainer, false),
          'trainer_name', coalesce(m.trainer_name, ''),
          'start_date', m.start_date,
          'end_date', m.end_date,
          'total_fee', m.total_fee,
          'paid_amount', m.paid_amount,
          'notes', m.notes,
          'created_at', m.created_at
        ),
        'gym', jsonb_build_object(
          'id', g.id,
          'gym_name', coalesce(nullif(g.gym_name, ''), 'Gym Fitness Center'),
          'owner_name', coalesce(nullif(g.owner_name, ''), 'Gym Owner'),
          'phone', coalesce(g.phone, ''),
          'email', coalesce(g.email, ''),
          'city', coalesce(g.city, ''),
          'area', coalesce(g.area, '')
        )
      )
      ORDER BY m.end_date DESC, m.created_at DESC
    ),
    '[]'::jsonb
  ) INTO memberships
  FROM public.members m
  JOIN public.gyms g ON g.id = m.gym_id
  WHERE lower(trim(m.email)) = clean_email
    AND (g.status IS NULL OR g.status != 'blocked');

  IF jsonb_array_length(memberships) = 0 THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'No active gym membership found for this email address.'
    );
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'memberships', memberships,
    'member', (memberships->0)->'member',
    'gym', (memberships->0)->'gym'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_member_portal_data_by_email(text) FROM public;
GRANT EXECUTE ON FUNCTION public.get_member_portal_data_by_email(text) TO anon, authenticated, service_role;

-- 5. Update RLS policy on public.members so authenticated members can SELECT their own records
ALTER TABLE public.members ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "members_select_own" ON public.members;
CREATE POLICY "members_select_own" ON public.members
  FOR SELECT TO authenticated
  USING (
    gym_id = auth.uid()
    OR user_id = auth.uid()
    OR public.is_admin()
  );
