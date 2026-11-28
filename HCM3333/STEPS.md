# HCM Lite - Step by step (pehli baar se)

## 0. Supabase mein (sirf ek baar)
1. Supabase > Authentication > Sign In / Providers > Email: "Confirm email" OFF karo.
2. SQL Editor mein ye files isi order mein Run karo:
   sql/tables_and_functions.sql > sql/policies.sql > sql/upgrade_security.sql > sql/upgrade_profile_fields.sql > sql/fix_all.sql
   (agar pehle chala chuke ho to sirf sql/fix_all.sql dobara chalao)
3. js/credential.js mein apna SUPABASE_URL aur anon key check karo.
4. Site Live Server se kholo (index.html).

## 1. ADMIN (pehla account)
1. index.html kholo: pehle Home page khulta hai. "Sign In" ya "Access Portal" dabao; company nahi bani hogi to khud setup.html khulta hai.
2. Company name, Admin ka naam, email, password likho > "Initialize Company".
3. Ab Supabase > Authentication > Sign In / Providers mein "Allow new users to sign up" OFF kar do.
4. login.html > tab "HR & Admin" > email + password se sign in.
5. More > Company Setup: office timing, grace, office location + radius, Departments, Designations, Leave types, Holidays.
6. More > HR Logins > "+ Create HR Account": naam + email > popup mein Temporary password aata hai (sirf ek baar) > "Copy & close" > email + password HR ko do.
7. Admin HR Logins page par HR aur Employee dono ke login Deactivate/Activate aur Reset Password kar sakta hai.
   Reset Password: naya temporary password likho > Save > wo password user ko do (wo pehli sign-in par badlega).
8. Admin payroll Finalize karta hai, Audit Log dekhta hai.

## 2. HR
1. login.html > tab "HR & Admin" > email + Admin ka diya temporary password.
2. Khud ba khud change.html khulta hai > naya permanent password rakho > Save.
3. Employees > "+ Register Employee": code, naam, email, department, designation, join date, basic salary > Save.
4. Popup mein Temporary password aata hai (sirf ek baar) > Copy > employee ko email + password do.
5. HR ke kaam: attendance board, leave approve/reject, payroll draft ("Calculate / Draft Run"), announcements.

## 3. EMPLOYEE
1. login.html > tab "Employee" > email + HR ka diya temporary password.
2. change.html par naya password rakho.
3. Attendance > Check in / Check out. Leave > Apply. Payroll > apni payslip. My Profile > phone, address, emergency contact.

## Password bhool jaye to
- Login page > "Forgot password?" (email link, Supabase email chalni chahiye) ya Admin > HR Logins > Reset Password.

## Agar HR Logins / Register par error aaye
- sql/fix_all.sql Run kiya hua ho. Edge Function deploy karna zaroori nahi; website SQL function khud use karti hai.
