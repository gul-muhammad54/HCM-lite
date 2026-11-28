
// import supabase from "./credential.js";
// import Swal from "./alert.js";
// import {
//   checkLogin,
//   setButtonLoading,
//   restoreButton,
//   addAuditLog,
//   sendNotification,
//   calculateTaxMonthly,
//   openModal,
//   closeModal,
//   calculateWorkingDays,
//   getToday
// } from "./common.js";

// // DOM elements
// const payrollControlBox = document.getElementById("payrollControlBox");
// const payrollMonth = document.getElementById("payrollMonth");
// const workingDaysInput = document.getElementById("workingDaysInput");
// const btnGenerateDraft = document.getElementById("btnGenerateDraft");
// const btnFinalizeRun = document.getElementById("btnFinalizeRun");
// const payrollRunBanner = document.getElementById("payrollRunBanner");
// const payslipsTableTitle = document.getElementById("payslipsTableTitle");
// const payslipsTable = document.getElementById("payslipsTable");
// const payrollHistoryBox = document.getElementById("payrollHistoryBox");
// const payrollHistoryTable = document.getElementById("payrollHistoryTable");

// // Printable Voucher Modal elements
// const btnClosePayslipModal = document.getElementById("btnClosePayslipModal");
// const btnCloseSlip = document.getElementById("btnCloseSlip");
// const btnPrintSlip = document.getElementById("btnPrintSlip");
// const slipCompany = document.getElementById("slipCompany");
// const slipMonth = document.getElementById("slipMonth");
// const slipStatusBadge = document.getElementById("slipStatusBadge");
// const slipEmpName = document.getElementById("slipEmpName");
// const slipEmpCode = document.getElementById("slipEmpCode");
// const slipEmpDept = document.getElementById("slipEmpDept");
// const slipEmpDes = document.getElementById("slipEmpDes");
// const slipBasic = document.getElementById("slipBasic");
// const slipAllowances = document.getElementById("slipAllowances");
// const slipGross = document.getElementById("slipGross");
// const slipDeductDays = document.getElementById("slipDeductDays");
// const slipDeductions = document.getElementById("slipDeductions");
// const slipTax = document.getElementById("slipTax");
// const slipNet = document.getElementById("slipNet");

// let currentUserProfile = null;
// let currentEmpRecord = null;
// let isManager = false;
// let isAdmin = false;
// let companySettings = null;
// let activeRun = null;
// let holidaysList = [];

// // 1. Company & Holidays info load
// const loadPayrollMeta = async () => {
//   try {
//     const { data: comp } = await supabase.from("company").select("*").eq("id", 1).maybeSingle();
//     companySettings = comp || { name: "HCM Lite" };

//     const { data: hols } = await supabase.from("holidays").select("date");
//     holidaysList = (hols || []).map((h) => h.date);
//   } catch (error) {
//     console.error("Meta payroll error:", error);
//   }
// };

// // 2. Calculate / Generate Payroll Draft
// btnGenerateDraft.onclick = async () => {
//   const month = payrollMonth.value;
//   const standardWorkingDays = Number(workingDaysInput.value) || 22;

//   if (!month) {
//     Swal.fire({ icon: "warning", title: "Select Month", text: "Please select payroll month (YYYY-MM)." });
//     return;
//   }

//   // Check if run already finalized
//   if (activeRun && activeRun.month === month && activeRun.status === "finalized") {
//     Swal.fire({
//       icon: "warning",
//       title: "Run Locked",
//       text: "This payroll run is already finalized and cannot be recalculated."
//     });
//     return;
//   }

//   setButtonLoading(btnGenerateDraft, "Calculating...");

//   try {
//     // 1. Fetch all active employees
//     const { data: employees, error: empError } = await supabase
//       .from("employees")
//       .select("*, departments(name), designations(name)")
//       .eq("status", "active");

//     if (empError) throw empError;

//     if (!employees || employees.length === 0) {
//       Swal.fire({ icon: "info", title: "No Employees", text: "No active employees found to run payroll." });
//       return;
//     }

//     const monthStart = `${month}-01`;
//     const year = Number(month.split("-")[0]);
//     const monthNum = Number(month.split("-")[1]);
//     const lastDayOfMonth = new Date(year, monthNum, 0).getDate();
//     const monthEnd = `${month}-${String(lastDayOfMonth).padStart(2, "0")}`;

//     // Only days that have already passed can be absent (a month in progress must not
//     // charge the days that have not happened yet)
//     const todayStr = getToday();
//     if (monthStart > todayStr) {
//       Swal.fire({ icon: "warning", title: "Future Month", text: "Payroll cannot be calculated for a month that has not started." });
//       return;
//     }
//     let cutoff = monthEnd;
//     if (todayStr <= monthEnd) {
//       const y = new Date(todayStr + "T00:00:00");
//       y.setDate(y.getDate() - 1);
//       cutoff = y.toLocaleDateString("en-CA");
//     }

//     // Every working day (Mon-Fri, not a holiday) between two dates
//     const workingDaysBetween = (from, to) => {
//       const list = [];
//       if (!from || !to || from > to) return list;
//       const cur = new Date(from + "T00:00:00");
//       const end = new Date(to + "T00:00:00");
//       while (cur <= end) {
//         const dow = cur.getDay();
//         const ds = cur.toLocaleDateString("en-CA");
//         if (dow !== 0 && dow !== 6 && !holidaysList.includes(ds)) list.push(ds);
//         cur.setDate(cur.getDate() + 1);
//       }
//       return list;
//     };

//     // 2. Fetch Unpaid leave type ID
//     const { data: unpaidType } = await supabase.from("leave_types").select("id").eq("name", "Unpaid").maybeSingle();
//     const unpaidTypeId = unpaidType ? unpaidType.id : null;

//     // 3. Upsert payroll_runs record (draft)
//     let runId = activeRun ? activeRun.id : null;
//     if (!runId) {
//       const { data: existingRun } = await supabase.from("payroll_runs").select("id, status").eq("month", month).maybeSingle();
//       if (existingRun) {
//         if (existingRun.status === "finalized") {
//           Swal.fire({ icon: "warning", title: "Locked", text: "This month's run is already finalized." });
//           return;
//         }
//         runId = existingRun.id;
//       } else {
//         const { data: newRun, error: runError } = await supabase
//           .from("payroll_runs")
//           .insert({
//             month: month,
//             status: "draft",
//             working_days: standardWorkingDays,
//             created_by: currentUserProfile ? currentUserProfile.id : null
//           })
//           .select("id")
//           .single();

//         if (runError) throw runError;
//         runId = newRun.id;
//       }
//     }

