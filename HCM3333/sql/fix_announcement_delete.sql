-- Sirf announcements DELETE chalane ke liye (chhota, safe, dobara chalane mein bhi theek)
-- Admin/HR kisi bhi post ko, employee sirf apni post ko delete kar sakta hai.
DROP POLICY IF EXISTS "Delete announcements" ON announcements;
CREATE POLICY "Delete announcements" ON announcements FOR DELETE TO authenticated
USING (get_user_role() IN ('admin', 'hr') OR author_id = auth.uid());

NOTIFY pgrst, 'reload schema';
