// ============================================================================
// HCM - Modern Dashboard widgets (adds the new cards; dashboard.js is unchanged)
// ============================================================================
import supabase from "./credential.js";
import { getToday } from "./common.js";

const $ = (id) => document.getElementById(id);
const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const PRESENT = ["present", "late", "half_day"];
const PALETTE = ["#2563eb", "#1f435d", "#9e90a7", "#090909", "#968a8a", "#06b6d4", "#ec4899", "#64748b"];

/* ---------- sidebar / topbar behaviour ---------- */
const sidebar = $("hcmSidebar");
const backdrop = $("sideBackdrop");
const setMenu = (open) => {
  sidebar?.classList.toggle("open", open);
  backdrop?.classList.toggle("show", open);
};
$("menuToggle")?.addEventListener("click", () => setMenu(!sidebar.classList.contains("open")));
backdrop?.addEventListener("click", () => setMenu(false));
sidebar?.addEventListener("click", (e) => { if (e.target.closest("a")) setMenu(false); });

$("topSearch")?.addEventListener("keydown", (e) => {
  if (e.key !== "Enter") return;
  const q = e.target.value.trim();
  if (document.querySelector('#navLinks a[href="employees.html"]')) {
    window.location.href = "employees.html";
  }
});

// Bell (count, panel and live alerts) is handled by js/notifications.js
// Big "Pending Requests" number mirrors "N Pending" written by dashboard.js
const syncPending = () => {
  const n = parseInt(($("statPendingLeaves")?.innerText || "").replace(/\D/g, ""), 10) || 0;
  if ($("kpiPendingBig")) $("kpiPendingBig").innerText = n;
};
if ($("statPendingLeaves")) new MutationObserver(syncPending).observe($("statPendingLeaves"), { childList: true, characterData: true, subtree: true });

/* ---------- weekly attendance chart ---------- */
let weekChart = null;
const weekDates = (offset) => {
  const [y, m, d] = getToday().split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  const mondayShift = (t.getUTCDay() + 6) % 7;
  const mon = new Date(t);
  mon.setUTCDate(t.getUTCDate() - mondayShift + offset * 7);
  return Array.from({ length: 7 }, (_, i) => {
    const x = new Date(mon);
    x.setUTCDate(mon.getUTCDate() + i);
    return x.toISOString().slice(0, 10);
  });
};

const renderWeek = async (offset = 0) => {
  const canvas = $("chartWeekAttendance");
  if (!canvas || typeof Chart === "undefined") return;
  const days = weekDates(offset);
  const today = getToday();
  try {
    const [{ count }, { data: att }, { data: leaves }] = await Promise.all([
      supabase.from("employees").select("id", { count: "exact", head: true }).eq("status", "active"),
      supabase.from("attendance").select("date,status").gte("date", days[0]).lte("date", days[6]),
      supabase.from("leaves").select("start_date,end_date").eq("status", "approved").lte("start_date", days[6]).gte("end_date", days[0])
    ]);
    const total = count || 0;
    const present = days.map((d) => (att || []).filter((a) => a.date === d && PRESENT.includes(a.status)).length);
    const absent = days.map((d, i) => {
      const weekday = i < 5;
      if (!weekday || d > today) return 0;
      const onLeave = (leaves || []).filter((l) => l.start_date <= d && l.end_date >= d).length;
      return Math.max(0, total - present[i] - onLeave);
    });

    weekChart?.destroy();
    weekChart = new Chart(canvas, {
      type: "bar",
      data: {
        labels: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
        datasets: [
          { label: "Present", data: present, backgroundColor: "#2563eb", borderRadius: 6, barPercentage: 0.45, categoryPercentage: 0.8 },
          { label: "Absent", data: absent, backgroundColor: "#dbe6fb", borderRadius: 6, barPercentage: 0.45, categoryPercentage: 0.8 }
        ]
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        scales: {
          x: { stacked: true, grid: { display: false } },
          y: { stacked: true, beginAtZero: true, ticks: { precision: 0 }, grid: { color: "rgba(148,163,184,.2)" } }
        },
        plugins: { legend: { position: "right", labels: { usePointStyle: true, boxWidth: 8, font: { family: "Plus Jakarta Sans", size: 12 } } } }
      }
    });
  } catch (err) {
    console.warn("Weekly attendance notice:", err);
  }
};
$("weekRange")?.addEventListener("change", (e) => renderWeek(Number(e.target.value)));

