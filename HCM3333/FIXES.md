# HCM Lite - Fix Pack (what was changed)

Nothing in the design was touched: no colours, no CSS, no layout changes.
Changed files: js/announcements.js, js/audit.js, js/common.js, js/employees.js, js/leave.js, js/profile.js,
profile.html (3 read-only fields + 2 emergency-contact fields, existing classes only) and the new sql/fix_all.sql.

## Do this once
1. Supabase > SQL Editor > paste `sql/fix_all.sql` > Run.   (fixes 1, 3, 4, 5, 6 on the database side)
2. Hard refresh the site (Ctrl+Shift+R).

## Optional: deploy the Edge Function (recommended, more secure)
Supabase > Edge Functions > Deploy a new function > Via Editor > name `create-user`,
paste `supabase/functions/create-user/index.ts`, Deploy.
If it is not deployed, the website automatically uses the SQL function `create_managed_user` instead.

## The 6 problems
1. Announcement: DB had no `author_id` column -> SQL adds it + reloads schema cache; JS also retries without it.
2. Register Employee: CNIC input is commented out in employees.html, so `empCnic` was null and the click crashed -> made null-safe.
3. + Create HR Account: Edge Function `create-user` was not deployed -> automatic SQL fallback added.
4. Submit Application: silent failures now show a message, errors are no longer ignored, saved row is verified; default leave types seeded if empty.
5. Audit log: insert errors were swallowed and refresh gave no feedback -> errors shown, refresh shows "Updated hh:mm:ss", auto-refresh every 20 s.
6. Profile: box was hidden for admin/HR, join query failures left it blank, saved rows were not verified, new fields were not shown -> fixed.

## 7. Payroll (added)
- Payslip save errors were ignored (screen said "Draft Generated" but nothing was saved) -> errors are now shown.
- Payslips now store basic + per_day_salary; the run totals (gross/deductions/tax/net) are saved so "Total Net Payout" is correct.
- created_by / finalized_by are recorded; a month with no run shows an empty list instead of other months.
- sql/fix_all.sql adds any missing payroll columns, the unique (run_id, employee_id) key and the policies.

## 8. Authentication (brief ke mutabiq)
- HR Logins page: "Reset Password" ab asli password badalta hai (SQL function admin_reset_password, sirf admin), user ko dobara change karna parta hai aur purane sessions band ho jate hain.
- HR Logins page ab HR ke saath Employee logins bhi dikhata hai (role badge ke saath): Admin kisi bhi login ko Deactivate/Activate/Reset kar sakta hai.
- Audit log: koi user sirf apne naam se entry likh sakta hai (forged actor band).
- Abhi bhi baqi: "must change password" ka check sirf browser mein hai (server par nahi).
- Dekho STEPS.md: admin / HR / employee step by step.

## 9. Entry flow
- index.html now opens home.html first. Home > Sign In / Access Portal > login.html (which sends a fresh install to setup.html and signed-in users to the dashboard).
