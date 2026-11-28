
import supabase from "./credential.js";
import Swal from "./alert.js";
import {
  checkLogin,
  setButtonLoading,
  restoreButton,
  addAuditLog
} from "./common.js";

// DOM elements
const cardAvatar = document.getElementById("cardAvatar");
const profileFullName = document.getElementById("profileFullName");
const profileRoleBadge = document.getElementById("profileRoleBadge");
const profileEmail = document.getElementById("profileEmail");
const btnGoChangePassword = document.getElementById("btnGoChangePassword");

const employeeDetailsBox = document.getElementById("employeeDetailsBox");
const profEmpCode = document.getElementById("profEmpCode");
const profEmpJoinDate = document.getElementById("profEmpJoinDate");
const profEmpDept = document.getElementById("profEmpDept");
const profEmpDes = document.getElementById("profEmpDes");
const profEmpPhone = document.getElementById("profEmpPhone");
const profEmpAddress = document.getElementById("profEmpAddress");
const btnSaveProfile = document.getElementById("btnSaveProfile");
const profEmpType = document.getElementById("profEmpType");
const profEmpGender = document.getElementById("profEmpGender");
const profEmpDob = document.getElementById("profEmpDob");
const profEmpEmgName = document.getElementById("profEmpEmgName");
const profEmpEmgPhone = document.getElementById("profEmpEmgPhone");
const profileMetaNote = document.querySelector(".profile-meta-note");

const TYPE_LABELS = { full_time: "Full-time", part_time: "Part-time", contract: "Contract", intern: "Intern" };
const GENDER_LABELS = { male: "Male", female: "Female", other: "Other" };
const PHONE_RE = /^[0-9+\-\s()]{7,20}$/;

let currentUserProfile = null;
let currentEmpRecord = null;


btnSaveProfile.onclick = async () => {
  if (!currentEmpRecord) {
    Swal.fire({ icon: "info", title: "Not Available", text: "No employee record is linked to this account, so there are no contact details to save." });
    return;
  }

  const phone = profEmpPhone.value.trim();
  const address = profEmpAddress.value.trim();
  const emgName = profEmpEmgName ? profEmpEmgName.value.trim() : "";
  const emgPhone = profEmpEmgPhone ? profEmpEmgPhone.value.trim() : "";

  if (phone && !PHONE_RE.test(phone)) {
    Swal.fire({ icon: "warning", title: "Validation Error", text: "Please enter a valid phone number (digits, +, -, spaces; 7-20 characters)." });
    return;
  }
  if (emgPhone && !PHONE_RE.test(emgPhone)) {
    Swal.fire({ icon: "warning", title: "Validation Error", text: "Please enter a valid emergency contact phone number." });
    return;
  }

  setButtonLoading(btnSaveProfile, "Saving...");

  try {
    const payload = {
      phone: phone || null,
      address: address || null,
      emergency_name: emgName || null,
      emergency_phone: emgPhone || null,
      updated_at: new Date().toISOString()
    };

    let { data, error } = await supabase
      .from("employees")
      .update(payload)
      .eq("id", currentEmpRecord.id)
      .select();

    // Older databases without the emergency contact columns: save phone + address only
    if (error && /emergency_/i.test(error.message || "")) {
      delete payload.emergency_name;
      delete payload.emergency_phone;
      ({ data, error } = await supabase.from("employees").update(payload).eq("id", currentEmpRecord.id).select());
    }

    if (error) {
      Swal.fire({ icon: "error", title: "Update Failed", text: error.message });
      return;
    }
    if (!data || data.length === 0) {
      Swal.fire({ icon: "error", title: "Update Failed", text: "Nothing was saved (permission policy blocked it). Run sql/ALL_IN_ONE.sql in Supabase." });
      return;
    }

    currentEmpRecord = { ...currentEmpRecord, ...data[0] };
    await addAuditLog("UPDATE_PROFILE_CONTACT", `employee: ${currentEmpRecord.code}`, null, payload);
    Swal.fire({
      icon: "success",
      title: "Contact Updated",
      text: "Your contact details have been updated successfully."
    });
  } catch (error) {
    console.error("Save profile error:", error);
    Swal.fire({ icon: "error", title: "Error", text: error.message });
  } finally {
    restoreButton(btnSaveProfile);
  }
};


btnGoChangePassword.onclick = () => {
  window.location.href = "change.html";
};


const initProfile = async () => {
  const authInfo = await checkLogin();
  if (!authInfo) return;

  currentUserProfile = authInfo.profile;
  currentEmpRecord = authInfo.employee;

  profileFullName.innerText = currentUserProfile.name;
  profileEmail.value = currentUserProfile.email;
  profileRoleBadge.innerText = currentUserProfile.role.toUpperCase();
  cardAvatar.innerText = currentUserProfile.name.charAt(0).toUpperCase();

  employeeDetailsBox.classList.remove("is-hidden");
  employeeDetailsBox.style.display = "block";

  if (!currentEmpRecord) {
    // Admin / HR logins have no employee record
    profEmpCode.value = "N/A";
    profEmpJoinDate.value = "N/A";
    profEmpDept.value = "N/A";
    profEmpDes.value = "N/A";
    if (profEmpType) profEmpType.value = "N/A";
    if (profEmpGender) profEmpGender.value = "N/A";
    if (profEmpDob) profEmpDob.value = "N/A";
    profEmpPhone.disabled = true;
    profEmpAddress.disabled = true;
    if (profEmpEmgName) profEmpEmgName.disabled = true;
    if (profEmpEmgPhone) profEmpEmgPhone.disabled = true;
    btnSaveProfile.disabled = true;
    if (profileMetaNote) profileMetaNote.innerText = "This account is a system login and is not linked to an employee record, so there are no employment details to show.";
    return;
  }

  // Fresh copy of the employee row (with department / designation names)
  let emp = null;
  const { data: empWithMeta, error: metaError } = await supabase
    .from("employees")
    .select("*, departments(name), designations(name)")
    .eq("id", currentEmpRecord.id)
    .maybeSingle();

  if (metaError) console.warn("Profile join query failed, using fallback:", metaError.message);
  emp = empWithMeta || currentEmpRecord;

  let deptName = emp.departments ? emp.departments.name : null;
  let desName = emp.designations ? emp.designations.name : null;
  if (!deptName && emp.department_id) {
    const { data: d } = await supabase.from("departments").select("name").eq("id", emp.department_id).maybeSingle();
    deptName = d ? d.name : null;
  }
  if (!desName && emp.designation_id) {
    const { data: d } = await supabase.from("designations").select("name").eq("id", emp.designation_id).maybeSingle();
    desName = d ? d.name : null;
  }

  profEmpCode.value = emp.code || "";
  profEmpJoinDate.value = emp.join_date || "";
  profEmpDept.value = deptName || "Not Assigned";
  profEmpDes.value = desName || "Not Assigned";
  if (profEmpType) profEmpType.value = TYPE_LABELS[emp.employment_type] || "Full-time";
  if (profEmpGender) profEmpGender.value = GENDER_LABELS[emp.gender] || "Not specified";
  if (profEmpDob) profEmpDob.value = emp.dob || "Not specified";
  profEmpPhone.value = emp.phone || "";
  profEmpAddress.value = emp.address || "";
  if (profEmpEmgName) profEmpEmgName.value = emp.emergency_name || "";
  if (profEmpEmgPhone) profEmpEmgPhone.value = emp.emergency_phone || "";
};

initProfile();