//     // 4. Load the month's attendance and approved leaves once (all employees)
//     const attRows = [];
//     for (let from = 0; ; from += 1000) {
//       const { data: page, error: attErr } = await supabase
//         .from("attendance")
//         .select("employee_id, date, status")
//         .gte("date", monthStart)
//         .lte("date", monthEnd)
//         .range(from, from + 999);
//       if (attErr) throw attErr;
//       attRows.push(...(page || []));
//       if (!page || page.length < 1000) break;
//     }
//     const attByEmp = {};
//     attRows.forEach((r) => {
//       (attByEmp[r.employee_id] = attByEmp[r.employee_id] || {})[r.date] = r.status;
//     });

//     const { data: leaveRows, error: leaveErr } = await supabase
//       .from("leaves")
//       .select("employee_id, leave_type_id, start_date, end_date")
//       .eq("status", "approved")
//       .lte("start_date", monthEnd)
//       .gte("end_date", monthStart);
//     if (leaveErr) throw leaveErr;
//     const leavesByEmp = {};
//     (leaveRows || []).forEach((l) => {
//       (leavesByEmp[l.employee_id] = leavesByEmp[l.employee_id] || []).push(l);
//     });

//     let runTotalGross = 0;
//     let runTotalDeductions = 0;
//     let runTotalTax = 0;
//     let runTotalNet = 0;
//     let slipCount = 0;

//     // 5. Calculate for each employee
//     for (let i = 0; i < employees.length; i++) {
//       const emp = employees[i];

//       // Not yet joined in this month -> no payslip
//       if (emp.join_date && emp.join_date > monthEnd) continue;

//       const fullBasic = Number(emp.basic) || 0;
//       const fullGross = fullBasic * 1.5;
//       // Per-day rate = full Gross / 22 (the rate does not shrink for joiners)
//       const perDaySalary = Math.round(fullGross / standardWorkingDays);

//       // Joiners: pay only for working days since the join date, and only those days can be absent
//       let firstDay = monthStart;
//       let ratio = 1;
//       if (emp.join_date && emp.join_date > monthStart) {
//         firstDay = emp.join_date;
//         const workingDaysSinceJoin = calculateWorkingDays(emp.join_date, monthEnd, holidaysList);
//         ratio = Math.min(1, workingDaysSinceJoin / standardWorkingDays);
//       }
//       const basic = Math.round(fullBasic * ratio);
//       const gross = Math.round(fullGross * ratio);

//       // Go through each working day: present/late = paid, half-day = 0.5 deducted,
//       // approved paid leave = paid, approved unpaid leave = deducted, nothing = absent
//       const myAtt = attByEmp[emp.id] || {};
//       const myLeaves = leavesByEmp[emp.id] || [];
//       let absentDaysCount = 0;
//       let unpaidDaysCount = 0;
//       let halfDaysCount = 0;

//       const days = workingDaysBetween(firstDay, cutoff);
//       for (let d = 0; d < days.length; d++) {
//         const day = days[d];
//         const st = myAtt[day];
//         if (st === "present" || st === "late") continue;
//         if (st === "half_day") { halfDaysCount++; continue; }
//         const lv = myLeaves.find((l) => l.start_date <= day && l.end_date >= day);
//         if (lv) {
//           if (unpaidTypeId && lv.leave_type_id === unpaidTypeId) unpaidDaysCount++;
//           continue;
//         }
//         if (st === "on_leave") continue;
//         absentDaysCount++;
//       }

//       // Deductions formula: (absent + unpaid + 0.5 * half_days) * per_day (never more than the gross)
//       const deductionDays = absentDaysCount + unpaidDaysCount + 0.5 * halfDaysCount;
//       const totalDeductions = Math.min(gross, Math.round(deductionDays * perDaySalary));

//       // Tax slab on the full monthly gross, prorated for joiners
//       const monthlyTax = Math.round(calculateTaxMonthly(fullGross) * ratio);

//       // Net
//       const net = Math.max(0, gross - totalDeductions - monthlyTax);

//       runTotalGross += gross;
//       runTotalDeductions += totalDeductions;
//       runTotalTax += monthlyTax;
//       runTotalNet += net;
//       slipCount++;

//       // Upsert payslip matching table schema
//       const { error: slipError } = await supabase.from("payslips").upsert(
//         {
//           run_id: runId,
//           employee_id: emp.id,
//           basic: basic,
//           per_day_salary: perDaySalary,
//           gross: gross,
//           deductions: totalDeductions,
//           tax: monthlyTax,
//           net: net,
//           absent_days: absentDaysCount,
//           unpaid_days: unpaidDaysCount,
//           half_days: halfDaysCount
//         },
//         { onConflict: "run_id,employee_id" }
//       );
//       if (slipError) throw new Error(`Could not save payslip for ${emp.name}: ${slipError.message}`);
//     }

//     // Save the run totals (the banner "Total Net Payout" reads these)
//     const { error: totalsError } = await supabase.from("payroll_runs").update({
//       working_days: standardWorkingDays,
//       total_gross: runTotalGross,
//       total_deductions: runTotalDeductions,
//       total_tax: runTotalTax,
//       total_net: runTotalNet
//     }).eq("id", runId);
//     if (totalsError) throw new Error("Could not save payroll totals: " + totalsError.message);

//     await addAuditLog("CALCULATE_PAYROLL_DRAFT", `payroll_run: ${month}`, null, {
//       month: month,
//       total_net: runTotalNet
//     });

//     Swal.fire({
//       icon: "success",
//       title: "Payroll Draft Generated!",
//       text: `Calculated for ${slipCount} employees. Total Net: PKR ${runTotalNet.toLocaleString()}`
//     });

//     await checkActivePayrollRun();
//     await loadPayslips();
//     await loadPayrollHistory();
//   } catch (error) {
//     console.error("Generate payroll error:", error);
//     Swal.fire({ icon: "error", title: "Error", text: error.message });
//   } finally {
//     restoreButton(btnGenerateDraft);
//   }
// };

// // 3. Finalize Payroll Run (Admin Only)
// btnFinalizeRun.onclick = async () => {
//   if (!activeRun || activeRun.status === "finalized") return;

//   const result = await Swal.fire({
//     icon: "warning",
//     title: "Lock & Finalize Payroll?",
//     text: `Once finalized, payroll for ${activeRun.month} will be permanently locked and notifications dispatched to all staff. Proceed?`,
//     showCancelButton: true,
//     confirmButtonColor: "#16a34a",
//     confirmButtonText: "Yes, Finalize Payroll"
//   });

