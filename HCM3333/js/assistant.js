// ============================================================================
// HCM Lite - AI HR Assistant engine (used by the chat drawer, dashboard chat and home page)
//  1) Gemini (cloud AI) with live company data + the signed-in user's own data
//  2) If Gemini is unavailable: smart built-in answers from the database
//     (English + Roman Urdu keywords, role aware, personal balances, salary calculator)
// All data access goes through Row Level Security, so people only get what they may see.
// ============================================================================

import { askGemini, buildLiveContext, isGeminiReady, getLastAiError } from "./gemini.js";
import { getToday, formatTime, calculateTaxMonthly } from "./common.js";

const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = (n) => "PKR " + Math.round(Number(n) || 0).toLocaleString("en-US");
const has = (q, words) => words.some((w) => q.includes(w));
const isManagerRole = (profile) => !!profile && (profile.role === "admin" || profile.role === "hr");
const isRomanUrdu = (q) => /\b(meri|mera|mere|kitn[ai]|kya|hai|hain|ka|ki|ke|kon|kaun|aaj|chutti|chhutti|tankhwah|tankhah|hazri|batao|bata|dikhao|kab|kaise|nahi|mujhe|lagao|karna)\b/.test(q);
const tr = (q, en, ur) => (isRomanUrdu(q) ? ur : en);

// ---------- who is asking (cached per profile) ----------
let meCache = { uid: null, emp: null };
const getMyEmployee = async (supabase, profile) => {
  if (!profile) return null;
  if (meCache.uid === profile.id) return meCache.emp;
  let emp = null;
  try {
    const { data } = await supabase.from("employees").select("id, name, code, basic, join_date").eq("user_id", profile.id).maybeSingle();
    emp = data || null;
  } catch (e) {}
  meCache = { uid: profile.id, emp };
  return emp;
};

const yearStart = () => getToday().substring(0, 4) + "-01-01";
const monthStart = () => getToday().substring(0, 7) + "-01";

// ---------- data helpers ----------
const leaveBalances = async (supabase, emp) => {
  const [{ data: types }, { data: used }, { data: pending }] = await Promise.all([
    supabase.from("leave_types").select("id, name, quota").order("id"),
    supabase.from("leaves").select("leave_type_id, days").eq("employee_id", emp.id).eq("status", "approved").gte("start_date", yearStart()),
    supabase.from("leaves").select("id, days, start_date, end_date").eq("employee_id", emp.id).eq("status", "pending")
  ]);
  const usedMap = {};
  (used || []).forEach((l) => { usedMap[l.leave_type_id] = (usedMap[l.leave_type_id] || 0) + Number(l.days); });
  return {
    rows: (types || []).map((t) => {
      const u = usedMap[t.id] || 0;
      return { name: t.name, quota: t.quota, used: u, left: t.quota === null ? null : Math.max(0, Number(t.quota) - u) };
    }),
    pending: pending || []
  };
};

const attendanceMonth = async (supabase, emp) => {
  const { data } = await supabase
    .from("attendance")
    .select("date, status, check_in, check_out")
    .eq("employee_id", emp.id)
    .gte("date", monthStart())
    .order("date", { ascending: false });
  const rows = data || [];
  const counts = {};
  rows.forEach((r) => { counts[r.status] = (counts[r.status] || 0) + 1; });
  return { rows, counts, today: rows.find((r) => r.date === getToday()) || null };
};

const latestPayslip = async (supabase, emp) => {
  const { data } = await supabase
    .from("payslips")
    .select("*, payroll_runs(month, status)")
    .eq("employee_id", emp.id)
    .order("created_at", { ascending: false })
    .limit(1);
  return (data && data[0]) || null;
};

