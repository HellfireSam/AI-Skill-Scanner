/* Frontend skeleton — standalone interaction adapter for the captured screens.
   Adapted from docs/review/src/assets/mock.js so the extracted pages work when
   opened straight from disk in Chrome (file://): no server, no modules, no
   network, no review shell and no backend.

   - Tabs swap between the captured states; a ?tab= query selects the matching
     captured tab on load.
   - Links to screens that were captured navigate to the matching local page.
   - Links to screens that were not captured, and links to backend endpoints,
     are stopped and explained in a short notice instead of dead-ending.
   - Forms never submit. Buttons that need the backend or a product dialog stay
     inert, exactly as in the source capture. */
(function () {
  "use strict";

  var dataElement = document.getElementById("src-variants");
  var root = document.getElementById("src-root");
  if (!dataElement || !root) return;

  var data;
  try {
    data = JSON.parse(dataElement.textContent || "{}");
  } catch (error) {
    data = { tabs: [], variants: [] };
  }

  var INDEX_PAGE = "../index.html";

  /* Shipped-app path → captured page in this skeleton. Only screens that were
     actually captured are listed; everything else is reported honestly. */
  var ROUTES = {
    "/": "auth-login.html",
    "/login": "auth-login.html",
    "/admin/dashboard": "admin-dashboard.html",
    "/admin/assessments": "admin-assessments.html",
    "/admin/assessments/1332": "admin-assessment-builder.html",
    "/admin/people": "admin-accounts.html",
    "/admin/cost": "admin-usage-cost.html",
    "/admin/configuration": "admin-configuration-register.html",
    "/admin/platform": "admin-platform-record.html",

    "/admin/questions/it-json-incident-extraction/config": "admin-config-mcq.html",
    "/admin/questions/it-json-incident-extraction/examinee": "admin-demo-mcq.html",
    "/admin/questions/it-json-incident-extraction/sessions": "admin-question-sessions-mcq.html",

    "/admin/questions/finance-vendor-invoice-audit/config": "admin-config-single.html",
    "/admin/questions/finance-vendor-invoice-audit/examinee": "admin-demo-single.html",
    "/admin/questions/finance-vendor-invoice-audit/sessions": "admin-question-sessions-single.html",

    "/admin/questions/operations-fix-prioritisation-evidence/config": "admin-config-conversation.html",
    "/admin/questions/operations-fix-prioritisation-evidence/examinee": "admin-demo-conversation.html",
    "/admin/questions/operations-fix-prioritisation-evidence/sessions": "admin-question-sessions-conversation.html",

    "/sessions/23488": "admin-session-report-mcq.html",
    "/sessions/23447": "admin-session-report-single.html",
    "/sessions/23442": "admin-session-report-conversation.html",

    "/employee": "employee-home.html",
    "/employee/assessments": "employee-assessments.html",
    "/employee/assessments/1329/result": "employee-assessment-result.html",
    "/employee/assessments/1331": "employee-session-conversation.html",
    "/employee/questions/it-json-incident-extraction": "employee-session-mcq.html",
    "/employee/questions/it-incident-response-order": "employee-session-ordering.html",
    "/employee/questions/finance-vendor-invoice-audit": "employee-session-single.html",
    "/employee/questions/meeting-notes-to-action-list": "employee-session-conversation.html"
  };

  /* Resolve a captured tab query on load, e.g. employee-assessments?tab=completed. */
  function applyRequestedTab() {
    var requested = "";
    try {
      requested = (new URLSearchParams(window.location.search).get("tab") || "").trim().toLowerCase();
    } catch (error) {
      requested = "";
    }
    if (!requested || !data.tabs || !data.variants) return;
    for (var index = 0; index < data.tabs.length; index += 1) {
      var label = String(data.tabs[index] || "").toLowerCase();
      if (label === requested || label.indexOf(requested) === 0) {
        if (data.variants[index]) root.innerHTML = data.variants[index];
        return;
      }
    }
  }

  /* Return { kind: "page", file } | { kind: "backend", path } |
     { kind: "missing", path } for an internal shipped-app route, or null for
     anything that should behave natively (relative links, hash-only links). */
  function resolve(href) {
    if (typeof href !== "string" || href.charAt(0) !== "/" || href.charAt(1) === "/") return null;
    var url;
    try {
      url = new URL(href, "https://static-skeleton.invalid/");
    } catch (error) {
      return null;
    }
    var pathname = url.pathname.replace(/\/+$/, "") || "/";
    if (pathname.indexOf("/api/") === 0) return { kind: "backend", path: pathname };

    if (pathname === "/employee/assessments") {
      var tab = (url.searchParams.get("tab") || "").trim().toLowerCase();
      if (!tab) return { kind: "page", file: "employee-assessments.html" };
      if (tab === "outstanding" || tab === "completed") {
        return { kind: "page", file: "employee-assessments.html?tab=" + tab };
      }
      return { kind: "missing", path: pathname + url.search, reason: "tab" };
    }

    /* The register was captured only in its unfiltered state; the query-driven
       filter views were not captured, so do not pretend a filter took effect. */
    if (pathname === "/admin/configuration" && url.search) {
      return { kind: "missing", path: pathname + url.search, reason: "configuration-filter" };
    }

    var file = ROUTES[pathname];
    if (file) return { kind: "page", file: file + (url.hash || "") };
    return { kind: "missing", path: pathname + url.search, reason: "screen" };
  }

  /* Rewrite captured route links to their local files so native Chrome
     navigation (new tab, keyboard, copy link) works offline. Links that point
     at uncaptured screens or backend endpoints keep their original href and
     are explained on click. Safe to call repeatedly; relative hrefs are ignored. */
  function decorateLinks(scope) {
    var links = (scope || document).querySelectorAll("a[href]");
    Array.prototype.forEach.call(links, function (link) {
      var target = resolve(link.getAttribute("href"));
      if (target && target.kind === "page") link.setAttribute("href", target.file);
    });
  }

  /* ----- truthful notice for links/forms the static skeleton cannot run ----- */
  var noticeElement = null;
  var noticeTimer = null;

  function noticeHost() {
    if (noticeElement) return noticeElement;
    var style = document.createElement("style");
    style.textContent =
      ".skeleton-notice{position:fixed;left:50%;bottom:24px;z-index:9999;display:flex;align-items:center;gap:16px;" +
      "max-width:min(760px,calc(100vw - 32px));padding:12px 18px;background:#111;color:#fff;" +
      "font:14px/1.5 Arimo,Arial,Helvetica,sans-serif;box-shadow:0 8px 28px rgba(0,0,0,.28);" +
      "transform:translate(-50%,16px);opacity:0;pointer-events:none;transition:opacity .18s ease,transform .18s ease;}" +
      ".skeleton-notice.is-visible{opacity:1;transform:translate(-50%,0);pointer-events:auto;}" +
      ".skeleton-notice a{color:#ff7a3d;font-weight:700;text-decoration:underline;text-underline-offset:3px;white-space:nowrap;}" +
      ".skeleton-notice a:hover{color:#fff;}";
    document.head.appendChild(style);
    noticeElement = document.createElement("div");
    noticeElement.className = "skeleton-notice";
    noticeElement.setAttribute("role", "status");
    noticeElement.setAttribute("aria-live", "polite");
    document.body.appendChild(noticeElement);
    return noticeElement;
  }

  function showNotice(message) {
    var host = noticeHost();
    host.textContent = "";
    var text = document.createElement("span");
    text.textContent = message;
    var link = document.createElement("a");
    link.href = INDEX_PAGE;
    link.textContent = "All screens";
    host.appendChild(text);
    host.appendChild(link);
    host.classList.add("is-visible");
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(function () {
      host.classList.remove("is-visible");
    }, 6500);
  }

  function unavailableMessage(target) {
    if (target.kind === "backend") {
      return "Backend action — this needs the application server, so the static skeleton cannot run it (" +
        target.path + ").";
    }
    if (target.reason === "configuration-filter") {
      return "The filtered Configuration register view is not in the static snapshot. Use “All functions” or “Any” for the captured view.";
    }
    if (target.reason === "tab") {
      return "That tab is not in the static snapshot. Use “Outstanding” or “Completed” for the captured Assessments list.";
    }
    return "Not in the static snapshot: " + target.path +
      ". The full app has this screen, but it was not captured.";
  }

  /* ----- captured tab states ----- */
  function bindTabs() {
    var tabs = root.querySelectorAll('[role="tab"]');
    Array.prototype.forEach.call(tabs, function (tab, index) {
      tab.addEventListener("click", function () {
        var variant = data.variants[index];
        if (!variant) return;
        root.innerHTML = variant;
        decorateLinks(root);
        bindTabs();
      });
    });
  }

  applyRequestedTab();
  decorateLinks(document);
  bindTabs();

  /* Cursor-aligned tooltips.
     The captured pages keep the shipped stylesheet's `:hover` / `:focus-within`
     visibility, but the product tooltip follows the pointer. Inline
     `position: fixed` + left/top overrides the captured static anchor; the
     inline values are cleared on leave so the captured fallback is restored.
     Pointer handlers are delegated because the variant swap replaces the markup. */
  var TOOLTIP_OFFSET_X = 12;
  var TOOLTIP_OFFSET_Y = 16;
  var TOOLTIP_MARGIN = 8;
  var pointerWrap = null;

  function clamp(value, min, max) {
    return Math.min(Math.max(value, min), Math.max(min, max));
  }

  function wrapOf(target) {
    return target && target.closest ? target.closest(".session-token-ring-wrap") : null;
  }

  function tooltipOf(wrap) {
    return wrap ? wrap.querySelector(".token-tooltip") : null;
  }

  function placeTooltip(tooltip, x, y) {
    var width = tooltip.offsetWidth;
    var height = tooltip.offsetHeight;
    var maxLeft = Math.max(TOOLTIP_MARGIN, window.innerWidth - width - TOOLTIP_MARGIN);
    var maxTop = Math.max(TOOLTIP_MARGIN, window.innerHeight - height - TOOLTIP_MARGIN);
    var left = x + TOOLTIP_OFFSET_X;
    if (left > maxLeft) left = x - width - TOOLTIP_OFFSET_X;
    left = Math.round(clamp(left, TOOLTIP_MARGIN, maxLeft));
    var top = y + TOOLTIP_OFFSET_Y;
    if (top > maxTop) {
      var above = y - height - TOOLTIP_OFFSET_Y;
      top = above >= TOOLTIP_MARGIN ? above : maxTop;
    }
    top = Math.round(clamp(top, TOOLTIP_MARGIN, maxTop));
    tooltip.style.position = "fixed";
    tooltip.style.left = left + "px";
    tooltip.style.top = top + "px";
    tooltip.style.right = "auto";
    tooltip.style.bottom = "auto";
  }

  function clearTooltip(tooltip) {
    if (!tooltip || !tooltip.style) return;
    tooltip.style.position = "";
    tooltip.style.left = "";
    tooltip.style.top = "";
    tooltip.style.right = "";
    tooltip.style.bottom = "";
  }

  document.addEventListener("pointermove", function (event) {
    var wrap = wrapOf(event.target);
    if (!wrap) return;
    pointerWrap = wrap;
    var tooltip = tooltipOf(wrap);
    if (tooltip) placeTooltip(tooltip, event.clientX, event.clientY);
  });

  document.addEventListener("pointerout", function (event) {
    var wrap = wrapOf(event.target);
    if (!wrap) return;
    var related = event.relatedTarget;
    if (related && wrap.contains(related)) return;
    if (pointerWrap === wrap) pointerWrap = null;
    clearTooltip(tooltipOf(wrap));
  });

  /* Keyboard focus with no pointer: anchor under the ring, like the live hook. */
  document.addEventListener("focusin", function (event) {
    if (pointerWrap) return;
    var wrap = wrapOf(event.target);
    var tooltip = tooltipOf(wrap);
    if (!tooltip) return;
    var rect = event.target.getBoundingClientRect();
    placeTooltip(tooltip, rect.left, rect.bottom);
  });

  /* Links: captured routes were rewritten to local files above and navigate
     natively. Uncaptured screens and backend endpoints stay on the page and
     say why. Relative/external/hash links keep their native behaviour. */
  document.addEventListener("click", function (event) {
    var link = event.target && event.target.closest ? event.target.closest("a[href]") : null;
    if (!link) return;
    var raw = link.getAttribute("href") || "";
    var target = resolve(raw);
    if (!target) return;
    event.preventDefault();
    if (target.kind === "page") {
      window.location.assign(target.file);
      return;
    }
    showNotice(unavailableMessage(target));
  });

  document.addEventListener("submit", function (event) {
    event.preventDefault();
    event.stopPropagation();
    showNotice("This form needs the application backend. The static skeleton does not submit forms or sign in.");
  });
})();