//   if (!result.isConfirmed) return;

//   setButtonLoading(btnFinalizeRun, "Locking...");

//   try {
//     const { error: runError } = await supabase.from("payroll_runs").update({
//       status: "finalized",
//       finalized_by: currentUserProfile ? currentUserProfile.id : null,
//       finalized_at: new Date().toISOString()
//     }).eq("id", activeRun.id);

//     if (runError) throw runError;

//     // Dispatches notification to all employees
//     const { data: slips } = await supabase
//       .from("payslips")
//       .select("employee_id, employees(user_id)")
//       .eq("run_id", activeRun.id);

//     for (let s = 0; s < (slips || []).length; s++) {
//       const uid = slips[s].employees?.user_id;
//       if (uid) {
//         await sendNotification(uid, `Your payslip for ${activeRun.month} has been finalized. Download your voucher now.`);
//       }
//     }

//     await addAuditLog("FINALIZE_PAYROLL", `payroll_run: ${activeRun.month}`, null, { run_id: activeRun.id });

//     Swal.fire({
//       icon: "success",
//       title: "Payroll Finalized!",
//       text: `Payroll for ${activeRun.month} is locked. All staff notified.`
//     });

//     await checkActivePayrollRun();
//     await loadPayslips();
//     await loadPayrollHistory();
//   } catch (error) {
//     console.error("Finalize error:", error);
//     Swal.fire({ icon: "error", title: "Error", text: error.message });
//   } finally {
//     restoreButton(btnFinalizeRun);
//   }
// };

// // 4. Check active run status
// const checkActivePayrollRun = async () => {
//   const month = payrollMonth.value;
//   if (!month) return;

//   try {
//     const { data: run } = await supabase.from("payroll_runs").select("*").eq("month", month).maybeSingle();
//     activeRun = run;

//     if (run) {
//       const badgeClass = run.status === "finalized" ? "finalized" : "draft";
//       payrollRunBanner.innerHTML = `
//         Current Run Status: <span class="badge ${badgeClass}">${run.status.toUpperCase()}</span>
//         • Total Net Payout: PKR ${Number(run.total_net).toLocaleString()}
//       `;

//       if (isAdmin && run.status === "draft") {
//         btnFinalizeRun.classList.remove("is-hidden");
//         btnFinalizeRun.style.display = "inline-flex";
//       } else {
//         btnFinalizeRun.classList.add("is-hidden");
//         btnFinalizeRun.style.display = "none";
//       }
//     } else {
//       payrollRunBanner.innerHTML = `<span class="text-muted">No run created yet for ${month}.</span>`;
//       btnFinalizeRun.classList.add("is-hidden");
//       btnFinalizeRun.style.display = "none";
//     }
//   } catch (error) {
//     console.error("Check active run error:", error);
//   }
// };

// payrollMonth.onchange = async () => {
//   await checkActivePayrollRun();
//   await loadPayslips();
// };

// // 5. Load Payslips Table
// const loadPayslips = async () => {
//   try {
//     let query = supabase
//       .from("payslips")
//       .select("*, payroll_runs(month, status), employees(code, name, user_id, basic, departments(name), designations(name))")
//       .order("id", { ascending: false });

//     if (!isManager && currentEmpRecord) {
//       query = query.eq("employee_id", currentEmpRecord.id);
//       payslipsTableTitle.innerText = "My Payslips";
//     } else {
//       const selectedMonth = payrollMonth.value;
//       if (selectedMonth && activeRun) {
//         query = query.eq("run_id", activeRun.id);
//       } else if (selectedMonth && !activeRun) {
//         query = query.eq("run_id", -1); // no run for this month yet
//       }
//       payslipsTableTitle.innerText = "Staff Payslips Overview";
//     }

//     const { data, error } = await query;
//     if (error) {
//       console.error("Fetch payslips error:", error);
//       payslipsTable.innerHTML = `<tr><td colspan="8" class="table-empty-row">Could not load payslips: ${error.message}</td></tr>`;
//       return;
//     }

//     payslipsTable.innerHTML = "";
//     if (!data || data.length === 0) {
//       payslipsTable.innerHTML = `<tr><td colspan="8" class="table-empty-row">No payslips generated for this period.</td></tr>`;
//       return;
//     }

//     for (let i = 0; i < data.length; i++) {
//       const item = data[i];
//       const monthStr = item.payroll_runs ? item.payroll_runs.month : "-";
//       const empName = item.employees ? `${item.employees.name} (${item.employees.code})` : "Employee #" + item.employee_id;

//       const basicVal = Number(item.basic || item.employees?.basic || Math.round(Number(item.gross) / 1.5));

//       payslipsTable.innerHTML += `
//         <tr>
//           <td><strong>${monthStr}</strong></td>
//           <td>${empName}</td>
//           <td>PKR ${basicVal.toLocaleString()}</td>
//           <td>PKR ${Number(item.gross).toLocaleString()}</td>
//           <td class="payslip-amount-deduct">-PKR ${Number(item.deductions).toLocaleString()}</td>
//           <td class="payslip-amount-deduct">-PKR ${Number(item.tax).toLocaleString()}</td>
//           <td><strong class="payslip-amount-net">PKR ${Number(item.net).toLocaleString()}</strong></td>
//           <td>
//             <button class="small-btn blue btn-view-slip" data-idx="${i}">View Voucher</button>
//           </td>
//         </tr>
//       `;
//     }

//     // View Voucher button listeners
//     const viewButtons = payslipsTable.querySelectorAll(".btn-view-slip");
//     for (let v = 0; v < viewButtons.length; v++) {
//       viewButtons[v].onclick = () => {
//         const idx = Number(viewButtons[v].dataset.idx);
//         renderVoucherModal(data[idx]);
//       };
//     }
//   } catch (error) {
//     console.error("Load payslips error:", error);
//   }
// };

// // 5b. Payroll Runs History / Archive (all months, Admin / HR)
// const loadPayrollHistory = async () => {
//   if (!payrollHistoryTable) return;
//   const { data, error } = await supabase.from("payroll_runs").select("*").order("month", { ascending: false });
//   if (error) {
//     payrollHistoryTable.innerHTML = `<tr><td colspan="8" class="table-empty-row">Could not load history: ${error.message}</td></tr>`;
//     return;
//   }
//   if (!data || data.length === 0) {
//     payrollHistoryTable.innerHTML = `<tr><td colspan="8" class="table-empty-row">No payroll runs yet.</td></tr>`;
//     return;
//   }
//   const money = (v) => `PKR ${Number(v || 0).toLocaleString()}`;
//   payrollHistoryTable.innerHTML = data.map((r) => `
//     <tr>
//       <td><strong>${r.month}</strong></td>
//       <td><span class="badge ${r.status === "finalized" ? "finalized" : "draft"}">${String(r.status).toUpperCase()}</span></td>
//       <td>${r.working_days ?? "-"}</td>
//       <td>${money(r.total_gross)}</td>
//       <td>${money(r.total_deductions)}</td>
//       <td>${money(r.total_tax)}</td>
//       <td><strong>${money(r.total_net)}</strong></td>
//       <td><button type="button" class="small-btn blue btn-open-run" data-month="${r.month}">View Payslips</button></td>
//     </tr>`).join("");

