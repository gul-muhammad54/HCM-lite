-- ============================================================================
-- HCM LITE - COMPLETE SQL (ALL IN ONE)
-- Supabase > SQL Editor mein poora paste karo aur ek hi baar RUN karo.
-- Order: tables_and_functions > policies > upgrade_security > upgrade_profile_fields > fix_all > upgrade_v21 > employee_post_announcements > fix_announcement_delete > upgrade_v24 > upgrade_v25 (auto check-out 6:30 PM)
-- Dobara run karna safe hai (data delete nahi hota).
-- NOTE: Supabase "destructive operations" warning dikhaye (DROP POLICY IF EXISTS ki wajah se)
--       to "Run this query" dabao - ye normal hai, sirf purani policies dobara banti hain.
-- ============================================================================


-- ############################################################################
-- PART 1/5 : tables_and_functions.sql
-- ############################################################################
-- ============================================================================
-- HCM LITE - COMPLETE DATABASE TABLES AND FUNCTIONS
-- Run this script in Supabase SQL Editor
-- ============================================================================

-- 1. Enable pgcrypto extension for UUIDs
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 2. COMPANY SETTINGS TABLE
CREATE TABLE IF NOT EXISTS company (
    id INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    name TEXT NOT NULL,
    office_start TIME DEFAULT '09:00',
    grace_min INT DEFAULT 15,
    halfday_hours NUMERIC DEFAULT 5,
    weekend_days TEXT[] DEFAULT ARRAY['Saturday', 'Sunday'],
    office_lat NUMERIC,
    office_lng NUMERIC,
    radius INT DEFAULT 150,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 3. DEPARTMENTS TABLE
CREATE TABLE IF NOT EXISTS departments (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name TEXT UNIQUE NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 4. DESIGNATIONS TABLE
CREATE TABLE IF NOT EXISTS designations (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name TEXT UNIQUE NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 5. LEAVE TYPES TABLE (Annual 14, Sick 8, Casual 10, Unpaid unlimited)
CREATE TABLE IF NOT EXISTS leave_types (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name TEXT UNIQUE NOT NULL,
    quota NUMERIC, -- NULL means unlimited (e.g. Unpaid)
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 6. PUBLIC HOLIDAYS TABLE
CREATE TABLE IF NOT EXISTS holidays (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name TEXT NOT NULL,
    date DATE UNIQUE NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 7. PROFILES TABLE (Linked with auth.users)
CREATE TABLE IF NOT EXISTS profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('admin', 'hr', 'employee')),
    must_change BOOLEAN DEFAULT FALSE,
    active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 8. EMPLOYEES TABLE
CREATE TABLE IF NOT EXISTS employees (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id UUID REFERENCES profiles(id) ON DELETE CASCADE,
    code TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    phone TEXT,
    address TEXT,
    department_id BIGINT REFERENCES departments(id) ON DELETE SET NULL,
    designation_id BIGINT REFERENCES designations(id) ON DELETE SET NULL,
    join_date DATE NOT NULL DEFAULT CURRENT_DATE,
    basic NUMERIC NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 9. ATTENDANCE TABLE (One record per employee per day)
CREATE TABLE IF NOT EXISTS attendance (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    employee_id BIGINT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    date DATE NOT NULL DEFAULT CURRENT_DATE,
    check_in TIMESTAMPTZ,
    check_out TIMESTAMPTZ,
    status TEXT NOT NULL CHECK (status IN ('present', 'late', 'half_day', 'absent', 'on_leave', 'missing_checkout')),
    lat NUMERIC,
    lng NUMERIC,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    CONSTRAINT unique_employee_daily_attendance UNIQUE(employee_id, date)
);

-- 10. CORRECTIONS TABLE
CREATE TABLE IF NOT EXISTS corrections (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    employee_id BIGINT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    date DATE NOT NULL,
    reason TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
    reviewed_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
    reviewed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 11. LEAVES TABLE
CREATE TABLE IF NOT EXISTS leaves (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    employee_id BIGINT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    leave_type_id BIGINT NOT NULL REFERENCES leave_types(id),
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    days NUMERIC NOT NULL,
    reason TEXT,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
    comment TEXT,
    reviewed_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
    reviewed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 12. PAYROLL RUNS TABLE
CREATE TABLE IF NOT EXISTS payroll_runs (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    month TEXT UNIQUE NOT NULL, -- e.g. '2026-10'
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'finalized')),
    working_days INT DEFAULT 22,
    total_gross NUMERIC DEFAULT 0,
    total_deductions NUMERIC DEFAULT 0,
    total_tax NUMERIC DEFAULT 0,
    total_net NUMERIC DEFAULT 0,
    created_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
    finalized_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
    finalized_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 13. PAYSLIPS TABLE
CREATE TABLE IF NOT EXISTS payslips (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    run_id BIGINT NOT NULL REFERENCES payroll_runs(id) ON DELETE CASCADE,
    employee_id BIGINT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    basic NUMERIC NOT NULL DEFAULT 0,
    gross NUMERIC NOT NULL DEFAULT 0,
    deductions NUMERIC NOT NULL DEFAULT 0,
    tax NUMERIC NOT NULL DEFAULT 0,
    net NUMERIC NOT NULL DEFAULT 0,
    absent_days NUMERIC DEFAULT 0,
    unpaid_days NUMERIC DEFAULT 0,
    half_days NUMERIC DEFAULT 0,
    per_day_salary NUMERIC DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    CONSTRAINT unique_run_employee_payslip UNIQUE(run_id, employee_id)
);

-- 14. ANNOUNCEMENTS TABLE
CREATE TABLE IF NOT EXISTS announcements (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    author_id UUID REFERENCES profiles(id) ON DELETE SET NULL,
    author_name TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 15. NOTIFICATIONS TABLE
CREATE TABLE IF NOT EXISTS notifications (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    message TEXT NOT NULL,
    is_read BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 16. AUDIT LOG TABLE
CREATE TABLE IF NOT EXISTS audit_log (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    actor_id UUID REFERENCES profiles(id) ON DELETE SET NULL,
    actor_name TEXT NOT NULL,
    action TEXT NOT NULL,
    entity TEXT NOT NULL,
    before_data JSONB,
    after_data JSONB,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================================
-- HELPER FUNCTIONS
-- ============================================================================

-- Function to get the role of current logged in user (Security Definer avoids recursive RLS)
CREATE OR REPLACE FUNCTION get_user_role()
RETURNS TEXT
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT role FROM profiles WHERE id = auth.uid() LIMIT 1;
$$;

-- Function to check if current user is active
CREATE OR REPLACE FUNCTION is_user_active()
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT COALESCE((SELECT active FROM profiles WHERE id = auth.uid() LIMIT 1), false);
$$;

-- Function to check if system has been setup (company exists)
CREATE OR REPLACE FUNCTION is_system_setup()
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT EXISTS (SELECT 1 FROM company LIMIT 1);
$$;

-- Function to record check-in with server timestamp & late check
CREATE OR REPLACE FUNCTION record_check_in(
    p_employee_id BIGINT,
    p_lat NUMERIC DEFAULT NULL,
    p_lng NUMERIC DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_today DATE := CURRENT_DATE;
    v_now TIMESTAMPTZ := NOW();
    v_office_start TIME;
    v_grace_min INT;
    v_late_cutoff TIME;
    v_status TEXT := 'present';
    v_existing_id BIGINT;
    v_result JSONB;
BEGIN
    -- Check if record already exists for today
    SELECT id INTO v_existing_id FROM attendance WHERE employee_id = p_employee_id AND date = v_today;
    IF v_existing_id IS NOT NULL THEN
        RAISE EXCEPTION 'Check-in already recorded for today' USING ERRCODE = '23505';
    END IF;

    -- Fetch office timing from company settings
    SELECT office_start, grace_min INTO v_office_start, v_grace_min FROM company WHERE id = 1;
    IF v_office_start IS NULL THEN
        v_office_start := '09:00'::TIME;
        v_grace_min := 15;
    END IF;

    -- Calculate late cutoff (e.g. 09:00 + 15 min = 09:15)
    v_late_cutoff := (v_office_start + (v_grace_min || ' minutes')::INTERVAL)::TIME;

    -- Compare current time with late cutoff (Asia/Karachi UTC+5)
    IF (v_now AT TIME ZONE 'Asia/Karachi')::TIME > v_late_cutoff THEN
        v_status := 'late';
    END IF;

    -- Insert attendance record
    INSERT INTO attendance (employee_id, date, check_in, status, lat, lng)
    VALUES (p_employee_id, v_today, v_now, v_status, p_lat, p_lng)
    RETURNING jsonb_build_object(
        'id', id,
        'date', date,
        'check_in', check_in,
        'status', status
    ) INTO v_result;

    RETURN v_result;
END;
$$;

-- Function to record check-out with half-day calculation
CREATE OR REPLACE FUNCTION record_check_out(
    p_employee_id BIGINT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_today DATE := CURRENT_DATE;
    v_now TIMESTAMPTZ := NOW();
    v_halfday_hours NUMERIC;
    v_rec RECORD;
    v_hours_worked NUMERIC;
    v_new_status TEXT;
    v_result JSONB;
BEGIN
    SELECT * INTO v_rec FROM attendance WHERE employee_id = p_employee_id AND date = v_today;
    IF v_rec IS NULL THEN
        RAISE EXCEPTION 'No check-in record found for today to check out' USING ERRCODE = '02000';
    END IF;

    IF v_rec.check_out IS NOT NULL THEN
        RAISE EXCEPTION 'Check-out already recorded for today' USING ERRCODE = '23505';
    END IF;

    SELECT halfday_hours INTO v_halfday_hours FROM company WHERE id = 1;
    IF v_halfday_hours IS NULL THEN
        v_halfday_hours := 5;
    END IF;

    -- Calculate hours worked between check-in and now
    v_hours_worked := EXTRACT(EPOCH FROM (v_now - v_rec.check_in)) / 3600.0;

    v_new_status := v_rec.status;
    IF v_hours_worked < v_halfday_hours THEN
        v_new_status := 'half_day';
    END IF;

    UPDATE attendance
    SET check_out = v_now,
        status = v_new_status
    WHERE id = v_rec.id
    RETURNING jsonb_build_object(
        'id', id,
        'date', date,
        'check_in', check_in,
        'check_out', check_out,
        'hours_worked', v_hours_worked,
        'status', status
    ) INTO v_result;

    RETURN v_result;
END;
$$;


-- ############################################################################
-- PART 2/5 : policies.sql
-- ############################################################################
-- ============================================================================
-- HCM LITE - ROW LEVEL SECURITY (RLS) POLICIES
-- Run this script in Supabase SQL Editor
-- ============================================================================

-- 1. Enable RLS on all tables
ALTER TABLE company ENABLE ROW LEVEL SECURITY;
ALTER TABLE departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE designations ENABLE ROW LEVEL SECURITY;
ALTER TABLE leave_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE holidays ENABLE ROW LEVEL SECURITY;
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE corrections ENABLE ROW LEVEL SECURITY;
ALTER TABLE leaves ENABLE ROW LEVEL SECURITY;
ALTER TABLE payroll_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE payslips ENABLE ROW LEVEL SECURITY;
ALTER TABLE announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- 1. COMPANY POLICIES
-- ============================================================================
DROP POLICY IF EXISTS "Anyone can view company" ON company;
CREATE POLICY "Anyone can view company"
ON company FOR SELECT
USING (true);

DROP POLICY IF EXISTS "Allow company insert on setup or by admin" ON company;
CREATE POLICY "Allow company insert on setup or by admin"
ON company FOR INSERT
WITH CHECK (
    (NOT EXISTS (SELECT 1 FROM company))
    OR (get_user_role() = 'admin')
);

DROP POLICY IF EXISTS "Admin can update company" ON company;
CREATE POLICY "Admin can update company"
ON company FOR UPDATE
USING (get_user_role() = 'admin')
WITH CHECK (get_user_role() = 'admin');

-- ============================================================================
-- 2. PROFILES POLICIES
-- ============================================================================
DROP POLICY IF EXISTS "View profiles" ON profiles;
CREATE POLICY "View profiles"
ON profiles FOR SELECT
USING (
    auth.uid() = id
    OR get_user_role() IN ('admin', 'hr')
);

DROP POLICY IF EXISTS "Insert profile" ON profiles;
CREATE POLICY "Insert profile"
ON profiles FOR INSERT
WITH CHECK (
    auth.uid() = id
    OR get_user_role() IN ('admin', 'hr')
);

DROP POLICY IF EXISTS "Update profile" ON profiles;
CREATE POLICY "Update profile"
ON profiles FOR UPDATE
USING (
    auth.uid() = id
    OR get_user_role() = 'admin'
)
WITH CHECK (
    auth.uid() = id
    OR get_user_role() = 'admin'
);

-- ============================================================================
-- 3. LEAVE TYPES POLICIES
-- ============================================================================
DROP POLICY IF EXISTS "Anyone can read leave types" ON leave_types;
CREATE POLICY "Anyone can read leave types"
ON leave_types FOR SELECT
USING (true);

DROP POLICY IF EXISTS "Admin or setup can insert leave types" ON leave_types;
CREATE POLICY "Admin or setup can insert leave types"
ON leave_types FOR INSERT
WITH CHECK (
    (NOT EXISTS (SELECT 1 FROM leave_types))
    OR get_user_role() = 'admin'
);

DROP POLICY IF EXISTS "Admin can update leave types" ON leave_types;
CREATE POLICY "Admin can update leave types"
ON leave_types FOR UPDATE
USING (get_user_role() = 'admin')
WITH CHECK (get_user_role() = 'admin');

DROP POLICY IF EXISTS "Admin can delete leave types" ON leave_types;
CREATE POLICY "Admin can delete leave types"
ON leave_types FOR DELETE
USING (get_user_role() = 'admin');

-- ============================================================================
-- 4. DEPARTMENTS, DESIGNATIONS, HOLIDAYS POLICIES
-- ============================================================================
DROP POLICY IF EXISTS "Authenticated users view departments" ON departments;
CREATE POLICY "Authenticated users view departments"
ON departments FOR SELECT
TO authenticated
USING (true);

DROP POLICY IF EXISTS "Admin can manage departments" ON departments;
CREATE POLICY "Admin can manage departments"
ON departments FOR ALL
TO authenticated
USING (get_user_role() = 'admin')
WITH CHECK (get_user_role() = 'admin');

DROP POLICY IF EXISTS "Authenticated users view designations" ON designations;
CREATE POLICY "Authenticated users view designations"
ON designations FOR SELECT
TO authenticated
USING (true);

DROP POLICY IF EXISTS "Admin can manage designations" ON designations;
CREATE POLICY "Admin can manage designations"
ON designations FOR ALL
TO authenticated
USING (get_user_role() = 'admin')
WITH CHECK (get_user_role() = 'admin');

DROP POLICY IF EXISTS "Authenticated users view holidays" ON holidays;
CREATE POLICY "Authenticated users view holidays"
ON holidays FOR SELECT
TO authenticated
USING (true);

DROP POLICY IF EXISTS "Admin can manage holidays" ON holidays;
CREATE POLICY "Admin can manage holidays"
ON holidays FOR ALL
TO authenticated
USING (get_user_role() = 'admin')
WITH CHECK (get_user_role() = 'admin');

-- ============================================================================
-- 5. EMPLOYEES POLICIES
-- ============================================================================
DROP POLICY IF EXISTS "View employees" ON employees;
CREATE POLICY "View employees"
ON employees FOR SELECT
TO authenticated
USING (
    user_id = auth.uid()
    OR get_user_role() IN ('admin', 'hr')
);

DROP POLICY IF EXISTS "HR/Admin insert employees" ON employees;
CREATE POLICY "HR/Admin insert employees"
ON employees FOR INSERT
TO authenticated
WITH CHECK (get_user_role() IN ('admin', 'hr'));

DROP POLICY IF EXISTS "Update employees" ON employees;
CREATE POLICY "Update employees"
ON employees FOR UPDATE
TO authenticated
USING (
    user_id = auth.uid()
    OR get_user_role() IN ('admin', 'hr')
)
WITH CHECK (
    user_id = auth.uid()
    OR get_user_role() IN ('admin', 'hr')
);

-- ============================================================================
-- 6. ATTENDANCE POLICIES
-- ============================================================================
DROP POLICY IF EXISTS "View attendance" ON attendance;
CREATE POLICY "View attendance"
ON attendance FOR SELECT
TO authenticated
USING (
    employee_id IN (SELECT id FROM employees WHERE user_id = auth.uid())
    OR get_user_role() IN ('admin', 'hr')
);

DROP POLICY IF EXISTS "Insert attendance" ON attendance;
CREATE POLICY "Insert attendance"
ON attendance FOR INSERT
TO authenticated
WITH CHECK (
    employee_id IN (SELECT id FROM employees WHERE user_id = auth.uid())
    OR get_user_role() IN ('admin', 'hr')
);

DROP POLICY IF EXISTS "Update attendance" ON attendance;
CREATE POLICY "Update attendance"
ON attendance FOR UPDATE
TO authenticated
USING (
    employee_id IN (SELECT id FROM employees WHERE user_id = auth.uid())
    OR get_user_role() IN ('admin', 'hr')
)
WITH CHECK (
    employee_id IN (SELECT id FROM employees WHERE user_id = auth.uid())
    OR get_user_role() IN ('admin', 'hr')
);

-- ============================================================================
-- 7. CORRECTIONS POLICIES
-- ============================================================================
DROP POLICY IF EXISTS "View corrections" ON corrections;
CREATE POLICY "View corrections"
ON corrections FOR SELECT
TO authenticated
USING (
    employee_id IN (SELECT id FROM employees WHERE user_id = auth.uid())
    OR get_user_role() IN ('admin', 'hr')
);

DROP POLICY IF EXISTS "Insert corrections" ON corrections;
CREATE POLICY "Insert corrections"
ON corrections FOR INSERT
TO authenticated
WITH CHECK (
    employee_id IN (SELECT id FROM employees WHERE user_id = auth.uid())
);

DROP POLICY IF EXISTS "Update corrections" ON corrections;
CREATE POLICY "Update corrections"
ON corrections FOR UPDATE
TO authenticated
USING (get_user_role() IN ('admin', 'hr'))
WITH CHECK (get_user_role() IN ('admin', 'hr'));

-- ============================================================================
-- 8. LEAVES POLICIES
-- ============================================================================
DROP POLICY IF EXISTS "View leaves" ON leaves;
CREATE POLICY "View leaves"
ON leaves FOR SELECT
TO authenticated
USING (
    employee_id IN (SELECT id FROM employees WHERE user_id = auth.uid())
    OR get_user_role() IN ('admin', 'hr')
);

DROP POLICY IF EXISTS "Apply leave" ON leaves;
CREATE POLICY "Apply leave"
ON leaves FOR INSERT
TO authenticated
WITH CHECK (
    employee_id IN (SELECT id FROM employees WHERE user_id = auth.uid())
);

DROP POLICY IF EXISTS "Update leave status" ON leaves;
CREATE POLICY "Update leave status"
ON leaves FOR UPDATE
TO authenticated
USING (
    employee_id IN (SELECT id FROM employees WHERE user_id = auth.uid())
    OR get_user_role() IN ('admin', 'hr')
)
WITH CHECK (
    employee_id IN (SELECT id FROM employees WHERE user_id = auth.uid())
    OR get_user_role() IN ('admin', 'hr')
);

-- ============================================================================
-- 9. PAYROLL RUNS & PAYSLIPS POLICIES
-- ============================================================================
DROP POLICY IF EXISTS "View payroll runs" ON payroll_runs;
CREATE POLICY "View payroll runs"
ON payroll_runs FOR SELECT
TO authenticated
USING (true);

DROP POLICY IF EXISTS "Manage payroll runs" ON payroll_runs;
CREATE POLICY "Manage payroll runs"
ON payroll_runs FOR ALL
TO authenticated
USING (get_user_role() IN ('admin', 'hr'))
WITH CHECK (get_user_role() IN ('admin', 'hr'));

DROP POLICY IF EXISTS "View payslips" ON payslips;
CREATE POLICY "View payslips"
ON payslips FOR SELECT
TO authenticated
USING (
    employee_id IN (SELECT id FROM employees WHERE user_id = auth.uid())
    OR get_user_role() IN ('admin', 'hr')
);

DROP POLICY IF EXISTS "Manage payslips" ON payslips;
CREATE POLICY "Manage payslips"
ON payslips FOR ALL
TO authenticated
USING (get_user_role() IN ('admin', 'hr'))
WITH CHECK (get_user_role() IN ('admin', 'hr'));

-- ============================================================================
-- 10. ANNOUNCEMENTS POLICIES
-- ============================================================================
DROP POLICY IF EXISTS "Anyone view announcements" ON announcements;
CREATE POLICY "Anyone view announcements"
ON announcements FOR SELECT
TO authenticated
USING (true);

DROP POLICY IF EXISTS "Admin and HR create announcements" ON announcements;
CREATE POLICY "Admin and HR create announcements"
ON announcements FOR INSERT
TO authenticated
WITH CHECK (get_user_role() IN ('admin', 'hr'));

-- ============================================================================
-- 11. NOTIFICATIONS POLICIES
-- ============================================================================
DROP POLICY IF EXISTS "View own notifications" ON notifications;
CREATE POLICY "View own notifications"
ON notifications FOR SELECT
TO authenticated
USING (user_id = auth.uid());

DROP POLICY IF EXISTS "Update own notifications" ON notifications;
CREATE POLICY "Update own notifications"
ON notifications FOR UPDATE
TO authenticated
USING (user_id = auth.uid())
WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "Insert notifications" ON notifications;
CREATE POLICY "Insert notifications"
ON notifications FOR INSERT
TO authenticated
WITH CHECK (true);

-- ============================================================================
-- 12. AUDIT LOG POLICIES
-- ============================================================================
DROP POLICY IF EXISTS "Admin view audit log" ON audit_log;
CREATE POLICY "Admin view audit log"
ON audit_log FOR SELECT
TO authenticated
USING (get_user_role() = 'admin');

DROP POLICY IF EXISTS "Insert audit log" ON audit_log;
CREATE POLICY "Insert audit log"
ON audit_log FOR INSERT
TO authenticated
WITH CHECK (true);


-- ############################################################################
-- PART 3/5 : upgrade_security.sql
-- ############################################################################
-- ============================================================================
-- HCM LITE UPGRADE: security hardening + server-side attendance
-- Run ONCE in Supabase SQL Editor, AFTER tables_and_functions.sql and policies.sql
-- ============================================================================

-- Helper: true only before the very first profile (first-run setup) exists
CREATE OR REPLACE FUNCTION no_profiles_exist() RETURNS BOOLEAN
LANGUAGE sql SECURITY DEFINER SET search_path = public STABLE
AS $$ SELECT NOT EXISTS (SELECT 1 FROM profiles); $$;

-- 1. PROFILES: only admin (or the very first setup admin) may create profiles
DROP POLICY IF EXISTS "Insert profile" ON profiles;
CREATE POLICY "Insert profile" ON profiles FOR INSERT
WITH CHECK (
  (auth.uid() = id AND role = 'admin' AND no_profiles_exist())
  OR get_user_role() = 'admin'
);

-- 2. PROFILES: non-admins can never change role / active / email
CREATE OR REPLACE FUNCTION guard_profile_update() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND get_user_role() IS DISTINCT FROM 'admin' THEN
    NEW.role := OLD.role;
    NEW.active := OLD.active;
    NEW.email := OLD.email;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_guard_profile_update ON profiles;
CREATE TRIGGER trg_guard_profile_update BEFORE UPDATE ON profiles
FOR EACH ROW EXECUTE FUNCTION guard_profile_update();

-- 3. EMPLOYEES: an employee may only edit own phone/address (not salary, code, etc.)
CREATE OR REPLACE FUNCTION guard_employee_update() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_phone TEXT; v_addr TEXT;
BEGIN
  IF auth.uid() IS NOT NULL AND get_user_role() NOT IN ('admin','hr') THEN
    v_phone := NEW.phone; v_addr := NEW.address;
    NEW := OLD;
    NEW.phone := v_phone; NEW.address := v_addr; NEW.updated_at := NOW();
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_guard_employee_update ON employees;
CREATE TRIGGER trg_guard_employee_update BEFORE UPDATE ON employees
FOR EACH ROW EXECUTE FUNCTION guard_employee_update();

-- 4. ATTENDANCE: employees can no longer write rows directly; they must use the RPCs
DROP POLICY IF EXISTS "Insert attendance" ON attendance;
CREATE POLICY "Insert attendance" ON attendance FOR INSERT TO authenticated
WITH CHECK (get_user_role() IN ('admin','hr'));
DROP POLICY IF EXISTS "Update attendance" ON attendance;
CREATE POLICY "Update attendance" ON attendance FOR UPDATE TO authenticated
USING (get_user_role() IN ('admin','hr'))
WITH CHECK (get_user_role() IN ('admin','hr'));

-- 5. Distance helper (metres)
CREATE OR REPLACE FUNCTION geo_distance_m(lat1 NUMERIC, lng1 NUMERIC, lat2 NUMERIC, lng2 NUMERIC)
RETURNS NUMERIC LANGUAGE sql IMMUTABLE AS $$
  SELECT 6371000 * 2 * asin(sqrt(
    power(sin(radians((lat2 - lat1) / 2)), 2) +
    cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians((lng2 - lng1) / 2)), 2)));
$$;

-- 6. SERVER-SIDE CHECK-IN (ownership, one punch/day, settings-based lateness, geofence)
CREATE OR REPLACE FUNCTION record_check_in(p_employee_id BIGINT, p_lat NUMERIC DEFAULT NULL, p_lng NUMERIC DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_now TIMESTAMPTZ := NOW();
  v_today DATE := (NOW() AT TIME ZONE 'Asia/Karachi')::DATE;
  c RECORD; v_status TEXT := 'present'; v_dist NUMERIC; v_result JSONB;
BEGIN
  IF NOT is_user_active() THEN RAISE EXCEPTION 'Your account is not active'; END IF;
  IF NOT EXISTS (SELECT 1 FROM employees WHERE id = p_employee_id AND user_id = auth.uid() AND status = 'active') THEN
    RAISE EXCEPTION 'You can only clock in for your own active employee record';
  END IF;
  IF EXISTS (SELECT 1 FROM attendance WHERE employee_id = p_employee_id AND date = v_today) THEN
    RAISE EXCEPTION 'Check-in already recorded for today' USING ERRCODE = '23505';
  END IF;

  SELECT * INTO c FROM company WHERE id = 1;
  IF c.office_lat IS NOT NULL AND c.office_lng IS NOT NULL THEN
    IF p_lat IS NULL OR p_lng IS NULL THEN
      RAISE EXCEPTION 'Location is required. Please allow location access and try again.';
    END IF;
    v_dist := geo_distance_m(c.office_lat, c.office_lng, p_lat, p_lng);
    IF v_dist > COALESCE(c.radius, 150) THEN
      RAISE EXCEPTION 'You are % m from the office (allowed: % m)', round(v_dist), COALESCE(c.radius, 150);
    END IF;
  END IF;

  IF (v_now AT TIME ZONE 'Asia/Karachi')::TIME >
     (COALESCE(c.office_start, '09:00'::TIME) + (COALESCE(c.grace_min, 15) || ' minutes')::INTERVAL)::TIME THEN
    v_status := 'late';
  END IF;

  INSERT INTO attendance (employee_id, date, check_in, status, lat, lng)
  VALUES (p_employee_id, v_today, v_now, v_status, p_lat, p_lng)
  RETURNING jsonb_build_object('id', id, 'date', date, 'check_in', check_in, 'status', status) INTO v_result;
  RETURN v_result;
END $$;

-- 7. SERVER-SIDE CHECK-OUT
CREATE OR REPLACE FUNCTION record_check_out(p_employee_id BIGINT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_now TIMESTAMPTZ := NOW();
  v_today DATE := (NOW() AT TIME ZONE 'Asia/Karachi')::DATE;
  v_rec RECORD; v_half NUMERIC; v_hours NUMERIC; v_status TEXT; v_result JSONB;
BEGIN
  IF NOT is_user_active() THEN RAISE EXCEPTION 'Your account is not active'; END IF;
  IF NOT EXISTS (SELECT 1 FROM employees WHERE id = p_employee_id AND user_id = auth.uid()) THEN
    RAISE EXCEPTION 'You can only clock out for your own employee record';
  END IF;
  SELECT * INTO v_rec FROM attendance WHERE employee_id = p_employee_id AND date = v_today;
  IF v_rec.id IS NULL THEN RAISE EXCEPTION 'No check-in found for today'; END IF;
  IF v_rec.check_out IS NOT NULL THEN RAISE EXCEPTION 'Check-out already recorded for today' USING ERRCODE = '23505'; END IF;

  SELECT COALESCE(halfday_hours, 5) INTO v_half FROM company WHERE id = 1;
  v_hours := EXTRACT(EPOCH FROM (v_now - v_rec.check_in)) / 3600.0;
  v_status := v_rec.status;
  IF v_hours < v_half THEN v_status := 'half_day'; END IF;

  UPDATE attendance SET check_out = v_now, status = v_status WHERE id = v_rec.id
  RETURNING jsonb_build_object('id', id, 'date', date, 'check_in', check_in,
    'check_out', check_out, 'hours_worked', v_hours, 'status', status) INTO v_result;
  RETURN v_result;
END $$;

GRANT EXECUTE ON FUNCTION record_check_in(BIGINT, NUMERIC, NUMERIC) TO authenticated;
GRANT EXECUTE ON FUNCTION record_check_out(BIGINT) TO authenticated;
REVOKE EXECUTE ON FUNCTION record_check_in(BIGINT, NUMERIC, NUMERIC) FROM anon;
REVOKE EXECUTE ON FUNCTION record_check_out(BIGINT) FROM anon;


-- ############################################################################
-- PART 4/5 : upgrade_profile_fields.sql
-- ############################################################################
-- Run once in Supabase SQL Editor: richer employee records
ALTER TABLE employees ADD COLUMN IF NOT EXISTS gender TEXT CHECK (gender IN ('male','female','other'));
ALTER TABLE employees ADD COLUMN IF NOT EXISTS dob DATE;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS cnic TEXT CHECK (cnic ~ '^[0-9]{13}$');
ALTER TABLE employees ADD COLUMN IF NOT EXISTS emergency_name TEXT;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS emergency_phone TEXT;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS employment_type TEXT DEFAULT 'full_time'
  CHECK (employment_type IN ('full_time','part_time','contract','intern'));
CREATE UNIQUE INDEX IF NOT EXISTS employees_cnic_key ON employees (cnic) WHERE cnic IS NOT NULL;


-- ############################################################################
-- PART 5/5 : fix_all.sql
-- ############################################################################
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


-- ############################################################################
-- PART 5b : LEAVE GUARD (an employee can only CANCEL own leave, never approve it)
-- ############################################################################
CREATE OR REPLACE FUNCTION guard_leave_update() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND COALESCE(get_user_role(), 'employee') NOT IN ('admin', 'hr') THEN
    IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status <> 'cancelled' THEN
      RAISE EXCEPTION 'Only HR or Admin can approve or reject leaves';
    END IF;
    NEW.employee_id := OLD.employee_id;
    NEW.leave_type_id := OLD.leave_type_id;
    NEW.start_date := OLD.start_date;
    NEW.end_date := OLD.end_date;
    NEW.days := OLD.days;
    NEW.reviewed_by := OLD.reviewed_by;
    NEW.reviewed_at := OLD.reviewed_at;
    NEW.comment := OLD.comment;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_guard_leave_update ON leaves;
CREATE TRIGGER trg_guard_leave_update BEFORE UPDATE ON leaves
FOR EACH ROW EXECUTE FUNCTION guard_leave_update();


-- ############################################################################
-- PART 6/6 : SAFETY GRANTS (Supabase permissions - harmless if already granted)
-- ############################################################################
GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT ON company, leave_types TO anon;
GRANT ALL ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;

GRANT EXECUTE ON FUNCTION get_user_role()   TO anon, authenticated;
GRANT EXECUTE ON FUNCTION is_user_active()  TO anon, authenticated;
GRANT EXECUTE ON FUNCTION is_system_setup() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION no_profiles_exist() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION geo_distance_m(NUMERIC, NUMERIC, NUMERIC, NUMERIC) TO authenticated;

-- Final: refresh the API schema cache so every new table / column / function is visible
NOTIFY pgrst, 'reload schema';

-- ============================================================================
-- PART 6 : upgrade_v21
-- ============================================================================
-- ============================================================================
-- HCM LITE - UPGRADE v21   (run ONCE in Supabase > SQL Editor, safe to re-run)
-- 1) Announcements : author_role (Official / Employee badge), delete permission
-- 2) Notifications : type + link columns, automatic alerts, realtime, delete own
-- 3) Team chat     : real shared chat_messages table (all users, all devices) + realtime
-- It only ADDS things / re-creates the policies named here. No data is deleted.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. ANNOUNCEMENTS
-- ---------------------------------------------------------------------------
ALTER TABLE announcements ADD COLUMN IF NOT EXISTS author_role TEXT;

-- Fill the role for posts that already exist
UPDATE announcements a
SET author_role = p.role
FROM profiles p
WHERE a.author_role IS NULL AND a.author_id = p.id;

-- Legacy rows with no known author were posted by Admin/HR (employees could not post before)
UPDATE announcements SET author_role = 'admin' WHERE author_role IS NULL;

-- The server decides who the author is (an employee can not pretend to be Admin/HR)
CREATE OR REPLACE FUNCTION set_announcement_author()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_name TEXT;
  v_role TEXT;
BEGIN
  IF auth.uid() IS NOT NULL THEN
    SELECT name, role INTO v_name, v_role FROM profiles WHERE id = auth.uid();
    IF v_role IS NOT NULL THEN
      NEW.author_id := auth.uid();
      NEW.author_role := v_role;
      NEW.author_name := COALESCE(v_name, NEW.author_name);
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_set_announcement_author ON announcements;
CREATE TRIGGER trg_set_announcement_author
BEFORE INSERT ON announcements
FOR EACH ROW EXECUTE FUNCTION set_announcement_author();

-- Delete: Admin and HR can delete any post, an employee can delete only their own post
DROP POLICY IF EXISTS "Delete announcements" ON announcements;
CREATE POLICY "Delete announcements" ON announcements FOR DELETE TO authenticated
USING (get_user_role() IN ('admin', 'hr') OR author_id = auth.uid());

-- ---------------------------------------------------------------------------
-- 2. NOTIFICATIONS
-- ---------------------------------------------------------------------------
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS type TEXT NOT NULL DEFAULT 'info';
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS link TEXT;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS is_read BOOLEAN DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS notifications_user_created_idx ON notifications (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS notifications_user_unread_idx ON notifications (user_id) WHERE is_read = FALSE;

DROP POLICY IF EXISTS "Delete own notifications" ON notifications;
CREATE POLICY "Delete own notifications" ON notifications FOR DELETE TO authenticated
USING (user_id = auth.uid());

-- 2a. New announcement / post  ->  everyone (except the author) gets an alert
CREATE OR REPLACE FUNCTION notify_on_announcement()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO notifications (user_id, message, type, link)
  SELECT p.id,
         CASE WHEN COALESCE(NEW.author_role, 'admin') IN ('admin', 'hr')
              THEN 'New official announcement: ' || NEW.title
              ELSE 'New post from ' || COALESCE(NEW.author_name, 'a colleague') || ': ' || NEW.title
         END,
         'announcement', 'announcements.html'
  FROM profiles p
  WHERE p.active IS DISTINCT FROM FALSE
    AND p.id IS DISTINCT FROM NEW.author_id;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_announcement ON announcements;
CREATE TRIGGER trg_notify_announcement
AFTER INSERT ON announcements
FOR EACH ROW EXECUTE FUNCTION notify_on_announcement();

-- 2b. New leave application  ->  Admin and HR get an alert
CREATE OR REPLACE FUNCTION notify_on_leave_request()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_name TEXT;
  v_uid UUID;
BEGIN
  SELECT name, user_id INTO v_name, v_uid FROM employees WHERE id = NEW.employee_id;
  INSERT INTO notifications (user_id, message, type, link)
  SELECT p.id,
         COALESCE(v_name, 'An employee') || ' applied for ' || NEW.days || ' day(s) of leave ('
           || NEW.start_date || ' to ' || NEW.end_date || '). Review pending.',
         'leave', 'leave.html'
  FROM profiles p
  WHERE p.role IN ('admin', 'hr')
    AND p.active IS DISTINCT FROM FALSE
    AND p.id IS DISTINCT FROM v_uid;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_leave_request ON leaves;
CREATE TRIGGER trg_notify_leave_request
AFTER INSERT ON leaves
FOR EACH ROW EXECUTE FUNCTION notify_on_leave_request();

-- 2c. New attendance correction request  ->  Admin and HR get an alert
CREATE OR REPLACE FUNCTION notify_on_correction_request()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_name TEXT;
  v_uid UUID;
BEGIN
  SELECT name, user_id INTO v_name, v_uid FROM employees WHERE id = NEW.employee_id;
  INSERT INTO notifications (user_id, message, type, link)
  SELECT p.id,
         COALESCE(v_name, 'An employee') || ' requested an attendance correction for ' || NEW.date || '.',
         'attendance', 'attendance.html'
  FROM profiles p
  WHERE p.role IN ('admin', 'hr')
    AND p.active IS DISTINCT FROM FALSE
    AND p.id IS DISTINCT FROM v_uid;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_correction ON corrections;
CREATE TRIGGER trg_notify_correction
AFTER INSERT ON corrections
FOR EACH ROW EXECUTE FUNCTION notify_on_correction_request();

-- ---------------------------------------------------------------------------
-- 3. TEAM CHAT  (shared between all users and devices)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS chat_messages (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    channel TEXT NOT NULL CHECK (channel IN ('general', 'hr-helpdesk', 'attendance-payroll')),
    sender_id UUID NOT NULL DEFAULT auth.uid() REFERENCES profiles(id) ON DELETE CASCADE,
    sender_name TEXT NOT NULL,
    sender_role TEXT NOT NULL DEFAULT 'employee',
    body TEXT NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 1000),
    created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS chat_messages_channel_created_idx ON chat_messages (channel, created_at DESC);

ALTER TABLE chat_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Read chat messages" ON chat_messages;
CREATE POLICY "Read chat messages" ON chat_messages FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Send chat messages" ON chat_messages;
CREATE POLICY "Send chat messages" ON chat_messages FOR INSERT TO authenticated
WITH CHECK (sender_id = auth.uid());

DROP POLICY IF EXISTS "Admin delete chat messages" ON chat_messages;
CREATE POLICY "Admin delete chat messages" ON chat_messages FOR DELETE TO authenticated
USING (get_user_role() = 'admin' OR sender_id = auth.uid());

-- The server stamps the real name and role (nobody can send as someone else)
CREATE OR REPLACE FUNCTION set_chat_sender()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_name TEXT;
  v_role TEXT;
BEGIN
  SELECT name, role INTO v_name, v_role FROM profiles WHERE id = auth.uid();
  IF v_role IS NOT NULL THEN
    NEW.sender_id := auth.uid();
    NEW.sender_name := COALESCE(v_name, NEW.sender_name);
    NEW.sender_role := v_role;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_set_chat_sender ON chat_messages;
CREATE TRIGGER trg_set_chat_sender
BEFORE INSERT ON chat_messages
FOR EACH ROW EXECUTE FUNCTION set_chat_sender();

-- ---------------------------------------------------------------------------
-- 4. REALTIME (live chat + live notifications)
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE chat_messages;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE notifications;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';

-- ============================================================================
-- PART 7 : employee_post_announcements
-- ============================================================================
-- Allow EMPLOYEES to post announcements too (admin and HR can already).
-- Run once: Supabase > SQL Editor > paste > Run.
-- Nobody gets edit / delete rights from this; viewing is unchanged.

DROP POLICY IF EXISTS "Admin and HR create announcements" ON announcements;
DROP POLICY IF EXISTS "Staff create announcements" ON announcements;
CREATE POLICY "Staff create announcements" ON announcements FOR INSERT TO authenticated
WITH CHECK (get_user_role() IN ('admin', 'hr', 'employee'));

-- ============================================================================
-- PART 8 : fix_announcement_delete
-- ============================================================================
-- Sirf announcements DELETE chalane ke liye (chhota, safe, dobara chalane mein bhi theek)
-- Admin/HR kisi bhi post ko, employee sirf apni post ko delete kar sakta hai.
DROP POLICY IF EXISTS "Delete announcements" ON announcements;
CREATE POLICY "Delete announcements" ON announcements FOR DELETE TO authenticated
USING (get_user_role() IN ('admin', 'hr') OR author_id = auth.uid());

NOTIFY pgrst, 'reload schema';

-- ============================================================================
-- PART 9 : upgrade_v24
-- ============================================================================
-- HCM Lite v24 - run ONCE in Supabase > SQL Editor BEFORE using the new payroll.
-- Attendance Timing Policy makes deduction days fractional (late minutes), so these
-- payslip columns must be NUMERIC. Safe to run many times; no data is lost.
ALTER TABLE payslips ALTER COLUMN absent_days TYPE NUMERIC USING absent_days::NUMERIC;
ALTER TABLE payslips ALTER COLUMN unpaid_days TYPE NUMERIC USING unpaid_days::NUMERIC;
ALTER TABLE payslips ALTER COLUMN half_days   TYPE NUMERIC USING half_days::NUMERIC;

-- ============================================================================
-- PART 10 : upgrade_v25
-- ============================================================================
-- HCM Lite v25 - Auto Check-Out at 6:30 PM (Pakistan time)
-- Supabase > SQL Editor mein EK BAAR chalao. Dobara chalane se koi nuqsan nahi.
-- Sirf attendance ka check-out badalta hai; baqi kuch change nahi.

-- ===== 1. Auto check-out function =====
-- Jis ka check_in hai magar check_out nahi, aur 6:30 PM guzar chuka hai, uska check_out 6:30 PM laga deta hai
CREATE OR REPLACE FUNCTION auto_checkout_overdue()
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_half NUMERIC;
  v_count INTEGER;
BEGIN
  SELECT COALESCE(halfday_hours, 5) INTO v_half FROM company WHERE id = 1;

  UPDATE attendance a
  SET check_out = GREATEST(a.check_in, ((a.date + TIME '18:30') AT TIME ZONE 'Asia/Karachi')),
      status = CASE
        WHEN EXTRACT(EPOCH FROM (GREATEST(a.check_in, ((a.date + TIME '18:30') AT TIME ZONE 'Asia/Karachi')) - a.check_in)) / 3600.0 < COALESCE(v_half, 5)
          THEN 'half_day'
        ELSE a.status
      END
  WHERE a.check_in IS NOT NULL
    AND a.check_out IS NULL
    AND NOW() >= ((a.date + TIME '18:30') AT TIME ZONE 'Asia/Karachi');

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END $$;

GRANT EXECUTE ON FUNCTION auto_checkout_overdue() TO authenticated;
REVOKE EXECUTE ON FUNCTION auto_checkout_overdue() FROM anon;

-- ===== 2. Manual check-out restrict: 6:30 PM ke baad bhi time 6:30 PM hi lagega =====
CREATE OR REPLACE FUNCTION record_check_out(p_employee_id BIGINT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_today DATE := (NOW() AT TIME ZONE 'Asia/Karachi')::DATE;
  v_now TIMESTAMPTZ;
  v_rec RECORD; v_half NUMERIC; v_hours NUMERIC; v_status TEXT; v_result JSONB;
BEGIN
  IF NOT is_user_active() THEN RAISE EXCEPTION 'Your account is not active'; END IF;
  IF NOT EXISTS (SELECT 1 FROM employees WHERE id = p_employee_id AND user_id = auth.uid()) THEN
    RAISE EXCEPTION 'You can only clock out for your own employee record';
  END IF;
  SELECT * INTO v_rec FROM attendance WHERE employee_id = p_employee_id AND date = v_today;
  IF v_rec.id IS NULL THEN RAISE EXCEPTION 'No check-in found for today'; END IF;
  IF v_rec.check_out IS NOT NULL THEN RAISE EXCEPTION 'Check-out already recorded for today' USING ERRCODE = '23505'; END IF;

  -- 6:30 PM se zyada nahi
  v_now := GREATEST(v_rec.check_in, LEAST(NOW(), ((v_today + TIME '18:30') AT TIME ZONE 'Asia/Karachi')));

  SELECT COALESCE(halfday_hours, 5) INTO v_half FROM company WHERE id = 1;
  v_hours := EXTRACT(EPOCH FROM (v_now - v_rec.check_in)) / 3600.0;
  v_status := v_rec.status;
  IF v_hours < v_half THEN v_status := 'half_day'; END IF;

  UPDATE attendance SET check_out = v_now, status = v_status WHERE id = v_rec.id
  RETURNING jsonb_build_object('id', id, 'date', date, 'check_in', check_in,
    'check_out', check_out, 'hours_worked', v_hours, 'status', status) INTO v_result;
  RETURN v_result;
END $$;

GRANT EXECUTE ON FUNCTION record_check_out(BIGINT) TO authenticated;
REVOKE EXECUTE ON FUNCTION record_check_out(BIGINT) FROM anon;

-- ===== 3. (Optional) Har roz 6:30 PM khud chalne ke liye pg_cron =====
-- Supabase > Database > Extensions > pg_cron ON karo, phir yeh 2 lines chalao.
-- 13:30 UTC = 6:30 PM Pakistan. Bina cron ke bhi page kholne par check-out lag jata hai.
-- CREATE EXTENSION IF NOT EXISTS pg_cron;
-- SELECT cron.schedule('auto-checkout-630pm', '30 13 * * *', $$SELECT auto_checkout_overdue()$$);
