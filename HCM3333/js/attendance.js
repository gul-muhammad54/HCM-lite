// ============================================================================
// HCM Lite - Attendance Management Controller
// ============================================================================

import supabase from "./credential.js";
import Swal from "./alert.js";
import {
  checkLogin,
  setButtonLoading,
  restoreButton,
  addAuditLog,
  sendNotification,
  openModal,
  closeModal,
  getToday,
  formatTime
} from "./common.js";

// DOM Elements - KPI Summary
const kpiTotalStaff = document.getElementById("kpiTotalStaff");
const kpiPresentCount = document.getElementById("kpiPresentCount");
const kpiAbsentCount = document.getElementById("kpiAbsentCount");
const kpiLateCount = document.getElementById("kpiLateCount");
const kpiLeaveCount = document.getElementById("kpiLeaveCount");

// Filter counts
const countAll = document.getElementById("countAll");
const countPresent = document.getElementById("countPresent");
const countAbsent = document.getElementById("countAbsent");
const countLate = document.getElementById("countLate");
const countHalfDay = document.getElementById("countHalfDay");
const countLeave = document.getElementById("countLeave");

// Employee Punch Card
const employeePunchBox = document.getElementById("employeePunchBox");
const liveDigitalClock = document.getElementById("liveDigitalClock");
const liveClockDate = document.getElementById("liveClockDate");
const punchStatusText = document.getElementById("punchStatusText");
const btnCheckIn = document.getElementById("btnCheckIn");
const btnCheckOut = document.getElementById("btnCheckOut");
const btnOpenCorrectionModal = document.getElementById("btnOpenCorrectionModal");

// Board Controls
const adminBoardFilters = document.getElementById("adminBoardFilters");
const quickManualBtnWrap = document.getElementById("quickManualBtnWrap");
const bulkActionsRow = document.getElementById("bulkActionsRow");
const boardDate = document.getElementById("boardDate");
const boardDateBadge = document.getElementById("boardDateBadge");
const boardDept = document.getElementById("boardDept");
const btnPrevDay = document.getElementById("btnPrevDay");
const btnToday = document.getElementById("btnToday");
const btnNextDay = document.getElementById("btnNextDay");
const tableTitle = document.getElementById("tableTitle");
const attendanceTable = document.getElementById("attendanceTable");

// Bulk Action Buttons
const btnMarkAllPresent = document.getElementById("btnMarkAllPresent");
const btnMarkAllAbsent = document.getElementById("btnMarkAllAbsent");

// Correction Modal
const correctionModal = document.getElementById("correctionModal");
const btnCloseCorrectionModal = document.getElementById("btnCloseCorrectionModal");
const btnCancelCorrection = document.getElementById("btnCancelCorrection");
const btnSubmitCorrection = document.getElementById("btnSubmitCorrection");
const correctionDate = document.getElementById("correctionDate");
const correctionReason = document.getElementById("correctionReason");

// Pending Corrections Table (Admin/HR)
const pendingCorrectionsBox = document.getElementById("pendingCorrectionsBox");
const correctionsTable = document.getElementById("correctionsTable");
const pendingCorrectionsCount = document.getElementById("pendingCorrectionsCount");

// Manual Attendance Modal (Admin/HR)
const manualAttendanceModal = document.getElementById("manualAttendanceModal");
const btnOpenManualModal = document.getElementById("btnOpenManualModal");
const btnCloseManualModal = document.getElementById("btnCloseManualModal");
const btnCancelManual = document.getElementById("btnCancelManual");
const btnSaveManual = document.getElementById("btnSaveManual");
const manualModalTitle = document.getElementById("manualModalTitle");
const manualRecordId = document.getElementById("manualRecordId");
const manualEmployee = document.getElementById("manualEmployee");
const manualDate = document.getElementById("manualDate");
const manualCheckIn = document.getElementById("manualCheckIn");
const manualCheckOut = document.getElementById("manualCheckOut");
const manualStatus = document.getElementById("manualStatus");

// Added: subtitle, table head, employee correction status, full-history modal
const attSubtitle = document.getElementById("attSubtitle");
const attendanceHead = document.getElementById("attendanceHead");
const attKpiGrid = document.getElementById("attKpiGrid");
const myCorrectionsBox = document.getElementById("myCorrectionsBox");
const myCorrectionsTable = document.getElementById("myCorrectionsTable");
const myCorrectionsCount = document.getElementById("myCorrectionsCount");
const btnMyFullHistory = document.getElementById("btnMyFullHistory");
const historyModalTitle = document.getElementById("historyModalTitle");
const historyBody = document.getElementById("historyBody");
const btnCloseHistoryModal = document.getElementById("btnCloseHistoryModal");

const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
let myDeptName = "-";

// State Variables
let currentUserProfile = null;
let currentEmpRecord = null;
let isManager = false;
let currentFilterStatus = "all";
let activeDate = getToday();
let loadedBoardRows = [];
let allActiveEmployees = [];

// 1. Digital Clock & Date Updater
// 1. Digital Clock & Date Updater
const startDigitalClock = () => {
  const updateClock = () => {
    const now = new Date();
    const timeStr = now.toLocaleTimeString("en-US", {
      timeZone: "Asia/Karachi",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: true
    });
    const dateStr = now.toLocaleDateString("en-US", {
      timeZone: "Asia/Karachi",
      weekday: "long",
      year: "numeric",
      month: "short",
      day: "numeric"
    });

    if (liveDigitalClock) liveDigitalClock.innerText = timeStr;
    if (liveClockDate) liveClockDate.innerText = ` Pakistan Standard Time • ${dateStr}`;
  };

  updateClock();
  // setInterval(updateClock, 1000);
};