//   payrollHistoryTable.querySelectorAll(".btn-open-run").forEach((btn) => {
//     btn.onclick = async () => {
//       payrollMonth.value = btn.dataset.month;
//       await checkActivePayrollRun();
//       await loadPayslips();
//       payslipsTableTitle.scrollIntoView({ behavior: "smooth", block: "start" });
//     };
//   });
// };

// // 6. Render Voucher Modal
// const renderVoucherModal = (slip) => {
//   if (!slip) return;

//   slipCompany.innerText = companySettings ? companySettings.name : "HCM Lite";
//   slipMonth.innerText = slip.payroll_runs ? slip.payroll_runs.month : payrollMonth.value;

//   const isFin = slip.payroll_runs && slip.payroll_runs.status === "finalized";
//   slipStatusBadge.className = isFin ? "badge finalized" : "badge draft";
//   slipStatusBadge.innerText = isFin ? "FINALIZED" : "DRAFT";

//   slipEmpName.innerText = slip.employees ? slip.employees.name : "Staff";
//   slipEmpCode.innerText = slip.employees ? slip.employees.code : "-";
//   slipEmpDept.innerText = slip.employees?.departments ? slip.employees.departments.name : "General";
//   slipEmpDes.innerText = slip.employees?.designations ? slip.employees.designations.name : "Staff";

//   const basic = Number(slip.basic || slip.employees?.basic || Math.round(Number(slip.gross) / 1.5));
//   const gross = Number(slip.gross) || 0;
//   const allowances = Math.max(0, gross - basic);
//   const deductions = Number(slip.deductions) || 0;
//   const tax = Number(slip.tax) || 0;
//   const net = Number(slip.net) || 0;

//   const deductDays = (Number(slip.absent_days) || 0) + (Number(slip.unpaid_days) || 0) + 0.5 * (Number(slip.half_days) || 0);

//   slipBasic.innerText = `PKR ${basic.toLocaleString()}`;
//   slipAllowances.innerText = `PKR ${allowances.toLocaleString()}`;
//   slipGross.innerText = `PKR ${gross.toLocaleString()}`;
//   slipDeductDays.innerText = deductDays;
//   slipDeductions.innerText = `-PKR ${deductions.toLocaleString()}`;
//   slipTax.innerText = `-PKR ${tax.toLocaleString()}`;
//   slipNet.innerText = `PKR ${net.toLocaleString()}`;

//   openModal("payslipModal");
// };

// btnClosePayslipModal.onclick = () => closeModal("payslipModal");
// btnCloseSlip.onclick = () => closeModal("payslipModal");
// btnPrintSlip.onclick = () => window.print();

// // Initialization
// const initPayroll = async () => {
//   const authInfo = await checkLogin();
//   if (!authInfo) return;

//   currentUserProfile = authInfo.profile;
//   currentEmpRecord = authInfo.employee;
//   isAdmin = currentUserProfile.role === "admin";
//   isManager = isAdmin || currentUserProfile.role === "hr";

//   await loadPayrollMeta();

//   // Set default current month (YYYY-MM)
//   const todayStr = getToday();
//   payrollMonth.value = todayStr.substring(0, 7);

//   if (isManager) {
//     payrollControlBox.classList.remove("is-hidden");
//     payrollControlBox.style.display = "block";
//     await checkActivePayrollRun();
//     if (payrollHistoryBox) {
//       payrollHistoryBox.classList.remove("is-hidden");
//       payrollHistoryBox.style.display = "block";
//       await loadPayrollHistory();
//     }
//   }

//   await loadPayslips();
// };

// initPayroll();


import supabase from "./credential.js";
import Swal from "./alert.js";
import {
  checkLogin,
  setButtonLoading,
  restoreButton,
  addAuditLog,
  sendNotification,
  calculateTaxMonthly,
  openModal,
  closeModal,
  calculateWorkingDays,
  getToday
} from "./common.js";

// DOM elements
const payrollControlBox = document.getElementById("payrollControlBox");
const payrollMonth = document.getElementById("payrollMonth");
const workingDaysInput = document.getElementById("workingDaysInput");
const btnGenerateDraft = document.getElementById("btnGenerateDraft");
const btnFinalizeRun = document.getElementById("btnFinalizeRun");
const payrollRunBanner = document.getElementById("payrollRunBanner");
const payslipsTableTitle = document.getElementById("payslipsTableTitle");
const payslipsTable = document.getElementById("payslipsTable");
const payrollHistoryBox = document.getElementById("payrollHistoryBox");
const payrollHistoryTable = document.getElementById("payrollHistoryTable");

// Printable Voucher Modal elements
const btnClosePayslipModal = document.getElementById("btnClosePayslipModal");
const btnCloseSlip = document.getElementById("btnCloseSlip");
const btnPrintSlip = document.getElementById("btnPrintSlip");
const slipCompany = document.getElementById("slipCompany");
const slipMonth = document.getElementById("slipMonth");
const slipStatusBadge = document.getElementById("slipStatusBadge");
const slipEmpName = document.getElementById("slipEmpName");
const slipEmpCode = document.getElementById("slipEmpCode");
const slipEmpDept = document.getElementById("slipEmpDept");
const slipEmpDes = document.getElementById("slipEmpDes");
const slipBasic = document.getElementById("slipBasic");
const slipAllowances = document.getElementById("slipAllowances");
const slipGross = document.getElementById("slipGross");
const slipDeductDays = document.getElementById("slipDeductDays");
const slipDeductions = document.getElementById("slipDeductions");
const slipTax = document.getElementById("slipTax");
const slipNet = document.getElementById("slipNet");

let currentUserProfile = null;
let currentEmpRecord = null;
let isManager = false;
let isAdmin = false;
let companySettings = null;
let activeRun = null;
let holidaysList = [];