/* ---------- department donut ---------- */
const renderDeptDonut = async () => {
  const canvas = $("chartDeptDonut");
  const legend = $("deptLegend");
  if (!canvas || typeof Chart === "undefined") return;
  try {
    const { data } = await supabase.from("employees").select("id, departments(name)").eq("status", "active");
    const counts = {};
    (data || []).forEach((e) => { const n = e.departments?.name || "Unassigned"; counts[n] = (counts[n] || 0) + 1; });
    const names = Object.keys(counts);
    const total = (data || []).length;
    $("deptDonutTotal").innerText = total;
    if (!names.length) { legend.innerHTML = `<li class="muted">No departments yet.</li>`; return; }
    const colors = names.map((_, i) => PALETTE[i % PALETTE.length]);
    new Chart(canvas, {
      type: "doughnut",
      data: { labels: names, datasets: [{ data: names.map((n) => counts[n]), backgroundColor: colors, borderWidth: 3, borderColor: "#fff" }] },
      options: { responsive: true, maintainAspectRatio: false, cutout: "68%", plugins: { legend: { display: false } } }
    });
    legend.innerHTML = names.map((n, i) => `<li><i style="background:${colors[i]}"></i>${esc(n)}<em>${Math.round((counts[n] / total) * 100)}%</em></li>`).join("");
  } catch (err) {
    console.warn("Department donut notice:", err);
  }
};

/* ---------- upcoming events (holidays) ---------- */
const renderEvents = async () => {
  const box = $("eventsList");
  if (!box) return;
  try {
    const { data } = await supabase.from("holidays").select("name,date").gte("date", getToday()).order("date").limit(3);
    if (!data || !data.length) { box.innerHTML = `<p class="muted">No upcoming holidays or events.</p>`; return; }
    box.innerHTML = data.map((h) => {
      const d = new Date(h.date + "T00:00:00");
      return `<div class="event-row">
        <div class="event-date">${d.toLocaleDateString("en-US", { month: "short" })}<b>${d.getDate()}</b></div>
        <div class="event-info"><b>${esc(h.name)}</b><small>${d.toLocaleDateString("en-US", { weekday: "long" })} • All Day</small></div>
        <span class="event-ico">🎉</span></div>`;
    }).join("");
  } catch (err) {
    box.innerHTML = `<p class="muted">Events unavailable.</p>`;
  }
};

/* ---------- recent activities ---------- */
const ago = (iso) => {
  const s = Math.max(1, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 3600) return `${Math.max(1, Math.floor(s / 60))} min ago`;
  if (s < 86400) { const h = Math.floor(s / 3600); return `${h} hour${h > 1 ? "s" : ""} ago`; }
  const d = Math.floor(s / 86400); return `${d} day${d > 1 ? "s" : ""} ago`;
};
const tagFor = (text) => {
  const t = String(text).toLowerCase();
  if (t.includes("leave")) return ["Leave", "leave", "#667a8c"];
  if (t.includes("attend") || t.includes("punch")) return ["Attendance", "attendance", "#2563eb"];
  if (t.includes("employee") || t.includes("user") || t.includes("staff")) return ["Employee", "employee", "#8b5cf6"];
  if (t.includes("payroll") || t.includes("payslip")) return ["Payroll", "payroll", "#10b981"];
  return ["Update", "attendance", "#2563eb"];
};
const renderActivities = async () => {
  const list = $("activityList");
  if (!list) return;
  let rows = [];
  try {
    const { data, error } = await supabase.from("audit_log").select("actor_name,action,entity,created_at").order("created_at", { ascending: false }).limit(8);
    if (!error && data) rows = data.map((r) => ({ text: `${r.actor_name}: ${String(r.action).toLowerCase().replace(/_/g, " ")} (${r.entity})`, at: r.created_at, key: `${r.entity} ${r.action}` }));
  } catch (_) {}
  if (!rows.length) {
    try {
      const { data: ann } = await supabase.from("announcements").select("title,created_at").order("created_at", { ascending: false }).limit(5);
      rows = (ann || []).map((a) => ({ text: a.title, at: a.created_at, key: "announcement" }));
    } catch (_) {}
  }
  if (!rows.length) { list.innerHTML = `<li class="muted">No recent activity yet</li>`; return; }
  list.innerHTML = rows.map((r) => {
    const [label, cls, dot] = tagFor(r.key + " " + r.text);
    return `<li class="activity-item" style="--dot:${dot}">
      <div class="activity-main"><small>${ago(r.at)}</small><span>${esc(r.text)}</span></div>
      <span class="tag ${cls}">${label}</span></li>`;
  }).join("");
};

