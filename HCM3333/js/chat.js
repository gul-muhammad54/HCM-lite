// ============================================================================
// HCM Lite - Real-Time Team & AI Chat Controller
// ============================================================================

import supabase from "./credential.js";
import { getToday, formatDate, formatTime } from "./common.js";
import { askGemini, buildLiveContext, isGeminiReady, getLastAiError } from "./gemini.js";
import { answerQuestion } from "./assistant.js";
import { showToast } from "./notifications.js";

const CHAT_STORAGE_KEY = "hcm_team_chat_messages_v1";
const broadcast = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("hcm_chat_channel") : null;

// Initial pre-seeded team chat messages
const DEFAULT_TEAM_MESSAGES = [
  {
    id: "seed-1",
    channel: "general",
    senderId: "seed-hr",
    author: "Sarah HR Manager",
    role: "hr",
    text: "Welcome team to the HCM Lite system! 🎉 Please ensure your attendance is clocked in daily before 09:15 AM to avoid late status.",
    time: "09:00 AM"
  },
  {
    id: "seed-2",
    channel: "general",
    senderId: "seed-admin",
    author: "System Administrator",
    role: "admin",
    text: "Monthly company update: All department leaders please review your staff leave quotas in the Leave Hub.",
    time: "09:30 AM"
  },
  {
    id: "seed-3",
    channel: "hr-helpdesk",
    senderId: "seed-hr",
    author: "HR Helpdesk",
    role: "hr",
    text: "Hello! This is the official HR Helpdesk channel. If you have questions about punch corrections, working-day leaves, or salary slips, ask here.",
    time: "09:00 AM"
  },
  {
    id: "seed-4",
    channel: "attendance-payroll",
    senderId: "seed-hr",
    author: "HR Payroll",
    role: "hr",
    text: "Notice: Monthly payroll drafts are calculated based on Gross = 1.5 × Basic minus attendance deductions (Absent + Unpaid + 0.5 × Half-day).",
    time: "10:15 AM"
  }
];

let currentUserProfile = null;
let dashRefresh = null;
let currentEmpRecord = null;
let activeTab = "team"; // "team" or "ai"
let activeChannel = "general"; // "general", "hr-helpdesk", "attendance-payroll"

// Load messages from localStorage
const getStoredMessages = () => {
  try {
    const raw = localStorage.getItem(CHAT_STORAGE_KEY);
    if (!raw) {
      localStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(DEFAULT_TEAM_MESSAGES));
      return DEFAULT_TEAM_MESSAGES;
    }
    return JSON.parse(raw);
  } catch (e) {
    return DEFAULT_TEAM_MESSAGES;
  }
};

// Save messages to localStorage and notify other tabs
const saveMessages = (msgs) => {
  try {
    localStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(msgs));
    if (broadcast) {
      broadcast.postMessage({ type: "NEW_MESSAGE", messages: msgs });
    }
  } catch (e) {
    console.warn("Storage warning:", e);
  }
};


// ---------------------------------------------------------------------------
// Team chat backend: shared Supabase table "chat_messages" (all users, all devices, live).
// If the table does not exist yet (sql/ALL_IN_ONE.sql not run) it falls back to the old
// browser-only mode so nothing breaks.
// ---------------------------------------------------------------------------
const MAX_MESSAGE_LENGTH = 1000;
const teamCache = { "general": [], "hr-helpdesk": [], "attendance-payroll": [] };
let teamMode = "db"; // "db" | "local"
let rtStatus = "CONNECTING";
let rtChannel = null;
let unreadCount = 0;
let uiRefresh = () => {};
let statusRefresh = () => {};

const escapeHtml = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const fmtMsgTime = (iso) => {
  const d = new Date(iso);
  const t = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return d.toDateString() === new Date().toDateString() ? t : d.toLocaleDateString([], { day: "2-digit", month: "short" }) + ", " + t;
};

const rowToMsg = (r) => ({
  id: "db-" + r.id, dbId: r.id, channel: r.channel, senderId: r.sender_id,
  author: r.sender_name, role: r.sender_role, text: r.body, time: fmtMsgTime(r.created_at)
});

