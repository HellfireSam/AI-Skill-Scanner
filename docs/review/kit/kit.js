/* ============================================================================
   Review kit helpers — small, dependency-free, review-only.
   Usage:
     <script src="../../../kit/kit.js"></script>
     <script>KIT.init();</script>
   Components are plain HTML in docs/review/kit/snippets/; this file only wires the
   review interactions a sketch needs: chrome hiding, variant switches, icon/logo
   hydration, the material picker and tab close/switch.
   ========================================================================== */
(function () {
  "use strict";

  var SVG = function (body, viewBox) {
    return '<svg class="kit-icon" viewBox="' + (viewBox || "0 0 24 24") + '" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + body + "</svg>";
  };

  var ICONS = {
    lock: SVG('<rect x="5" y="10" width="14" height="10"></rect><path d="M8 10V7a4 4 0 0 1 8 0v3"></path>'),
    edit: SVG('<path d="M4 20h4l10-10a2.8 2.8 0 0 0-4-4L4 16v4z"></path><path d="M13.5 6.5l4 4"></path>'),
    copy: SVG('<rect x="9" y="9" width="11" height="11"></rect><path d="M5 15V5h10"></path>'),
    refresh: SVG('<path d="M20 11a8 8 0 1 0-2.3 6"></path><path d="M20 5v6h-6"></path>'),
    close: SVG('<path d="M6 6l12 12M18 6L6 18"></path>'),
    download: SVG('<path d="M12 4v11"></path><path d="M7 10l5 5 5-5"></path><path d="M5 20h14"></path>'),
    chevronDown: SVG('<path d="M6 9l6 6 6-6"></path>'),
    chevronRight: SVG('<path d="M9 6l6 6-6 6"></path>'),
    plus: SVG('<path d="M12 5v14M5 12h14"></path>'),
    external: SVG('<path d="M14 4h6v6"></path><path d="M20 4L11 13"></path><path d="M9 5H5v14h14v-4"></path>'),
    file: SVG('<path d="M14 4H7v16h10V7l-3-3z"></path><path d="M14 4v3h3"></path>'),
    zoomIn: SVG('<circle cx="11" cy="11" r="6"></circle><path d="M20 20l-4.5-4.5M8 11h6M11 8v6"></path>'),
    zoomOut: SVG('<circle cx="11" cy="11" r="6"></circle><path d="M20 20l-4.5-4.5M8 11h6"></path>'),
    fit: SVG('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"></path>'),
    search: SVG('<circle cx="11" cy="11" r="6"></circle><path d="M20 20l-4.5-4.5"></path>'),
    info: SVG('<circle cx="12" cy="12" r="8.5"></circle><path d="M12 11v5"></path><path d="M12 7.6v.9"></path>'),
    grip: SVG('<path d="M9 6v12M15 6v12"></path>')
  };

  var LOGO = '<svg viewBox="0 0 70 53" aria-hidden="true" focusable="false" class="brand-logo"><path d="M51.7,30.3c-2.5.4-3.7,2.2-3.7,5.4s1.7,5.4,4.2,5.4,2.3-.4,4.6-1.5v2.6c-2.7,1.3-4.3,1.6-6.6,1.6s-4.1-.6-5.4-2c-1.4-1.4-2.1-3.3-2.1-5.3,0-4.6,3.4-7.7,8.4-7.7s5.6,1.5,5.6,3.7-1.1,2.4-2.6,2.4-1.5-.2-2.3-.7v-3.9h0ZM39.6,36.4c2.2-2.8,3-3.9,3-5.3s-1.1-2.5-2.5-2.5-1.7.4-2.1.9v5.7l-3.6,4.8v-11h-3.4l-5.7,9.5v-9.5h-2l-5.2,1.3v1.3l2.8.3v11.6h3.7l5.5-9v9h4l5.6-7.1h-.1ZM7.2,32c.8,0,1.3-.2,1.7-.2,2.4,0,3.7,1.6,3.7,4.6s-1.6,5.4-4.5,5.4-.4,0-.8,0v-9.7h0ZM7.2,43.4c.9,0,1.9,0,2.4,0,4.9,0,8-3.1,8-7.8s-2.3-6.9-5.5-6.9-2.3.3-4.9,1.9v-1.9h-1.5l-5.7,1.7v1.4h2.4v16.2l-2.1.5v1.3h9.3v-1.3l-2.4-.5v-4.7h0Z" fill="#000000" fill-rule="nonzero"></path><path d="M49.1,24.8h-15.5l2.6-4.4h15.5l-2.6,4.4ZM69.9,16h-15.5l-2.6,4.4h15.5l2.6-4.4Z" fill="#fd5108" fill-rule="nonzero"></path></svg>';

  function params() {
    return new URLSearchParams(window.location.search);
  }

  function hydrate() {
    document.querySelectorAll("[data-kit-logo]").forEach(function (el) {
      if (!el.firstChild) el.innerHTML = LOGO;
    });
    document.querySelectorAll("[data-kit-icon]").forEach(function (el) {
      var name = el.getAttribute("data-kit-icon");
      if (!ICONS[name] || el.firstChild) return;
      el.innerHTML = ICONS[name];
      var size = el.getAttribute("data-size");
      if (size === "sm") el.querySelector("svg").classList.add("kit-icon--sm");
      if (size === "lg") el.querySelector("svg").classList.add("kit-icon--lg");
    });
  }

  /** Hide the review bar with ?chrome=0 (for clean captures and embedded review). */
  function chrome() {
    if (params().get("chrome") === "0") document.body.classList.add("kit-chrome-off");
  }

  /**
   * Variant switches. Mark controls as <button data-kit-set="group:value">.
   * The active variant is reflected on <body data-group="value"> and in
   * aria-pressed, so CSS can branch on body[data-group="..."].
   * ?group=value preselects it.
   */
  function variants() {
    var groups = {};
    document.querySelectorAll("[data-kit-set]").forEach(function (button) {
      var pair = String(button.getAttribute("data-kit-set")).split(":");
      var group = pair[0];
      var value = pair[1];
      if (!group || !value) return;
      groups[group] = groups[group] || { buttons: [] };
      groups[group].buttons.push({ button: button, value: value });
    });
    Object.keys(groups).forEach(function (group) {
      var buttons = groups[group].buttons;
      var requested = params().get(group);
      var current = requested && buttons.some(function (b) { return b.value === requested; }) ? requested : buttons[0].value;
      function apply(value) {
        document.body.setAttribute("data-" + group, value);
        buttons.forEach(function (b) { b.button.setAttribute("aria-pressed", String(b.value === value)); });
      }
      buttons.forEach(function (b) {
        b.button.addEventListener("click", function () { apply(b.value); });
      });
      apply(current);
    });
  }

  /** Material picker: [data-kit-picker-toggle] opens the sibling picker. */
  function pickers() {
    document.querySelectorAll("[data-kit-picker-toggle]").forEach(function (toggle) {
      var scope = toggle.closest(".kit-guidance, .kit-picker-scope") || document;
      var picker = scope.querySelector("[data-kit-picker]") || document.querySelector("[data-kit-picker]");
      var preview = scope.querySelector("[data-kit-preview]") || document.querySelector("[data-kit-preview]");
      if (!picker) return;
      toggle.addEventListener("click", function (event) {
        event.preventDefault();
        picker.hidden = !picker.hidden;
      });
      scope.querySelectorAll("[data-kit-pick]").forEach(function (row) {
        var name = row.getAttribute("data-kit-pick");
        row.addEventListener("mouseenter", function () { showPreview(row); });
        row.addEventListener("focus", function () { showPreview(row); });
        row.addEventListener("click", function () {
          var editor = scope.querySelector("[data-kit-editor]");
          if (editor) {
            var token = row.getAttribute("data-token") || ("{{" + name + "}}");
            var start = editor.selectionStart == null ? editor.value.length : editor.selectionStart;
            var end = editor.selectionEnd == null ? start : editor.selectionEnd;
            editor.value = editor.value.slice(0, start) + token + editor.value.slice(end);
            editor.focus();
            editor.selectionStart = editor.selectionEnd = start + token.length;
          }
          picker.hidden = true;
        });
        function showPreview(row) {
          if (!preview) return;
          var title = row.getAttribute("data-preview-title") || name;
          var meta = row.getAttribute("data-preview-meta") || "";
          preview.querySelector("[data-kit-preview-title]").textContent = title;
          preview.querySelector("[data-kit-preview-meta]").textContent = meta;
          preview.querySelector("[data-kit-preview-body]").textContent = row.getAttribute("data-preview") || "";
          preview.hidden = false;
        }
      });
      document.addEventListener("click", function (event) {
        if (!scope.contains(event.target)) { picker.hidden = true; if (preview) preview.hidden = true; }
      });
    });
  }

  /** Tabs: [data-kit-tab] selects its panel; [data-kit-tab-close] removes the tab. */
  function tabs() {
    document.querySelectorAll("[data-kit-tabstrip]").forEach(function (strip) {
      var tabs = Array.prototype.slice.call(strip.querySelectorAll("[data-kit-tab]"));
      tabs.forEach(function (tab) {
        tab.addEventListener("click", function () {
          tabs.forEach(function (t) { t.setAttribute("aria-selected", String(t === tab)); });
          tabs.forEach(function (t) {
            var panel = document.getElementById(t.getAttribute("data-kit-tab"));
            if (panel) panel.hidden = t !== tab;
          });
        });
        var close = tab.querySelector("[data-kit-tab-close]");
        if (close) close.addEventListener("click", function (event) {
          event.stopPropagation();
          tab.remove();
          var now = tabs.filter(function (t) { return t.isConnected; });
          var next = now[0];
          if (next) next.click();
          document.body.classList.toggle("kit-no-tabs", now.length === 0);
        });
      });
    });
  }

  /** Two-column empty state: [data-kit-toggle-cols] flips .kit-cols.is-two. */
  function columns() {
    document.querySelectorAll("[data-kit-toggle-cols]").forEach(function (button) {
      button.addEventListener("click", function () {
        var cols = document.querySelector(".kit-cols");
        if (!cols) return;
        var two = cols.classList.toggle("is-two");
        button.setAttribute("aria-expanded", String(!two));
      });
    });
  }

  function init() {
    chrome();
    hydrate();
    variants();
    pickers();
    tabs();
    columns();
  }

  window.KIT = { init: init, icons: ICONS, logo: LOGO, hydrate: hydrate };
})();