// Short text about the signed-in user for the cloud AI
const personalContext = async (supabase, profile) => {
  if (!profile) return "";
  const lines = [`Name: ${profile.name}`, `Role: ${profile.role}`];
  try {
    const emp = await getMyEmployee(supabase, profile);
    if (emp) {
      lines.push(`Employee code: ${emp.code}, joined ${emp.join_date}`);
      try {
        const b = await leaveBalances(supabase, emp);
        lines.push("Own leave balance this year: " + b.rows.map((r) => `${r.name} ${r.left === null ? "unlimited" : r.left + "/" + r.quota + " left"}`).join(", "));
        lines.push(`Own pending leave requests: ${b.pending.length}`);
      } catch (e) {}
      try {
        const a = await attendanceMonth(supabase, emp);
        const c = Object.entries(a.counts).map(([k, v]) => `${k}=${v}`).join(", ") || "no records yet";
        lines.push(`Own attendance this month: ${c}`);
        lines.push(`Own attendance today: ${a.today ? a.today.status + (a.today.check_in ? " (in " + formatTime(a.today.check_in) + ")" : "") : "not checked in yet"}`);
      } catch (e) {}
      try {
        const p = await latestPayslip(supabase, emp);
        if (p) lines.push(`Own latest payslip (${p.payroll_runs?.month || "-"}, ${p.payroll_runs?.status || "-"}): gross ${money(p.gross)}, deductions ${money(p.deductions)}, tax ${money(p.tax)}, net ${money(p.net)}`);
      } catch (e) {}
    }
    if (isManagerRole(profile)) {
      try {
        const { count: pend } = await supabase.from("leaves").select("id", { count: "exact", head: true }).eq("status", "pending");
        const { count: heads } = await supabase.from("employees").select("id", { count: "exact", head: true }).eq("status", "active");
        lines.push(`Company: ${heads ?? "?"} active employees, ${pend ?? "?"} pending leave requests`);
      } catch (e) {}
    }
    try {
      const { data: hol } = await supabase.from("holidays").select("name, date").gte("date", getToday()).order("date").limit(3);
      if (hol && hol.length) lines.push("Upcoming holidays: " + hol.map((h) => `${h.name} (${h.date})`).join(", "));
    } catch (e) {}
  } catch (e) {}
  return lines.join("\n");
};

// ---------- built-in answers ----------
const list = (items) => items.map((i) => `• ${i}`).join("<br/>");

