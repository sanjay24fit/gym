-- ============================================================================
-- GYM MANAGER: COMPLETE VIDEO FEATURES MIGRATION
-- Migration: 20261128010000_video_features_attendance_upi_diet.sql
-- Features:
--   1. Smart Attendance & Live Check-in (member_attendance)
--   2. Diet & Nutrition Custom Plans (member_diets)
--   3. Workout Schedules (member_workouts)
--   4. Member UPI QR Payment Proofs & Renewal (member_payment_proofs)
--   5. Gym Bank Details, UPI ID, and Rules configuration on public.gyms
--   6. RPCs: member_qr_check_in, get_today_gym_attendance, submit_payment_proof, approve_payment_proof
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. GYM BANK DETAILS, UPI & RULES CONFIGURATION ON public.gyms
-- ----------------------------------------------------------------------------
ALTER TABLE public.gyms
  ADD COLUMN IF NOT EXISTS upi_id text DEFAULT '',
  ADD COLUMN IF NOT EXISTS bank_name text DEFAULT '',
  ADD COLUMN IF NOT EXISTS bank_account_no text DEFAULT '',
  ADD COLUMN IF NOT EXISTS bank_ifsc text DEFAULT '',
  ADD COLUMN IF NOT EXISTS bank_holder_name text DEFAULT '',
  ADD COLUMN IF NOT EXISTS rules jsonb DEFAULT '["Bring separate clean gym shoes", "Re-rack weights after use", "Wipe equipment after use", "Keep gym clean and hygienic"]'::jsonb;

-- ----------------------------------------------------------------------------
-- 2. SMART ATTENDANCE TABLE
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.member_attendance (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  gym_id uuid NOT NULL REFERENCES public.gyms(id) ON DELETE CASCADE,
  member_id uuid NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  attendance_date date NOT NULL DEFAULT current_date,
  check_in_time timestamptz NOT NULL DEFAULT now(),
  check_out_time timestamptz,
  workout_duration_seconds integer DEFAULT 0,
  status text NOT NULL DEFAULT 'present' CHECK (status IN ('present', 'absent', 'holiday', 'completed')),
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT member_attendance_unique_day UNIQUE (member_id, attendance_date)
);

CREATE INDEX IF NOT EXISTS member_attendance_gym_date_idx ON public.member_attendance (gym_id, attendance_date DESC);
CREATE INDEX IF NOT EXISTS member_attendance_member_date_idx ON public.member_attendance (member_id, attendance_date DESC);
CREATE INDEX IF NOT EXISTS member_attendance_user_id_idx ON public.member_attendance (user_id);

