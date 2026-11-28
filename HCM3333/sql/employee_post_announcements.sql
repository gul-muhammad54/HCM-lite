-- Allow EMPLOYEES to post announcements too (admin and HR can already).
-- Run once: Supabase > SQL Editor > paste > Run.
-- Nobody gets edit / delete rights from this; viewing is unchanged.

DROP POLICY IF EXISTS "Admin and HR create announcements" ON announcements;
DROP POLICY IF EXISTS "Staff create announcements" ON announcements;
CREATE POLICY "Staff create announcements" ON announcements FOR INSERT TO authenticated
WITH CHECK (get_user_role() IN ('admin', 'hr', 'employee'));