// ---------------------------------------------------------------------------
// Attendance Timing Policy (used ONLY for payroll deductions). Times = Asia/Karachi.
//  Entry : up to 09:15 free | 09:15-10:00 late, per-minute deduction |
//          10:00-13:00 half day | after 13:00 full day
//  Exit  : before 13:00 full day | 13:00-18:00 half day | 18:00 (closing) or later = no deduction
// ---------------------------------------------------------------------------
const POLICY = {
  freeUntil: 9 * 60 + 15,
  lateUntil: 10 * 60,
  halfDayEntryUntil: 13 * 60,
  exitFullDayBefore: 13 * 60,
  closing: 18 * 60,
  dayMinutes: 9 * 60 // 09:00 -> 18:00, used for the per-minute rate (per-day salary / 540)
};

const karachiMinutes = (iso) => {
  const d = new Date(iso);
  return (d.getUTCHours() * 60 + d.getUTCMinutes() + 300) % 1440; // UTC+5
};

// Returns the deduction for one day as a fraction of a day (0 to 1), or null when there are no
// real punch times (HR-entered/corrected rows keep their marked status, as before).
const policyDeductionDays = (t) => {
  if (!t || !t.check_in) return null;
  if (/T\d{2}:\d{2}:00(\.0+)?(Z|\+00(:00)?)$/.test(String(t.check_in))) return null; // manual/HR entry
  const entry = karachiMinutes(t.check_in);
  let entryDays = 0;
  if (entry <= POLICY.freeUntil) entryDays = 0;
  else if (entry < POLICY.lateUntil) entryDays = (entry - POLICY.freeUntil) / POLICY.dayMinutes;
  else if (entry < POLICY.halfDayEntryUntil) entryDays = 0.5;
  else entryDays = 1;

  let exitDays = 0;
  if (t.check_out) {
    const out = karachiMinutes(t.check_out);
    if (out < POLICY.exitFullDayBefore) exitDays = 1;
    else if (out < POLICY.closing) exitDays = 0.5;
  }
  return Math.min(1, entryDays + exitDays);
};

// 1. Company & Holidays info load
const loadPayrollMeta = async () => {
  try {
    const { data: comp } = await supabase.from("company").select("*").eq("id", 1).maybeSingle();
    companySettings = comp || { name: "HCM Lite" };

    const { data: hols } = await supabase.from("holidays").select("date");
    holidaysList = (hols || []).map((h) => h.date);
  } catch (error) {
    console.error("Meta payroll error:", error);
  }
};

