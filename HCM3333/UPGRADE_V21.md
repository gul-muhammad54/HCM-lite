# HCM Lite - Upgrade v21 (kya badla, kaise chalana hai)

Sirf neeche likhi files badli hain. Design / baaki pages / baaki logic ko haath nahi lagaya.
Purana (before) version alag zip mein hai: hcm-20-before-upgrade.zip

## Ek baar karna hai
1. Supabase > SQL Editor > `sql/upgrade_v21.sql` paste karo > Run (dobara chalane mein bhi safe hai).
2. Site par hard refresh (Ctrl+Shift+R).

## 0. Dashboard chat (screenshot wala masla) - FIX
- Asli wajah: dashboard.html mein `<p id="welcomeDescription">` comment out hai, lekin js/dashboard.js usme text likhta tha. Null par error aata tha aur poora `initDashboard` ruk jata tha, isliye chat (tabs, chips, send) kabhi start hi nahi hota tha.
- Fix (js/dashboard.js): welcomeDescription null-safe + dashboard ke steps aur chat start alag alag try/catch mein, taake ek hissa fail ho to chat phir bhi chale.
- js/dashboard-modern.js: pichli upgrade ki ek galti (`syncBell` ka bacha hua call) hata di.

## 1. Announcements
- Har post par badge: **Official · Admin / Official · HR** ya **Employee Post** (server khud role set karta hai, koi fake nahi kar sakta).
- Grey **Delete** button: Admin/HR kisi bhi post ko, employee sirf apni post ko delete kar sakta hai (confirm popup + audit log).
- Files: js/announcements.js, css/announcements.css

## 2. Chatbots
- Team Chat: pehle sirf apne browser (localStorage) mein thi, doosre user ko nazar nahi aati thi. Ab Supabase table `chat_messages` + realtime: sab users/devices par live. Table na ho to purane mode par chalti hai ("Offline mode" status dikhata hai).
- Unread badge asli hai (pehle hamesha "3" tha). Messages escape hote hain (script injection band).
- AI Assistant (naya js/assistant.js): Gemini + live company data + user ka apna data. Gemini na chale to built-in jawab:
  meri leave balance, meri attendance, meri payslip, holidays, pending approvals (HR/Admin), who is late/on leave (HR/Admin),
  office rules, salary/tax calculator ("tax for basic 100000"), how-to guides. English + Roman Urdu keywords.
- js/gemini.js: timeout, retry, model fallback (2.5-flash > 2.0-flash > flash-latest), Gemini 2.5 ke "thinking tokens" ki wajah se khali jawab ka masla fix, aur fail hone ki wajah (Admin/HR ko chat mein, sab ko browser console mein).
- Files: js/chat.js, js/assistant.js (new), js/gemini.js, js/home.js, css/chat.css

## 3. System notifications
- Har page ke navbar mein bell (dashboard mein pehle wali bell): unread count, panel (All / Unread), "Mark all as read", click par related page khulta hai, X se remove, Today/Yesterday grouping.
- Live: naya notification aate hi toast + count update (realtime, 60s polling backup). Tab hidden ho to optional desktop alert.
- Automatic alerts (database triggers): naya announcement/post > sab ko; leave apply > Admin/HR ko; attendance correction request > Admin/HR ko.
  Pehle se maujood alerts (leave decision, correction decision, payroll finalize) ab type + link ke saath jaate hain.
- Files: js/notifications.js (new), css/notifications.css (new), js/common.js, js/dashboard.js, js/dashboard-modern.js, js/leave.js, js/attendance.js, js/payroll.js

## Dhyan do
- `js/gemini.js` mein Gemini API key browser mein khuli hoti hai (jo bhi site kholega dekh sakta hai). Google AI Studio / Cloud Console mein key ko apni site ke domain tak restrict karo, ya naya key banao.
- #hr-helpdesk channel sab staff ko nazar aata hai (private nahi). Agar private chahiye to batao.
