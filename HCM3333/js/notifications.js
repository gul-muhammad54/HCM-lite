// ============================================================================
// HCM Lite - System Notifications (bell, unread count, live alerts)
// Loaded automatically by common.js after a successful login on every page.
// Needs sql/ALL_IN_ONE.sql for type / link / realtime (works without it too).
// ============================================================================

import supabase from "./credential.js";

const PANEL_LIMIT = 30;
const POLL_MS = 60 * 1000;

let started = false;
let userId = null;
let items = [];
let unread = 0;
let filter = "all"; // "all" | "unread"
let bellBtn = null;
let bellCountEl = null;
let panel = null;
let seen = new Set();
let firstLoad = true;

const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// ---------- helpers ----------
const TYPE_META = {
  leave: { icon: "🏖️", label: "Leave" },
  attendance: { icon: "⏰", label: "Attendance" },
  payroll: { icon: "💵", label: "Payroll" },
  announcement: { icon: "📢", label: "Announcement" },
  security: { icon: "🔒", label: "Security" },
  info: { icon: "🔔", label: "Update" }
};

// Old rows (no type column) are classified from their text
const detectType = (n) => {
  if (n.type && TYPE_META[n.type]) return n.type;
  const m = String(n.message || "").toLowerCase();
  if (m.includes("leave")) return "leave";
  if (m.includes("attendance") || m.includes("punch")) return "attendance";
  if (m.includes("payslip") || m.includes("payroll") || m.includes("salary")) return "payroll";
  if (m.includes("announcement") || m.includes("post")) return "announcement";
  if (m.includes("password") || m.includes("login")) return "security";
  return "info";
};

const DEFAULT_LINKS = { leave: "leave.html", attendance: "attendance.html", payroll: "payroll.html", announcement: "announcements.html" };

const timeAgo = (iso) => {
  const t = new Date(iso).getTime();
  if (!t) return "";
  const s = Math.max(0, Math.floor((Date.now() - t) / 1000));
  if (s < 45) return "Just now";
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} hr ago`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d} day${d > 1 ? "s" : ""} ago`;
  return new Date(iso).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
};

const dayGroup = (iso) => {
  const d = new Date(iso);
  const today = new Date();
  const y = new Date();
  y.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === y.toDateString()) return "Yesterday";
  return "Earlier";
};

// ---------- toast (own element, so it never closes an open Swal dialog) ----------
export const showToast = (message, { type = "info", link = null, timeout = 6000 } = {}) => {
  try {
    let host = document.getElementById("hcmToastHost");
    if (!host) {
      host = document.createElement("div");
      host.id = "hcmToastHost";
      host.className = "hcm-toast-host";
      host.setAttribute("aria-live", "polite");
      document.body.appendChild(host);
    }
    const meta = TYPE_META[type] || TYPE_META.info;
    const el = document.createElement(link ? "a" : "div");
    el.className = "hcm-toast";
    if (link) el.href = link;
    el.innerHTML = `<span class="hcm-toast-icon">${meta.icon}</span><span class="hcm-toast-body"><b>${meta.label}</b><span>${esc(message)}</span></span><button type="button" class="hcm-toast-x" aria-label="Dismiss">&times;</button>`;
    const kill = () => { el.classList.add("out"); setTimeout(() => el.remove(), 250); };
    el.querySelector(".hcm-toast-x").addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); kill(); });
    host.appendChild(el);
    while (host.children.length > 3) host.firstChild.remove();
    setTimeout(kill, timeout);
  } catch (e) { /* toast is optional */ }
};

// ---------- data ----------
const countUnread = () => { unread = items.filter((n) => !n.is_read).length; };

const emitChange = () => {
  try { window.dispatchEvent(new CustomEvent("hcm-notifications-changed", { detail: { unread } })); } catch (e) {}
};

const loadItems = async () => {
  if (!userId) return;
  try {
    const { data, error } = await supabase
      .from("notifications")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(PANEL_LIMIT);
    if (error) throw error;
    const fresh = data || [];
    // Alerts that arrived while realtime was off (found by the periodic refresh) still get a toast
    if (!firstLoad) fresh.filter((n) => !n.is_read && !seen.has(n.id)).slice(0, 3).forEach(announce);
    fresh.forEach((n) => seen.add(n.id));
    firstLoad = false;
    items = fresh;
    // real total of unread (the panel only holds the newest PANEL_LIMIT)
    const { count } = await supabase
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .eq("is_read", false);
    countUnread();
    if (typeof count === "number") unread = Math.max(count, unread);
    render();
    emitChange();
  } catch (e) {
    console.warn("Notifications load notice:", e.message || e);
  }
};

