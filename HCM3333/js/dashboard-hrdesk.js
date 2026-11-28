// ============================================================================
// Dashboard "Enterprise Communication & AI HR Desk" - makes it behave like the home page assistant:
//  - quick question chips (same questions as the home page)
//  - "Thinking..." indicator while the AI answers
//  - opens the AI tab by itself when a chip is used
// It only adds on top of chat.js; the chat logic itself is not changed.
// ============================================================================
const CHIPS = [
  ["⏰ Office hours?", "What are the official office hours and grace period?"],
  ["🏖️ Leave quotas?", "What are the annual leave quotas?"],
  ["💵 Payroll formula?", "How is payroll gross, deductions and tax calculated?"],
  ["👥 Who is on leave today?", "Who is on leave today?"]
];

const start = () => {
  const body = document.getElementById("dashEmbeddedChatBody");
  const input = document.getElementById("dashChatInput");
  const send = document.getElementById("btnDashChatSend");
  const tabTeam = document.getElementById("dashTabTeam");
  const tabAi = document.getElementById("dashTabAi");
  const chips = document.getElementById("dashChatChips");
  if (!body || !input || !send || !tabAi || !chips) return;

  chips.innerHTML = "";
  CHIPS.forEach(([label, query]) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "dash-chat-chip";
    b.textContent = label;
    b.onclick = () => {
      if (!tabAi.classList.contains("active")) tabAi.click();
      input.value = query;
      send.click();
    };
    chips.appendChild(b);
  });

  const aiActive = () => tabAi.classList.contains("active");

  // "Thinking..." bubble: shown after an AI question is sent, removed when the answer is added
  send.addEventListener("click", () => {
    if (!aiActive() || !input.value.trim()) return;
    const typing = document.createElement("div");
    typing.className = "dash-chat-typing";
    typing.innerHTML = "Thinking <i></i><i></i><i></i>";
    setTimeout(() => {
      body.appendChild(typing);
      body.scrollTop = body.scrollHeight;
      const watcher = new MutationObserver(() => {
        const last = body.lastElementChild;
        if (last && last !== typing) {
          typing.remove();
          watcher.disconnect();
        }
      });
      watcher.observe(body, { childList: true });
      setTimeout(() => { typing.remove(); watcher.disconnect(); }, 30000);
    }, 0);
  }, true);

  // keep the chips visible on both tabs
  if (tabTeam) tabTeam.addEventListener("click", () => { chips.hidden = false; });
  tabAi.addEventListener("click", () => { chips.hidden = false; });
};

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
else start();
