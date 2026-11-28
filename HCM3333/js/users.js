
import supabase from "./credential.js";
import Swal from "./alert.js";
import { hrUserValidation } from "./validation.js";
import {
  checkLogin,
  setButtonLoading,
  restoreButton,
  addAuditLog,
  createManagedUser,
  showTempPassword,
  openModal,
  closeModal
} from "./common.js";

// DOM elements ko top par get kar rahe hain
const btnOpenHrModal = document.getElementById("btnOpenHrModal");
const btnCloseModal = document.getElementById("btnCloseModal");
const btnCancelModal = document.getElementById("btnCancelModal");
const btnSaveHr = document.getElementById("btnSaveHr");
const hrNameInput = document.getElementById("hrName");
const hrEmailInput = document.getElementById("hrEmail");
const hrPassInput = document.getElementById("hrPass");
const userTable = document.getElementById("userTable");

// Modal open/close handlers
if (btnOpenHrModal) {
  btnOpenHrModal.onclick = () => {
    hrNameInput.value = "";
    hrEmailInput.value = "";
    hrPassInput.value = "";
    openModal("userModal");
  };
}

if (btnCloseModal) {
  btnCloseModal.onclick = () => closeModal("userModal");
}
if (btnCancelModal) {
  btnCancelModal.onclick = () => closeModal("userModal");
}

// 1. HR Users list load kar rahe hain
const loadHrUsers = async () => {
  try {
    const { data, error } = await supabase
      .from("profiles")
      .select("*")
      .in("role", ["hr", "employee"])
      .order("created_at", { ascending: false });

    if (error) {
      console.error("Fetch HR users error:", error);
      userTable.innerHTML = `<tr><td colspan="6" style="text-align: center; color: #dc2626; padding: 20px;">Could not load logins: ${error.message}</td></tr>`;
      return;
    }

    userTable.innerHTML = "";
    if (!data || data.length === 0) {
      userTable.innerHTML = `<tr><td colspan="6" style="text-align: center; color: var(--muted); padding: 20px;">No HR or employee logins registered yet.</td></tr>`;
      return;
    }

    
    for (let i = 0; i < data.length; i++) {
      const user = data[i];
      const statusBadge = user.active
        ? `<span class="badge active">Active</span>`
        : `<span class="badge inactive">Deactivated</span>`;

      const pwdBadge = user.must_change
        ? `<span class="badge pending">Must Change</span>`
        : `<span class="badge active">Permanent</span>`;

      const toggleActionText = user.active ? "Deactivate" : "Activate";
      const toggleActionClass = user.active ? "red" : "green";

      userTable.innerHTML += `
        <tr>
          <td>${i + 1}</td>
          <td><strong>${user.name}</strong> <span class="badge ${user.role}">${user.role.toUpperCase()}</span></td>
          <td>${user.email}</td>
          <td>${statusBadge}</td>
          <td>${pwdBadge}</td>
          <td>
            <div style="display: flex; gap: 8px;">
              <button class="small-btn ${toggleActionClass} btn-toggle-status" data-id="${user.id}" data-name="${user.name}" data-role="${user.role}" data-status="${user.active}">
                ${toggleActionText}
              </button>
              <button class="small-btn grey btn-reset-hr" data-id="${user.id}" data-email="${user.email}" data-name="${user.name}">
                Reset Password
              </button>
             

            </div>
          </td>
        </tr>
      `;
    }


    const toggleBtns = userTable.querySelectorAll(".btn-toggle-status");
    for (let j = 0; j < toggleBtns.length; j++) {
      toggleBtns[j].onclick = async () => {
        const id = toggleBtns[j].dataset.id;
        const name = toggleBtns[j].dataset.name;
        const currentActive = toggleBtns[j].dataset.status === "true";
        await toggleHrStatus(id, name, !currentActive, toggleBtns[j].dataset.role);
      };
    }

    // Reset password buttons ke listeners
    const resetBtns = userTable.querySelectorAll(".btn-reset-hr");
    for (let k = 0; k < resetBtns.length; k++) {
      resetBtns[k].onclick = async () => {
        const id = resetBtns[k].dataset.id;
        const email = resetBtns[k].dataset.email;
        const name = resetBtns[k].dataset.name;
        await resetHrPassword(id, email, name);
      };
    }
  } catch (error) {
    console.error("Load HR users error:", error);
  }
};

