// ============================================================================
// HCM Lite - Theme switching (Light / Dark). Only this file + css/theme.css handle it.
// Saved choice is remembered in the browser; first visit follows the device theme.
// ============================================================================
(function () {
  var KEY = "hcm_theme";
  var root = document.documentElement;

  var getSaved = function () {
    try { return localStorage.getItem(KEY); } catch (e) { return null; }
  };
  var systemTheme = function () {
    return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  };

  var SUN = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
  var MOON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';

  var buttons = [];
  var paint = function (theme) {
    buttons.forEach(function (b) {
      b.innerHTML = theme === "dark" ? SUN : MOON;
      b.title = theme === "dark" ? "Switch to light theme" : "Switch to dark theme";
      b.setAttribute("aria-label", b.title);
    });
  };
  var apply = function (theme) {
    root.setAttribute("data-theme", theme);
    root.style.colorScheme = theme;
    paint(theme);
  };

  // Apply immediately (no flash of the wrong theme)
  apply(getSaved() || systemTheme());

  var toggle = function () {
    var next = root.getAttribute("data-theme") === "dark" ? "light" : "dark";
    try { localStorage.setItem(KEY, next); } catch (e) {}
    apply(next);
  };

  var mount = function () {
    if (document.getElementById("themeToggle")) return;
    var b = document.createElement("button");
    b.type = "button";
    b.id = "themeToggle";
    b.className = "theme-toggle no-print";
    b.addEventListener("click", toggle);
    buttons.push(b);

    var navRight = document.querySelector(".nav-right");
    var topRight = document.querySelector(".top-right");
    if (navRight) {
      var logout = document.getElementById("btnLogout");
      if (logout && logout.parentNode === navRight) navRight.insertBefore(b, logout);
      else navRight.appendChild(b);
    } else if (topRight) {
      topRight.insertBefore(b, topRight.firstChild);
    } else {
      b.classList.add("theme-toggle-float");
      document.body.appendChild(b);
    }
    paint(root.getAttribute("data-theme"));
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount);
  else mount();

  // Follow the device theme only while the user has not picked one manually
  if (window.matchMedia) {
    var mq = window.matchMedia("(prefers-color-scheme: dark)");
    var onChange = function () { if (!getSaved()) apply(systemTheme()); };
    if (mq.addEventListener) mq.addEventListener("change", onChange);
  }
})();