// 2. Check Today's Punch State for Current Employee
const checkTodayPunchState = async () => {
  if (!currentEmpRecord) return;

  const today = getToday();
  try {
    const { data: att } = await supabase
      .from("attendance")
      .select("*")
      .eq("employee_id", currentEmpRecord.id)
      .eq("date", today)
      .maybeSingle();

    if (!att) {
      btnCheckIn.disabled = false;
      btnCheckOut.disabled = true;
      punchStatusText.innerHTML = `<span class="punch-status-unmarked">⚪ You have not clocked in today yet.</span>`;
    } else if (att.check_in && !att.check_out) {
      btnCheckIn.disabled = true;
      btnCheckOut.disabled = false;
      punchStatusText.innerHTML = `<span class="punch-status-clocked">🟢 Clocked In at ${formatTime(att.check_in)} (${att.status.toUpperCase()})</span>`;
    } else {
      btnCheckIn.disabled = true;
      btnCheckOut.disabled = true;
      punchStatusText.innerHTML = `<span class="punch-status-completed">🔵 Day Completed: In ${formatTime(att.check_in)} • Out ${formatTime(att.check_out)} (${att.status.toUpperCase()})</span>`;
    }
  } catch (error) {
    console.error("Check today punch error:", error);
  }
};

// Browser location for the server-side geofence check
const getPosition = () => new Promise((resolve) => {
  if (!navigator.geolocation) return resolve(null);
  navigator.geolocation.getCurrentPosition(
    (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
    () => resolve(null),
    { enableHighAccuracy: true, timeout: 8000, maximumAge: 0 }
  );
});

// 3. Employee Clock In Handler
btnCheckIn.onclick = async () => {
  if (!currentEmpRecord) return;

  setButtonLoading(btnCheckIn, "Stamping...");
  try {
    const today = getToday();
    const nowIso = new Date().toISOString();

    const pos = await getPosition();
    const { data, error } = await supabase.rpc("record_check_in", {
      p_employee_id: currentEmpRecord.id,
      p_lat: pos ? pos.lat : null,
      p_lng: pos ? pos.lng : null
    });
    if (error) {
      Swal.fire({ icon: "error", title: "Clock-in Error", text: error.message });
      return;
    }

    await addAuditLog("ATTENDANCE_CHECK_IN", `employee: ${currentEmpRecord.code}`, null, data);
    Swal.fire({
      icon: "success",
      title: "Clocked In Successfully!",
      text: `Timestamp stamped: ${formatTime(data.check_in)} • Status: ${data.status.toUpperCase()}`
    });

    await checkTodayPunchState();
    if (isManager) await loadAttendanceBoard();
    else await loadEmployeeAttendanceHistory();
  } catch (error) {
    console.error("Check in error:", error);
    Swal.fire({ icon: "error", title: "Error", text: error.message });
  } finally {
    restoreButton(btnCheckIn);
  }
};

// 4. Employee Clock Out Handler
btnCheckOut.onclick = async () => {
  if (!currentEmpRecord) return;

  setButtonLoading(btnCheckOut, "Stamping...");
  try {
    const today = getToday();
    const nowIso = new Date().toISOString();

    const { data, error } = await supabase.rpc("record_check_out", { p_employee_id: currentEmpRecord.id });
    if (error) {
      Swal.fire({ icon: "error", title: "Clock-out Error", text: error.message });
      return;
    }
    const hoursWorked = Number(data.hours_worked) || 0;
    const existing = null;

    await addAuditLog("ATTENDANCE_CHECK_OUT", `employee: ${currentEmpRecord.code}`, existing, data);
    Swal.fire({
      icon: "success",
      title: "Clocked Out Successfully!",
      text: `Total hours: ${hoursWorked.toFixed(1)} hrs. Final Status: ${data.status.toUpperCase()}`
    });

    await checkTodayPunchState();
    if (isManager) await loadAttendanceBoard();
    else await loadEmployeeAttendanceHistory();
  } catch (error) {
    console.error("Check out error:", error);
    Swal.fire({ icon: "error", title: "Error", text: error.message });
  } finally {
    restoreButton(btnCheckOut);
  }
};

// 5. Employee Personal Attendance History
const loadEmployeeAttendanceHistory = async () => {
  if (!currentEmpRecord) return;

  try {
    const { data, error } = await supabase
      .from("attendance")
      .select("*")
      .eq("employee_id", currentEmpRecord.id)
      .order("date", { ascending: false })
      .limit(30);

    if (error) {
      console.error("Fetch personal attendance error:", error);
      return;
    }

    tableTitle.innerText = "My Attendance History (Past 30 Days)";
    (() => {
      const rows = data || [];
      const cnt = (st) => rows.filter((r) => r.status === st).length;
      let hrs = 0;
      rows.forEach((r) => { if (r.check_in && r.check_out) hrs += (new Date(r.check_out) - new Date(r.check_in)) / 36e5; });
      let box = document.getElementById("mySummary");
      if (!box) {
        box = document.createElement("div");
        box.id = "mySummary";
        box.style.cssText = "display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:12px;margin:0 0 16px";
        const host = attendanceTable.closest("table");
        const target = host.closest(".table-responsive") || host;
        target.parentElement.insertBefore(box, target);
      }
      const tile = (l, v) => `<div style="background:var(--card);border:1px solid var(--border);border-radius:12px;padding:12px 14px"><div style="font-size:12px;color:var(--muted)">${l}</div><div style="font:700 22px var(--font-main)">${v}</div></div>`;
      box.innerHTML = tile("Present", cnt("present")) + tile("Late", cnt("late")) + tile("Half days", cnt("half_day")) + tile("Absent", cnt("absent")) + tile("Hours worked", hrs.toFixed(1));
    })();
    boardDateBadge.innerText = "Personal Log";
    attendanceTable.innerHTML = "";

    if (!data || data.length === 0) {
      attendanceTable.innerHTML = `<tr><td colspan="6" class="table-empty-row">No attendance records found yet. Use the clock in button above!</td></tr>`;
      return;
    }

    for (let i = 0; i < data.length; i++) {
      const row = data[i];
      let statusKey = row.status;
      if (row.check_in && !row.check_out && row.date < getToday()) {
        statusKey = "missing_checkout";
      }

      const badgeHtml = `<span class="badge ${statusKey}">${statusKey.replace("_", " ").toUpperCase()}</span>`;

      attendanceTable.innerHTML += `
        <tr>
          <td><strong>${row.date}</strong></td>
          <td>${esc(myDeptName)}</td>
          <td>${formatTime(row.check_in)}</td>
          <td>${formatTime(row.check_out)}</td>
          <td>${badgeHtml}</td>
          <td>
            <button class="small-btn grey btn-request-corr" data-date="${row.date}">Request Correction</button>
          </td>
        </tr>
      `;
    }

    const corrBtns = attendanceTable.querySelectorAll(".btn-request-corr");
    corrBtns.forEach((btn) => {
      btn.onclick = () => {
        correctionDate.value = btn.dataset.date;
        correctionReason.value = "";
        openModal("correctionModal");
      };
    });
  } catch (error) {
    console.error("Personal attendance load error:", error);
  }
};

// 6. Admin / HR Attendance Board Loader
const loadAttendanceBoard = async () => {
  const selectedDate = boardDate.value || getToday();
  activeDate = selectedDate;
  const selectedDeptId = boardDept.value;

  boardDateBadge.innerText = selectedDate === getToday() ? "Today" : selectedDate;

  try {
    // 1. Fetch active employees
    let empQuery = supabase
      .from("employees")
      .select("id, code, name, department_id, departments(name)")
      .eq("status", "active");

    if (selectedDeptId) {
      empQuery = empQuery.eq("department_id", selectedDeptId);
    }
    const { data: employeesData } = await empQuery.order("name");
    allActiveEmployees = employeesData || [];

    // 2. Fetch Attendance for this date
    const { data: attData } = await supabase
      .from("attendance")
      .select("*")
      .eq("date", selectedDate);

    // 3. Fetch Approved leaves for this date
    const { data: leavesData } = await supabase
      .from("leaves")
      .select("employee_id, reason")
      .eq("status", "approved")
      .lte("start_date", selectedDate)
      .gte("end_date", selectedDate);

    const onLeaveMap = {};
    (leavesData || []).forEach((l) => {
      onLeaveMap[l.employee_id] = l;
    });

    const attMap = {};
    (attData || []).forEach((a) => {
      attMap[a.employee_id] = a;
    });

    // Compute status and populate rows
    let presentCount = 0;
    let absentCount = 0;
    let lateCount = 0;
    let halfDayCount = 0;
    let leaveCount = 0;

    loadedBoardRows = allActiveEmployees.map((emp) => {
      const att = attMap[emp.id];
      const leave = onLeaveMap[emp.id];

      let status = "absent";
      let checkIn = "-";
      let checkOut = "-";
      let recordId = null;

      if (att) {
        status = att.status;
        checkIn = formatTime(att.check_in);
        checkOut = formatTime(att.check_out);
        recordId = att.id;

        if (att.check_in && !att.check_out && selectedDate < getToday()) {
          status = "missing_checkout";
        }
      } else if (leave) {
        status = "on_leave";
      }

      // Count stats
      if (status === "present") presentCount++;
      else if (status === "late") {
        lateCount++;
        presentCount++;
      } else if (status === "half_day") {
        halfDayCount++;
        presentCount++;
      } else if (status === "on_leave") leaveCount++;
      else absentCount++;

      return {
        emp,
        deptName: emp.departments ? emp.departments.name : "-",
        checkIn,
        checkOut,
        rawCheckIn: att?.check_in,
        rawCheckOut: att?.check_out,
        status,
        recordId
      };
    });

    // Update KPI Card Counters
    if (kpiTotalStaff) kpiTotalStaff.innerText = allActiveEmployees.length;
    if (kpiPresentCount) kpiPresentCount.innerText = presentCount;
    if (kpiAbsentCount) kpiAbsentCount.innerText = absentCount;
    if (kpiLateCount) kpiLateCount.innerText = lateCount;
    if (kpiLeaveCount) kpiLeaveCount.innerText = leaveCount;

    // Update Filter Tab Badges
    if (countAll) countAll.innerText = allActiveEmployees.length;
    if (countPresent) countPresent.innerText = presentCount;
    if (countAbsent) countAbsent.innerText = absentCount;
    if (countLate) countLate.innerText = lateCount;
    if (countHalfDay) countHalfDay.innerText = halfDayCount;
    if (countLeave) countLeave.innerText = leaveCount;

    tableTitle.innerText = `Workforce Attendance Board (${selectedDate})`;

    renderFilteredBoard();
  } catch (error) {
    console.error("Attendance board load error:", error);
  }
};

// 7. Render Filtered Rows in Board Table
const renderFilteredBoard = () => {
  attendanceTable.innerHTML = "";

  const filtered = loadedBoardRows.filter((row) => {
    if (currentFilterStatus === "all") return true;
    if (currentFilterStatus === "present") return row.status === "present";
    if (currentFilterStatus === "absent") return row.status === "absent";
    if (currentFilterStatus === "late") return row.status === "late";
    if (currentFilterStatus === "half_day") return row.status === "half_day";
    if (currentFilterStatus === "on_leave") return row.status === "on_leave";
    return true;
  });

  if (filtered.length === 0) {
    attendanceTable.innerHTML = `<tr><td colspan="7" class="table-empty-row">No records matching status "${currentFilterStatus.toUpperCase()}".</td></tr>`;
    return;
  }

  for (let i = 0; i < filtered.length; i++) {
    const item = filtered[i];
    const badgeHtml = `<span class="badge ${item.status}">${item.status.replace("_", " ").toUpperCase()}</span>`;

    let actionsHtml = `
      <div class="action-btn-group">
        <button type="button" class="btn-act act-present btn-quick-status" data-emp="${item.emp.id}" data-status="present" title="Mark Present"> Present</button>
        <button type="button" class="btn-act act-absent btn-quick-status" data-emp="${item.emp.id}" data-status="absent" title="Mark Absent"> Absent</button>
        <button type="button" class="btn-act act-late btn-quick-status" data-emp="${item.emp.id}" data-status="late" title="Mark Late"> Late</button>
        <button type="button" class="btn-act act-edit btn-edit-record" data-emp="${item.emp.id}" data-name="${item.emp.name}" data-status="${item.status}" data-rec="${item.recordId || ''}" title="Adjust Exact Times">✏️</button>
      </div>
    `;

    attendanceTable.innerHTML += `
      <tr>
        <td><strong>${activeDate}</strong></td>
        <td><button type="button" class="emp-link btn-emp-history" data-emp="${item.emp.id}" data-name="${esc(item.emp.name)}" data-code="${esc(item.emp.code)}" title="View full attendance history">${esc(item.emp.name)}</button> <span class="emp-code-sub">(${esc(item.emp.code)})</span></td>
        <td>${item.deptName}</td>
        <td>${item.checkIn}</td>
        <td>${item.checkOut}</td>
        <td>${badgeHtml}</td>
        <td>${actionsHtml}</td>
      </tr>
    `;
  }

  // Click on a name -> all months of that person's attendance
  attendanceTable.querySelectorAll(".btn-emp-history").forEach((btn) => {
    btn.onclick = () => openEmployeeHistory(btn.dataset.emp, btn.dataset.name, btn.dataset.code);
  });

  // Bind Instant Quick-Status Buttons
  const quickBtns = attendanceTable.querySelectorAll(".btn-quick-status");
  quickBtns.forEach((btn) => {
    btn.onclick = async () => {
      const empId = btn.dataset.emp;
      const statusToSet = btn.dataset.status;
      await quickSetAttendanceStatus(empId, activeDate, statusToSet);
    };
  });

  // Bind Edit Record Buttons
  const editBtns = attendanceTable.querySelectorAll(".btn-edit-record");
  editBtns.forEach((btn) => {
    btn.onclick = () => {
      const empId = btn.dataset.emp;
      const recId = btn.dataset.rec;
      const status = btn.dataset.status;
      openManualModalFor(empId, activeDate, recId, status);
    };
  });
};

// 8. Quick Status Update (Single Click Mark Present / Absent / Late)
const quickSetAttendanceStatus = async (employeeId, targetDate, status) => {
  try {
    let checkInVal = null;
    let checkOutVal = null;

    if (status === "present") {
      checkInVal = `${targetDate}T09:00:00Z`;
      checkOutVal = `${targetDate}T17:00:00Z`;
    } else if (status === "late") {
      checkInVal = `${targetDate}T09:30:00Z`;
      checkOutVal = `${targetDate}T17:00:00Z`;
    } else if (status === "half_day") {
      checkInVal = `${targetDate}T09:00:00Z`;
      checkOutVal = `${targetDate}T13:00:00Z`;
    }

    const { error } = await supabase
      .from("attendance")
      .upsert(
        {
          employee_id: employeeId,
          date: targetDate,
          check_in: checkInVal,
          check_out: checkOutVal,
          status: status
        },
        { onConflict: "employee_id,date" }
      );

    if (error) {
      Swal.fire({ icon: "error", title: "Update Failed", text: error.message });
      return;
    }

    await addAuditLog(`ATTENDANCE_MARK_${status.toUpperCase()}`, "attendance", null, {
      employee_id: employeeId,
      date: targetDate,
      status: status
    });

    // Refresh board smoothly
    await loadAttendanceBoard();
  } catch (error) {
    console.error("Quick set status error:", error);
    Swal.fire({ icon: "error", title: "Error", text: error.message });
  }
};

// 9. Bulk Mark Actions for HR / Admin
btnMarkAllPresent.onclick = async () => {
  const unmarked = loadedBoardRows.filter((r) => r.status === "absent" && !r.recordId);
  if (unmarked.length === 0) {
    Swal.fire({
      icon: "info",
      title: "All Accounted For",
      text: "All employees already have attendance or leave marked for this date."
    });
    return;
  }

  const result = await Swal.fire({
    icon: "question",
    title: "Mark All Unmarked as Present?",
    text: `This will record standard attendance (09:00 - 17:00, Present) for ${unmarked.length} staff members on ${activeDate}.`,
    showCancelButton: true,
    confirmButtonText: "Yes, Mark All Present",
    cancelButtonText: "Cancel"
  });

  if (!result.isConfirmed) return;

  setButtonLoading(btnMarkAllPresent, "Marking...");
  try {
    const payload = unmarked.map((item) => ({
      employee_id: item.emp.id,
      date: activeDate,
      check_in: `${activeDate}T09:00:00Z`,
      check_out: `${activeDate}T17:00:00Z`,
      status: "present"
    }));

    const { error } = await supabase.from("attendance").upsert(payload, { onConflict: "employee_id,date" });
    if (error) throw error;

    await addAuditLog("BULK_MARK_PRESENT", "attendance", null, { count: unmarked.length, date: activeDate });

    Swal.fire({
      icon: "success",
      title: "Marked All Present",
      text: `Successfully marked ${unmarked.length} staff members as Present for ${activeDate}.`
    });

    await loadAttendanceBoard();
  } catch (error) {
    console.error("Bulk mark present error:", error);
    Swal.fire({ icon: "error", title: "Error", text: error.message });
  } finally {
    restoreButton(btnMarkAllPresent);
  }
};

btnMarkAllAbsent.onclick = async () => {
  const unmarked = loadedBoardRows.filter((r) => r.status === "absent" && !r.recordId);
  if (unmarked.length === 0) {
    Swal.fire({
      icon: "info",
      title: "All Accounted For",
      text: "All employees already have records for this date."
    });
    return;
  }

  const result = await Swal.fire({
    icon: "warning",
    title: "Mark All Unmarked as Absent?",
    text: `This will officially record ${unmarked.length} staff members as ABSENT on ${activeDate}. This may affect payroll deductions.`,
    showCancelButton: true,
    confirmButtonText: "Yes, Mark Absent",
    cancelButtonText: "Cancel"
  });

  if (!result.isConfirmed) return;

  setButtonLoading(btnMarkAllAbsent, "Marking...");
  try {
    const payload = unmarked.map((item) => ({
      employee_id: item.emp.id,
      date: activeDate,
      check_in: null,
      check_out: null,
      status: "absent"
    }));

    const { error } = await supabase.from("attendance").upsert(payload, { onConflict: "employee_id,date" });
    if (error) throw error;

    await addAuditLog("BULK_MARK_ABSENT", "attendance", null, { count: unmarked.length, date: activeDate });

    Swal.fire({
      icon: "success",
      title: "Marked All Absent",
      text: `Successfully recorded ${unmarked.length} staff members as Absent for ${activeDate}.`
    });

    await loadAttendanceBoard();
  } catch (error) {
    console.error("Bulk mark absent error:", error);
    Swal.fire({ icon: "error", title: "Error", text: error.message });
  } finally {
    restoreButton(btnMarkAllAbsent);
  }
};

// 10. Manual Attendance Modal Setup
const openManualModalFor = (employeeId = "", dateVal = "", recordId = "", status = "present") => {
  manualModalTitle.innerText = recordId ? "Edit Attendance Record" : "Record New Attendance";
  manualRecordId.value = recordId;
  manualDate.value = dateVal || activeDate;
  manualStatus.value = status && status !== "missing_checkout" ? status : "present";

  // Populate employee select
  manualEmployee.innerHTML = `<option value="">-- Choose Employee --</option>`;
  allActiveEmployees.forEach((emp) => {
    const selected = String(emp.id) === String(employeeId) ? "selected" : "";
    manualEmployee.innerHTML += `<option value="${emp.id}" ${selected}>${emp.name} (${emp.code})</option>`;
  });

  openModal("manualAttendanceModal");
};

if (btnOpenManualModal) btnOpenManualModal.onclick = () => openManualModalFor();
if (btnCloseManualModal) btnCloseManualModal.onclick = () => closeModal("manualAttendanceModal");
if (btnCancelManual) btnCancelManual.onclick = () => closeModal("manualAttendanceModal");

btnSaveManual.onclick = async () => {
  const empId = manualEmployee.value;
  const targetDate = manualDate.value;
  const inTime = manualCheckIn.value;
  const outTime = manualCheckOut.value;
  const status = manualStatus.value;

  if (!empId || !targetDate) {
    Swal.fire({ icon: "warning", title: "Validation Error", text: "Please select an employee and date." });
    return;
  }

  setButtonLoading(btnSaveManual, "Saving...");
  try {
    const checkInIso = inTime ? `${targetDate}T${inTime}:00Z` : null;
    const checkOutIso = outTime ? `${targetDate}T${outTime}:00Z` : null;

    const { error } = await supabase.from("attendance").upsert(
      {
        employee_id: empId,
        date: targetDate,
        check_in: checkInIso,
        check_out: checkOutIso,
        status: status
      },
      { onConflict: "employee_id,date" }
    );

    if (error) throw error;

    await addAuditLog("ATTENDANCE_MANUAL_SAVE", "attendance", null, {
      employee_id: empId,
      date: targetDate,
      status: status
    });

    closeModal("manualAttendanceModal");
    Swal.fire({ icon: "success", title: "Saved!", text: "Attendance record successfully saved." });

    await loadAttendanceBoard();
  } catch (error) {
    console.error("Save manual attendance error:", error);
    Swal.fire({ icon: "error", title: "Error", text: error.message });
  } finally {
    restoreButton(btnSaveManual);
  }
};

// 11. Date Navigation Controls
btnPrevDay.onclick = () => {
  const d = new Date(activeDate + "T00:00:00");
  d.setDate(d.getDate() - 1);
  boardDate.value = d.toLocaleDateString("en-CA");
  loadAttendanceBoard();
};

btnNextDay.onclick = () => {
  const d = new Date(activeDate + "T00:00:00");
  d.setDate(d.getDate() + 1);
  boardDate.value = d.toLocaleDateString("en-CA");
  loadAttendanceBoard();
};

btnToday.onclick = () => {
  boardDate.value = getToday();
  loadAttendanceBoard();
};

boardDate.onchange = () => loadAttendanceBoard();
boardDept.onchange = () => loadAttendanceBoard();

// 12. Status Filter Tabs Handling
const filterPills = document.querySelectorAll(".filter-pill");
filterPills.forEach((pill) => {
  pill.onclick = () => {
    filterPills.forEach((p) => p.classList.remove("active"));
    pill.classList.add("active");
    currentFilterStatus = pill.dataset.filter;
    renderFilteredBoard();
  };
});

// 13. Missed Punch Corrections Review (Admin & HR)
const loadPendingCorrections = async () => {
  try {
    const { data, error } = await supabase
      .from("corrections")
      .select("*, employees(name, code, user_id)")
      .eq("status", "pending")
      .order("date", { ascending: false });

    if (error) {
      console.error("Fetch corrections error:", error);
      return;
    }

    if (pendingCorrectionsCount) pendingCorrectionsCount.innerText = `${(data || []).length} Pending`;

    correctionsTable.innerHTML = "";
    if (!data || data.length === 0) {
      correctionsTable.innerHTML = `<tr><td colspan="5" class="table-empty-row">No pending correction requests.</td></tr>`;
      return;
    }

    for (let i = 0; i < data.length; i++) {
      const item = data[i];
      const empName = item.employees ? `${item.employees.name} (${item.employees.code})` : "Staff #" + item.employee_id;

      correctionsTable.innerHTML += `
        <tr>
          <td><strong>${empName}</strong></td>
          <td>${item.date}</td>
          <td>${item.reason}</td>
          <td><span class="badge pending">PENDING</span></td>
          <td>
            <div class="btn-table-action-group">
              <button class="small-btn green btn-approve-corr" data-id="${item.id}" data-emp="${item.employee_id}" data-date="${item.date}" data-uid="${item.employees?.user_id}">Approve</button>
              <button class="small-btn red btn-reject-corr" data-id="${item.id}" data-uid="${item.employees?.user_id}">Reject</button>
            </div>
          </td>
        </tr>
      `;
    }

    // Approve handlers
    const approveBtns = correctionsTable.querySelectorAll(".btn-approve-corr");
    approveBtns.forEach((btn) => {
      btn.onclick = async () => {
        await resolveCorrection(btn.dataset.id, btn.dataset.emp, btn.dataset.date, "approved", btn.dataset.uid);
      };
    });

    // Reject handlers
    const rejectBtns = correctionsTable.querySelectorAll(".btn-reject-corr");
    rejectBtns.forEach((btn) => {
      btn.onclick = async () => {
        await resolveCorrection(btn.dataset.id, null, null, "rejected", btn.dataset.uid);
      };
    });
  } catch (error) {
    console.error("Load corrections error:", error);
  }
};

const resolveCorrection = async (correctionId, employeeId, targetDate, decision, empUserId) => {
  const result = await Swal.fire({
    icon: "question",
    title: `Confirm ${decision.toUpperCase()}`,
    text: `Are you sure you want to mark this correction request as ${decision}?`,
    showCancelButton: true,
    confirmButtonText: `Yes, ${decision}`
  });

  if (!result.isConfirmed) return;

  try {
    await supabase.from("corrections").update({
      status: decision,
      reviewed_by: currentUserProfile.id,
      reviewed_at: new Date().toISOString()
    }).eq("id", correctionId);

// Remove the resolved request's row from the pending table right away
correctionsTable.querySelector(`[data-id="${correctionId}"]`)?.closest("tr")?.remove();


    if (decision === "approved" && employeeId && targetDate) {
      await supabase.from("attendance").upsert({
        employee_id: employeeId,
        date: targetDate,
        check_in: `${targetDate}T09:00:00Z`,
        check_out: `${targetDate}T17:00:00Z`,
        status: "present"
      }, { onConflict: "employee_id,date" });
    }

    if (empUserId) {
      await sendNotification(empUserId, `Your attendance correction for ${targetDate || 'date'} was marked ${decision} by HR.`, { type: "attendance", link: "attendance.html" });
    }

    await addAuditLog(`CORRECTION_${decision.toUpperCase()}`, "corrections", { id: correctionId }, { decision });
    Swal.fire({ icon: "success", title: "Resolved", text: `Correction marked as ${decision}.` });

    await loadPendingCorrections();
    if (isManager) await loadAttendanceBoard();
  } catch (error) {
    console.error("Resolve correction error:", error);
    Swal.fire({ icon: "error", title: "Error", text: error.message });
  }
};

// 14. Correction Submission (Employee Modal)
btnOpenCorrectionModal.onclick = () => {
  correctionDate.value = getToday();
  correctionReason.value = "";
  openModal("correctionModal");
};

btnCloseCorrectionModal.onclick = () => closeModal("correctionModal");
btnCancelCorrection.onclick = () => closeModal("correctionModal");

btnSubmitCorrection.onclick = async () => {
  if (!currentEmpRecord) return;
  const targetDate = correctionDate.value;
  const reason = correctionReason.value.trim();

  if (!targetDate || !reason || reason.length < 3) {
    Swal.fire({ icon: "warning", title: "Validation Error", text: "Please provide both date and a valid reason." });
    return;
  }

  setButtonLoading(btnSubmitCorrection, "Submitting...");
  try {
    const { error } = await supabase.from("corrections").insert({
      employee_id: currentEmpRecord.id,
      date: targetDate,
      reason: reason,
      status: "pending"
    });

    if (error) throw error;

    await addAuditLog("REQUEST_CORRECTION", `employee: ${currentEmpRecord.code}`, null, { date: targetDate, reason });
    closeModal("correctionModal");
    Swal.fire({
      icon: "success",
      title: "Correction Submitted",
      text: "Your correction request has been routed to HR for review."
    });
    if (!isManager) await loadMyCorrections();
  } catch (error) {
    console.error("Submit correction error:", error);
    Swal.fire({ icon: "error", title: "Error", text: error.message });
  } finally {
    restoreButton(btnSubmitCorrection);
  }
};

// 15. Load Departments dropdown for board
const loadBoardDepartments = async () => {
  try {
    const { data: depts } = await supabase.from("departments").select("*").order("name");
    boardDept.innerHTML = `<option value="">All Departments</option>`;
    (depts || []).forEach((d) => {
      boardDept.innerHTML += `<option value="${d.id}">${d.name}</option>`;
    });
  } catch (e) {
    console.error("Depts board load error:", e);
  }
};

// 15b. Employee: status of own correction requests
const loadMyCorrections = async () => {
  if (!currentEmpRecord || !myCorrectionsTable) return;
  const { data, error } = await supabase
    .from("corrections")
    .select("id, date, reason, status, reviewed_at, created_at")
    .eq("employee_id", currentEmpRecord.id)
    .order("created_at", { ascending: false });

  if (error) {
    console.error("My corrections error:", error);
    myCorrectionsTable.innerHTML = `<tr><td colspan="4" class="table-empty-row">Could not load your requests.</td></tr>`;
    return;
  }
  const rows = data || [];
  const pending = rows.filter((r) => r.status === "pending").length;
  if (myCorrectionsCount) myCorrectionsCount.innerText = `${pending} Pending`;
  if (rows.length === 0) {
    myCorrectionsTable.innerHTML = `<tr><td colspan="4" class="table-empty-row">You have not submitted any correction requests.</td></tr>`;
    return;
  }
  myCorrectionsTable.innerHTML = rows.map((r) => `
    <tr>
      <td><strong>${esc(r.date)}</strong></td>
      <td>${esc(r.reason)}</td>
      <td><span class="badge ${esc(r.status)}">${esc(r.status).toUpperCase()}</span></td>
      <td>${r.reviewed_at ? new Date(r.reviewed_at).toLocaleDateString("en-CA", { timeZone: "Asia/Karachi" }) : "-"}</td>
    </tr>`).join("");
};

// 15c. Full attendance history (every month) for one person - Admin / HR
const fetchAllAttendance = async (employeeId) => {
  const pageSize = 1000;
  let from = 0;
  let all = [];
  while (true) {
    const { data, error } = await supabase
      .from("attendance")
      .select("*")
      .eq("employee_id", employeeId)
      .order("date", { ascending: false })
      .range(from, from + pageSize - 1);
    if (error) throw error;
    all = all.concat(data || []);
    if (!data || data.length < pageSize) break;
    from += pageSize;
  }
  return all;
};

const monthLabel = (ym) => {
  const [y, m] = ym.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("en-US", { month: "long", year: "numeric" });
};

const openEmployeeHistory = async (employeeId, name, code) => {
  historyModalTitle.innerText = `Attendance History - ${name}${code ? " (" + code + ")" : ""}`;
  historyBody.innerHTML = `<div class="att-history-empty">Loading all months...</div>`;
  openModal("historyModal");

  try {
    const rows = await fetchAllAttendance(employeeId);
    if (rows.length === 0) {
      historyBody.innerHTML = `<div class="att-history-empty">No attendance records exist for this person yet.</div>`;
      return;
    }

    const months = {};
    rows.forEach((r) => {
      const key = String(r.date).substring(0, 7);
      (months[key] = months[key] || []).push(r);
    });
    const keys = Object.keys(months).sort().reverse();
    const today = getToday();

    historyBody.innerHTML = keys.map((key, idx) => {
      const list = months[key];
      const cnt = (st) => list.filter((r) => r.status === st).length;
      let hrs = 0;
      list.forEach((r) => { if (r.check_in && r.check_out) hrs += (new Date(r.check_out) - new Date(r.check_in)) / 36e5; });
      const body = list.map((r) => {
        const st = r.check_in && !r.check_out && r.date < today ? "missing_checkout" : r.status;
        return `<tr>
          <td><strong>${esc(r.date)}</strong></td>
          <td>${formatTime(r.check_in)}</td>
          <td>${formatTime(r.check_out)}</td>
          <td><span class="badge ${esc(st)}">${esc(st).replace("_", " ").toUpperCase()}</span></td>
        </tr>`;
      }).join("");
      return `<details class="att-month-block" ${idx === 0 ? "open" : ""}>
        <summary>
          <span>${monthLabel(key)}</span>
          <span class="att-month-sum">Present ${cnt("present")} • Late ${cnt("late")} • Half-day ${cnt("half_day")} • Absent ${cnt("absent")} • On leave ${cnt("on_leave")} • Hours ${hrs.toFixed(1)}</span>
        </summary>
        <div class="table-responsive">
          <table>
            <thead><tr><th>Date</th><th>Check-In</th><th>Check-Out</th><th>Status</th></tr></thead>
            <tbody>${body}</tbody>
          </table>
        </div>
      </details>`;
    }).join("");
  } catch (error) {
    console.error("History load error:", error);
    historyBody.innerHTML = `<div class="att-history-empty">Could not load history: ${esc(error.message)}</div>`;
  }
};

if (btnCloseHistoryModal) btnCloseHistoryModal.onclick = () => closeModal("historyModal");

// ============================================================================
// ===== 15b. AUTO CHECK-OUT (6:30 PM Pakistan time) =====
// ============================================================================
const AUTO_CHECKOUT_HOUR = 18;
const AUTO_CHECKOUT_MIN = 30;

// Database function chalao: jin ka check-out reh gaya unka 6:30 PM laga dega
const runAutoCheckout = async () => {
  try {
    const { data, error } = await supabase.rpc("auto_checkout_overdue");
    if (error) {
      console.error("Auto checkout error:", error);
      return;
    }
    // Agar kisi ka check-out laga to screen refresh karo
    if (Number(data) > 0) {
      await checkTodayPunchState();
      if (isManager) await loadAttendanceBoard();
      else await loadEmployeeAttendanceHistory();
    }
  } catch (error) {
    console.error("Auto checkout error:", error);
  }
};

// Page khula ho to theek 6:30 PM par khud chala de (Pakistan time)
const scheduleAutoCheckout = () => {
  const nowKhi = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Karachi" }));
  const target = new Date(nowKhi);
  target.setHours(AUTO_CHECKOUT_HOUR, AUTO_CHECKOUT_MIN, 5, 0);
  const wait = target - nowKhi;
  if (wait > 0) setTimeout(runAutoCheckout, wait);
};

// 16. Initialize Attendance Module
const initAttendance = async () => {
  const authInfo = await checkLogin();
  if (!authInfo) return;

  currentUserProfile = authInfo.profile;
  currentEmpRecord = authInfo.employee;
  isManager = currentUserProfile.role === "admin" || currentUserProfile.role === "hr";

  startDigitalClock();

  // 6:30 PM guzar gaya ho to pehle auto check-out lagao, phir baqi screen load karo
  await runAutoCheckout();
  scheduleAutoCheckout();

  if (!isManager) {
    // Employee view: only own punch, own history, own correction requests
    [quickManualBtnWrap, attKpiGrid, adminBoardFilters, bulkActionsRow, pendingCorrectionsBox, manualAttendanceModal]
      .forEach((el) => { if (el) el.remove(); });
    if (attSubtitle) attSubtitle.innerText = "Clock in / out, view your attendance history and track your correction requests";
    if (attendanceHead) {
      attendanceHead.innerHTML = `<tr>
        <th>Date</th><th>Department</th><th>Check-In</th><th>Check-Out</th><th>Status</th><th class="att-actions-col">Actions</th>
      </tr>`;
    }
    if (myCorrectionsBox) {
      myCorrectionsBox.classList.remove("is-hidden");
      myCorrectionsBox.style.display = "block";
    }
    if (currentEmpRecord && currentEmpRecord.department_id) {
      const { data: dept } = await supabase.from("departments").select("name").eq("id", currentEmpRecord.department_id).maybeSingle();
      if (dept && dept.name) myDeptName = dept.name;
    }
  } else if (currentEmpRecord && btnMyFullHistory) {
    btnMyFullHistory.classList.remove("is-hidden");
    btnMyFullHistory.onclick = () => openEmployeeHistory(currentEmpRecord.id, currentEmpRecord.name, currentEmpRecord.code);
  }

  // Employee punch box visible if user has employee record
  if (currentEmpRecord) {
    employeePunchBox.classList.remove("is-hidden");
    employeePunchBox.style.display = "flex";
    await checkTodayPunchState();
    if (!isManager) {
      await loadEmployeeAttendanceHistory();
      await loadMyCorrections();
    }
  }

  // Admin / HR Management controls visible
  if (isManager) {
    attKpiGrid.classList.remove("is-hidden");
    attKpiGrid.style.display = "grid";
    adminBoardFilters.classList.remove("is-hidden");
    adminBoardFilters.style.display = "block";
    bulkActionsRow.classList.remove("is-hidden");
    bulkActionsRow.style.display = "flex";
    quickManualBtnWrap.classList.remove("is-hidden");
    quickManualBtnWrap.style.display = "block";
    pendingCorrectionsBox.classList.remove("is-hidden");
    pendingCorrectionsBox.style.display = "block";

    boardDate.value = getToday();
    await loadBoardDepartments();
    await loadAttendanceBoard();
    await loadPendingCorrections();
  }
};

initAttendance();