const switchToLocal = (why) => {
  if (teamMode === "local") return;
  console.warn("Team chat is using local (this-browser-only) mode:", why);
  teamMode = "local";
  statusRefresh();
};

const fetchChannel = async (channel) => {
  if (teamMode === "db") {
    const { data, error } = await supabase
      .from("chat_messages")
      .select("*")
      .eq("channel", channel)
      .order("created_at", { ascending: false })
      .limit(100);
    if (!error) {
      teamCache[channel] = (data || []).reverse().map(rowToMsg);
      return;
    }
    switchToLocal(error.message);
  }
  teamCache[channel] = getStoredMessages().filter((m) => m.channel === channel);
};

const addToCache = (msg) => {
  const list = teamCache[msg.channel] || (teamCache[msg.channel] = []);
  if (msg.dbId && list.some((m) => m.dbId === msg.dbId)) return false;
  list.push(msg);
  return true;
};

// returns true when the message was sent
const sendTeamMessage = async (channel, text) => {
  const clean = text.trim().slice(0, MAX_MESSAGE_LENGTH);
  if (!clean) return false;

  if (teamMode === "db") {
    const { data, error } = await supabase
      .from("chat_messages")
      .insert({
        channel,
        sender_id: currentUserProfile?.id,
        sender_name: currentUserProfile?.name || "Staff Member",
        sender_role: currentUserProfile?.role || "employee",
        body: clean
      })
      .select()
      .single();
    if (!error && data) {
      addToCache(rowToMsg(data));
      return true;
    }
    if (error && /chat_messages|relation|schema cache|does not exist/i.test(error.message || "")) {
      switchToLocal(error.message);
    } else {
      showToast("Message not sent: " + (error?.message || "unknown error"), { type: "info" });
      return false;
    }
  }

  // local (browser-only) mode
  const msg = {
    id: "msg-" + Date.now(),
    channel,
    senderId: currentUserProfile?.id || "user",
    author: currentUserProfile?.name || "Staff Member",
    role: currentUserProfile?.role || "employee",
    text: clean,
    time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
  };
  const msgs = getStoredMessages();
  msgs.push(msg);
  saveMessages(msgs);
  teamCache[channel] = msgs.filter((m) => m.channel === channel);
  return true;
};

const onRemoteMessage = (msg, isDrawerOpenOnTeam) => {
  if (!addToCache(msg)) return;
  const mine = msg.senderId === currentUserProfile?.id;
  if (!mine && !isDrawerOpenOnTeam(msg.channel)) {
    unreadCount += 1;
  }
  uiRefresh();
};

const startRealtime = (isDrawerOpenOnTeam) => {
  if (teamMode !== "db" || rtChannel) return;
  try {
    rtChannel = supabase
      .channel("hcm-team-chat")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "chat_messages" }, (payload) => {
        onRemoteMessage(rowToMsg(payload.new), isDrawerOpenOnTeam);
      })
      .subscribe((status) => {
        rtStatus = status;
        statusRefresh();
      });
  } catch (e) {
    rtStatus = "CHANNEL_ERROR";
    console.warn("Chat realtime notice (polling is used instead):", e.message || e);
  }
};

