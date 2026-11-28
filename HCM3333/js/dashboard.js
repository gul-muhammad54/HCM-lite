// ============================================================================
// HCM Lite - Executive Workforce Intelligence Dashboard Controller
// ============================================================================

import supabase from "./credential.js";
import Swal from "./alert.js";
import { checkLogin, getToday, formatDate, formatTime } from "./common.js";
import { initChatSystem } from "./chat.js";

// DOM Elements - Hero
const heroRolePill = document.getElementById("heroRolePill");
const heroRoleText = document.getElementById("heroRoleText");
const welcomeGreeting = document.getElementById("welcomeGreeting");
const welcomeDescription = document.getElementById("welcomeDescription");
const dashLiveDate = document.getElementById("dashLiveDate");
const heroQuickBtns = document.getElementById("heroQuickBtns");

// DOM Elements - Employee Personal Dashboard
const empPersonalDashboardWrap = document.getElementById("empPersonalDashboardWrap");
const empTodayPunchVal = document.getElementById("empTodayPunchVal");
const empTodayStatusBadge = document.getElementById("empTodayStatusBadge");
const empPunchSubNote = document.getElementById("empPunchSubNote");
const empMonthlyAttRate = document.getElementById("empMonthlyAttRate");
const empPresentDaysBadge = document.getElementById("empPresentDaysBadge");
const empAttendanceSubNote = document.getElementById("empAttendanceSubNote");
const empQuotaAnnual = document.getElementById("empQuotaAnnual");
const empQuotaSick = document.getElementById("empQuotaSick");
const empLatestNetPay = document.getElementById("empLatestNetPay");
const empLatestPayMonth = document.getElementById("empLatestPayMonth");

// DOM Elements - Workforce KPIs
const statTotalEmployees = document.getElementById("statTotalEmployees");
const statDeptCount = document.getElementById("statDeptCount");
const statPresentToday = document.getElementById("statPresentToday");
const statAttRate = document.getElementById("statAttRate");
const statAbsentToday = document.getElementById("statAbsentToday");
const statAbsentSub = document.getElementById("statAbsentSub");
const statLateToday = document.getElementById("statLateToday");
const statOnLeaveToday = document.getElementById("statOnLeaveToday");
const statPendingLeaves = document.getElementById("statPendingLeaves");
const statPayrollRun = document.getElementById("statPayrollRun");
const statPayrollStatus = document.getElementById("statPayrollStatus");
const statPayrollSub = document.getElementById("statPayrollSub");

// DOM Elements - Lists & Feeds
const lateLeaderboardList = document.getElementById("lateLeaderboardList");
const todayAttendanceSnapshot = document.getElementById("todayAttendanceSnapshot");
const dashAnnouncementsList = document.getElementById("dashAnnouncementsList");
const dashNotificationsList = document.getElementById("dashNotificationsList");
const notifBadge = document.getElementById("notifBadge");

// Chart Instances
let doughnutChartInstance = null;
let deptChartInstance = null;
let leaveChartInstance = null;

// User Context
let currentUserProfile = null;
let currentEmpRecord = null;
let isManager = false;

// 1. Live Date & Time Updater for Hero Banner
const setupHeroDate = () => {
  const now = new Date();
  const dateStr = now.toLocaleDateString("en-US", {
    timeZone: "Asia/Karachi",
    weekday: "long",
    year: "numeric",
    month: "short",
    day: "numeric"
  });
  if (dashLiveDate) dashLiveDate.innerText = dateStr;
};

