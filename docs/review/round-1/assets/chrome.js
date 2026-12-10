/* Review artifacts — shared product chrome and icon set for the mocks.
 * Mirrors the shipped AI Skill Scanner chrome (PwC lockup, serif wordmark,
 * Dashboard · Question log · Manage Accounts, Settings and the account menu).
 * Throwaway review scaffolding, not product code.
 */
(function () {
  var ICONS = {
    sliders:
      '<path d="M4 7h10"/><path d="M18 7h2"/><path d="M4 17h4"/><path d="M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>',
    chevronDown: '<path d="M6 9l6 6 6-6"/>',
    chevronRight: '<path d="M9 6l6 6-6 6"/>',
    chevronLeft: '<path d="M15 6l-6 6 6 6"/>',
    close: '<path d="M5 5l14 14"/><path d="M19 5L5 19"/>',
    edit: '<path d="M4 20h4l10-10-4-4L4 16v4z"/><path d="M13 7l4 4"/>',
    plus: '<path d="M12 5v14"/><path d="M5 12h14"/>',
    grip: '<path d="M9 5v14"/><path d="M15 5v14"/>',
    arrowLeft: '<path d="M19 12H5"/><path d="M11 6l-6 6 6 6"/>',
    arrowRight: '<path d="M5 12h14"/><path d="M13 6l6 6-6 6"/>',
    check: '<path d="M4 12.5l5 5L20 6.5"/>',
    alert: '<path d="M12 4L2.5 20h19L12 4z"/><path d="M12 10v4"/><path d="M12 17.5v.5"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6"/><path d="M12 7.5v.5"/>',
    search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/>',
    download: '<path d="M12 3v12"/><path d="M7 10l5 5 5-5"/><path d="M4 20h16"/>',
    file: '<path d="M14 3H6v18h12V7l-4-4z"/><path d="M14 3v4h4"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  };

  function icon(name, cls) {
    return (
      '<svg class="ri ' + (cls || "") + '" viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
      (ICONS[name] || "") +
      "</svg>"
    );
  }
  window.__reviewIcon = icon;

  function applyChrome() {
  document.querySelectorAll("[data-icon]").forEach(function (node) {
    if (node.dataset.iconApplied === "1") return;
    node.innerHTML = icon(node.dataset.icon, node.dataset.iconClass || "");
    node.dataset.iconApplied = "1";
  });

  document.querySelectorAll("[data-app-header]").forEach(function (header) {
    var active = header.dataset.active || "";
    var settingsOpen = header.dataset.settings === "open";
    var withAssignments = header.dataset.nav === "assignments";
    var withAssessments = header.dataset.nav === "assessments";
    var settingsActive = header.dataset.settingsActive || "";
    var flowTargets = { dashboard: "dashboard", questions: "question-log", assessments: "assessments", assignments: "assignments", accounts: "accounts" };
    var navItem = function (id, label, href) {
      return (
        '<a class="nav-link" href="' + href + '" data-flow="' + (flowTargets[id] || id) + '"' + (active === id ? ' aria-current="page"' : "") + ">" + label + "</a>"
      );
    };
    var assetBase = window.__REVIEW_ASSET_BASE || "../assets/";
    var settingsFlow = { defaults: "platform-defaults", cost: "usage-cost", register: "configuration-register", platform: "platform-record" };
    var settingsItem = function (id, label) {
      return (
        '<a href="#" role="menuitem" data-flow="' + (settingsFlow[id] || id) + '"' + (settingsActive === id ? ' aria-current="page"' : "") + ">" + label +
        '<svg class="ri ri--sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></a>'
      );
    };
    header.outerHTML =
      '<header class="site-header">' +
      '<div class="site-header-inner">' +
      '<a class="brand" href="#" data-flow="dashboard" aria-label="AI Skill Scanner home">' +
      '<img class="brand-logo" src="' + assetBase + 'pwc-logo.svg" alt="" aria-hidden="true" />' +
      '<span class="brand-divider" aria-hidden="true"></span>' +
      '<span class="brand-word">AI Skill Scanner</span>' +
      "</a>" +
      '<nav class="nav" aria-label="Primary">' +
      navItem("dashboard", "Dashboard", "#") +
      navItem("questions", "Question log", "#") +
      (withAssignments ? navItem("assignments", "Assignments", "#") : "") +
      (withAssessments ? navItem("assessments", "Assessments", "#") : "") +
      navItem("accounts", "Manage Accounts", "#") +
      "</nav>" +
      '<div class="header-utils">' +
      '<div class="menu-wrap">' +
      '<button class="menu-trigger" type="button" aria-haspopup="true" aria-expanded="' + (settingsOpen ? "true" : "false") + '">' +
      '<svg class="ri" viewBox="0 0 24 24" aria-hidden="true">' +
      ICONS.sliders +
      "</svg><span>Settings</span></button>" +
      '<div class="popover" role="menu" aria-label="Settings"' + (settingsOpen ? "" : " hidden") + ">" +
      '<div class="popover-label">Operator console</div>' +
      settingsItem("defaults", "Platform defaults") +
      settingsItem("cost", "Usage &amp; cost") +
      settingsItem("register", "Configuration register") +
      settingsItem("platform", "Platform record") +
      "</div></div>" +
      '<button class="avatar" type="button" aria-label="Account menu">PA</button>' +
      "</div>" +
      "</div>" +
      "</header>";
  });
  }
  document.addEventListener("click", function (event) {
    var trigger = event.target.closest(".menu-trigger");
    if (trigger) {
      var wrap = trigger.closest(".menu-wrap");
      var popover = wrap && wrap.querySelector(".popover");
      if (!popover) return;
      popover.hidden = !popover.hidden;
      trigger.setAttribute("aria-expanded", String(!popover.hidden));
      return;
    }
    document.querySelectorAll(".menu-wrap .popover").forEach(function (popover) {
      var wrap = popover.closest(".menu-wrap");
      var button = wrap && wrap.querySelector(".menu-trigger");
      if (button && !wrap.contains(event.target)) {
        popover.hidden = true;
        button.setAttribute("aria-expanded", "false");
      }
    });
  });

  window.__applyChrome = applyChrome;
  applyChrome();
})();
