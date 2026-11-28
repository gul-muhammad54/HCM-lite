
import supabase from "./credential.js";
import Swal from "./alert.js";


// Global cache variables
export let currentUser = null;
export let currentProfile = null;
export let currentEmployee = null;

// Page ka naam nikalne ke liye helper
export const getCurrentPage = () => {
  const path = window.location.pathname;
  return path.split("/").pop() || "index.html";
};


// ---------------------------------------------------------------------------
// Page protection (no content without a verified login)
//  - Protected pages stay hidden until checkLogin() has verified the session.
//  - Redirects to the login page use location.replace, so the protected page is not
//    left in the browser history (the Back arrow can not return to it).
//  - When the browser restores a protected page from its back/forward cache
//    (Back arrow after logout) the page is reloaded and the login check runs again.
// ---------------------------------------------------------------------------
const PROTECTED_PAGES = [
  "dashboard.html", "employees.html", "attendance.html", "leave.html", "payroll.html",
  "announcements.html", "settings.html", "users.html", "audit.html", "profile.html"
];
const isProtectedPage = PROTECTED_PAGES.includes(getCurrentPage());
if (isProtectedPage) {
  const hideStyle = document.createElement("style");
  hideStyle.id = "hcmAuthHide";
  hideStyle.textContent = "html{visibility:hidden !important}.swal2-container{visibility:visible !important}";
  document.head.appendChild(hideStyle);
  window.addEventListener("pageshow", (e) => {
    if (e.persisted) {
      document.documentElement.style.setProperty("visibility", "hidden", "important");
      window.location.reload();
    }
  });
}
const revealPage = () => {
  const el = document.getElementById("hcmAuthHide");
  if (el) el.remove();
};

export const setButtonLoading = (button, loadingText = "Saving...") => {
  if (!button) return;
  button.disabled = true;
  button.dataset.originalText = button.innerText;
  button.innerText = loadingText;
};


export const restoreButton = (button) => {
  if (!button) return;
  button.disabled = false;
  if (button.dataset.originalText) {
    button.innerText = button.dataset.originalText;
  }
};


export const getToday = () => {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Karachi" });
};

// Time format helper (HH:MM)
export const formatTime = (isoString) => {
  if (!isoString) return "-";
  return new Date(isoString).toLocaleTimeString("en-US", {
    timeZone: "Asia/Karachi",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true
  });
};


export const formatDate = (isoString) => {
  if (!isoString) return "-";
  return new Date(isoString).toLocaleDateString("en-CA");
};


export const calculateWorkingDays = (startDate, endDate, holidaysList = []) => {
  let count = 0;
  const cur = new Date(startDate + "T00:00:00");
  const end = new Date(endDate + "T00:00:00");
  while (cur <= end) {
    const day = cur.getDay(); // 0 = Sunday, 6 = Saturday
    const dateStr = cur.toLocaleDateString("en-CA");
    if (day !== 0 && day !== 6 && !holidaysList.includes(dateStr)) {
      count++;
    }
    cur.setDate(cur.getDate() + 1);
  }
  return count;
};


export const calculateTaxMonthly = (monthlyGross) => {
  const annual = (Number(monthlyGross) || 0) * 12;
  let annualTax = 0;

  if (annual <= 600000) {
    annualTax = 0;
  } else if (annual <= 1200000) {
    annualTax = (annual - 600000) * 0.05;
  } else if (annual <= 2400000) {
    annualTax = 30000 + (annual - 1200000) * 0.15;
  } else if (annual <= 3600000) {
    annualTax = 210000 + (annual - 2400000) * 0.25;
  } else {
    annualTax = 510000 + (annual - 3600000) * 0.35;
  }

  return Math.round(annualTax / 12);
};


export const addAuditLog = async (action, entity, beforeData = null, afterData = null) => {
  try {
    const actorName = currentProfile ? currentProfile.name : "System";
    const actorId = currentUser ? currentUser.id : null;
    const { error } = await supabase.from("audit_log").insert({
      actor_id: actorId,
      actor_name: actorName,
      action: action,
      entity: entity,
      before_data: beforeData,
      after_data: afterData
    });
    if (error) console.warn("Audit log insert failed:", error.message);
  } catch (error) {
    console.warn("Audit log notice:", error.message);
  }
};

// Notification helper (opts.type: leave | attendance | payroll | announcement | security | info, opts.link: page to open)
export const sendNotification = async (userId, message, opts = {}) => {
  try {
    if (!userId) return;
    const row = { user_id: userId, message: message };
    if (opts.type) row.type = opts.type;
    if (opts.link) row.link = opts.link;
    let { error } = await supabase.from("notifications").insert(row);
    // Older database without the type/link columns: send the plain notification
    if (error && /type|link/i.test(error.message || "")) {
      ({ error } = await supabase.from("notifications").insert({ user_id: userId, message: message }));
    }
    if (error) console.warn("Notification notice:", error.message);
  } catch (error) {
    console.warn("Notification notice:", error.message);
  }
};