const markRead = async (ids) => {
  const list = ids.filter(Boolean);
  if (!list.length) return;
  items.forEach((n) => { if (list.includes(n.id)) n.is_read = true; });
  countUnread();
  render();
  emitChange();
  try {
    await supabase.from("notifications").update({ is_read: true }).in("id", list).eq("user_id", userId);
  } catch (e) { console.warn("Mark read notice:", e.message || e); }
};

const markAllRead = async () => {
  items.forEach((n) => { n.is_read = true; });
  unread = 0;
  render();
  emitChange();
  try {
    await supabase.from("notifications").update({ is_read: true }).eq("user_id", userId).eq("is_read", false);
  } catch (e) { console.warn("Mark all read notice:", e.message || e); }
};

const removeOne = async (id) => {
  items = items.filter((n) => n.id !== id);
  countUnread();
  render();
  emitChange();
  try {
    await supabase.from("notifications").delete().eq("id", id).eq("user_id", userId);
  } catch (e) { console.warn("Delete notification notice:", e.message || e); }
};

// ---------- UI ----------
const renderBadge = () => {
  if (!bellCountEl) return;
  bellCountEl.textContent = unread > 99 ? "99+" : String(unread);
  bellCountEl.classList.toggle("is-hidden", unread === 0);
  if (bellBtn) bellBtn.setAttribute("aria-label", unread ? `Notifications, ${unread} unread` : "Notifications");
};

const render = () => {
  renderBadge();
  if (!panel) return;

  const list = panel.querySelector(".notif-list");
  const sub = panel.querySelector(".notif-sub");
  const markBtn = panel.querySelector(".notif-markall");
  sub.textContent = unread ? `${unread} unread` : "You are all caught up";
  markBtn.disabled = unread === 0;
  panel.querySelectorAll(".notif-tab").forEach((t) => t.classList.toggle("active", t.dataset.filter === filter));

  const shown = filter === "unread" ? items.filter((n) => !n.is_read) : items;
  if (!shown.length) {
    list.innerHTML = `<div class="notif-empty"><div class="notif-empty-icon">🔔</div><b>${filter === "unread" ? "No unread notifications" : "No notifications yet"}</b><span>${filter === "unread" ? "Everything has been read." : "Updates about leave, attendance, payroll and announcements will appear here."}</span></div>`;
    return;
  }

  let html = "";
  let lastGroup = "";
  shown.forEach((n) => {
    const group = dayGroup(n.created_at);
    if (group !== lastGroup) {
      html += `<div class="notif-group">${group}</div>`;
      lastGroup = group;
    }
    const type = detectType(n);
    const meta = TYPE_META[type];
    html += `
      <div class="notif-item ${n.is_read ? "" : "unread"}" data-id="${n.id}" tabindex="0" role="button">
        <span class="notif-icon t-${type}">${meta.icon}</span>
        <span class="notif-body">
          <span class="notif-title">${meta.label}${n.is_read ? "" : '<i class="notif-dot"></i>'}</span>
          <span class="notif-msg">${esc(n.message)}</span>
          <span class="notif-time">${timeAgo(n.created_at)}</span>
        </span>
        <button type="button" class="notif-x" data-del="${n.id}" aria-label="Remove notification" title="Remove">&times;</button>
      </div>`;
  });
  list.innerHTML = html;
};

const placePanel = () => {
  if (!panel || !bellBtn) return;
  const r = bellBtn.getBoundingClientRect();
  const w = Math.min(380, window.innerWidth - 24);
  panel.style.width = w + "px";
  const left = Math.min(Math.max(12, r.right - w), window.innerWidth - w - 12);
  panel.style.left = left + "px";
  panel.style.top = Math.min(r.bottom + 10, window.innerHeight - 160) + "px";
  panel.style.maxHeight = Math.max(240, window.innerHeight - r.bottom - 24) + "px";
};

const openPanel = () => {
  panel.classList.add("open");
  placePanel();
  bellBtn.setAttribute("aria-expanded", "true");
  loadItems();
};
const closePanel = () => {
  panel.classList.remove("open");
  bellBtn.setAttribute("aria-expanded", "false");
};

const openItem = (id) => {
  const n = items.find((x) => String(x.id) === String(id));
  if (!n) return;
  if (!n.is_read) markRead([n.id]);
  const link = n.link || DEFAULT_LINKS[detectType(n)];
  if (link && !/^(https?:)?\/\//i.test(link) && !link.startsWith("javascript:")) {
    closePanel();
    if (!window.location.pathname.endsWith("/" + link)) window.location.href = link;
  }
};