// 2. Account active/inactive toggle
const toggleHrStatus = async (userId, userName, newStatus, userRole = "hr") => {
  const actionWord = newStatus ? "activate" : "deactivate";
  const result = await Swal.fire({
    icon: "question",
    title: `Confirm ${actionWord.toUpperCase()}`,
    text: `Are you sure you want to ${actionWord} the ${userRole.toUpperCase()} login for "${userName}"?`,
    showCancelButton: true,
    confirmButtonText: `Yes, ${actionWord}`
  });

  if (!result.isConfirmed) return;

  try {
    const { data, error } = await supabase
      .from("profiles")
      .update({ active: newStatus, updated_at: new Date().toISOString() })
      .eq("id", userId)
      .select();

    if (error || !data || data.length === 0) {
      Swal.fire({ icon: "error", title: "Update Failed", text: error ? error.message : "Nothing was changed (permission policy blocked it)." });
      return;
    }

    await addAuditLog(`${actionWord.toUpperCase()}_${userRole.toUpperCase()}`, "profiles", { id: userId, name: userName }, { active: newStatus });
    Swal.fire({ icon: "success", title: "Updated", text: `Account for ${userName} has been ${actionWord}d.` });
    await loadHrUsers();
  } catch (error) {
    console.error("Toggle status error:", error);
    Swal.fire({ icon: "error", title: "Error", text: error.message });
  }
};

// 3. Password reset
const resetHrPassword = async (userId, userEmail, userName) => {
  const { value: newTempPassword } = await Swal.fire({
    title: `Reset Password for ${userName}`,
    input: "text",
    inputLabel: "New Temporary Password",
    inputValue: "TempPass@" + Math.floor(1000 + Math.random() * 9000),
    inputPlaceholder: "Enter minimum 6 characters",
    showCancelButton: true,
    inputValidator: (value) => {
      if (!value || value.length < 6) {
        return "Password must be at least 6 characters!";
      }
    }
  });

  if (!newTempPassword) return;

  try {
    // Really changes the password on the server (admin only) and forces a change at next sign-in
    const { error: resetError } = await supabase.rpc("admin_reset_password", {
      p_user_id: userId,
      p_password: newTempPassword
    });

    if (resetError) {
      Swal.fire({ icon: "error", title: "Reset Failed", text: resetError.message });
      return;
    }

    Swal.fire({
      icon: "success",
      title: "Password Reset",
      html: `Temporary password for <b>${userEmail}</b> is now: <br/><br/><code>${newTempPassword}</code><br/><br/>They must change it when they sign in.`
    });

    await loadHrUsers();
  } catch (error) {
    console.error("Reset password error:", error);
    Swal.fire({ icon: "error", title: "Error", text: error.message });
  }
};

// 4. Create HR Login click handler
btnSaveHr.onclick = async () => {
  const name = hrNameInput.value.trim();
  const email = hrEmailInput.value.trim();
  const password = hrPassInput.value;

  const isValid = hrUserValidation(name, email, "Temp#1234");
  if (!isValid) return;

  setButtonLoading(btnSaveHr, "Saving...");

  try {
    const result = await createManagedUser({ email, name, role: "hr" });
    closeModal("userModal");
    await showTempPassword(name, email, result.temp_password);
    await loadHrUsers();
  } catch (error) {
    console.error("Create HR error:", error);
    Swal.fire({ icon: "error", title: "Error", text: error.message || "Failed to create HR account." });
  } finally {
    restoreButton(btnSaveHr);
  }
};

// Initialization: Admin check
const initUsers = async () => {
  const authInfo = await checkLogin(["admin"]);
  if (!authInfo) return;

  await loadHrUsers();
};

initUsers();