// 2. Calculate / Generate Payroll Draft
btnGenerateDraft.onclick = async () => {
  const month = payrollMonth.value;
  const standardWorkingDays = Number(workingDaysInput.value) || 22;

  if (!month) {
    Swal.fire({ icon: "warning", title: "Select Month", text: "Please select payroll month (YYYY-MM)." });
    return;
  }

  // Check if run already finalized
  if (activeRun && activeRun.month === month && activeRun.status === "finalized") {
    Swal.fire({
      icon: "warning",
      title: "Run Locked",
      text: "This payroll run is already finalized and cannot be recalculated."
    });
    return;
  }

  setButtonLoading(btnGenerateDraft, "Calculating...");

  try {
    // 1. Fetch all active employees
    const { data: employees, error: empError } = await supabase
      .from("employees")
      .select("*, departments(name), designations(name)")
      .eq("status", "active");

    if (empError) throw empError;

    if (!employees || employees.length === 0) {
      Swal.fire({ icon: "info", title: "No Employees", text: "No active employees found to run payroll." });
      return;
    }

    const monthStart = `${month}-01`;
    const year = Number(month.split("-")[0]);
    const monthNum = Number(month.split("-")[1]);
    const lastDayOfMonth = new Date(year, monthNum, 0).getDate();
    const monthEnd = `${month}-${String(lastDayOfMonth).padStart(2, "0")}`;

    // Only days that have already passed can be absent (a month in progress must not
    // charge the days that have not happened yet)
    const todayStr = getToday();
    if (monthStart > todayStr) {
      Swal.fire({ icon: "warning", title: "Future Month", text: "Payroll cannot be calculated for a month that has not started." });
      return;
    }
    let cutoff = monthEnd;
    if (todayStr <= monthEnd) {
      const y = new Date(todayStr + "T00:00:00");
      y.setDate(y.getDate() - 1);
      cutoff = y.toLocaleDateString("en-CA");
    }

    // Every working day (Mon-Fri, not a holiday) between two dates
    const workingDaysBetween = (from, to) => {
      const list = [];
      if (!from || !to || from > to) return list;
      const cur = new Date(from + "T00:00:00");
      const end = new Date(to + "T00:00:00");
      while (cur <= end) {
        const dow = cur.getDay();
        const ds = cur.toLocaleDateString("en-CA");
        if (dow !== 0 && dow !== 6 && !holidaysList.includes(ds)) list.push(ds);
        cur.setDate(cur.getDate() + 1);
      }
      return list;
    };

    // 2. Fetch Unpaid leave type ID
    const { data: unpaidType } = await supabase.from("leave_types").select("id").eq("name", "Unpaid").maybeSingle();
    const unpaidTypeId = unpaidType ? unpaidType.id : null;

    // 3. Upsert payroll_runs record (draft)
    let runId = activeRun ? activeRun.id : null;
    if (!runId) {
      const { data: existingRun } = await supabase.from("payroll_runs").select("id, status").eq("month", month).maybeSingle();
      if (existingRun) {
        if (existingRun.status === "finalized") {
          Swal.fire({ icon: "warning", title: "Locked", text: "This month's run is already finalized." });
          return;
        }
        runId = existingRun.id;
      } else {
        const { data: newRun, error: runError } = await supabase
          .from("payroll_runs")
          .insert({
            month: month,
            status: "draft",
            working_days: standardWorkingDays,
            created_by: currentUserProfile ? currentUserProfile.id : null
          })
          .select("id")
          .single();

        if (runError) throw runError;
        runId = newRun.id;
      }
    }

    // 4. Load the month's attendance and approved leaves once (all employees)
    const attRows = [];
    for (let from = 0; ; from += 1000) {
      const { data: page, error: attErr } = await supabase
        .from("attendance")
        .select("employee_id, date, status, check_in, check_out")
        .gte("date", monthStart)
        .lte("date", monthEnd)
        .range(from, from + 999);
      if (attErr) throw attErr;
      attRows.push(...(page || []));
      if (!page || page.length < 1000) break;
    }
    const attByEmp = {};
    attRows.forEach((r) => {
      (attByEmp[r.employee_id] = attByEmp[r.employee_id] || {})[r.date] = r.status;
    });
    const timesByEmp = {};
    attRows.forEach((r) => {
      (timesByEmp[r.employee_id] = timesByEmp[r.employee_id] || {})[r.date] = { check_in: r.check_in, check_out: r.check_out };
    });

    const { data: leaveRows, error: leaveErr } = await supabase
      .from("leaves")
      .select("employee_id, leave_type_id, start_date, end_date")
      .eq("status", "approved")
      .lte("start_date", monthEnd)
      .gte("end_date", monthStart);
    if (leaveErr) throw leaveErr;
    const leavesByEmp = {};
    (leaveRows || []).forEach((l) => {
      (leavesByEmp[l.employee_id] = leavesByEmp[l.employee_id] || []).push(l);
    });

    let runTotalGross = 0;
    let runTotalDeductions = 0;
    let runTotalTax = 0;
    let runTotalNet = 0;
    let slipCount = 0;
    const unmarkedWarnings = [];

    // 5. Calculate for each employee
    for (let i = 0; i < employees.length; i++) {
      const emp = employees[i];

      // Not yet joined in this month -> no payslip
      if (emp.join_date && emp.join_date > monthEnd) continue;

      const fullBasic = Number(emp.basic) || 0;
      const fullGross = fullBasic * 1.5;
      // Per-day rate = full Gross / 22 (the rate does not shrink for joiners)
      const perDaySalary = Math.round(fullGross / standardWorkingDays);

      // Joiners: pay only for working days since the join date, and only those days can be absent
      let firstDay = monthStart;
      let ratio = 1;
      if (emp.join_date && emp.join_date > monthStart) {
        firstDay = emp.join_date;
        const workingDaysSinceJoin = calculateWorkingDays(emp.join_date, monthEnd, holidaysList);
        ratio = Math.min(1, workingDaysSinceJoin / standardWorkingDays);
      }
      const basic = Math.round(fullBasic * ratio);
      const gross = Math.round(fullGross * ratio);

      // Go through each working day: present/late = paid, half-day = 0.5 deducted,
      // approved paid leave = paid, approved unpaid leave = deducted, nothing = absent
      const myAtt = attByEmp[emp.id] || {};
      const myTimes = timesByEmp[emp.id] || {};
      const myLeaves = leavesByEmp[emp.id] || [];
      let absentDaysCount = 0;
      let unpaidDaysCount = 0;
      let halfDaysCount = 0;
      let presentDaysCount = 0; // present + late days (these are the paid days)
      let unmarkedDaysCount = 0; // working days with no attendance and no leave (counted as absent)

      const days = workingDaysBetween(firstDay, cutoff);
      for (let d = 0; d < days.length; d++) {
        const day = days[d];
        const st = myAtt[day];
        if (st === "present" || st === "late" || st === "half_day") {
          // Attendance Timing Policy: deduction comes from the real check-in / check-out times
          const pol = policyDeductionDays(myTimes[day]);
          if (pol === null) {
            if (st === "half_day") halfDaysCount++; else presentDaysCount++;
          } else if (pol >= 1) {
            absentDaysCount++;                 // full day deducted
          } else {
            presentDaysCount++;
            halfDaysCount += pol * 2;          // 0.5 x half_days = pol day(s) (half day = 1, late minutes = fraction)
          }
          continue;
        }
        const lv = myLeaves.find((l) => l.start_date <= day && l.end_date >= day);
        if (lv) {
          if (unpaidTypeId && lv.leave_type_id === unpaidTypeId) unpaidDaysCount++;
          continue;
        }
        if (st === "on_leave") continue;
        if (!st) unmarkedDaysCount++;
        absentDaysCount++;
      }
      if (unmarkedDaysCount > 0) unmarkedWarnings.push({ name: emp.name, code: emp.code, days: unmarkedDaysCount });

      // ---------------------------------------------------------------
      // Payroll calculation (attendance based, per-day deduction)
      //   Full Gross      = Basic x 1.5            (Basic + 50% allowances)
      //   Per-day salary  = Full Gross / Working days
      //   Deduction days  = Absent + Unpaid leave + 0.5 x Half-days
      //                     (only days that already passed; approved PAID leave is NOT deducted)
      //   Deductions      = Deduction days x Per-day salary   (never more than the Gross)
      //   Salary after deductions = Gross - Deductions
      //   Income tax      = slab rate of the full monthly gross, applied on the salary after deductions
      //   Net payable     = Gross - Deductions - Tax  (never negative)
      // ---------------------------------------------------------------
      const deductionDays = absentDaysCount + unpaidDaysCount + 0.5 * halfDaysCount;
      const totalDeductions = Math.min(gross, Math.max(0, Math.round(deductionDays * perDaySalary)));
      const earnedSalary = Math.max(0, gross - totalDeductions);

      const fullMonthlyTax = Math.max(0, calculateTaxMonthly(fullGross));
      const effectiveTaxRate = fullGross > 0 ? Math.min(1, fullMonthlyTax / fullGross) : 0;
      const monthlyTax = Math.min(earnedSalary, Math.max(0, Math.round(earnedSalary * effectiveTaxRate)));

      const net = Math.max(0, earnedSalary - monthlyTax);

      runTotalGross += gross;
      runTotalDeductions += totalDeductions;
      runTotalTax += monthlyTax;
      runTotalNet += net;
      slipCount++;

      // Upsert payslip matching table schema
      const { error: slipError } = await supabase.from("payslips").upsert(
        {
          run_id: runId,
          employee_id: emp.id,
          basic: basic,
          per_day_salary: perDaySalary,
          gross: gross,
          deductions: totalDeductions,
          tax: monthlyTax,
          net: net,
          absent_days: absentDaysCount,
          unpaid_days: unpaidDaysCount,
          half_days: Math.round(halfDaysCount * 10000) / 10000
        },
        { onConflict: "run_id,employee_id" }
      );
      if (slipError) throw new Error(`Could not save payslip for ${emp.name}: ${slipError.message}`);
    }

    // Save the run totals (the banner "Total Net Payout" reads these)
    const { error: totalsError } = await supabase.from("payroll_runs").update({
      working_days: standardWorkingDays,
      total_gross: runTotalGross,
      total_deductions: runTotalDeductions,
      total_tax: runTotalTax,
      total_net: runTotalNet
    }).eq("id", runId);
    if (totalsError) throw new Error("Could not save payroll totals: " + totalsError.message);

    await addAuditLog("CALCULATE_PAYROLL_DRAFT", `payroll_run: ${month}`, null, {
      month: month,
      total_net: runTotalNet
    });

    if (unmarkedWarnings.length > 0) {
      const esc = (t) => String(t ?? "").replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
      const lines = unmarkedWarnings
        .slice(0, 10)
        .map((w) => `<li>${esc(w.name)} (${esc(w.code)}): ${w.days} day(s)</li>`)
        .join("");
      const more = unmarkedWarnings.length > 10 ? `<p>...and ${unmarkedWarnings.length - 10} more.</p>` : "";
      Swal.fire({
        icon: "warning",
        title: "Draft generated - check attendance",
        html: `<p>Calculated for ${slipCount} employees. Total Net: PKR ${runTotalNet.toLocaleString()}</p>
               <p>These employees have working days with <b>no attendance record</b> (counted as Absent). Please verify attendance and recalculate before finalizing:</p>
               <ul style="text-align:left">${lines}</ul>${more}`
      });
    } else {
      Swal.fire({
        icon: "success",
        title: "Payroll Draft Generated!",
        text: `Calculated for ${slipCount} employees. Total Net: PKR ${runTotalNet.toLocaleString()}`
      });
    }

    await checkActivePayrollRun();
    await loadPayslips();
    await loadPayrollHistory();
  } catch (error) {
    console.error("Generate payroll error:", error);
    Swal.fire({ icon: "error", title: "Error", text: error.message });
  } finally {
    restoreButton(btnGenerateDraft);
  }
};