// Old built-in answers (kept as the very last safety net)
const legacyAiAnswer = async (queryText) => {
  const q = queryText.toLowerCase().trim();

  // Gemini AI (free API) - pehle yeh try hota hai, fail ho to neeche purane built-in jawab chalte hain
  if (isGeminiReady()) {
    const live = await buildLiveContext(supabase, getToday());
    const geminiAnswer = await askGemini(queryText, live);
    if (geminiAnswer) return geminiAnswer;
    // v23: tell the user why the AI did not answer (built-in answers are used below)
    const why = getLastAiError();
    if (why) console.warn("AI assistant offline, using built-in answers:", why);
  } else {
    console.warn("AI assistant: Gemini API key is missing or invalid in js/gemini.js");
  }

  // 1. Office hours & timings
  if (q.includes("timing") || q.includes("hour") || q.includes("grace") || q.includes("half") || q.includes("time") || q.includes("start")) {
    try {
      const { data: comp } = await supabase.from("company").select("*").eq("id", 1).maybeSingle();
      const start = comp?.office_start || "09:00";
      const grace = comp?.grace_min ?? 15;
      const half = comp?.halfday_hours ?? 5;
      const radius = comp?.radius ?? 150;

      return `
        <b>Official Office Timings & Rules:</b><br/>
        • <b>Office Start:</b> ${start} AM<br/>
        • <b>Grace Period:</b> ${grace} minutes (Check-ins after 09:15 AM are marked <code>LATE</code>)<br/>
        • <b>Half-Day Threshold:</b> Total daily working hours under ${half}.0 hours are marked <code>HALF-DAY</code><br/>
        • <b>Office Coordinates Radius:</b> ${radius} meters allowed geo-fencing<br/>
        • <b>Working Days:</b> Monday to Friday (Saturday & Sunday non-working)
      `;
    } catch (e) {
      return "Office starts at 09:00 AM with a 15-minute grace period (cutoff 09:15 AM). Work under 5 hours is stamped as half-day.";
    }
  }

  // 2. Leave Quotas & Policies
  if (q.includes("leave") || q.includes("quota") || q.includes("vacation") || q.includes("sick") || q.includes("casual")) {
    try {
      const { data: types } = await supabase.from("leave_types").select("*");
      let typeList = "";
      (types || []).forEach((t) => {
        typeList += `• <b>${t.name}:</b> ${t.quota ? `${t.quota} days/year` : "Unlimited"}<br/>`;
      });

      return `
        <b>Company Leave Policies:</b><br/>
        ${typeList || "• Annual: 14 days<br/>• Sick: 8 days<br/>• Casual: 10 days<br/>• Unpaid: Unlimited"}<br/>
        <b>Note:</b> Leaves automatically exclude Saturdays, Sundays, and public holidays from deductions!
      `;
    } catch (e) {
      return "Annual quota is 14 days, Sick is 8 days, Casual is 10 days, and Unpaid is unlimited. Weekend days (Sat/Sun) and public holidays are not deducted.";
    }
  }

  // 3. Payroll formulas & tax calculation
  if (q.includes("payroll") || q.includes("salary") || q.includes("tax") || q.includes("deduct") || q.includes("gross") || q.includes("net")) {
    return `
      <b>Payroll & Tax Calculation Formula:</b><br/>
      • <b>Gross Salary:</b> <code>1.5 × Basic Salary</code><br/>
      • <b>Per-Day Rate:</b> <code>Gross ÷ 22 Working Days</code><br/>
      • <b>Attendance Deductions:</b> <code>(Absent + Unpaid + 0.5 × Half-Days) × Per-Day Rate</code><br/>
      • <b>Joiner Proration:</b> Prorated by working days worked since join date.<br/>
      • <b>Progressive Annual Tax:</b><br/>
        - Up to PKR 600,000: 0%<br/>
        - 600k to 1.2M: 5% of amount over 600k<br/>
        - 1.2M to 2.4M: PKR 30k + 15% over 1.2M<br/>
        - 2.4M to 3.6M: PKR 210k + 25% over 2.4M<br/>
        - Above 3.6M: PKR 510k + 35% over 3.6M
    `;
  }

  // 4. Who is on leave today
  if (q.includes("on leave") || q.includes("leave today") || q.includes("who is absent") || q.includes("absent today")) {
    const today = getToday();
    try {
      const { data: onLeave } = await supabase
        .from("leaves")
        .select("*, employees(name, code)")
        .eq("status", "approved")
        .lte("start_date", today)
        .gte("end_date", today);

      if (!onLeave || onLeave.length === 0) {
        return `🎉 No team members are on approved leave today (${today}). Full workforce presence expected!`;
      }

      let resp = `<b>${onLeave.length} staff member(s) on approved leave today (${today}):</b><br/>`;
      onLeave.forEach((l) => {
        resp += `• <b>${l.employees?.name || "Staff"}</b> (${l.employees?.code || ""}) — ${l.days} days<br/>`;
      });
      return resp;
    } catch (e) {
      return "Could not retrieve live leave records. Please check the Leave Hub.";
    }
  }

  // 5. Who came late today
  if (q.includes("late") || q.includes("who is late") || q.includes("late today")) {
    const today = getToday();
    try {
      const { data: lateAtt } = await supabase
        .from("attendance")
        .select("check_in, employees(name, code)")
        .eq("date", today)
        .eq("status", "late");

      if (!lateAtt || lateAtt.length === 0) {
        return `✨ Zero late arrivals recorded today (${today})! All checked-in employees arrived before 09:15 AM.`;
      }

      let resp = `<b>${lateAtt.length} employee(s) arrived past 09:15 AM today (${today}):</b><br/>`;
      lateAtt.forEach((a) => {
        resp += `• <b>${a.employees?.name || "Staff"}</b> (${a.employees?.code || ""}) — In at ${formatTime(a.check_in)}<br/>`;
      });
      return resp;
    } catch (e) {
      return "Could not retrieve late arrival records.";
    }
  }

  // 6. Correction procedure
  if (q.includes("correction") || q.includes("missed punch") || q.includes("forgot")) {
    return `
      <b>How to Request an Attendance Correction:</b><br/>
      1. Go to the <b>Attendance Hub</b>.<br/>
      2. Click the <b>📝 Request Correction</b> button on your punch card or in your history table.<br/>
      3. Enter the date and state the reason (e.g., biometric reader failure, client meeting).<br/>
      4. HR or Admin will review and approve your punch correction.
    `;
  }

  // Fallback
  return `
    I can help you with:<br/>
    • <b>Office hours & grace periods</b> (Ask: "What are office timings?")<br/>
    • <b>Leave quotas & working-day rules</b> (Ask: "What are leave quotas?")<br/>
    • <b>Payroll & tax calculation formulas</b> (Ask: "How is payroll calculated?")<br/>
    • <b>Live workforce status</b> (Ask: "Who is on leave today?" or "Who came late?")
  `;
};