ALTER TABLE public.member_attendance ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "member_attendance_select_own_or_gym" ON public.member_attendance;
CREATE POLICY "member_attendance_select_own_or_gym" ON public.member_attendance
  FOR SELECT TO authenticated
  USING (
    gym_id = auth.uid() 
    OR user_id = auth.uid() 
    OR member_id IN (SELECT id FROM public.members WHERE user_id = auth.uid())
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "member_attendance_insert_own_or_gym" ON public.member_attendance;
CREATE POLICY "member_attendance_insert_own_or_gym" ON public.member_attendance
  FOR INSERT TO authenticated
  WITH CHECK (
    gym_id = auth.uid() 
    OR user_id = auth.uid() 
    OR member_id IN (SELECT id FROM public.members WHERE user_id = auth.uid())
  );

DROP POLICY IF EXISTS "member_attendance_update_own_or_gym" ON public.member_attendance;
CREATE POLICY "member_attendance_update_own_or_gym" ON public.member_attendance
  FOR UPDATE TO authenticated
  USING (
    gym_id = auth.uid() 
    OR user_id = auth.uid() 
    OR member_id IN (SELECT id FROM public.members WHERE user_id = auth.uid())
  );

-- ----------------------------------------------------------------------------
-- 3. DIET & NUTRITION TABLE
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.member_diets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  gym_id uuid NOT NULL REFERENCES public.gyms(id) ON DELETE CASCADE,
  member_id uuid REFERENCES public.members(id) ON DELETE CASCADE, -- null = gym-wide template
  title text NOT NULL DEFAULT 'Balanced Fitness Diet',
  meals jsonb NOT NULL DEFAULT '{"breakfast":"","lunch":"","snacks":"","dinner":""}'::jsonb,
  protein_target_g integer DEFAULT 100,
  water_target_l numeric(3, 1) DEFAULT 3.0,
  calories_target integer DEFAULT 2000,
  trainer_notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS member_diets_gym_idx ON public.member_diets (gym_id);
CREATE INDEX IF NOT EXISTS member_diets_member_idx ON public.member_diets (member_id);

ALTER TABLE public.member_diets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "member_diets_select" ON public.member_diets;
CREATE POLICY "member_diets_select" ON public.member_diets
  FOR SELECT TO authenticated
  USING (
    gym_id = auth.uid()
    OR member_id IS NULL
    OR member_id IN (SELECT id FROM public.members WHERE user_id = auth.uid())
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "member_diets_manage_owner" ON public.member_diets;
CREATE POLICY "member_diets_manage_owner" ON public.member_diets
  FOR ALL TO authenticated
  USING (gym_id = auth.uid())
  WITH CHECK (gym_id = auth.uid());

-- ----------------------------------------------------------------------------
-- 4. WORKOUT PLANS TABLE
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.member_workouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  gym_id uuid NOT NULL REFERENCES public.gyms(id) ON DELETE CASCADE,
  member_id uuid REFERENCES public.members(id) ON DELETE CASCADE,
  day_of_week text NOT NULL CHECK (day_of_week IN ('Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday')),
  title text NOT NULL DEFAULT 'General Fitness Routine',
  exercises jsonb NOT NULL DEFAULT '[]'::jsonb,
  trainer_notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS member_workouts_gym_idx ON public.member_workouts (gym_id, day_of_week);
CREATE INDEX IF NOT EXISTS member_workouts_member_idx ON public.member_workouts (member_id, day_of_week);

ALTER TABLE public.member_workouts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "member_workouts_select" ON public.member_workouts;
CREATE POLICY "member_workouts_select" ON public.member_workouts
  FOR SELECT TO authenticated
  USING (
    gym_id = auth.uid()
    OR member_id IS NULL
    OR member_id IN (SELECT id FROM public.members WHERE user_id = auth.uid())
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "member_workouts_manage_owner" ON public.member_workouts;
CREATE POLICY "member_workouts_manage_owner" ON public.member_workouts
  FOR ALL TO authenticated
  USING (gym_id = auth.uid())
  WITH CHECK (gym_id = auth.uid());

-- ----------------------------------------------------------------------------
-- 5. MEMBER UPI PAYMENT PROOFS & MANUAL RENEWAL
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.member_payment_proofs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  gym_id uuid NOT NULL REFERENCES public.gyms(id) ON DELETE CASCADE,
  member_id uuid NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  plan text NOT NULL DEFAULT '1 Month',
  plan_months integer NOT NULL DEFAULT 1,
  amount numeric(10, 2) NOT NULL DEFAULT 0,
  payment_mode text NOT NULL DEFAULT 'upi_qr',
  screenshot_url text NOT NULL DEFAULT '',
  transaction_ref text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS member_payment_proofs_gym_idx ON public.member_payment_proofs (gym_id, created_at DESC);
CREATE INDEX IF NOT EXISTS member_payment_proofs_member_idx ON public.member_payment_proofs (member_id);

ALTER TABLE public.member_payment_proofs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "member_payment_proofs_select" ON public.member_payment_proofs;
CREATE POLICY "member_payment_proofs_select" ON public.member_payment_proofs
  FOR SELECT TO authenticated
  USING (
    gym_id = auth.uid()
    OR user_id = auth.uid()
    OR member_id IN (SELECT id FROM public.members WHERE user_id = auth.uid())
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "member_payment_proofs_insert" ON public.member_payment_proofs;
CREATE POLICY "member_payment_proofs_insert" ON public.member_payment_proofs
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    OR member_id IN (SELECT id FROM public.members WHERE user_id = auth.uid())
  );

DROP POLICY IF EXISTS "member_payment_proofs_update_owner" ON public.member_payment_proofs;
CREATE POLICY "member_payment_proofs_update_owner" ON public.member_payment_proofs
  FOR UPDATE TO authenticated
  USING (gym_id = auth.uid() OR public.is_admin());

-- ----------------------------------------------------------------------------
-- 6. RPC: member_qr_check_in
-- Member scans gym attendance QR or enters connect code to check in.
-- Supports both authenticated Supabase users and phone-session members.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.member_qr_check_in(
  p_gym_id uuid DEFAULT NULL,
  p_gym_code text DEFAULT NULL,
  p_member_id uuid DEFAULT NULL,
  p_member_phone text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  uid uuid := auth.uid();
  target_gym_id uuid;
  target_gym_name text;
  mem_rec record;
  att_id uuid;
  v_today date := current_date;
  v_now timestamptz := now();
BEGIN
  -- 1. Resolve Target Gym ID
  IF p_gym_id IS NOT NULL THEN
    SELECT id, gym_name INTO target_gym_id, target_gym_name
    FROM public.gyms
    WHERE id = p_gym_id;
  ELSIF p_gym_code IS NOT NULL THEN
    SELECT id, gym_name INTO target_gym_id, target_gym_name
    FROM public.gyms
    WHERE connection_code = trim(p_gym_code) OR connect_code = trim(p_gym_code);
  END IF;

  IF target_gym_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Invalid Gym QR code or connection code.');
  END IF;

  -- 2. Find enrolled member profile
  IF uid IS NOT NULL THEN
    SELECT id, name, gym_id, user_id, end_date, plan INTO mem_rec
    FROM public.members
    WHERE (user_id = uid OR lower(trim(email)) = lower(trim((SELECT email FROM auth.users WHERE id = uid))))
      AND gym_id = target_gym_id
    ORDER BY created_at DESC
    LIMIT 1;
  END IF;

  IF mem_rec.id IS NULL AND p_member_id IS NOT NULL THEN
    SELECT id, name, gym_id, user_id, end_date, plan INTO mem_rec
    FROM public.members
    WHERE id = p_member_id AND gym_id = target_gym_id;
  END IF;

  IF mem_rec.id IS NULL AND p_member_phone IS NOT NULL THEN
    SELECT id, name, gym_id, user_id, end_date, plan INTO mem_rec
    FROM public.members
    WHERE gym_id = target_gym_id
      AND (phone = trim(p_member_phone) OR phone = right(trim(p_member_phone), 10))
    ORDER BY created_at DESC
    LIMIT 1;
  END IF;

  IF mem_rec.id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'You are not registered as a member of this gym.');
  END IF;

  -- 3. Check membership expiry
  IF mem_rec.end_date < v_today THEN
    RETURN jsonb_build_object(
      'success', false,
      'expired', true,
      'error', 'Your membership has expired (' || mem_rec.end_date || '). Please renew to check in.'
    );
  END IF;

  -- 4. Upsert attendance for today
  INSERT INTO public.member_attendance (
    gym_id,
    member_id,
    user_id,
    attendance_date,
    check_in_time,
    status
  )
  VALUES (
    target_gym_id,
    mem_rec.id,
    uid,
    v_today,
    v_now,
    'present'
  )
  ON CONFLICT (member_id, attendance_date) DO UPDATE
  SET check_in_time = v_now,
      status = 'present'
  RETURNING id INTO att_id;

  RETURN jsonb_build_object(
    'success', true,
    'attendance_id', att_id,
    'member_name', mem_rec.name,
    'gym_name', target_gym_name,
    'check_in_time', v_now,
    'attendance_date', v_today
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 7. RPC: get_today_gym_attendance
-- Returns today's live check-in stats & working-out members for Owner Dashboard.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_today_gym_attendance(p_gym_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_today date := current_date;
  tot_members integer := 0;
  present_count integer := 0;
  working_out_count integer := 0;
  absent_count integer := 0;
  attendance_pct integer := 0;
  checkins_arr jsonb := '[]'::jsonb;
BEGIN
  IF p_gym_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Gym ID is required.');
  END IF;

  SELECT count(*)::integer FROM public.members WHERE gym_id = p_gym_id INTO tot_members;

  SELECT count(*)::integer FROM public.member_attendance 
  WHERE gym_id = p_gym_id AND attendance_date = v_today AND status = 'present'
  INTO present_count;

  -- Consider check-ins in the last 2 hours as currently working out
  SELECT count(*)::integer FROM public.member_attendance 
  WHERE gym_id = p_gym_id AND attendance_date = v_today AND status = 'present'
    AND check_in_time >= (now() - interval '2 hours')
  INTO working_out_count;

  absent_count := GREATEST(0, tot_members - present_count);
  IF tot_members > 0 THEN
    attendance_pct := round((present_count::numeric / tot_members::numeric) * 100);
  END IF;

  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'id', a.id,
      'member_id', a.member_id,
      'member_name', m.name,
      'member_phone', m.phone,
      'plan', m.plan,
      'check_in_time', a.check_in_time,
      'status', a.status,
      'is_working_out', (a.check_in_time >= (now() - interval '2 hours'))
    ) ORDER BY a.check_in_time DESC
  ), '[]'::jsonb)
  FROM public.member_attendance a
  JOIN public.members m ON m.id = a.member_id
  WHERE a.gym_id = p_gym_id AND a.attendance_date = v_today
  INTO checkins_arr;

  RETURN jsonb_build_object(
    'success', true,
    'total_members', tot_members,
    'present_today', present_count,
    'working_out', working_out_count,
    'absent_today', absent_count,
    'attendance_rate', attendance_pct,
    'checkins', checkins_arr
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 8. RPC: submit_member_payment_proof
-- Member uploads UPI QR payment receipt or transaction reference.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_member_payment_proof(
  p_gym_id uuid,
  p_plan text,
  p_plan_months integer DEFAULT 1,
  p_amount numeric DEFAULT 0,
  p_transaction_ref text DEFAULT '',
  p_screenshot_url text DEFAULT '',
  p_notes text DEFAULT '',
  p_member_id uuid DEFAULT NULL,
  p_member_phone text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  uid uuid := auth.uid();
  mem_rec record;
  proof_id uuid;
BEGIN
  IF uid IS NOT NULL THEN
    SELECT id, name, gym_id FROM public.members
    WHERE (user_id = uid OR lower(trim(email)) = lower(trim((SELECT email FROM auth.users WHERE id = uid))))
      AND gym_id = p_gym_id
    LIMIT 1
    INTO mem_rec;
  END IF;

  IF mem_rec.id IS NULL AND p_member_id IS NOT NULL THEN
    SELECT id, name, gym_id FROM public.members
    WHERE id = p_member_id AND gym_id = p_gym_id
    LIMIT 1
    INTO mem_rec;
  END IF;

  IF mem_rec.id IS NULL AND p_member_phone IS NOT NULL THEN
    SELECT id, name, gym_id FROM public.members
    WHERE gym_id = p_gym_id
      AND (phone = trim(p_member_phone) OR phone = right(trim(p_member_phone), 10))
    LIMIT 1
    INTO mem_rec;
  END IF;

  IF mem_rec.id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Member record not found for this gym.');
  END IF;

  INSERT INTO public.member_payment_proofs (
    gym_id,
    member_id,
    user_id,
    plan,
    plan_months,
    amount,
    payment_mode,
    screenshot_url,
    transaction_ref,
    status,
    notes
  )
  VALUES (
    p_gym_id,
    mem_rec.id,
    uid,
    coalesce(nullif(trim(p_plan), ''), '1 Month'),
    GREATEST(1, coalesce(p_plan_months, 1)),
    GREATEST(0, coalesce(p_amount, 0)),
    'upi_qr',
    coalesce(p_screenshot_url, ''),
    coalesce(nullif(trim(p_transaction_ref), ''), 'UPI-' || floor(random()*900000+100000)::text),
    'pending',
    coalesce(p_notes, '')
  )
  RETURNING id INTO proof_id;

  RETURN jsonb_build_object(
    'success', true,
    'proof_id', proof_id,
    'status', 'pending',
    'message', 'Payment proof submitted! Gym owner will verify and activate your membership.'
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 9. RPC: approve_member_payment_proof
-- Gym owner verifies member UPI screenshot and automatically extends plan.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.approve_member_payment_proof(p_proof_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  uid uuid := auth.uid();
  p_rec record;
  mem_rec record;
  new_end_date date;
  v_today date := current_date;
BEGIN
  SELECT * FROM public.member_payment_proofs
  WHERE id = p_proof_id AND gym_id = uid
  INTO p_rec;

  IF p_rec.id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Payment proof record not found or unauthorized.');
  END IF;

  SELECT * FROM public.members WHERE id = p_rec.member_id INTO mem_rec;

  -- Rollover date calculation: if active, extend from end_date; if expired, start from today
  IF mem_rec.end_date >= v_today THEN
    new_end_date := (mem_rec.end_date + (p_rec.plan_months * 30 || ' days')::interval)::date;
  ELSE
    new_end_date := (v_today + (p_rec.plan_months * 30 || ' days')::interval)::date;
  END IF;

  -- Update member plan & payment records
  UPDATE public.members
  SET end_date = new_end_date,
      plan = p_rec.plan,
      paid_amount = paid_amount + p_rec.amount
  WHERE id = p_rec.member_id;

  -- Mark proof as approved
  UPDATE public.member_payment_proofs
  SET status = 'approved',
      updated_at = now()
  WHERE id = p_proof_id;

  RETURN jsonb_build_object(
    'success', true,
    'new_end_date', new_end_date,
    'message', 'Payment verified! Membership extended successfully.'
  );
END;
$$;