// 3. Finalize Payroll Run (Admin Only)
btnFinalizeRun.onclick = async () => {
  if (!activeRun || activeRun.status === "finalized") return;

  // A run with no payslips / zero gross must never be locked
  if (!(Number(activeRun.total_gross) > 0)) {
    Swal.fire({
      icon: "warning",
      title: "Nothing to Finalize",
      text: "This run has no payslips or zero gross. Click 'Calculate / Draft Run' first."
    });
    return;
  }

  const result = await Swal.fire({
    icon: "warning",
    title: "Lock & Finalize Payroll?",
    text: `Once finalized, payroll for ${activeRun.month} will be permanently locked and notifications dispatched to all staff. Proceed?`,
    showCancelButton: true,
    confirmButtonColor: "#16a34a",
    confirmButtonText: "Yes, Finalize Payroll"
  });

  if (!result.isConfirmed) return;

  setButtonLoading(btnFinalizeRun, "Locking...");

  try {
    const { error: runError } = await supabase.from("payroll_runs").update({
      status: "finalized",
      finalized_by: currentUserProfile ? currentUserProfile.id : null,
      finalized_at: new Date().toISOString()
    }).eq("id", activeRun.id);

    if (runError) throw runError;

    // Dispatches notification to all employees
    const { data: slips } = await supabase
      .from("payslips")
      .select("employee_id, employees(user_id)")
      .eq("run_id", activeRun.id);

    for (let s = 0; s < (slips || []).length; s++) {
      const uid = slips[s].employees?.user_id;
      if (uid) {
        await sendNotification(uid, `Your payslip for ${activeRun.month} has been finalized. Download your voucher now.`, { type: "payroll", link: "payroll.html" });
      }
    }

    await addAuditLog("FINALIZE_PAYROLL", `payroll_run: ${activeRun.month}`, null, { run_id: activeRun.id });

    Swal.fire({
      icon: "success",
      title: "Payroll Finalized!",
      text: `Payroll for ${activeRun.month} is locked. All staff notified.`
    });

    await checkActivePayrollRun();
    await loadPayslips();
    await loadPayrollHistory();
  } catch (error) {
    console.error("Finalize error:", error);
    Swal.fire({ icon: "error", title: "Error", text: error.message });
  } finally {
    restoreButton(btnFinalizeRun);
  }
};

// 4. Check active run status
const checkActivePayrollRun = async () => {
  const month = payrollMonth.value;
  if (!month) return;

  try {
    const { data: run } = await supabase.from("payroll_runs").select("*").eq("month", month).maybeSingle();
    activeRun = run;

    if (run) {
      const badgeClass = run.status === "finalized" ? "finalized" : "draft";
      payrollRunBanner.innerHTML = `
        Current Run Status: <span class="badge ${badgeClass}">${run.status.toUpperCase()}</span>
        • Total Net Payout: PKR ${Number(run.total_net).toLocaleString()}
      `;

      if (isAdmin && run.status === "draft") {
        btnFinalizeRun.classList.remove("is-hidden");
        btnFinalizeRun.style.display = "inline-flex";
      } else {
        btnFinalizeRun.classList.add("is-hidden");
        btnFinalizeRun.style.display = "none";
      }
    } else {
      payrollRunBanner.innerHTML = `<span class="text-muted">No run created yet for ${month}.</span>`;
      btnFinalizeRun.classList.add("is-hidden");
      btnFinalizeRun.style.display = "none";
    }
  } catch (error) {
    console.error("Check active run error:", error);
  }
};

payrollMonth.onchange = async () => {
  await checkActivePayrollRun();
  await loadPayslips();
};

// 5. Load Payslips Table
const loadPayslips = async () => {
  try {
    let query = supabase
      .from("payslips")
      .select("*, payroll_runs(month, status), employees(code, name, user_id, basic, departments(name), designations(name))")
      .order("id", { ascending: false });

    if (!isManager && currentEmpRecord) {
      query = query.eq("employee_id", currentEmpRecord.id);
      payslipsTableTitle.innerText = "My Payslips";
    } else {
      const selectedMonth = payrollMonth.value;
      if (selectedMonth && activeRun) {
        query = query.eq("run_id", activeRun.id);
      } else if (selectedMonth && !activeRun) {
        query = query.eq("run_id", -1); // no run for this month yet
      }
      payslipsTableTitle.innerText = "Staff Payslips Overview";
    }

    const { data, error } = await query;
    if (error) {
      console.error("Fetch payslips error:", error);
      payslipsTable.innerHTML = `<tr><td colspan="8" class="table-empty-row">Could not load payslips: ${error.message}</td></tr>`;
      return;
    }

    payslipsTable.innerHTML = "";
    if (!data || data.length === 0) {
      payslipsTable.innerHTML = `<tr><td colspan="8" class="table-empty-row">No payslips generated for this period.</td></tr>`;
      return;
    }

    for (let i = 0; i < data.length; i++) {
      const item = data[i];
      const monthStr = item.payroll_runs ? item.payroll_runs.month : "-";
      const empName = item.employees ? `${item.employees.name} (${item.employees.code})` : "Employee #" + item.employee_id;

      const basicVal = Number(item.basic || item.employees?.basic || Math.round(Number(item.gross) / 1.5));

      payslipsTable.innerHTML += `
        <tr>
          <td><strong>${monthStr}</strong></td>
          <td>${empName}</td>
          <td>PKR ${basicVal.toLocaleString()}</td>
          <td>PKR ${Number(item.gross).toLocaleString()}</td>
          <td class="payslip-amount-deduct">-PKR ${Number(item.deductions).toLocaleString()}</td>
          <td class="payslip-amount-deduct">-PKR ${Number(item.tax).toLocaleString()}</td>
          <td><strong class="payslip-amount-net">PKR ${Number(item.net).toLocaleString()}</strong></td>
          <td>
            <button class="small-btn blue btn-view-slip" data-idx="${i}">View Voucher</button>
          </td>
        </tr>
      `;
    }

    // View Voucher button listeners
    const viewButtons = payslipsTable.querySelectorAll(".btn-view-slip");
    for (let v = 0; v < viewButtons.length; v++) {
      viewButtons[v].onclick = () => {
        const idx = Number(viewButtons[v].dataset.idx);
        renderVoucherModal(data[idx]);
      };
    }
  } catch (error) {
    console.error("Load payslips error:", error);
  }
};

