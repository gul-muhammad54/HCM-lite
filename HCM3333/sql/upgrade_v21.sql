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
