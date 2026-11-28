// ============================================================================
// HCM - Employee Dashboard sections (runs only for the "employee" role)
// Fills the cards inside #empPortal. Nothing else on the dashboard is changed.
// ============================================================================
import supabase from "./credential.js";
import { checkLogin, getToday } from "./common.js";

const $ = (id) => document.getElementById(id);
const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = (v) => `PKR ${Number(v || 0).toLocaleString()}`;
const fmtDate = (d) => (d ? new Date(String(d).slice(0, 10) + "T00:00:00").toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "-");
const fmtTime = (iso) => (iso ? new Date(iso).toLocaleTimeString("en-GB", { timeZone: "Asia/Karachi", hour: "2-digit", minute: "2-digit" }) : "--:--");

const STATUS_PILL = {
  present: ["Present", "green"], late: ["Late", "amber"], half_day: ["Half Day", "amber"],
  absent: ["Absent", "red"], on_leave: ["On Leave", "purple"], missing_checkout: ["No Checkout", "grey"],
  approved: ["Approved", "green"], pending: ["Pending", "amber"], rejected: ["Rejected", "red"], cancelled: ["Cancelled", "grey"]
};
const pill = (key) => {
  const [label, cls] = STATUS_PILL[key] || [String(key || "-"), "grey"];
  return `<span class="ep-pill ${cls}">${esc(label)}</span>`;
};
const setBar = (id, pct) => { const el = $(id); if (el) el.style.width = `${Math.max(0, Math.min(100, pct))}%`; };

const safe = async (fn) => { try { return await fn(); } catch (e) { console.warn("Employee dashboard notice:", e); return null; } };

const init = async () => {
  if (!$("empPortal")) return;
  const info = await checkLogin();
  if (!info || info.profile.role !== "employee") return;

  // Card positions for employees: Quick Actions takes the place of Recent Attendance,
  // Recent Attendance moves next to it, and Leave Balance takes the old Quick Actions place.
  const grid = document.querySelector("#empPortal .ep-grid");
  const quick = document.querySelector(".card-quick");
  const recent = $("epRecentAtt");
  const leaveCard = $("epLeaveCard");
  const colLeft = document.querySelector(".col-left");
  if (grid && quick && recent && leaveCard && colLeft) {
    grid.insertBefore(quick, recent);
    const events = colLeft.querySelector(".card-events");
    if (events) colLeft.insertBefore(leaveCard, events);
    else colLeft.appendChild(leaveCard);
  }

  const emp = info.employee;
  const profile = info.profile;
  const today = getToday();
  const month = today.slice(0, 7);

  // ---------- profile ----------
  const name = emp?.name || profile.name || "Employee";
  $("epAvatar").innerText = name.charAt(0).toUpperCase();
  $("epName").innerText = name;
  $("epEmail").innerText = emp?.email || profile.email || "";

  if (!emp) {
    ["epAttendanceCard", "epLeaveCard", "epRecentAtt", "epLeaveReq", "epPayslipCard"].forEach((id) => {
      const el = $(id); if (el) el.innerHTML = `<div class="ep-empty">Your employee record is not linked yet. Please contact HR.</div>`;
    });
  } else {
    const full = await safe(async () => {
      const { data } = await supabase.from("employees").select("*, departments(name), designations(name)").eq("id", emp.id).maybeSingle();
      return data;
    });
    const e = full || emp;
    $("epCode").innerText = e.code || "-";
    $("epDept").innerText = e.departments?.name || "General";
    $("epDesig").innerText = e.designations?.name || "Staff";
    $("epJoin").innerText = fmtDate(e.join_date);

    await Promise.all([loadMonth(emp.id, month, today), loadRecent(emp.id), loadLeaves(emp.id), loadPayslip(emp.id)]);
  }

  await Promise.all([loadAnnouncements(), loadNotifications(profile.id)]);
};

// ---------- this month ----------
const loadMonth = async (empId, month, today) => {
  const rows = await safe(async () => {
    // first day of next month (so months with 28/29/30 days work too; "-31" is an invalid date in those months)
    const [yy, mm] = month.split("-").map(Number);
    const nextMonth = mm === 12 ? `${yy + 1}-01-01` : `${yy}-${String(mm + 1).padStart(2, "0")}-01`;
    const { data, error } = await supabase.from("attendance").select("date,status").eq("employee_id", empId).gte("date", `${month}-01`).lt("date", nextMonth);
    if (error) throw error;
    return data || [];
  }) || [];
  const count = (s) => rows.filter((r) => r.status === s).length;
  const present = count("present"), late = count("late"), half = count("half_day"), leave = count("on_leave"), absent = count("absent");
  $("epPresent").innerText = present + late + half;
  $("epLate").innerText = late;
  $("epAbsent").innerText = absent;
  $("epOnLeave").innerText = leave;

  // working days that already passed this month (Mon-Fri)
  const [y, m, d] = today.split("-").map(Number);
  let passed = 0;
  for (let day = 1; day <= d; day++) { const w = new Date(y, m - 1, day).getDay(); if (w !== 0 && w !== 6) passed++; }
  const attended = present + late + half;
  const pct = passed > 0 ? Math.min(100, Math.round((attended / passed) * 100)) : 0;
  $("epAttPct").innerText = `${pct}%`;
  $("epAttNote").innerText = `${attended} attended of ${passed} working days so far`;
  setBar("epAttBar", pct);
};