/* ---------- init ---------- */
renderWeek(0);
renderDeptDonut();
renderEvents();
renderActivities();
setTimeout(() => { syncPending(); }, 1500);

/* ---------- wording like the reference design (dashboard.js is unchanged) ---------- */
const greet = $("welcomeGreeting"), desc = $("welcomeDescription"), pname = $("profileName"), dateEl = $("dashLiveDate");
let busy = false;
const polish = () => {
  if (busy) return; busy = true;
  const name = (pname?.firstChild?.textContent || "").trim();
  if (greet && name && name !== "User") { const t = `Welcome back, ${name}!`; if (greet.innerText !== t) greet.innerText = t; }
  const d = "Here's what's happening at your organization today.";
  if (desc && desc.innerText !== d) desc.innerText = d;
  const badge = pname?.querySelector(".badge");
  if (badge) { const r = (badge.innerText || "").replace(/[^A-Za-z]/g, ""); const t = r.charAt(0).toUpperCase() + r.slice(1).toLowerCase(); if (t && badge.innerText !== t) badge.innerText = t; }
  if (dateEl) { const t = dateEl.innerText.replace(/^(\w{3})\w*,/, "$1,"); if (t !== dateEl.innerText) dateEl.innerText = t; }
  busy = false;
};
[greet, desc, pname, dateEl].forEach((el) => el && new MutationObserver(polish).observe(el, { childList: true, characterData: true, subtree: true }));
polish();

/* ---------- clearer colours + counts for "Today's Attendance Breakdown" ---------- */
// Present = blue, Absent = light blue (same as the weekly chart), Late = amber, On Leave = purple.
// Dataset order from dashboard.js: [present, late, absent, leave]. Legend shows the number of people.
const COLORS = ["#2563eb", "#60a5fa", "#bcd2fa", "#8b5cf6"];
let tries = 0;
const colourBreakdown = setInterval(() => {
  if (++tries > 80) return clearInterval(colourBreakdown);
  const canvas = $("chartAttendanceDoughnut");
  const chart = canvas && typeof Chart !== "undefined" && Chart.getChart ? Chart.getChart(canvas) : null;
  if (!chart || chart.data.labels.length !== 4 || chart.$coloured) return;
  const vals = chart.data.datasets[0].data;
  const total = vals.reduce((a, b) => a + b, 0) || 1;
  chart.data.labels = chart.data.labels.map((l, i) => `${l}: ${vals[i]} (${Math.round((vals[i] / total) * 100)}%)`);
  chart.data.datasets[0].backgroundColor = COLORS;
  chart.options.plugins.legend.labels.usePointStyle = true;
  chart.$coloured = true;
  chart.update();
  clearInterval(colourBreakdown);
}, 250);

/* ============================================================================
   EMPLOYEE VIEW ONLY (admin & HR dashboards are not touched)
   common.js tags #profileCircle with the role. When it says "employee" we add
   body.is-employee; css/dashboard-modern.css then shows the personal dashboard
   and hides every admin/HR widget.
   ============================================================================ */
const circle = $("profileCircle");
let empReady = false;
const detectEmployee = () => {
  if (empReady || !circle || !circle.classList.contains("employee")) return;
  empReady = true;
  document.body.classList.add("is-employee");
  syncEmployeeAttendance();
};
if (circle) {
  new MutationObserver(detectEmployee).observe(circle, { attributes: true, attributeFilter: ["class"] });
  detectEmployee();
}

// Big number = days present this month, note = attendance records this month
const syncEmployeeAttendance = () => {
  const badge = $("empPresentDaysBadge"), big = $("empMonthlyAttRate"), note = $("empAttendanceSubNote");
  if (!badge || !big) return;
  const days = () => parseInt((badge.innerText || "").replace(/\D/g, ""), 10) || 0;
  const paint = (records) => {
    big.innerText = days();
    if (note) note.innerText = `${records} attendance record${records === 1 ? "" : "s"} this month`;
  };
  paint(days());
  new MutationObserver(() => paint(days())).observe(badge, { childList: true, characterData: true, subtree: true });
  // exact record count for the logged-in employee
  import("./common.js").then(async ({ checkLogin }) => {
    try {
      const info = await checkLogin();
      const empId = info?.employee?.id;
      if (!empId) return;
      const month = getToday().slice(0, 7);
      const { count } = await supabase.from("attendance").select("id", { count: "exact", head: true })
        .eq("employee_id", empId).gte("date", `${month}-01`);
      if (typeof count === "number") paint(count);
    } catch (_) { /* keep the fallback number */ }
  });
};