// AI Assistant: advanced engine (Gemini + personal data + built-in answers)
const queryAiAssistant = async (queryText) => {
  try {
    return await answerQuestion(supabase, currentUserProfile, queryText);
  } catch (e) {
    console.warn("Assistant error, using legacy answers:", e);
    return legacyAiAnswer(queryText);
  }
};

// UI Rendering Helper for Message Bubbles
const createMessageElement = (msg, currentUserId) => {
  const isOutgoing = msg.senderId === currentUserId;
  const itemDiv = document.createElement("div");
  itemDiv.className = `msg-item ${isOutgoing ? "outgoing" : ""}`;

  const roleClass = msg.role === "admin" ? "admin" : msg.role === "hr" ? "hr" : msg.role === "ai" ? "ai" : "emp";
  // Only the AI assistant returns trusted HTML; everything a person types is escaped
  const bodyHtml = msg.role === "ai" ? msg.text : escapeHtml(msg.text).replace(/\n/g, "<br/>");
  const avatarLetter = msg.role === "ai" ? "🤖" : escapeHtml(msg.author ? msg.author.charAt(0).toUpperCase() : "U");

  itemDiv.innerHTML = `
    <div class="msg-avatar ${roleClass}">${avatarLetter}</div>
    <div class="msg-content-wrap">
      <div class="msg-meta">
        <span class="msg-author">${escapeHtml(msg.author || "User")}</span>
        <span class="msg-role-tag ${roleClass}">${escapeHtml(String(msg.role || "").toUpperCase())}</span>
        <span class="msg-time">${msg.time || ""}</span>
      </div>
      <div class="msg-bubble">${bodyHtml}</div>
    </div>
  `;

  return itemDiv;
};