// Create login + profile (+ employee row).
// 1) Preferred: secure Edge Function "create-user".
// 2) Fallback (when the Edge Function is not deployed / not reachable): SQL function create_managed_user.
export const createManagedUser = async ({ email, name, role, employee }) => {
  let reachable = true;
  try {
    const { data, error } = await supabase.functions.invoke("create-user", { body: { email, name, role, employee } });
    if (error) {
      // The function was reached but returned an error -> show that real message
      if (error.context && typeof error.context.json === "function") {
        let msg = error.message;
        try { const b = await error.context.json(); if (b && b.error) msg = b.error; } catch (_) {}
        throw new Error(msg);
      }
      // Could not reach the function at all (not deployed / network / CORS)
      reachable = false;
    } else {
      if (data && data.error) throw new Error(data.error);
      return data;
    }
  } catch (e) {
    if (reachable) throw e;
  }

  const { data: rpcData, error: rpcError } = await supabase.rpc("create_managed_user", {
    p_email: email,
    p_name: name,
    p_role: role,
    p_employee: employee || null
  });
  if (rpcError) throw new Error(rpcError.message);
  return rpcData;
};

const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export const showTempPassword = (name, email, pw) =>
  Swal.fire({
    icon: "success",
    title: "Account created",
    html: `<p>${esc(name)} (${esc(email)})</p><p>Temporary password (shown once):</p><p><code style="font-size:1.2em">${esc(pw)}</code></p><p>They must change it at first sign-in.</p>`,
    confirmButtonText: "Copy & close",
    preConfirm: () => navigator.clipboard && navigator.clipboard.writeText(pw).catch(() => {})
  });

// Idle auto-logout + cross-tab logout
let idleTimer = null;
const IDLE_MS = 15 * 60 * 1000;
const startSessionGuard = () => {
  const reset = () => {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(async () => {
      sessionStorage.setItem("hcm_msg", "idle");
      await supabase.auth.signOut();
      window.location.replace("login.html");
    }, IDLE_MS);
  };
  ["click", "keydown", "mousemove", "touchstart"].forEach((ev) => window.addEventListener(ev, reset, { passive: true }));
  reset();
  supabase.auth.onAuthStateChange((event) => {
    if (event === "SIGNED_OUT") window.location.replace("login.html");
  });
};

// Modal helpers
export const openModal = (id) => {
  const modalEl = document.getElementById(id);
  if (modalEl) {
    modalEl.classList.add("active");
  }
};

export const closeModal = (id) => {
  if (id) {
    const modalEl = document.getElementById(id);
    if (modalEl) modalEl.classList.remove("active");
  } else {
    const modals = document.querySelectorAll(".modal");
    for (let i = 0; i < modals.length; i++) {
      modals[i].classList.remove("active");
    }
  }
};

// Window click se modal close
window.addEventListener("click", (e) => {
  if (e.target.classList.contains("modal")) {
    e.target.classList.remove("active");
  }
});

// Logout function
export const logout = async () => {
  try {
    const result = await Swal.fire({
      icon: "question",
      title: "Logout Confirmation",
      text: "Are you sure you want to sign out?",
      showCancelButton: true,
      confirmButtonText: "Yes, Logout",
      cancelButtonText: "Cancel"
    });

    if (result.isConfirmed) {
      try {
        await supabase.from("audit_log").insert({
          actor_id: currentUser ? currentUser.id : null,
          actor_name: currentProfile ? currentProfile.name : "User",
          action: "LOGOUT", entity: "auth"
        });
      } catch (_) {}
      await supabase.auth.signOut();
      window.location.replace("login.html");
    }
  } catch (error) {
    console.error("Logout error:", error);
    await supabase.auth.signOut();
    window.location.replace("login.html");
  }
};

// Navigation menu definition per role
const menuConfig = {
  admin: {
    main: [
      { name: "Dashboard", href: "dashboard.html" },
      { name: "Employees", href: "employees.html" },
      { name: "Attendance", href: "attendance.html" },
      { name: "Leave", href: "leave.html" },
      { name: "Payroll", href: "payroll.html" },
      { name: "Announcements", href: "announcements.html" }
    ],
    more: [
      { name: "Company Setup", href: "settings.html" },
      { name: "HR Logins", href: "users.html" },
      { name: "Audit Log", href: "audit.html" },
      { name: "My Profile", href: "profile.html" }
    ]
  },
  hr: {
    main: [
      { name: "Dashboard", href: "dashboard.html" },
      { name: "Employees", href: "employees.html" },
      { name: "Attendance", href: "attendance.html" },
      { name: "Leave", href: "leave.html" },
      { name: "Payroll", href: "payroll.html" },
      { name: "Announcements", href: "announcements.html" }
    ],
    more: [
      { name: "Company Setup", href: "settings.html" },
      { name: "My Profile", href: "profile.html" }
    ]
  },
  employee: {
    main: [
      { name: "Dashboard", href: "dashboard.html" },
      { name: "Attendance", href: "attendance.html" },
      { name: "Leave", href: "leave.html" },
      { name: "Payroll", href: "payroll.html" },
      { name: "Posts", href: "announcements.html" }
    ],
    more: [
      { name: "My Profile", href: "profile.html" }
    ]
  }
};