// 2. Personalize Hero Banner & Action Buttons per Role
const personalizeHero = (profile, employee) => {
  const hour = new Date().getHours();
  let timeGreeting = "Good day";
  if (hour < 12) timeGreeting = "Good morning";
  else if (hour < 17) timeGreeting = "Good afternoon";
  else timeGreeting = "Good evening";

  const firstName = profile.name ? profile.name.split(" ")[0] : "User";
  welcomeGreeting.innerText = `${timeGreeting}, ${firstName}! 👋`;

  if (profile.role === "admin") {
    heroRolePill.innerHTML = `<span>👑</span><span>System Administrator</span>`;
    if (welcomeDescription) welcomeDescription.innerText =
      "Complete organizational control: Manage staff, company policies, attendance records, audit logs & locked payroll runs.";
    heroQuickBtns.innerHTML = `
      <a href="attendance.html" class="btn-hero-action primary">⚡ Mark Attendance</a>
      <a href="employees.html" class="btn-hero-action glass">+ Add Employee</a>
      <a href="payroll.html" class="btn-hero-action glass">💵 Run Payroll</a>
    `;
  } else if (profile.role === "hr") {
    heroRolePill.innerHTML = `<span>💼</span><span>HR Operations Manager</span>`;
    if (welcomeDescription) welcomeDescription.innerText =
      "HR operations hub: Employee lifecycle directory, daily attendance tracking, working-day leave approvals & salary drafts.";
    heroQuickBtns.innerHTML = `
      <a href="attendance.html" class="btn-hero-action primary">⚡ Mark Attendance</a>
      <a href="employees.html" class="btn-hero-action glass">+ Add Employee</a>
      <a href="leave.html" class="btn-hero-action glass">🏖️ Leave Approvals</a>
    `;
  } else {
    heroRolePill.innerHTML = `<span>👤</span><span>Employee Self-Service</span>`;
    if (welcomeDescription) welcomeDescription.innerText =
      "Personal workplace portal: Check in/out daily, request leaves, track attendance records & download payslip vouchers.";
    heroQuickBtns.innerHTML = `
      <a href="attendance.html" class="btn-hero-action primary">⏱️ Clock In / Out</a>
      <a href="leave.html" class="btn-hero-action glass">🏖️ Request Leave</a>
      <a href="payroll.html" class="btn-hero-action glass">📄 My Payslips</a>
    `;
  }
};