// 5b. Payroll Runs History / Archive (all months, Admin / HR)
const loadPayrollHistory = async () => {
  if (!payrollHistoryTable) return;
  const { data, error } = await supabase.from("payroll_runs").select("*").order("month", { ascending: false });
  if (error) {
    payrollHistoryTable.innerHTML = `<tr><td colspan="8" class="table-empty-row">Could not load history: ${error.message}</td></tr>`;
    return;
  }
  if (!data || data.length === 0) {
    payrollHistoryTable.innerHTML = `<tr><td colspan="8" class="table-empty-row">No payroll runs yet.</td></tr>`;
    return;
  }
  const money = (v) => `PKR ${Number(v || 0).toLocaleString()}`;
  payrollHistoryTable.innerHTML = data.map((r) => `
    <tr>
      <td><strong>${r.month}</strong></td>
      <td><span class="badge ${r.status === "finalized" ? "finalized" : "draft"}">${String(r.status).toUpperCase()}</span></td>
      <td>${r.working_days ?? "-"}</td>
      <td>${money(r.total_gross)}</td>
      <td>${money(r.total_deductions)}</td>
      <td>${money(r.total_tax)}</td>
      <td><strong>${money(r.total_net)}</strong></td>
      <td><button type="button" class="small-btn blue btn-open-run" data-month="${r.month}">View Payslips</button></td>
    </tr>`).join("");

  payrollHistoryTable.querySelectorAll(".btn-open-run").forEach((btn) => {
    btn.onclick = async () => {
      payrollMonth.value = btn.dataset.month;
      await checkActivePayrollRun();
      await loadPayslips();
      payslipsTableTitle.scrollIntoView({ behavior: "smooth", block: "start" });
    };
  });
};

// 6. Render Voucher Modal
const renderVoucherModal = (slip) => {
  if (!slip) return;

  slipCompany.innerText = companySettings ? companySettings.name : "HCM Lite";
  slipMonth.innerText = slip.payroll_runs ? slip.payroll_runs.month : payrollMonth.value;

  const isFin = slip.payroll_runs && slip.payroll_runs.status === "finalized";
  slipStatusBadge.className = isFin ? "badge finalized" : "badge draft";
  slipStatusBadge.innerText = isFin ? "FINALIZED" : "DRAFT";

  slipEmpName.innerText = slip.employees ? slip.employees.name : "Staff";
  slipEmpCode.innerText = slip.employees ? slip.employees.code : "-";
  slipEmpDept.innerText = slip.employees?.departments ? slip.employees.departments.name : "General";
  slipEmpDes.innerText = slip.employees?.designations ? slip.employees.designations.name : "Staff";

  const basic = Number(slip.basic || slip.employees?.basic || Math.round(Number(slip.gross) / 1.5));
  const gross = Number(slip.gross) || 0;
  const allowances = Math.max(0, gross - basic);
  const deductions = Number(slip.deductions) || 0;
  const tax = Number(slip.tax) || 0;
  const net = Number(slip.net) || 0;

  const deductDays = (Number(slip.absent_days) || 0) + (Number(slip.unpaid_days) || 0) + 0.5 * (Number(slip.half_days) || 0);

  slipBasic.innerText = `PKR ${basic.toLocaleString()}`;
  slipAllowances.innerText = `PKR ${allowances.toLocaleString()}`;
  slipGross.innerText = `PKR ${gross.toLocaleString()}`;
  slipDeductDays.innerText = deductDays;
  slipDeductions.innerText = `-PKR ${deductions.toLocaleString()}`;
  slipTax.innerText = `-PKR ${tax.toLocaleString()}`;
  slipNet.innerText = `PKR ${net.toLocaleString()}`;

  openModal("payslipModal");
};

btnClosePayslipModal.onclick = () => closeModal("payslipModal");
btnCloseSlip.onclick = () => closeModal("payslipModal");
// Print / Save as PDF: the voucher is copied into its own container directly under <body>,
// because the modal itself is hidden by the print rules of style.css (that made the PDF empty).
btnPrintSlip.onclick = () => {
  const source = document.getElementById("printablePayslip");
  if (!source) return;
  const old = document.getElementById("payslipPrintRoot");
  if (old) old.remove();
  const root = document.createElement("div");
  root.id = "payslipPrintRoot";
  root.innerHTML = source.outerHTML.replace('id="printablePayslip"', "");
  document.body.appendChild(root);
  document.body.classList.add("printing-payslip");
  const cleanup = () => {
    document.body.classList.remove("printing-payslip");
    root.remove();
    window.removeEventListener("afterprint", cleanup);
  };
  window.addEventListener("afterprint", cleanup);
  window.print();
};

// Initialization
const initPayroll = async () => {
  const authInfo = await checkLogin();
  if (!authInfo) return;

  currentUserProfile = authInfo.profile;
  currentEmpRecord = authInfo.employee;
  isAdmin = currentUserProfile.role === "admin";
  isManager = isAdmin || currentUserProfile.role === "hr";

  await loadPayrollMeta();

  // Set default current month (YYYY-MM)
  const todayStr = getToday();
  payrollMonth.value = todayStr.substring(0, 7);

  if (isManager) {
    payrollControlBox.classList.remove("is-hidden");
    payrollControlBox.style.display = "block";
    await checkActivePayrollRun();
    if (payrollHistoryBox) {
      payrollHistoryBox.classList.remove("is-hidden");
      payrollHistoryBox.style.display = "block";
      await loadPayrollHistory();
    }
  }

  await loadPayslips();
};

initPayroll();
