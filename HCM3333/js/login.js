// ============================================================================
// HCM Lite - Login (Employee portal / Staff portal for HR & Admin)
// ============================================================================
import supabase from "./credential.js";
import Swal from "./alert.js";
import { loginValidation } from "./validation.js";
import { setButtonLoading, restoreButton } from "./common.js";

const $ = (id) => document.getElementById(id);
const emailInput = $("email"), passwordInput = $("password"), btnLogin = $("btnLogin");
const loginForm = $("loginForm"), notice = $("loginNotice");

const PORTALS = {
  employee: { tag: "EMPLOYEE", roles: ["employee"], desc: "Clock in/out, leave requests, attendance history and payslips." },
  staff: { tag: "HR & ADMIN", roles: ["hr", "admin"], desc: "Employee management, attendance board, approvals, payroll and settings." }
};
let portal = new URLSearchParams(location.search).get("portal") === "staff" ? "staff" : "employee";

const showNotice = (text) => { notice.textContent = text; notice.style.display = "block"; };

const applyPortal = (p) => {
  portal = p;
  document.querySelectorAll(".role-tab-btn").forEach((b) => b.classList.toggle("active", b.dataset.portal === p));
  $("roleTag").innerText = PORTALS[p].tag;
  $("roleDesc").innerText = PORTALS[p].desc;
  $("googleBox").style.display = p === "staff" ? "block" : "none";
  emailInput.focus();
};
document.querySelectorAll(".role-tab-btn").forEach((b) => (b.onclick = () => applyPortal(b.dataset.portal)));
applyPortal(portal);

if (sessionStorage.getItem("hcm_msg") === "idle") {
  sessionStorage.removeItem("hcm_msg");
  showNotice("You were signed out after 15 minutes of inactivity. Please sign in again.");
}

// Already signed in? Go straight in.
(async () => {
  try {
    const { data: company } = await supabase.from("company").select("id").limit(1);
    if (!company || company.length === 0) { window.location.href = "setup.html"; return; }
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return;
    const { data: p } = await supabase.from("profiles").select("active, must_change, role").eq("id", session.user.id).maybeSingle();
    if (!p) {   // e.g. a Google account that HR/Admin never registered
      await supabase.auth.signOut();
      showNotice("This account is not registered in HCM Lite. Ask your administrator to add your work email first.");
      return;
    }
    if (!p.active) { await supabase.auth.signOut(); showNotice("Your account has been deactivated. Please contact your administrator."); return; }
    // Already signed in: do NOT jump silently, let the person choose.
    const { data: me } = await supabase.from("profiles").select("name").eq("id", session.user.id).maybeSingle();
    const r = await Swal.fire({
      icon: "info",
      title: "You are already signed in",
      text: `Signed in as ${(me && me.name) || session.user.email}.`,
      showDenyButton: true,
      confirmButtonText: "Go to Dashboard",
      denyButtonText: "Sign out & use another account",
      allowOutsideClick: false
    });
    if (r.isConfirmed) {
      window.location.href = p.must_change ? "change.html" : "dashboard.html";
    } else if (r.isDenied) {
      await supabase.auth.signOut();
      window.location.reload();
    }
  } catch (e) { console.warn("Init login check:", e); }
})();

$("btnTogglePass").onclick = () => {
  const show = passwordInput.type === "password";
  passwordInput.type = show ? "text" : "password";
  $("btnTogglePass").innerText = show ? "Hide" : "Show";
};

// Simple client-side throttle (server-side limits still apply in Supabase)
const LOCK_KEY = "hcm_login_lock";
const getLock = () => { try { return JSON.parse(localStorage.getItem(LOCK_KEY)) || { n: 0, until: 0 }; } catch (_) { return { n: 0, until: 0 }; } };
const setLock = (v) => { try { localStorage.setItem(LOCK_KEY, JSON.stringify(v)); } catch (_) {} };

loginForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const lock = getLock();
  if (lock.until > Date.now()) {
    Swal.fire({ icon: "warning", title: "Too many attempts", text: `Please wait ${Math.ceil((lock.until - Date.now()) / 1000)} seconds and try again.` });
    return;
  }
  const email = emailInput.value.trim().toLowerCase();
  const password = passwordInput.value;
  if (!loginValidation(email, password)) return;

  setButtonLoading(btnLogin, "Signing in...");
  try {
    const { data: auth, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      const n = lock.n + 1;
      setLock({ n: n >= 5 ? 0 : n, until: n >= 5 ? Date.now() + 60000 : 0 });
      Swal.fire({ icon: "error", title: "Sign-in failed", text: "Incorrect email or password." });
      return;
    }

    const { data: profile } = await supabase.from("profiles").select("*").eq("id", auth.user.id).maybeSingle();
    if (!profile) {
      await supabase.auth.signOut();
      Swal.fire({ icon: "error", title: "No access", text: "Your account has no profile. Please contact your administrator." });
      return;
    }
    if (profile.active === false) {
      await supabase.auth.signOut();
      Swal.fire({ icon: "error", title: "Account disabled", text: "Your account has been deactivated. Please contact your administrator." });
      return;
    }
    if (!PORTALS[portal].roles.includes(profile.role)) {
      await supabase.auth.signOut();
      const right = profile.role === "employee" ? "Employee" : "HR & Admin";
      Swal.fire({ icon: "info", title: "Wrong portal", text: `This account belongs to the ${right} portal. Please switch tabs and sign in again.` });
      return;
    }

    setLock({ n: 0, until: 0 });
    try {
      await supabase.from("audit_log").insert({ actor_id: profile.id, actor_name: profile.name, action: "LOGIN", entity: "auth" });
    } catch (_) {}

    window.location.href = profile.must_change ? "change.html" : "dashboard.html";
  } catch (err) {
    console.error("Login error:", err);
    Swal.fire({ icon: "error", title: "Unexpected error", text: "Something went wrong. Please try again." });
  } finally {
    restoreButton(btnLogin);
  }
});

// HR / Admin sign-in with Google. Only emails already registered by an admin get in:
// access is decided by the profiles table, not by having a Google account.
$("btnGoogle").onclick = async () => {
  const { error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: window.location.origin + window.location.pathname + "?portal=staff" }
  });
  if (error) Swal.fire({ icon: "error", title: "Google sign-in unavailable", text: "Google sign-in is not enabled for this project yet. Use your email and password." });
};
