
import supabase from "./credential.js";
import Swal from "./alert.js";
import { announcementValidation } from "./validation.js";
import {
  checkLogin,
  setButtonLoading,
  restoreButton,
  addAuditLog,
  openModal,
  closeModal,
  formatDate
} from "./common.js";


const announcementToolbar = document.getElementById("announcementToolbar");
const btnOpenAnnModal = document.getElementById("btnOpenAnnModal");
const btnCloseAnnModal = document.getElementById("btnCloseAnnModal");
const btnCancelAnn = document.getElementById("btnCancelAnn");
const btnSaveAnn = document.getElementById("btnSaveAnn");
const annTitle = document.getElementById("annTitle");
const annBody = document.getElementById("annBody");
const announcementsFeed = document.getElementById("announcementsFeed");

let currentUserProfile = null;
let isManager = false;
let isEmployeePoster = false;

const escHtml = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const OFFICIAL_ROLES = ["admin", "hr"];

// Official (Admin/HR) or Employee post. Uses the saved author_role; older rows are looked up best-effort.
const resolveRoles = async (rows) => {
  const roleByAuthor = {};
  const missing = [...new Set(rows.filter((r) => !r.author_role && r.author_id).map((r) => r.author_id))];
  if (missing.length && isManager) {
    try {
      const { data } = await supabase.from("profiles").select("id, role").in("id", missing);
      (data || []).forEach((p) => { roleByAuthor[p.id] = p.role; });
    } catch (e) { /* role badge falls back below */ }
  }
  return rows.map((r) => {
    let role = r.author_role || roleByAuthor[r.author_id];
    if (!role && r.author_id && currentUserProfile && r.author_id === currentUserProfile.id) role = currentUserProfile.role;
    return { ...r, _role: role || "admin" };
  });
};

const canDelete = (item) =>
  !!currentUserProfile && (isManager || (item.author_id && item.author_id === currentUserProfile.id));

const loadAnnouncements = async () => {
  try {
    const { data, error } = await supabase
      .from("announcements")
      .select("*")
      .order("created_at", { ascending: false });

    if (error) {
      console.error("Fetch announcements error:", error);
      return;
    }

    if (!data || data.length === 0) {
      announcementsFeed.innerHTML = `
        <div class="box table-empty-row p-24">
          No announcements published yet.
        </div>
      `;
      return;
    }

    const rows = await resolveRoles(data);
    let html = "";
    for (let i = 0; i < rows.length; i++) {
      const item = rows[i];
      const official = OFFICIAL_ROLES.includes(item._role);
      const roleLabel = item._role === "hr" ? "HR" : item._role === "admin" ? "Admin" : "Employee";
      html += `
        <div class="announcement-card ${official ? "is-official" : "is-employee"}${item._role === "hr" ? " is-hr" : ""}">
          <div class="d-flex justify-between items-start mb-12 gap-12">
            <h3 class="m-0">${escHtml(item.title)}</h3>
            <span class="badge active text-xs">
              ${formatDate(item.created_at)}
            </span>
          </div>
          <p>
            ${escHtml(item.body)}
          </p>
          <div class="announcement-card-meta">
            <span>Posted by <strong>${escHtml(item.author_name || "Admin")}</strong></span>
            <span class="badge ${item._role === "hr" ? "hr" : official ? "admin" : "employee"} ann-type-badge">${official ? "Official · " + roleLabel : "Employee Post"}</span>
            ${canDelete(item) ? `<button type="button" class="small-btn grey ann-delete-btn" data-id="${item.id}" data-title="${escHtml(item.title)}">Delete</button>` : ""}
          </div>
        </div>
      `;
    }
    announcementsFeed.innerHTML = html;
  } catch (error) {
    console.error("Load announcements error:", error);
  }
};

