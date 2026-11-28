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
