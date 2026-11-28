-- ============================================================================
-- HCM LITE - FIX PACK  (run ONCE in Supabase > SQL Editor, safe to re-run)
-- Fixes:  1) announcements "author_id not found in schema cache"
--         3) "+ Create HR Account" / Register Employee without an Edge Function
--         4) Submit leave application
--         5) Audit log not recording / refreshing
--         7) Payroll: generate draft / totals / finalize
--         6) Profile: employment & contact details (phone, address, emergency contact)
-- It only ADDS missing pieces and re-creates policies. No data is deleted.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------------------------
-- A. Make sure the tables exist and have every column the website uses
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS announcements (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    author_id UUID REFERENCES profiles(id) ON DELETE SET NULL,
    author_name TEXT NOT NULL DEFAULT 'Admin',
    created_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE announcements ADD COLUMN IF NOT EXISTS author_id UUID REFERENCES profiles(id) ON DELETE SET NULL;
ALTER TABLE announcements ADD COLUMN IF NOT EXISTS author_name TEXT NOT NULL DEFAULT 'Admin';
ALTER TABLE announcements ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();

CREATE TABLE IF NOT EXISTS audit_log (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    actor_id UUID REFERENCES profiles(id) ON DELETE SET NULL,
    actor_name TEXT NOT NULL DEFAULT 'System',
    action TEXT NOT NULL,
    entity TEXT NOT NULL DEFAULT '-',
    before_data JSONB,
    after_data JSONB,
    created_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS actor_id UUID REFERENCES profiles(id) ON DELETE SET NULL;
ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS actor_name TEXT NOT NULL DEFAULT 'System';
ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS entity TEXT NOT NULL DEFAULT '-';
ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS before_data JSONB;
ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS after_data JSONB;
ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();

ALTER TABLE leaves ADD COLUMN IF NOT EXISTS days NUMERIC NOT NULL DEFAULT 0;
ALTER TABLE leaves ADD COLUMN IF NOT EXISTS reason TEXT;
ALTER TABLE leaves ADD COLUMN IF NOT EXISTS comment TEXT;
ALTER TABLE leaves ADD COLUMN IF NOT EXISTS reviewed_by UUID REFERENCES profiles(id) ON DELETE SET NULL;
ALTER TABLE leaves ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;
ALTER TABLE leaves ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();

-- Employee profile fields (same as upgrade_profile_fields.sql)
ALTER TABLE employees ADD COLUMN IF NOT EXISTS gender TEXT CHECK (gender IN ('male','female','other'));
ALTER TABLE employees ADD COLUMN IF NOT EXISTS dob DATE;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS cnic TEXT CHECK (cnic ~ '^[0-9]{13}$');
ALTER TABLE employees ADD COLUMN IF NOT EXISTS emergency_name TEXT;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS emergency_phone TEXT;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS employment_type TEXT DEFAULT 'full_time'
  CHECK (employment_type IN ('full_time','part_time','contract','intern'));
CREATE UNIQUE INDEX IF NOT EXISTS employees_cnic_key ON employees (cnic) WHERE cnic IS NOT NULL;

-- Default leave types (only if the table is empty) so the "Leave Type" list is never empty
INSERT INTO leave_types (name, quota)
SELECT v.name, v.quota
FROM (VALUES ('Annual', 14), ('Sick', 8), ('Casual', 10), ('Unpaid', NULL::numeric)) AS v(name, quota)
WHERE NOT EXISTS (SELECT 1 FROM leave_types);

-- ---------------------------------------------------------------------------
-- B. Row Level Security for the affected tables
-- ---------------------------------------------------------------------------
ALTER TABLE announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE leaves ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Anyone view announcements" ON announcements;
CREATE POLICY "Anyone view announcements" ON announcements FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "Admin and HR create announcements" ON announcements;
CREATE POLICY "Admin and HR create announcements" ON announcements FOR INSERT TO authenticated
WITH CHECK (get_user_role() IN ('admin', 'hr'));

DROP POLICY IF EXISTS "Admin view audit log" ON audit_log;
CREATE POLICY "Admin view audit log" ON audit_log FOR SELECT TO authenticated USING (get_user_role() = 'admin');
DROP POLICY IF EXISTS "Insert audit log" ON audit_log;
CREATE POLICY "Insert audit log" ON audit_log FOR INSERT TO authenticated WITH CHECK (actor_id = auth.uid());

DROP POLICY IF EXISTS "View leaves" ON leaves;
CREATE POLICY "View leaves" ON leaves FOR SELECT TO authenticated
USING (employee_id IN (SELECT id FROM employees WHERE user_id = auth.uid()) OR get_user_role() IN ('admin', 'hr'));
DROP POLICY IF EXISTS "Apply leave" ON leaves;
CREATE POLICY "Apply leave" ON leaves FOR INSERT TO authenticated
WITH CHECK (employee_id IN (SELECT id FROM employees WHERE user_id = auth.uid()));
DROP POLICY IF EXISTS "Update leave status" ON leaves;
CREATE POLICY "Update leave status" ON leaves FOR UPDATE TO authenticated
USING (employee_id IN (SELECT id FROM employees WHERE user_id = auth.uid()) OR get_user_role() IN ('admin', 'hr'))
WITH CHECK (employee_id IN (SELECT id FROM employees WHERE user_id = auth.uid()) OR get_user_role() IN ('admin', 'hr'));

DROP POLICY IF EXISTS "Insert notifications" ON notifications;
CREATE POLICY "Insert notifications" ON notifications FOR INSERT TO authenticated WITH CHECK (true);

-- ---------------------------------------------------------------------------
-- C. Profile page: an employee may edit phone, address AND emergency contact
--    (everything else - salary, code, department... - stays locked)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION guard_employee_update() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_phone TEXT; v_addr TEXT; v_en TEXT; v_ep TEXT;
BEGIN
  IF auth.uid() IS NOT NULL AND get_user_role() NOT IN ('admin','hr') THEN
    v_phone := NEW.phone; v_addr := NEW.address;
    v_en := NEW.emergency_name; v_ep := NEW.emergency_phone;
    NEW := OLD;
    NEW.phone := v_phone; NEW.address := v_addr;
    NEW.emergency_name := v_en; NEW.emergency_phone := v_ep;
    NEW.updated_at := NOW();
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_guard_employee_update ON employees;
CREATE TRIGGER trg_guard_employee_update BEFORE UPDATE ON employees
FOR EACH ROW EXECUTE FUNCTION guard_employee_update();

DROP POLICY IF EXISTS "Update employees" ON employees;
CREATE POLICY "Update employees" ON employees FOR UPDATE TO authenticated
USING (user_id = auth.uid() OR get_user_role() IN ('admin', 'hr'))
WITH CHECK (user_id = auth.uid() OR get_user_role() IN ('admin', 'hr'));

-- ---------------------------------------------------------------------------
-- D. create_managed_user(): creates login + profile (+ employee) WITHOUT an Edge Function.
--    The website uses the Edge Function when it is deployed and falls back to this.
--    Only active admin / hr can call it; HR can only create employees.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_managed_user(
  p_email TEXT, p_name TEXT, p_role TEXT, p_employee JSONB DEFAULT NULL
) RETURNS JSON
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, auth, extensions
AS $$
DECLARE
  v_caller_role TEXT;
  v_caller_name TEXT;
  v_email TEXT := lower(trim(p_email));
  v_name  TEXT := trim(p_name);
  v_id    UUID := gen_random_uuid();
  v_pass  TEXT;
  v_code  TEXT := trim(p_employee->>'code');
  v_cnic  TEXT := nullif(p_employee->>'cnic', '');
BEGIN
  SELECT role, name INTO v_caller_role, v_caller_name
  FROM public.profiles WHERE id = auth.uid() AND active = true;

  IF v_caller_role IS NULL OR v_caller_role NOT IN ('admin', 'hr') THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF p_role NOT IN ('employee', 'hr', 'admin') THEN RAISE EXCEPTION 'Invalid role'; END IF;
  IF v_caller_role = 'hr' AND p_role <> 'employee' THEN RAISE EXCEPTION 'HR can only create employees'; END IF;
  IF v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]{2,}$' THEN RAISE EXCEPTION 'Invalid email address'; END IF;
  IF char_length(coalesce(v_name, '')) < 3 THEN RAISE EXCEPTION 'Name must be at least 3 characters'; END IF;
  IF EXISTS (SELECT 1 FROM auth.users WHERE lower(email) = v_email) THEN
    RAISE EXCEPTION 'A login with this email already exists';
  END IF;

  IF p_role = 'employee' THEN
    IF v_code IS NULL OR v_code = '' THEN RAISE EXCEPTION 'Employee code is required'; END IF;
    IF EXISTS (SELECT 1 FROM public.employees WHERE code = v_code OR lower(email) = v_email) THEN
      RAISE EXCEPTION 'Employee code or email already exists';
    END IF;
    IF v_cnic IS NOT NULL AND EXISTS (SELECT 1 FROM public.employees WHERE cnic = v_cnic) THEN
      RAISE EXCEPTION 'This CNIC is already registered';
    END IF;
  END IF;

  v_pass := 'Tp' || translate(encode(gen_random_bytes(9), 'base64'), '+/', 'xy') || '#7';

  INSERT INTO auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change,
    email_change_token_current, phone_change, phone_change_token, reauthentication_token
  ) VALUES (
    '00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated',
    v_email, crypt(v_pass, gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now(),
    '', '', '', '', '', '', '', ''
  );

  INSERT INTO auth.identities (
    id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at
  ) VALUES (
    gen_random_uuid(), v_id, v_id::text,
    jsonb_build_object('sub', v_id::text, 'email', v_email, 'email_verified', true),
    'email', now(), now(), now()
  );

  INSERT INTO public.profiles (id, name, email, role, must_change, active)
  VALUES (v_id, v_name, v_email, p_role, true, true);

  IF p_role = 'employee' THEN
    INSERT INTO public.employees (
      user_id, code, name, email, phone, address, department_id, designation_id, join_date, basic,
      status, gender, dob, cnic, emergency_name, emergency_phone, employment_type
    ) VALUES (
      v_id, v_code, v_name, v_email,
      nullif(p_employee->>'phone', ''), nullif(p_employee->>'address', ''),
      nullif(p_employee->>'department_id', '')::BIGINT, nullif(p_employee->>'designation_id', '')::BIGINT,
      coalesce(nullif(p_employee->>'join_date', '')::DATE, CURRENT_DATE),
      coalesce(nullif(p_employee->>'basic', '')::NUMERIC, 0),
      'active',
      nullif(p_employee->>'gender', ''), nullif(p_employee->>'dob', '')::DATE, v_cnic,
      nullif(p_employee->>'emergency_name', ''), nullif(p_employee->>'emergency_phone', ''),
      coalesce(nullif(p_employee->>'employment_type', ''), 'full_time')
    );
  END IF;

  INSERT INTO public.audit_log (actor_id, actor_name, action, entity, after_data)
  VALUES (auth.uid(), v_caller_name, 'CREATE_' || upper(p_role), 'profiles: ' || v_email,
          jsonb_build_object('email', v_email, 'role', p_role));

  RETURN json_build_object('user_id', v_id, 'temp_password', v_pass);
END $$;

REVOKE ALL ON FUNCTION public.create_managed_user(TEXT, TEXT, TEXT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_managed_user(TEXT, TEXT, TEXT, JSONB) TO authenticated;

-- ---------------------------------------------------------------------------
-- D2. Payroll: make sure payroll_runs / payslips have every column + policies
-- ---------------------------------------------------------------------------
ALTER TABLE payroll_runs ADD COLUMN IF NOT EXISTS working_days INT DEFAULT 22;
ALTER TABLE payroll_runs ADD COLUMN IF NOT EXISTS total_gross NUMERIC DEFAULT 0;
ALTER TABLE payroll_runs ADD COLUMN IF NOT EXISTS total_deductions NUMERIC DEFAULT 0;
ALTER TABLE payroll_runs ADD COLUMN IF NOT EXISTS total_tax NUMERIC DEFAULT 0;
ALTER TABLE payroll_runs ADD COLUMN IF NOT EXISTS total_net NUMERIC DEFAULT 0;
ALTER TABLE payroll_runs ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES profiles(id) ON DELETE SET NULL;
ALTER TABLE payroll_runs ADD COLUMN IF NOT EXISTS finalized_by UUID REFERENCES profiles(id) ON DELETE SET NULL;
ALTER TABLE payroll_runs ADD COLUMN IF NOT EXISTS finalized_at TIMESTAMPTZ;

ALTER TABLE payslips ADD COLUMN IF NOT EXISTS basic NUMERIC NOT NULL DEFAULT 0;
ALTER TABLE payslips ADD COLUMN IF NOT EXISTS per_day_salary NUMERIC DEFAULT 0;
ALTER TABLE payslips ADD COLUMN IF NOT EXISTS absent_days NUMERIC DEFAULT 0;
ALTER TABLE payslips ADD COLUMN IF NOT EXISTS unpaid_days NUMERIC DEFAULT 0;
ALTER TABLE payslips ADD COLUMN IF NOT EXISTS half_days NUMERIC DEFAULT 0;

-- the upsert in payroll.js needs this unique pair
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'payslips'::regclass AND contype = 'u'
      AND pg_get_constraintdef(oid) ILIKE '%run_id, employee_id%'
  ) THEN
    ALTER TABLE payslips ADD CONSTRAINT unique_run_employee_payslip UNIQUE (run_id, employee_id);
  END IF;
END $$;

ALTER TABLE payroll_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE payslips ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "View payroll runs" ON payroll_runs;
CREATE POLICY "View payroll runs" ON payroll_runs FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "Manage payroll runs" ON payroll_runs;
CREATE POLICY "Manage payroll runs" ON payroll_runs FOR ALL TO authenticated
USING (get_user_role() IN ('admin', 'hr')) WITH CHECK (get_user_role() IN ('admin', 'hr'));
DROP POLICY IF EXISTS "View payslips" ON payslips;
CREATE POLICY "View payslips" ON payslips FOR SELECT TO authenticated
USING (employee_id IN (SELECT id FROM employees WHERE user_id = auth.uid()) OR get_user_role() IN ('admin', 'hr'));
DROP POLICY IF EXISTS "Manage payslips" ON payslips;
CREATE POLICY "Manage payslips" ON payslips FOR ALL TO authenticated
USING (get_user_role() IN ('admin', 'hr')) WITH CHECK (get_user_role() IN ('admin', 'hr'));

-- ---------------------------------------------------------------------------
-- D3. Admin: really reset a login's password (HR or employee). Admin only.
--     Sets the new password, forces a change at next sign-in, signs the user out everywhere.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_reset_password(p_user_id UUID, p_password TEXT)
RETURNS JSON
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, auth, extensions
AS $$
DECLARE v_admin_name TEXT; v_email TEXT; v_role TEXT;
BEGIN
  SELECT name INTO v_admin_name FROM public.profiles WHERE id = auth.uid() AND role = 'admin' AND active = true;
  IF v_admin_name IS NULL THEN RAISE EXCEPTION 'Only an active admin can reset passwords'; END IF;
  IF char_length(coalesce(p_password, '')) < 6 THEN RAISE EXCEPTION 'Password must be at least 6 characters'; END IF;

  SELECT email, role INTO v_email, v_role FROM public.profiles WHERE id = p_user_id;
  IF v_email IS NULL THEN RAISE EXCEPTION 'User not found'; END IF;
  IF v_role = 'admin' THEN RAISE EXCEPTION 'Admin passwords cannot be reset here'; END IF;

  UPDATE auth.users SET encrypted_password = crypt(p_password, gen_salt('bf')), updated_at = now()
  WHERE id = p_user_id;
  UPDATE public.profiles SET must_change = true, updated_at = now() WHERE id = p_user_id;

  BEGIN
    DELETE FROM auth.sessions WHERE user_id = p_user_id;
  EXCEPTION WHEN undefined_table THEN NULL;
  END;

  INSERT INTO public.audit_log (actor_id, actor_name, action, entity, after_data)
  VALUES (auth.uid(), v_admin_name, 'RESET_' || upper(v_role) || '_PASSWORD', 'profiles: ' || v_email,
          jsonb_build_object('user_id', p_user_id, 'email', v_email));

  RETURN json_build_object('email', v_email);
END $$;

REVOKE ALL ON FUNCTION public.admin_reset_password(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_reset_password(UUID, TEXT) TO authenticated;

-- Audit log: a user may only write entries in their OWN name (no forged actors)
DROP POLICY IF EXISTS "Insert audit log" ON audit_log;
CREATE POLICY "Insert audit log" ON audit_log FOR INSERT TO authenticated
WITH CHECK (actor_id = auth.uid());

-- ---------------------------------------------------------------------------
-- E. Refresh the API schema cache (this clears the "schema cache" error)
-- ---------------------------------------------------------------------------
NOTIFY pgrst, 'reload schema';