// 3. Load Employee Personal Dashboard Metrics
const loadEmployeePersonalDashboard = async () => {
  if (!currentEmpRecord || !empPersonalDashboardWrap) return;

  // Personal summary cards (punch / attendance / leave quota / payslip) are intentionally not shown any more.
  // empPersonalDashboardWrap.classList.remove("is-hidden");

  const today = getToday();
  const currentMonth = today.substring(0, 7);

  try {
    // 1. Today's Punch
    const { data: attToday } = await supabase
      .from("attendance")
      .select("*")
      .eq("employee_id", currentEmpRecord.id)
      .eq("date", today)
      .maybeSingle();

    if (!attToday) {
      if (empTodayPunchVal) empTodayPunchVal.innerText = "Not Clocked In";
      if (empTodayStatusBadge) {
        empTodayStatusBadge.className = "kpi-sub-badge badge-blue";
        empTodayStatusBadge.innerText = "Unmarked";
      }
      if (empPunchSubNote) empPunchSubNote.innerText = "Click to punch in for duty";
    } else if (attToday.check_in && !attToday.check_out) {
      if (empTodayPunchVal) empTodayPunchVal.innerText = formatTime(attToday.check_in);
      if (empTodayStatusBadge) {
        empTodayStatusBadge.className = attToday.status === "late" ? "kpi-sub-badge badge-amber" : "kpi-sub-badge badge-green";
        empTodayStatusBadge.innerText = attToday.status.toUpperCase();
      }
      if (empPunchSubNote) empPunchSubNote.innerText = "Clocked in • Punch out when leaving";
    } else {
      if (empTodayPunchVal) empTodayPunchVal.innerText = `${formatTime(attToday.check_in)} - ${formatTime(attToday.check_out)}`;
      if (empTodayStatusBadge) {
        empTodayStatusBadge.className = "kpi-sub-badge badge-green";
        empTodayStatusBadge.innerText = "COMPLETED";
      }
      if (empPunchSubNote) empPunchSubNote.innerText = "Full day shift recorded";
    }

    // 2. Monthly Attendance Rate
    const { data: monthAtt } = await supabase
      .from("attendance")
      .select("status")
      .eq("employee_id", currentEmpRecord.id)
      .gte("date", `${currentMonth}-01`);

    const attendedDays = (monthAtt || []).filter((a) => a.status === "present" || a.status === "late").length;
    if (empPresentDaysBadge) empPresentDaysBadge.innerText = `${attendedDays} Days Present`;

    // 3. Leave Balances
    const { data: leaveTypes } = await supabase.from("leave_types").select("*");
    const { data: userLeaves } = await supabase
      .from("leaves")
      .select("days, leave_type_id")
      .eq("employee_id", currentEmpRecord.id)
      .eq("status", "approved");

    const usedMap = {};
    (userLeaves || []).forEach((l) => {
      usedMap[l.leave_type_id] = (usedMap[l.leave_type_id] || 0) + Number(l.days || 0);
    });

    (leaveTypes || []).forEach((lt) => {
      const used = usedMap[lt.id] || 0;
      const quota = lt.quota ? Number(lt.quota) : null;
      const remaining = quota !== null ? Math.max(0, quota - used) : "Unlimited";

      if (lt.name.toLowerCase().includes("annual") && empQuotaAnnual) {
        empQuotaAnnual.innerText = `${remaining} Remaining`;
      } else if (lt.name.toLowerCase().includes("sick") && empQuotaSick) {
        empQuotaSick.innerText = `${remaining} Remaining`;
      }
    });

    // 4. Latest Payslip
    const { data: latestSlip } = await supabase
      .from("payslips")
      .select("*, payroll_runs(month)")
      .eq("employee_id", currentEmpRecord.id)
      .order("id", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (latestSlip) {
      if (empLatestNetPay) empLatestNetPay.innerText = `PKR ${Number(latestSlip.net).toLocaleString()}`;
      if (empLatestPayMonth && latestSlip.payroll_runs?.month) {
        empLatestPayMonth.innerText = latestSlip.payroll_runs.month;
      }
    } else {
      if (empLatestNetPay) empLatestNetPay.innerText = `PKR ${(Number(currentEmpRecord.basic || 100000) * 1.5).toLocaleString()}`;
      if (empLatestPayMonth) empLatestPayMonth.innerText = "Estimated Gross";
    }
  } catch (error) {
    console.warn("Employee dashboard load notice:", error);
  }
};

// 4. Load Main Executive Workforce Intelligence
const loadDashboardData = async () => {
  const today = getToday();
  const currentMonth = today.substring(0, 7);

  try {
    // 1. Fetch All Active Employees & Departments
    const { data: employees } = await supabase
      .from("employees")
      .select("id, name, code, department_id, departments(name), status")
      .eq("status", "active")
      .order("name");

    const activeStaff = employees || [];
    statTotalEmployees.innerText = activeStaff.length;

    const { data: depts } = await supabase.from("departments").select("id, name");
    if (statDeptCount) statDeptCount.innerText = `${(depts || []).length} Depts`;

    // 2. Fetch Today's Attendance Records
    const { data: todayAtt } = await supabase
      .from("attendance")
      .select("*, employees(name, code, department_id, departments(name))")
      .eq("date", today);

    const attList = todayAtt || [];

    // 3. Fetch Today's Approved Leaves
    const { data: leavesToday } = await supabase
      .from("leaves")
      .select("*, employees(name, code, department_id, departments(name))")
      .eq("status", "approved")
      .lte("start_date", today)
      .gte("end_date", today);

    const onLeaveList = leavesToday || [];

    // 4. Fetch Pending Leaves Count
    const { data: pendingLeaves } = await supabase.from("leaves").select("id").eq("status", "pending");
    if (statPendingLeaves) statPendingLeaves.innerText = `${(pendingLeaves || []).length} Pending`;

    // 5. Compute Attendance Figures
    let presentCount = 0;
    let lateCount = 0;
    let halfDayCount = 0;

    attList.forEach((att) => {
      if (att.status === "present") presentCount++;
      else if (att.status === "late") {
        lateCount++;
        presentCount++;
      } else if (att.status === "half_day") {
        halfDayCount++;
        presentCount++;
      }
    });

    const leaveCount = onLeaveList.length;
    const absentCount = Math.max(0, activeStaff.length - (presentCount + leaveCount));
    const attendanceRate = activeStaff.length > 0 ? Math.round((presentCount / activeStaff.length) * 100) : 0;

    statPresentToday.innerText = presentCount;
    if (statAttRate) statAttRate.innerText = `${attendanceRate}% Rate`;
    statAbsentToday.innerText = absentCount;
    if (statAbsentSub) statAbsentSub.innerText = `${absentCount} Unmarked`;
    statLateToday.innerText = lateCount;
    statOnLeaveToday.innerText = leaveCount;

    // 6. Fetch Payroll Status
    const { data: payrollRun } = await supabase
      .from("payroll_runs")
      .select("*")
      .eq("month", currentMonth)
      .maybeSingle();

    if (payrollRun) {
      statPayrollRun.innerText = currentMonth;
      statPayrollStatus.innerText = payrollRun.status.toUpperCase();
      statPayrollStatus.className = payrollRun.status === "finalized" ? "kpi-sub-badge badge-green" : "kpi-sub-badge badge-amber";
      statPayrollSub.innerText = `Gross: PKR ${(payrollRun.total_gross || 0).toLocaleString()}`;
    } else {
      statPayrollRun.innerText = currentMonth;
      statPayrollStatus.innerText = "DRAFT NEEDED";
      statPayrollStatus.className = "kpi-sub-badge badge-blue";
      statPayrollSub.innerText = "No run generated yet";
    }

    // 7. Render Charts
    renderAttendanceDoughnut(presentCount - lateCount, lateCount, absentCount, leaveCount);
    renderDeptHeadcountChart(activeStaff, depts || []);
    renderLeaveTypeChart();
    await renderLateComersLeaderboard();

    // 8. Render Today's Live Attendance Feed
    renderTodayAttendanceSnapshot(activeStaff, attList, onLeaveMap(onLeaveList));

    // 9. Load Announcements & Notifications
    await loadAnnouncements();
    await loadNotifications();
  } catch (error) {
    console.error("Dashboard data load error:", error);
  }
};

const onLeaveMap = (leaveList) => {
  const map = {};
  leaveList.forEach((l) => {
    map[l.employee_id] = l;
  });
  return map;
};

// 5. Render Today's Attendance Doughnut Chart (Chart.js)
const renderAttendanceDoughnut = (onTime, late, absent, onLeave) => {
  const ctx = document.getElementById("chartAttendanceDoughnut");
  if (!ctx || typeof Chart === "undefined") return;

  if (doughnutChartInstance) doughnutChartInstance.destroy();

  const total = onTime + late + absent + onLeave;
  const dataValues = total === 0 ? [1] : [onTime, late, absent, onLeave];
  const colors = total === 0 ? ["#cbd5e1"] : ["#2563eb", "#60a5fa", "#0f172a", "#94a3b8"];
  const labels = total === 0 ? ["No Data Recorded"] : ["On-Time Present", "Late Arrivals", "Absent / Unmarked", "On Approved Leave"];

  doughnutChartInstance = new Chart(ctx, {
    type: "doughnut",
    data: {
      labels: labels,
      datasets: [
        {
          data: dataValues,
          backgroundColor: colors,
          borderWidth: 2,
          borderColor: "rgba(255,255,255,0.8)"
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          position: "bottom",
          labels: {
            boxWidth: 12,
            font: { family: "Plus Jakarta Sans", size: 12 }
          }
        }
      },
      cutout: "68%"
    }
  });
};

// 6. Render Department Headcount Bar Chart
const renderDeptHeadcountChart = (employees, departments) => {
  const ctx = document.getElementById("chartDeptHeadcount");
  if (!ctx || typeof Chart === "undefined") return;

  if (deptChartInstance) deptChartInstance.destroy();

  const deptCounts = {};
  departments.forEach((d) => {
    deptCounts[d.name] = 0;
  });
  deptCounts["Unassigned"] = 0;

  employees.forEach((emp) => {
    const dName = emp.departments ? emp.departments.name : "Unassigned";
    deptCounts[dName] = (deptCounts[dName] || 0) + 1;
  });

  const labels = Object.keys(deptCounts);
  const dataValues = Object.values(deptCounts);

  deptChartInstance = new Chart(ctx, {
    type: "bar",
    data: {
      labels: labels,
      datasets: [
        {
          label: "Staff Count",
          data: dataValues,
          backgroundColor: "#2563eb",
          borderRadius: 8
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      scales: {
        y: {
          beginAtZero: true,
          ticks: { stepSize: 1 }
        }
      },
      plugins: {
        legend: { display: false }
      }
    }
  });
};

// 7. Render Leave Distribution Chart
const renderLeaveTypeChart = async () => {
  const ctx = document.getElementById("chartLeaveDistribution");
  if (!ctx || typeof Chart === "undefined") return;

  if (leaveChartInstance) leaveChartInstance.destroy();

  try {
    const { data: leaves } = await supabase
      .from("leaves")
      .select("days, leave_types(name)")
      .eq("status", "approved");

    const countsByType = { Annual: 0, Sick: 0, Casual: 0, Unpaid: 0 };
    (leaves || []).forEach((l) => {
      const typeName = l.leave_types ? l.leave_types.name : "Other";
      countsByType[typeName] = (countsByType[typeName] || 0) + Number(l.days || 1);
    });

    leaveChartInstance = new Chart(ctx, {
      type: "pie",
      data: {
        labels: Object.keys(countsByType),
        datasets: [
          {
            data: Object.values(countsByType),
            backgroundColor: ["#2563eb", "#60a5fa", "#0f172a", "#94a3b8"]
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            position: "bottom",
            labels: { boxWidth: 12, font: { family: "Plus Jakarta Sans", size: 12 } }
          }
        }
      }
    });
  } catch (err) {
    console.warn("Leave chart warning:", err);
  }
};

// 8. Render Top Late Comers Leaderboard (Ranked List)
const renderLateComersLeaderboard = async () => {
  if (!lateLeaderboardList) return;

  try {
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
    const startDate = thirtyDaysAgo.toLocaleDateString("en-CA");

    const { data: lateRecords } = await supabase
      .from("attendance")
      .select("employee_id, employees(name, code, department_id, departments(name))")
      .eq("status", "late")
      .gte("date", startDate);

    const counts = {};
    (lateRecords || []).forEach((r) => {
      const empId = r.employee_id;
      if (!counts[empId]) {
        counts[empId] = {
          name: r.employees?.name || "Staff #" + empId,
          code: r.employees?.code || "",
          dept: r.employees?.departments?.name || "General",
          count: 0
        };
      }
      counts[empId].count++;
    });

    const sorted = Object.values(counts).sort((a, b) => b.count - a.count).slice(0, 5);

    lateLeaderboardList.innerHTML = "";
    if (sorted.length === 0) {
      lateLeaderboardList.innerHTML = `
        <div class="table-empty-row text-sm">
          🎉 Excellent attendance! Zero late arrivals recorded in the past 30 days.
        </div>
      `;
      return;
    }

    const medals = ["🥇", "🥈", "🥉", "4️⃣", "5️⃣"];
    sorted.forEach((item, idx) => {
      lateLeaderboardList.innerHTML += `
        <div class="late-rank-item">
          <div class="rank-left">
            <div class="rank-medal">${medals[idx] || "•"}</div>
            <div>
              <div class="rank-name">${item.name} <small class="emp-code-sub">(${item.code})</small></div>
              <div class="rank-dept">${item.dept}</div>
            </div>
          </div>
          <span class="rank-late-badge">⏰ ${item.count} Time${item.count > 1 ? "s" : ""} Late</span>
        </div>
      `;
    });
  } catch (err) {
    console.warn("Late leaderboard warning:", err);
  }
};

// 9. Render Today's Live Attendance Feed Table
const renderTodayAttendanceSnapshot = (employees, attList, onLeaveMapObj) => {
  if (!todayAttendanceSnapshot) return;

  const attMap = {};
  attList.forEach((a) => {
    attMap[a.employee_id] = a;
  });

  todayAttendanceSnapshot.innerHTML = "";
  if (employees.length === 0) {
    todayAttendanceSnapshot.innerHTML = `<tr><td colspan="5" class="table-empty-row">No registered employees found.</td></tr>`;
    return;
  }

  employees.slice(0, 6).forEach((emp) => {
    const att = attMap[emp.id];
    const leave = onLeaveMapObj[emp.id];

    let checkIn = "-";
    let checkOut = "-";
    let statusKey = "absent";

    if (att) {
      checkIn = formatTime(att.check_in);
      checkOut = formatTime(att.check_out);
      statusKey = att.status;
    } else if (leave) {
      statusKey = "on_leave";
    }

    const badgeHtml = `<span class="badge ${statusKey}">${statusKey.replace("_", " ").toUpperCase()}</span>`;
    const deptName = emp.departments ? emp.departments.name : "-";

    todayAttendanceSnapshot.innerHTML += `
      <tr>
        <td><strong>${emp.name}</strong> <span class="emp-code-sub">(${emp.code})</span></td>
        <td>${deptName}</td>
        <td>${checkIn}</td>
        <td>${checkOut}</td>
        <td>${badgeHtml}</td>
      </tr>
    `;
  });
};

// 10. Load Latest Company Announcements Feed
const loadAnnouncements = async () => {
  if (!dashAnnouncementsList) return;

  try {
    const { data: ann } = await supabase
      .from("announcements")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(3);

    dashAnnouncementsList.innerHTML = "";
    if (!ann || ann.length === 0) {
      dashAnnouncementsList.innerHTML = `<p class="text-muted text-sm">No announcements posted yet.</p>`;
      return;
    }

    ann.forEach((item) => {
      const authorText = item.author || "Executive Office";
      const dateStr = formatDate(item.created_at);

      dashAnnouncementsList.innerHTML += `
        <div class="ann-item-row">
          <h4>${item.title}</h4>
          <p>${item.body}</p>
          <div class="ann-meta">
            <span>👤 ${authorText}</span>
            <span>•</span>
            <span>📅 ${dateStr}</span>
          </div>
        </div>
      `;
    });
  } catch (err) {
    console.warn("Announcements warning:", err);
  }
};

// 11. Load Notifications Feed (latest 5, badge = real unread count)
const loadNotifications = async () => {
  if (!dashNotificationsList || !currentUserProfile) return;

  try {
    const { data: notifs } = await supabase
      .from("notifications")
      .select("*")
      .eq("user_id", currentUserProfile.id)
      .order("created_at", { ascending: false })
      .limit(5);

    const { count: unreadCount } = await supabase
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .eq("user_id", currentUserProfile.id)
      .eq("is_read", false);

    dashNotificationsList.innerHTML = "";
    if (!notifs || notifs.length === 0) {
      dashNotificationsList.innerHTML = `<p class="text-muted text-sm">No notifications yet.</p>`;
      if (notifBadge) notifBadge.innerText = "All caught up";
      return;
    }

    if (notifBadge) notifBadge.innerText = unreadCount ? `${unreadCount} New` : "All caught up";

    const safe = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    notifs.forEach((n) => {
      dashNotificationsList.innerHTML += `
        <div class="notif-feed-item">
          <div class="notif-feed-msg">${n.is_read ? "" : "● "}${safe(n.message)}</div>
          <small class="notif-feed-time">${formatDate(n.created_at)}</small>
        </div>
      `;
    });
  } catch (err) {
    console.warn("Notifications warning:", err);
  }
};

// Refresh this card whenever the bell marks / receives notifications
window.addEventListener("hcm-notifications-changed", () => loadNotifications());

// 12. Initialization
const initDashboard = async () => {
  const authInfo = await checkLogin();
  if (!authInfo) return;

  currentUserProfile = authInfo.profile;
  currentEmpRecord = authInfo.employee;
  isManager = currentUserProfile.role === "admin" || currentUserProfile.role === "hr";

  // Each step is isolated: if one part of the dashboard fails, the rest (and the chat) still start
  try {
    setupHeroDate();
    personalizeHero(currentUserProfile, currentEmpRecord);

    if (currentUserProfile.role === "employee") {
      await loadEmployeePersonalDashboard();
    }

    await loadDashboardData();
  } catch (err) {
    console.error("Dashboard init error:", err);
  }

  // Initialize Real-time Team & AI Chat
  try {
    initChatSystem(currentUserProfile, currentEmpRecord);
  } catch (err) {
    console.error("Chat init error:", err);
  }
};

initDashboard();