// ---------- recent attendance ----------
const loadRecent = async (empId) => {
  const list = $("epRecentList");
  const rows = await safe(async () => {
    const { data } = await supabase.from("attendance").select("date,status,check_in,check_out").eq("employee_id", empId).order("date", { ascending: false }).limit(6);
    return data || [];
  }) || [];
  if (!rows.length) { list.innerHTML = `<li class="ep-empty">No attendance recorded yet.</li>`; return; }
  list.innerHTML = rows.map((r) => `<li><div><b>${fmtDate(r.date)}</b><small>In ${fmtTime(r.check_in)} &bull; Out ${fmtTime(r.check_out)}</small></div>${pill(r.status)}</li>`).join("");
};

// ---------- leave balance + requests ----------
const loadLeaves = async (empId) => {
  const data = await safe(async () => {
    const [{ data: types }, { data: leaves }] = await Promise.all([
      supabase.from("leave_types").select("*").order("id"),
      supabase.from("leaves").select("id,leave_type_id,start_date,end_date,days,status,created_at,leave_types(name)").eq("employee_id", empId).order("created_at", { ascending: false })
    ]);
    return { types: types || [], leaves: leaves || [] };
  });
  if (!data) return;
  const used = {};
  data.leaves.filter((l) => l.status === "approved").forEach((l) => { used[l.leave_type_id] = (used[l.leave_type_id] || 0) + Number(l.days || 0); });

  const box = $("epLeaveBalances");
  box.innerHTML = data.types.length
    ? data.types.map((t) => {
        const u = used[t.id] || 0;
        const quota = t.quota === null || t.quota === undefined ? null : Number(t.quota);
        const pct = quota ? Math.round((u / quota) * 100) : 0;
        const right = quota === null ? `${u} used &bull; Unlimited` : `${Math.max(0, quota - u)} of ${quota} left`;
        return `<div class="ep-leave-item"><div class="ep-leave-top"><b>${esc(t.name)}</b><span>${right}</span></div>
          <div class="ep-progress purple"><i style="width:${Math.min(100, pct)}%"></i></div></div>`;
      }).join("")
    : `<div class="ep-empty">No leave types configured.</div>`;

  const reqList = $("epLeaveReqList");
  const recent = data.leaves.slice(0, 5);
  reqList.innerHTML = recent.length
    ? recent.map((l) => `<li><div><b>${esc(l.leave_types?.name || "Leave")}</b><small>${fmtDate(l.start_date)} - ${fmtDate(l.end_date)} &bull; ${Number(l.days || 0)} day(s)</small></div>${pill(l.status)}</li>`).join("")
    : `<li class="ep-empty">You have not applied for any leave yet.</li>`;
};

// ---------- latest payslip ----------
const loadPayslip = async (empId) => {
  const slip = await safe(async () => {
    const { data } = await supabase.from("payslips").select("*, payroll_runs(month,status)").eq("employee_id", empId).order("id", { ascending: false }).limit(1).maybeSingle();
    return data;
  });
  const box = $("epPayslipBody");
  if (!slip) { box.innerHTML = `<div class="ep-empty">No payslip has been generated for you yet.</div>`; return; }
  const basic = Number(slip.basic) || Math.round(Number(slip.gross) / 1.5);
  const gross = Number(slip.gross) || 0;
  const fin = slip.payroll_runs?.status === "finalized";
  box.innerHTML = `
    <div class="ep-pay-head">
      <div><small class="ep-muted">Net payable &bull; ${esc(slip.payroll_runs?.month || "")}</small><div class="ep-pay-net">${money(slip.net)}</div></div>
      <span class="ep-pill ${fin ? "green" : "amber"}">${fin ? "Finalized" : "Draft"}</span>
    </div>
    <div class="ep-pay-rows">
      <div><span>Basic Salary</span><b>${money(basic)}</b></div>
      <div><span>Allowances</span><b>${money(Math.max(0, gross - basic))}</b></div>
      <div><span>Gross Salary</span><b>${money(gross)}</b></div>
      <div><span>Attendance Deductions</span><b class="minus">-${money(slip.deductions)}</b></div>
      <div><span>Income Tax</span><b class="minus">-${money(slip.tax)}</b></div>
    </div>
    <a class="emp-card-link" href="payroll.html">View / Print Voucher &rarr;</a>`;
};

// ---------- announcements & notifications ----------
const loadAnnouncements = async () => {
  const rows = await safe(async () => {
    const { data } = await supabase.from("announcements").select("title,body,created_at").order("created_at", { ascending: false }).limit(3);
    return data || [];
  }) || [];
  $("epAnnouncements").innerHTML = rows.length
    ? rows.map((a) => `<div class="ep-ann"><b>${esc(a.title)}</b><p>${esc(String(a.body || "").slice(0, 140))}${String(a.body || "").length > 140 ? "..." : ""}</p><small>${fmtDate(a.created_at)}</small></div>`).join("")
    : `<div class="ep-empty">No posts right now.</div>`;
};

const loadNotifications = async (userId) => {
  const rows = await safe(async () => {
    const { data } = await supabase.from("notifications").select("message,created_at").eq("user_id", userId).order("created_at", { ascending: false }).limit(4);
    return data || [];
  }) || [];
  $("epNotifications").innerHTML = rows.length
    ? rows.map((n) => `<li><div>${esc(n.message)}<small>${fmtDate(n.created_at)}</small></div></li>`).join("")
    : `<li class="ep-empty">You are all caught up.</li>`;
};

init();