// Initialize Floating Chat Drawer & Embedded Chat
export const initChatSystem = (profile, employee) => {
  currentUserProfile = profile;
  currentEmpRecord = employee;

  // 1. Build Floating Chat Widget HTML if not present
  if (!document.getElementById("chatFloatingTrigger")) {
    const floatingMarkup = document.createElement("div");
    floatingMarkup.innerHTML = `
      <!-- Floating Trigger Button -->
      <button type="button" class="chat-floating-trigger" id="chatFloatingTrigger">
        <span>💬</span>
        <span>Chat & AI Help</span>
        <span class="chat-unread-badge" id="chatFloatingBadge" style="display:none">0</span>
      </button>

      <!-- Floating Chat Drawer Window -->
      <div class="chat-drawer is-hidden" id="chatDrawer">
        <!-- Chat Header -->
        <div class="chat-header">
          <div class="chat-header-left">
            <div class="chat-header-avatar" id="chatHeaderIcon">💬</div>
            <div>
              <h4 class="chat-header-title" id="chatHeaderTitle">HCM Workforce Chat</h4>
              <span class="chat-header-status">Online & Ready</span>
            </div>
          </div>
          <div class="chat-header-actions">
            <button type="button" class="btn-chat-icon" id="btnCloseChatDrawer" title="Close">✕</button>
          </div>
        </div>

        <!-- Chat Tabs -->
        <div class="chat-tabs">
          <button type="button" class="chat-tab-btn active" id="tabBtnTeam">
            👥 Team & HR Chat
          </button>
          <button type="button" class="chat-tab-btn" id="tabBtnAi">
            🤖 AI HR Assistant
          </button>
        </div>

        <!-- Channel Selector (for Team Chat) -->
        <div class="chat-channel-bar" id="chatChannelBar">
          <button type="button" class="channel-pill active" data-channel="general"># general</button>
          <button type="button" class="channel-pill" data-channel="hr-helpdesk"># hr-helpdesk</button>
          <button type="button" class="channel-pill" data-channel="attendance-payroll"># attendance-payroll</button>
        </div>

        <!-- Prompt Chips for AI Mode -->
        <div class="chat-prompt-chips is-hidden" id="chatAiChipsBar">
          <button type="button" class="chat-chip" data-ai="What is my leave balance?">🏖️ My leave balance</button>
          <button type="button" class="chat-chip" data-ai="Show my attendance this month">📅 My attendance</button>
          <button type="button" class="chat-chip" data-ai="Show my latest payslip">🧾 My payslip</button>
          <button type="button" class="chat-chip" data-ai="What are office timings and grace period?">⏰ Timings?</button>
          <button type="button" class="chat-chip" data-ai="How is payroll gross and tax calculated?">💵 Payroll formula?</button>
          ${profile && (profile.role === "admin" || profile.role === "hr") ? `
          <button type="button" class="chat-chip" data-ai="Pending leave requests">⏳ Pending approvals</button>
          <button type="button" class="chat-chip" data-ai="Who is on leave today?">👥 On leave?</button>
          <button type="button" class="chat-chip" data-ai="Who came late today?">⏰ Late arrivals?</button>` : ""}
        </div>

        <!-- Messages Container -->
        <div class="chat-messages-container" id="chatDrawerMessages"></div>

        <!-- Input Bar -->
        <form class="chat-input-bar" id="chatDrawerForm" onsubmit="return false;">
          <input type="text" class="chat-text-input" id="chatDrawerInput" placeholder="Type a message or policy question..." autocomplete="off" />
          <button type="submit" class="btn-chat-send" id="btnSendDrawerMsg">➤</button>
        </form>
      </div>
    `;
    document.body.appendChild(floatingMarkup);
  }

  // Bind DOM elements
  const triggerBtn = document.getElementById("chatFloatingTrigger");
  const drawer = document.getElementById("chatDrawer");
  const closeBtn = document.getElementById("btnCloseChatDrawer");
  const tabTeam = document.getElementById("tabBtnTeam");
  const tabAi = document.getElementById("tabBtnAi");
  const channelBar = document.getElementById("chatChannelBar");
  const aiChipsBar = document.getElementById("chatAiChipsBar");
  const messagesBox = document.getElementById("chatDrawerMessages");
  const inputField = document.getElementById("chatDrawerInput");
  const sendBtn = document.getElementById("btnSendDrawerMsg");
  const unreadBadge = document.getElementById("chatFloatingBadge");

  // Toggle Drawer
  if (triggerBtn && drawer) {
    triggerBtn.onclick = () => {
      const isHidden = drawer.classList.contains("is-hidden");
      if (isHidden) {
        drawer.classList.remove("is-hidden");
        unreadCount = 0;
        updateBadge();
        inputField.focus();
        loadAndRender();
      } else {
        drawer.classList.add("is-hidden");
      }
    };
  }

  if (closeBtn && drawer) {
    closeBtn.onclick = () => drawer.classList.add("is-hidden");
  }

  // Switch to Team Tab
  if (tabTeam) {
    tabTeam.onclick = () => {
      activeTab = "team";
      tabTeam.classList.add("active");
      tabAi.classList.remove("active");
      channelBar.classList.remove("is-hidden");
      aiChipsBar.classList.add("is-hidden");
      inputField.placeholder = `Message #${activeChannel}...`;
      loadAndRender();
    };
  }

  // Switch to AI Tab
  if (tabAi) {
    tabAi.onclick = () => {
      activeTab = "ai";
      tabAi.classList.add("active");
      tabTeam.classList.remove("active");
      channelBar.classList.add("is-hidden");
      aiChipsBar.classList.remove("is-hidden");
      inputField.placeholder = "Ask AI about timings, leaves, payroll rules, who is absent...";
      renderActiveChatView();
    };
  }

  // Channel Pills Click
  if (channelBar) {
    const pills = channelBar.querySelectorAll(".channel-pill");
    pills.forEach((p) => {
      p.onclick = () => {
        pills.forEach((item) => item.classList.remove("active"));
        p.classList.add("active");
        activeChannel = p.dataset.channel;
        inputField.placeholder = `Message #${activeChannel}...`;
        loadAndRender();
      };
    });
  }

  // AI Prompt Chips Click
  if (aiChipsBar) {
    const chips = aiChipsBar.querySelectorAll(".chat-chip");
    chips.forEach((c) => {
      c.onclick = async () => {
        const query = c.dataset.ai;
        await handleAiUserMessage(query);
      };
    });
  }

  // Render Messages for Current View
  const renderActiveChatView = () => {
    messagesBox.innerHTML = "";

    if (activeTab === "team") {
      const channelMsgs = teamCache[activeChannel] || [];

      if (channelMsgs.length === 0) {
        messagesBox.innerHTML = `
          <div class="text-center text-muted p-24 text-sm">
            ✨ Welcome to #${activeChannel}! No messages yet. Start the conversation below.
          </div>
        `;
        return;
      }

      channelMsgs.forEach((msg) => {
        messagesBox.appendChild(createMessageElement(msg, currentUserProfile?.id));
      });
    } else {
      // AI Tab greeting & session
      const greetingMsg = {
        id: "ai-init",
        author: "AI HR Assistant",
        role: "ai",
        text: `Hello ${currentUserProfile?.name?.split(" ")[0] || "there"}! 👋 I am your company AI HR Assistant. Ask me about office timings, grace periods, leave quotas, working-day deductions, or current attendance records.`,
        time: "Just now"
      };
      messagesBox.appendChild(createMessageElement(greetingMsg, currentUserProfile?.id));

      const aiHistory = JSON.parse(sessionStorage.getItem("hcm_ai_chat_history") || "[]");
      aiHistory.forEach((msg) => {
        messagesBox.appendChild(createMessageElement(msg, currentUserProfile?.id));
      });
    }

    messagesBox.scrollTop = messagesBox.scrollHeight;
  };

  // Handle Send
  const handleSendMessage = async () => {
    const text = inputField.value.trim();
    if (!text) return;

    inputField.value = "";

    if (activeTab === "team") {
      inputField.disabled = true;
      if (sendBtn) sendBtn.disabled = true;
      const sent = await sendTeamMessage(activeChannel, text);
      inputField.disabled = false;
      if (sendBtn) sendBtn.disabled = false;
      if (!sent) inputField.value = text; // keep the text so nothing is lost
      renderActiveChatView();
      inputField.focus();
    } else {
      await handleAiUserMessage(text);
    }
  };

  // Handle AI interaction
  const handleAiUserMessage = async (text) => {
    const now = new Date();
    const timeStr = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

    const userMsg = {
      id: "ai-user-" + Date.now(),
      author: currentUserProfile?.name || "You",
      role: currentUserProfile?.role || "employee",
      senderId: currentUserProfile?.id || "user",
      text: text,
      time: timeStr
    };

    const aiHistory = JSON.parse(sessionStorage.getItem("hcm_ai_chat_history") || "[]");
    aiHistory.push(userMsg);
    sessionStorage.setItem("hcm_ai_chat_history", JSON.stringify(aiHistory));
    renderActiveChatView();

    // Show temporary typing indicator
    const typingIndicator = document.createElement("div");
    typingIndicator.className = "msg-item";
    typingIndicator.innerHTML = `
      <div class="msg-avatar ai">🤖</div>
      <div class="msg-content-wrap">
        <div class="msg-bubble text-muted">Thinking & analyzing policy data...</div>
      </div>
    `;
    messagesBox.appendChild(typingIndicator);
    messagesBox.scrollTop = messagesBox.scrollHeight;

    const answer = await queryAiAssistant(text);
    typingIndicator.remove();

    const botMsg = {
      id: "ai-bot-" + Date.now(),
      author: "AI HR Assistant",
      role: "ai",
      senderId: "ai-assistant",
      text: answer,
      time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    };

    aiHistory.push(botMsg);
    sessionStorage.setItem("hcm_ai_chat_history", JSON.stringify(aiHistory));
    renderActiveChatView();
  };

  if (sendBtn) {
    sendBtn.onclick = handleSendMessage;
  }

  const form = document.getElementById("chatDrawerForm");
  if (form) {
    form.onsubmit = (e) => {
      e.preventDefault();
      handleSendMessage();
    };
  }

  // Unread badge on the floating button (real count, hidden when 0)
  const updateBadge = () => {
    if (!unreadBadge) return;
    unreadBadge.textContent = unreadCount > 99 ? "99+" : String(unreadCount);
    unreadBadge.style.display = unreadCount > 0 ? "" : "none";
  };

  const isDrawerOpenOnTeam = (channel) =>
    !drawer.classList.contains("is-hidden") && activeTab === "team" && activeChannel === channel;

  // Load the active channel from the server, then draw it
  const loadAndRender = async () => {
    if (activeTab === "team") {
      renderActiveChatView(); // instant (cached)
      await fetchChannel(activeChannel);
    }
    renderActiveChatView();
  };

  // Honest connection status in the header
  const statusEl = document.querySelector("#chatDrawer .chat-header-status");
  statusRefresh = () => {
    if (!statusEl) return;
    if (teamMode === "local") statusEl.textContent = "Offline mode · this browser only";
    else statusEl.textContent = rtStatus === "SUBSCRIBED" ? "Live · connected" : "Connecting...";
  };
  statusRefresh();

  uiRefresh = () => {
    updateBadge();
    if (!drawer.classList.contains("is-hidden") && activeTab === "team") renderActiveChatView();
    if (typeof dashRefresh === "function") dashRefresh();
  };

  // Cross-tab sync for local (browser-only) mode
  if (broadcast) {
    broadcast.onmessage = (evt) => {
      if (teamMode !== "local") return;
      if (evt.data && evt.data.type === "NEW_MESSAGE") {
        teamCache[activeChannel] = getStoredMessages().filter((m) => m.channel === activeChannel);
        if (!drawer.classList.contains("is-hidden") && activeTab === "team") {
          renderActiveChatView();
        } else {
          unreadCount += 1;
          updateBadge();
        }
      }
    };
  }

  // Live updates (realtime) + a polling safety net when realtime is not enabled on the table
  fetchChannel("general").then(() => {
    startRealtime(isDrawerOpenOnTeam);
    uiRefresh();
  });
  setInterval(async () => {
    if (document.hidden || teamMode !== "db" || rtStatus === "SUBSCRIBED") return;
    const before = (teamCache[activeChannel] || []).length;
    await fetchChannel(activeChannel);
    const after = (teamCache[activeChannel] || []).length;
    if (after > before) {
      if (drawer.classList.contains("is-hidden")) { unreadCount += after - before; }
      uiRefresh();
    }
  }, 8000);

  // Also bind embedded Dashboard Chat if present on page
  bindDashboardEmbeddedChat();
};