const buildPanel = () => {
  panel = document.createElement("div");
  panel.className = "notif-panel";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", "Notifications");
  panel.innerHTML = `
    <div class="notif-head">
      <div><h4>Notifications</h4><span class="notif-sub">Loading...</span></div>
      <button type="button" class="notif-markall">Mark all as read</button>
    </div>
    <div class="notif-tabs">
      <button type="button" class="notif-tab active" data-filter="all">All</button>
      <button type="button" class="notif-tab" data-filter="unread">Unread</button>
    </div>
    <div class="notif-list"></div>
    <div class="notif-foot" id="notifFoot"></div>`;
  document.body.appendChild(panel);

  panel.addEventListener("click", (e) => {
    const del = e.target.closest("[data-del]");
    if (del) { e.stopPropagation(); removeOne(Number(del.dataset.del) || del.dataset.del); return; }
    const tab = e.target.closest(".notif-tab");
    if (tab) { filter = tab.dataset.filter; render(); return; }
    if (e.target.closest(".notif-markall")) { markAllRead(); return; }
    const item = e.target.closest(".notif-item");
    if (item) openItem(item.dataset.id);
  });
  panel.addEventListener("keydown", (e) => {
    if ((e.key === "Enter" || e.key === " ") && e.target.classList.contains("notif-item")) {
      e.preventDefault();
      openItem(e.target.dataset.id);
    }
  });

  // Desktop alerts (only offered, never forced)
  if ("Notification" in window && Notification.permission === "default") {
    const foot = panel.querySelector("#notifFoot");
    foot.innerHTML = `<button type="button" class="notif-desktop">Enable desktop alerts</button>`;
    foot.querySelector(".notif-desktop").addEventListener("click", async () => {
      try { await Notification.requestPermission(); } catch (e) {}
      foot.innerHTML = "";
    });
  }

  document.addEventListener("click", (e) => {
    if (!panel.classList.contains("open")) return;
    if (panel.contains(e.target) || (bellBtn && bellBtn.contains(e.target))) return;
    closePanel();
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closePanel(); });
  window.addEventListener("resize", () => { if (panel.classList.contains("open")) placePanel(); });
  window.addEventListener("scroll", () => { if (panel.classList.contains("open")) placePanel(); }, { passive: true });
};

const findOrCreateBell = () => {
  let btn = document.getElementById("bellBtn");
  if (btn) {
    // Dashboard bell: drop old click handlers by replacing the node, keep its look
    const clone = btn.cloneNode(true);
    btn.parentNode.replaceChild(clone, btn);
    btn = clone;
    bellCountEl = btn.querySelector(".bell-count");
  } else {
    const right = document.querySelector(".nav-right");
    if (!right) return null;
    btn = document.createElement("button");
    btn.type = "button";
    btn.id = "bellBtn";
    btn.className = "bell-btn notif-bell-nav";
    btn.innerHTML = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.9 1.9 0 0 0 3.4 0" /></svg><span class="bell-count is-hidden" id="bellCount">0</span>`;
    right.insertBefore(btn, right.firstChild);
    bellCountEl = btn.querySelector(".bell-count");
  }
  btn.setAttribute("aria-haspopup", "dialog");
  btn.setAttribute("aria-expanded", "false");
  return btn;
};

// ---------- live updates ----------
const announce = (row) => {
  const type = detectType(row);
  const link = row.link || DEFAULT_LINKS[type] || null;
  showToast(row.message, { type, link });
  try {
    if (document.hidden && "Notification" in window && Notification.permission === "granted") {
      const nt = new Notification("HCM Lite - " + TYPE_META[type].label, { body: row.message });
      nt.onclick = () => { window.focus(); nt.close(); };
    }
  } catch (e) {}
};

const onIncoming = (row) => {
  if (!row || items.some((n) => n.id === row.id)) return;
  items.unshift(row);
  items = items.slice(0, PANEL_LIMIT);
  seen.add(row.id);
  countUnread();
  render();
  emitChange();
  announce(row);
};

const subscribe = () => {
  try {
    supabase
      .channel("hcm-notifications-" + userId)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications", filter: `user_id=eq.${userId}` }, (payload) => onIncoming(payload.new))
      .subscribe();
  } catch (e) {
    console.warn("Realtime notice (polling is used instead):", e.message || e);
  }
};

// ---------- public ----------
export const initNotifications = async (profile) => {
  if (started || !profile || !profile.id) return;
  userId = profile.id;

  if (!document.getElementById("hcmNotifCss")) {
    const link = document.createElement("link");
    link.id = "hcmNotifCss";
    link.rel = "stylesheet";
    link.href = "css/notifications.css";
    document.head.appendChild(link);
  }

  bellBtn = findOrCreateBell();
  if (!bellBtn) return;
  started = true;

  buildPanel();
  bellBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    panel.classList.contains("open") ? closePanel() : openPanel();
  });

  await loadItems();
  subscribe();

  // Safety net when realtime is not enabled for the table
  setInterval(() => { if (!document.hidden) loadItems(); }, POLL_MS);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) loadItems(); });
};