// Dynamic Navbar render karne ka function
export const renderNavbar = (profile) => {
  const navLinksContainer = document.getElementById("navLinks");
  if (!navLinksContainer) return;

  const role = profile.role || "employee";
  const currentPage = getCurrentPage();
  const config = menuConfig[role] || menuConfig.employee;

  // Main links render kar rahe hain
  let linksHtml = "";
  for (let i = 0; i < config.main.length; i++) {
    const item = config.main[i];
    const isActive = item.href === currentPage ? "active" : "";
    linksHtml += `<a href="${item.href}" class="${isActive}">${item.name}</a>`;
  }

  // More dropdown render kar rahe hain
  if (config.more && config.more.length > 0) {
    let moreHtml = "";
    for (let j = 0; j < config.more.length; j++) {
      const moreItem = config.more[j];
      const isMoreActive = moreItem.href === currentPage ? "active" : "";
      moreHtml += `<a href="${moreItem.href}" class="${isMoreActive}">${moreItem.name}</a>`;
    }

    linksHtml += `
      <div class="dropdown">
        <span>More ▾</span>
        <div class="dropdown-menu">
          ${moreHtml}
        </div>
      </div>
    `;
  }

  navLinksContainer.innerHTML = linksHtml;

  // Profile icon aur user name display
  const profileCircle = document.getElementById("profileCircle");
  if (profileCircle && profile.name) {
    profileCircle.innerText = profile.name.charAt(0).toUpperCase();
    profileCircle.className = `profile-circle ${profile.role || 'employee'}`;
  }

  const profileName = document.getElementById("profileName");
  if (profileName && profile.name) {
    const roleIcon = profile.role === "admin" ? "" : profile.role === "hr" ? "💼" : "👤";
    profileName.innerHTML = `${profile.name} <span class="badge ${profile.role} nav-role-badge">${roleIcon} ${profile.role.toUpperCase()}</span>`;
  }

  // Logout button click listener
  const btnLogout = document.getElementById("btnLogout");
  if (btnLogout) {
    btnLogout.onclick = async () => {
      await logout();
    };
  }
};

// Auth Guard: login check aur role verification
export const checkLogin = async (allowedRoles = []) => {
  try {
    // 1. Supabase session check kar rahe hain
    const { data: { session }, error: sessionError } = await supabase.auth.getSession();

    if (sessionError || !session) {
      window.location.replace("login.html");
      return null;
    }

    currentUser = session.user;

    // 2. User ki profile Supabase se mangwa rahe hain
    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("*")
      .eq("id", session.user.id)
      .single();

    if (profileError || !profile) {
      console.error("Profile not found:", profileError);
      await supabase.auth.signOut();
      window.location.replace("login.html");
      return null;
    }

    // 3. Agar account deactivated hai
    if (profile.active === false) {
      await supabase.auth.signOut();
      await Swal.fire({
        icon: "error",
        title: "Account Deactivated",
        text: "Your account is deactivated. Please contact your company administrator."
      });
      window.location.replace("login.html");
      return null;
    }

    currentProfile = profile;

    const currentPage = getCurrentPage();

    // 4. Must change password check (first sign-in ke liye)
    if (profile.must_change === true && currentPage !== "change.html") {
      window.location.href = "change.html";
      return null;
    }

    // 5. Role guard check
    if (allowedRoles.length > 0 && !allowedRoles.includes(profile.role)) {
      await Swal.fire({
        icon: "error",
        title: "Access Denied",
        text: "You do not have permission to view this page."
      });
      window.location.href = "dashboard.html";
      return null;
    }

    // 6. Agar employee/HR hai to employee record fetch kar lo
    const { data: empData } = await supabase
      .from("employees")
      .select("*")
      .eq("user_id", profile.id)
      .maybeSingle();

    currentEmployee = empData;

    // 7. Dynamic Navbar render karo
    renderNavbar(profile);
    startSessionGuard();
    revealPage();

    // 8. Notification bell (live alerts) - never blocks the page if it fails
    import("./notifications.js").then((m) => m.initNotifications(profile)).catch((e) => console.warn("Notifications notice:", e));

    return {
      session,
      profile,
      employee: currentEmployee
    };
  } catch (error) {
    console.error("checkLogin unexpected error:", error);
    window.location.replace("login.html");
    return null;
  }
};