// Embedded Dashboard Chat Integration
const bindDashboardEmbeddedChat = () => {
  const dashChatBox = document.getElementById("dashEmbeddedChatBody");
  const dashInput = document.getElementById("dashChatInput");
  const dashBtnSend = document.getElementById("btnDashChatSend");
  const dashTabTeam = document.getElementById("dashTabTeam");
  const dashTabAi = document.getElementById("dashTabAi");

  if (!dashChatBox || !dashInput || !dashBtnSend) return;

  let dashActiveTab = "team";

  const renderDashChat = () => {
    dashChatBox.innerHTML = "";
    if (dashActiveTab === "team") {
      const msgs = (teamCache["general"] || []).slice(-5);
      if (!msgs.length) dashChatBox.innerHTML = `<div class="text-center text-muted p-24 text-sm">No messages yet in #general. Say hello! 👋</div>`;
      msgs.forEach((m) => dashChatBox.appendChild(createMessageElement(m, currentUserProfile?.id)));
    } else {
      const greetingMsg = {
        id: "dash-ai-init",
        author: "AI HR Assistant",
        role: "ai",
        text: `Ask me anything about company rules, office hours, leave quotas, or who is absent today!`,
        time: "Active"
      };
      dashChatBox.appendChild(createMessageElement(greetingMsg, currentUserProfile?.id));
    }
    dashChatBox.scrollTop = dashChatBox.scrollHeight;
  };

  if (dashTabTeam) {
    dashTabTeam.onclick = () => {
      dashActiveTab = "team";
      dashTabTeam.classList.add("active");
      if (dashTabAi) dashTabAi.classList.remove("active");
      renderDashChat();
    };
  }

  if (dashTabAi) {
    dashTabAi.onclick = () => {
      dashActiveTab = "ai";
      dashTabAi.classList.add("active");
      if (dashTabTeam) dashTabTeam.classList.remove("active");
      renderDashChat();
    };
  }

  dashBtnSend.onclick = async () => {
    const text = dashInput.value.trim();
    if (!text) return;
    dashInput.value = "";

    if (dashActiveTab === "team") {
      const sent = await sendTeamMessage("general", text);
      if (!sent) dashInput.value = text;
      renderDashChat();
    } else {
      const userMsg = {
        id: "dash-u-" + Date.now(),
        author: currentUserProfile?.name || "You",
        role: currentUserProfile?.role || "employee",
        senderId: currentUserProfile?.id || "user",
        text: text,
        time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
      };
      dashChatBox.appendChild(createMessageElement(userMsg, currentUserProfile?.id));

      const ans = await queryAiAssistant(text);
      const botMsg = {
        id: "dash-b-" + Date.now(),
        author: "AI HR Assistant",
        role: "ai",
        senderId: "ai-assistant",
        text: ans,
        time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
      };
      dashChatBox.appendChild(createMessageElement(botMsg, currentUserProfile?.id));
      dashChatBox.scrollTop = dashChatBox.scrollHeight;
    }
  };

  if (dashInput) {
    dashInput.onkeydown = (e) => {
      if (e.key === "Enter") {
        dashBtnSend.click();
      }
    };
  }

  dashRefresh = () => { if (dashActiveTab === "team") renderDashChat(); };
  renderDashChat();
};