const answerLocal = async (supabase, profile, question) => {
  const q = question.toLowerCase().replace(/\s+/g, " ").trim();
  const manager = isManagerRole(profile);
  const me = () => getMyEmployee(supabase, profile);
  const needLogin = `Please sign in first so I can look at your own records.`;
  const mine = has(q, ["my ", " me ", "mine", "meri", "mera", "mere", "mujhe", "main "]) || q.startsWith("my") ;

  // 1. greetings / thanks
  if (/^(hi|hello|hey|salam|assalam|aoa|good (morning|afternoon|evening))\b/.test(q)) {
    const first = profile?.name ? profile.name.split(" ")[0] : "there";
    return `Hello ${esc(first)}! 👋 I can check <b>your leave balance</b>, <b>attendance</b>, <b>payslip</b>, office rules, holidays${manager ? ", pending approvals and who is absent today" : ""}. What do you need?`;
  }
  if (/\b(thanks|thank you|shukriya|shukria|jazak)/.test(q)) return `You're welcome! 😊 Ask me anything else about HR, leave, attendance or payroll.`;

  // 2. salary calculator: "salary 100000 tax", "basic 80000 net salary"
  const num = (q.replace(/,/g, "").match(/(\d{4,9})/) || [])[1];
  if (num && has(q, ["basic", "salary", "tankhwah", "tankhah", "tax", "net", "gross"]) && has(q, ["tax", "net", "gross", "calculate", "kitna", "kitni", "take home", "in hand"])) {
    const basic = Number(num);
    const gross = basic * 1.5;
    const tax = calculateTaxMonthly(gross);
    return `<b>Salary estimate for basic ${money(basic)}:</b><br/>${list([
      `Gross (1.5 × Basic): <b>${money(gross)}</b>`,
      `Monthly income tax: <b>${money(tax)}</b>`,
      `Net before attendance deductions: <b>${money(gross - tax)}</b>`,
      `Per-day rate (Gross ÷ 22): ${money(gross / 22)}`
    ])}<br/><small>Absent, unpaid and half-day deductions are applied on top when payroll is run.</small>`;
  }

  // 3. my leave balance / status
  if (has(q, ["leave", "chutti", "chhutti", "leaves"]) && (mine || has(q, ["balance", "left", "remaining", "bacha", "baqi", "kitni"])) && !has(q, ["today", "aaj", "who", "kon", "kaun"])) {
    if (!profile) return needLogin;
    const emp = await me();
    if (!emp) return `I could not find an employee record linked to your login, so there is no personal leave balance to show.`;
    const b = await leaveBalances(supabase, emp);
    const rows = b.rows.map((r) => `<b>${esc(r.name)}:</b> ${r.left === null ? "Unlimited" : `${r.left} of ${r.quota} days left`} <small>(used ${r.used})</small>`);
    const pend = b.pending.length ? `<br/>⏳ You have <b>${b.pending.length}</b> pending request(s): ${b.pending.map((p) => `${p.start_date} → ${p.end_date}`).join("; ")}.` : "";
    return `<b>${tr(q, "Your leave balance for this year:", "Aap ki is saal ki leave balance:")}</b><br/>${list(rows)}${pend}`;
  }

  // 4. my attendance
  if (has(q, ["attendance", "hazri", "check in", "checked in", "punch", "check-in"]) && (mine || has(q, ["this month", "is mahine", "today", "aaj"])) && !has(q, ["correction", "forgot", "missed"])) {
    if (!profile) return needLogin;
    const emp = await me();
    if (!emp) return `I could not find an employee record linked to your login.`;
    const a = await attendanceMonth(supabase, emp);
    const label = { present: "Present", late: "Late", half_day: "Half-day", absent: "Absent", on_leave: "On leave", missing_checkout: "Missing check-out" };
    const parts = Object.entries(a.counts).map(([k, v]) => `${label[k] || k}: <b>${v}</b>`);
    const today = a.today
      ? `Today: <b>${esc(label[a.today.status] || a.today.status)}</b>${a.today.check_in ? ` (in ${formatTime(a.today.check_in)}${a.today.check_out ? ", out " + formatTime(a.today.check_out) : ""})` : ""}`
      : `Today: <b>not checked in yet</b>`;
    return `<b>${tr(q, "Your attendance this month:", "Aap ki is mahine ki hazri:")}</b><br/>${today}<br/>${parts.length ? list(parts) : "No attendance records this month yet."}`;
  }

  // 5. my payslip
  if (has(q, ["payslip", "pay slip", "my salary", "meri salary", "meri tankhwah", "mera salary", "voucher"]) && !has(q, ["formula", "calculate"])) {
    if (!profile) return needLogin;
    const emp = await me();
    if (!emp) return `I could not find an employee record linked to your login.`;
    const p = await latestPayslip(supabase, emp);
    if (!p) return `No payslip has been generated for you yet. Once HR runs payroll it will appear on the <b>Payroll</b> page.`;
    return `<b>Latest payslip (${esc(p.payroll_runs?.month || "-")}${p.payroll_runs?.status ? ", " + esc(p.payroll_runs.status) : ""}):</b><br/>${list([
      `Gross: ${money(p.gross)}`, `Deductions: ${money(p.deductions)}`, `Income tax: ${money(p.tax)}`, `<b>Net pay: ${money(p.net)}</b>`
    ])}<br/>Open the <b>Payroll</b> page to print the voucher.`;
  }

  // 6. holidays
  if (has(q, ["holiday", "holidays", "public holiday", "chutti kab", "eid", "next off"])) {
    const { data } = await supabase.from("holidays").select("name, date").gte("date", getToday()).order("date").limit(5);
    if (!data || !data.length) return `There are no upcoming public holidays on the calendar.`;
    return `<b>Upcoming public holidays:</b><br/>${list(data.map((h) => `${esc(h.name)} — ${h.date}`))}`;
  }

  // 7. manager-only company questions
  if (has(q, ["pending", "approval", "to approve"]) && has(q, ["leave", "request", "approvals"])) {
    if (!manager) return `Pending approvals are visible to HR and Admin only. You can see your own requests on the <b>Leave</b> page.`;
    const { data } = await supabase.from("leaves").select("days, start_date, end_date, employees(name)").eq("status", "pending").order("created_at", { ascending: false }).limit(8);
    if (!data || !data.length) return `✅ No pending leave requests right now.`;
    return `<b>${data.length} pending leave request(s):</b><br/>${list(data.map((l) => `${esc(l.employees?.name || "Staff")} — ${l.days} day(s), ${l.start_date} → ${l.end_date}`))}<br/>Review them on the <b>Leave</b> page.`;
  }
  if (has(q, ["how many employees", "headcount", "total employees", "kitne employees", "staff count", "how many staff"])) {
    if (!manager) return `Company headcount is visible to HR and Admin only.`;
    const { count } = await supabase.from("employees").select("id", { count: "exact", head: true }).eq("status", "active");
    return `There are <b>${count ?? 0}</b> active employees in the company.`;
  }
  if (has(q, ["on leave", "leave today", "who is absent", "absent today", "who is off", "chutti par", "kon chutti"])) {
    if (!manager) return `Who is absent today is visible to HR and Admin only. You can see your own attendance by asking <i>"my attendance"</i>.`;
    const today = getToday();
    const { data: onLeave } = await supabase.from("leaves").select("days, employees(name), leave_types(name)").eq("status", "approved").lte("start_date", today).gte("end_date", today);
    if (!onLeave || !onLeave.length) return `🎉 No team members are on approved leave today (${today}).`;
    return `<b>${onLeave.length} on approved leave today (${today}):</b><br/>${list(onLeave.map((l) => `${esc(l.employees?.name || "Staff")} — ${esc(l.leave_types?.name || "Leave")} (${l.days} days)`))}`;
  }
  if (has(q, ["late today", "who is late", "who came late", "late arrivals", "late aaj", "late comers"])) {
    if (!manager) return `Late arrivals of the team are visible to HR and Admin only.`;
    const today = getToday();
    const { data: late } = await supabase.from("attendance").select("check_in, employees(name)").eq("date", today).eq("status", "late");
    if (!late || !late.length) return `✨ Zero late arrivals recorded today (${today}).`;
    return `<b>${late.length} late arrival(s) today:</b><br/>${list(late.map((a) => `${esc(a.employees?.name || "Staff")} — in at ${formatTime(a.check_in)}`))}`;
  }

  // 8. policies
  if (has(q, ["timing", "office hours", "grace", "half day", "half-day", "halfday", "kitne baje", "office time", "working days", "weekend"])) {
    let c = null;
    try { ({ data: c } = await supabase.from("company").select("*").eq("id", 1).maybeSingle()); } catch (e) {}
    const start = c?.office_start ? String(c.office_start).slice(0, 5) : "09:00";
    const grace = c?.grace_min ?? 15;
    const half = c?.halfday_hours ?? 5;
    return `<b>Office timings & attendance rules:</b><br/>${list([
      `Office starts at <b>${start}</b>; grace period <b>${grace} min</b> (after that you are marked <code>LATE</code>)`,
      `Working under <b>${half} hours</b> in a day is a <code>HALF-DAY</code>`,
      `Working days: Monday – Friday (Saturday & Sunday off)`,
      `Check-in is allowed only within the office location radius${c?.radius ? " (" + c.radius + " m)" : ""}`
    ])}`;
  }
  if (has(q, ["quota", "leave type", "leave policy", "kitni chutti", "annual leave", "sick leave", "casual leave", "leaves allowed"])) {
    const { data: types } = await supabase.from("leave_types").select("*").order("id");
    return `<b>Leave quotas (per year):</b><br/>${list((types || []).map((t) => `${esc(t.name)}: <b>${t.quota === null ? "Unlimited" : t.quota + " days"}</b>`))}<br/><small>Saturdays, Sundays and public holidays are not counted. Overlapping dates or going over quota is rejected.</small>`;
  }
  if (has(q, ["payroll", "tax", "deduct", "gross", "net salary", "formula", "per day", "slab"])) {
    return `<b>Payroll & tax rules:</b><br/>${list([
      `Gross = <b>1.5 × Basic</b>`,
      `Per-day rate = Gross ÷ 22`,
      `Deductions = (Absent + Unpaid + 0.5 × Half-days) × per-day rate`,
      `Mid-month joiners are prorated`,
      `Annual tax on Gross × 12: up to 600k: 0% · 600k–1.2M: 5% · 1.2M–2.4M: 30k + 15% · 2.4M–3.6M: 210k + 25% · above 3.6M: 510k + 35%`,
      `Only Admin can lock a finalized payroll run`
    ])}<br/><small>Tip: ask <i>"tax for basic 100000"</i> and I will calculate it.</small>`;
  }

  // 9. how-to guides
  if (has(q, ["apply leave", "apply for leave", "leave apply", "request leave", "leave kaise", "chutti kaise"])) {
    return `<b>How to apply for leave:</b><br/>1. Open the <b>Leave</b> page.<br/>2. Choose leave type, start and end date (working days are counted for you).<br/>3. Add a reason and press <b>Submit Application</b>.<br/>4. HR/Admin will review it and you will get a notification.`;
  }
  if (has(q, ["correction", "missed punch", "forgot to", "forgot check", "missing check", "hazri theek"])) {
    return `<b>Attendance correction:</b><br/>1. Open <b>Attendance</b>.<br/>2. Press <b>Request Correction</b>.<br/>3. Enter the date and the reason.<br/>4. HR/Admin reviews it and you get a notification with the decision.`;
  }
  if (has(q, ["password", "forgot password", "change password", "reset password"])) {
    return `<b>Password help:</b><br/>• Forgot it? On the login page press <b>Forgot password?</b> (email link), or ask Admin to reset it from <b>HR Logins</b>.<br/>• After a reset you must set a new permanent password at your next sign-in.`;
  }
  if (has(q, ["check in", "check out", "punch in", "how to mark attendance", "mark attendance"])) {
    return `<b>Marking attendance:</b> open <b>Attendance</b> and press <b>Check In</b> (allowed only near the office location). Press <b>Check Out</b> before leaving. Check-in after the grace period is <code>LATE</code>.`;
  }
  if (has(q, ["announcement", "post kaise", "how to post", "official post"])) {
    return `<b>Announcements & posts:</b> open <b>${profile?.role === "employee" ? "Posts" : "Announcements"}</b> and press the post button. Admin/HR posts show an <b>Official</b> badge; employee posts show <b>Employee Post</b>. Everyone gets a notification.`;
  }

  // 10. fallback
  const suggestions = [
    `"What is my leave balance?"`, `"Show my attendance this month"`, `"Show my latest payslip"`,
    `"What are the office timings?"`, `"Tax for basic 100000"`, `"Next public holiday?"`
  ];
  if (manager) suggestions.push(`"Pending leave requests"`, `"Who is on leave today?"`, `"Who came late today?"`);
  return `I did not fully understand that. Try one of these:<br/>${list(suggestions)}`;
};

// ---------- public entry ----------
export const answerQuestion = async (supabase, profile, question) => {
  let geminiTried = false;

  if (isGeminiReady()) {
    geminiTried = true;
    try {
      const [live, personal] = await Promise.all([buildLiveContext(supabase, getToday()), personalContext(supabase, profile)]);
      const ai = await askGemini(question, live, personal);
      if (ai) return ai;
    } catch (e) {
      console.warn("AI assistant notice:", e);
    }
  }

  let html;
  try {
    html = await answerLocal(supabase, profile, question);
  } catch (e) {
    console.warn("Built-in answer notice:", e);
    html = `Sorry, I could not read that information right now. Please try again in a moment.`;
  }

  if (geminiTried) {
    const reason = getLastAiError();
    // Admin / HR see the technical reason (helps to fix the key / quota); staff see a short note
    const detail = isManagerRole(profile) && reason ? `: ${esc(String(reason).slice(0, 140))}` : "";
    html += `<br/><small class="ai-fallback-note">Answered from built-in company data — cloud AI unavailable${detail}</small>`;
  }
  return html;
};