const deleteAnnouncement = async (id, title) => {
  const confirm = await Swal.fire({
    icon: "warning",
    title: "Delete this post?",
    text: title ? `"${title}" will be removed for everyone.` : "This will be removed for everyone.",
    showCancelButton: true,
    confirmButtonText: "Yes, delete",
    cancelButtonText: "Cancel"
  });
  if (!confirm.isConfirmed) return;

  try {
    const { data, error } = await supabase.from("announcements").delete().eq("id", id).select();
    if (error) {
      Swal.fire({ icon: "error", title: "Delete Error", text: error.message });
      return;
    }
    // Row Level Security deletes nothing (without an error) when you are not allowed
    if (!data || data.length === 0) {
      Swal.fire({
        icon: "error",
        title: "Not deleted",
        text: "You are not allowed to delete this post, or the database upgrade (sql/ALL_IN_ONE.sql) has not been run yet."
      });
      return;
    }
    await addAuditLog("DELETE_ANNOUNCEMENT", "announcements", { id: id, title: title }, null);
    await loadAnnouncements();
  } catch (error) {
    console.error("Delete announcement error:", error);
    Swal.fire({ icon: "error", title: "Error", text: error.message });
  }
};

announcementsFeed.addEventListener("click", (e) => {
  const btn = e.target.closest(".ann-delete-btn");
  if (!btn) return;
  deleteAnnouncement(btn.dataset.id, btn.dataset.title);
});


if (btnOpenAnnModal) {
  btnOpenAnnModal.onclick = () => {
    annTitle.value = "";
    annBody.value = "";
    openModal("annModal");
  };
}

btnCloseAnnModal.onclick = () => closeModal("annModal");
btnCancelAnn.onclick = () => closeModal("annModal");

btnSaveAnn.onclick = async () => {
  const title = annTitle.value.trim();
  const body = annBody.value.trim();

  const isValid = announcementValidation(title, body);
  if (!isValid) return;

  setButtonLoading(btnSaveAnn, isEmployeePoster ? "Posting..." : "Publishing...");

  try {
    const payload = {
      title: title,
      body: body,
      author_id: currentUserProfile.id,
      author_name: currentUserProfile.name,
      author_role: currentUserProfile.role
    };

    let { error } = await supabase.from("announcements").insert(payload);

    // Older databases may not have these columns yet (schema cache error): retry without them
    for (const col of ["author_role", "author_id"]) {
      if (error && new RegExp(col, "i").test(error.message || "")) {
        delete payload[col];
        ({ error } = await supabase.from("announcements").insert(payload));
      }
    }

    if (error) {
      Swal.fire({ icon: "error", title: "Publish Error", text: error.message });
      return;
    }

    await addAuditLog("PUBLISH_ANNOUNCEMENT", "announcements", null, { title: title });
    closeModal("annModal");

    Swal.fire({
      icon: "success",
      title: isEmployeePoster ? "Post Published!" : "Announcement Published!",
      text: isEmployeePoster ? "Your post is now visible to everyone." : "The notice has been posted to all staff members."
    });

    await loadAnnouncements();
  } catch (error) {
    console.error("Publish announcement error:", error);
    Swal.fire({ icon: "error", title: "Error", text: error.message });
  } finally {
    restoreButton(btnSaveAnn);
  }
};


const initAnnouncements = async () => {
  const authInfo = await checkLogin();
  if (!authInfo) return;

  currentUserProfile = authInfo.profile;
  isManager = currentUserProfile.role === "admin" || currentUserProfile.role === "hr";

  // Employees "post" (they do not make official announcements): change the wording for them only
  if (currentUserProfile.role === "employee") {
    isEmployeePoster = true;
    const setText = (sel, txt) => { const el = document.querySelector(sel); if (el) el.innerText = txt; };
    document.title = "Posts - HCM Lite";
    setText(".page-head h1", "Posts");
    setText(".page-head p", "Share a post with your colleagues and read what others have posted");
    setText("#btnOpenAnnModal", "+ Create Post");
    setText("#annModal .modal-header h2", "Create Post");
    setText('label[for="annTitle"]', "Post Title *");
    setText('label[for="annBody"]', "Post Content *");
    setText("#btnSaveAnn", "Post");
    if (annTitle) annTitle.placeholder = "e.g. Team lunch on Friday";
    if (annBody) annBody.placeholder = "Write your post...";
  }

  // Every logged-in role (admin, HR and employee) can post
  announcementToolbar.classList.remove("is-hidden");
  announcementToolbar.style.display = "flex";

  await loadAnnouncements();
};

initAnnouncements();
