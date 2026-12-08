/* PROTOTYPE — throwaway shared chrome: review drawer, state switches, dialogs. */
(function () {
  "use strict";

  function qs(sel, root) { return (root || document).querySelector(sel); }
  function qsa(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  document.addEventListener("DOMContentLoaded", function () {
    var drawer = qs("#proto-drawer");
    var closeBtn = qs("#proto-close");
    var openBtn = qs("#proto-open");
    if (openBtn && drawer) {
      openBtn.addEventListener("click", function () { drawer.classList.add("open"); });
    }
    if (closeBtn && drawer) {
      closeBtn.addEventListener("click", function () { drawer.classList.remove("open"); });
    }
    if (drawer) {
      drawer.addEventListener("click", function (event) {
        if (event.target === drawer) drawer.classList.remove("open");
      });
    }
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && drawer) drawer.classList.remove("open");
    });


    // Review highlight mode: every [data-proto-change] gets a red outline and
    // a badge. On by default so the reviewer can see what to inspect; the
    // toolbar button toggles it off while reading.
    var strip = document.querySelector('.proto-strip');
    var highlightBtn = null;
    function setHighlight(on) {
      document.body.classList.toggle('proto-highlight-on', on);
      if (highlightBtn) {
        highlightBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
        highlightBtn.textContent = on ? 'Hide review highlights' : 'Show review highlights';
      }
    }
    if (strip) {
      highlightBtn = document.createElement('button');
      highlightBtn.type = 'button';
      highlightBtn.className = 'proto-highlight';
      highlightBtn.id = 'proto-highlight';
      highlightBtn.setAttribute('aria-pressed', 'true');
      highlightBtn.textContent = 'Hide review highlights';
      var review = strip.querySelector('.proto-review');
      strip.insertBefore(highlightBtn, review || null);
      var legend = document.createElement('span');
      legend.style.cssText = 'color:#8a8a8a;font-family:var(--sans);font-size:11px;';
      legend.textContent = 'red = proposed change';
      strip.insertBefore(legend, review || null);
      highlightBtn.addEventListener('click', function () {
        setHighlight(!document.body.classList.contains('proto-highlight-on'));
      });
    }
    setHighlight(true);


    // Hover / focus context for every highlighted change. The page supplies a
    // PROTO_CONTEXT map from the badge token to the reviewer's request.
    var tooltip = document.createElement('div');
    tooltip.className = 'proto-tooltip';
    tooltip.id = 'proto-tooltip';
    tooltip.setAttribute('role', 'tooltip');
    tooltip.hidden = true;
    document.body.appendChild(tooltip);

    function contextFor(token) {
      var map = window.PROTO_CONTEXT || {};
      return map[token] || 'Review item ' + token + ' — see the Review changes drawer.';
    }
    function positionTooltip(clientX, clientY) {
      var pad = 14;
      var rect = tooltip.getBoundingClientRect();
      var x = clientX + pad;
      var y = clientY + pad;
      if (x + rect.width > window.innerWidth - 8) x = window.innerWidth - rect.width - 8;
      if (y + rect.height > window.innerHeight - 8) y = clientY - rect.height - pad;
      tooltip.style.left = Math.max(8, x) + 'px';
      tooltip.style.top = Math.max(8, y) + 'px';
    }
    function showTooltip(target, clientX, clientY) {
      if (!document.body.classList.contains('proto-highlight-on')) return;
      var token = target.getAttribute('data-proto-change');
      if (!token) return;
      tooltip.innerHTML = '<span class="tt-items">' + token + '</span>' + contextFor(token);
      tooltip.hidden = false;
      positionTooltip(clientX, clientY);
    }
    function hideTooltip() { tooltip.hidden = true; }
    document.querySelectorAll('[data-proto-change]').forEach(function (target) {
      target.addEventListener('mouseenter', function (event) {
        showTooltip(target, event.clientX, event.clientY);
      });
      target.addEventListener('mousemove', function (event) {
        if (!tooltip.hidden) positionTooltip(event.clientX, event.clientY);
      });
      target.addEventListener('mouseleave', hideTooltip);
      target.addEventListener('focusin', function () {
        var rect = target.getBoundingClientRect();
        showTooltip(target, rect.left + 12, rect.top + 12);
      });
      target.addEventListener('focusout', hideTooltip);
    });

    // State switches: buttons with data-state-set; matching [data-state] blocks toggle.
    qsa("[data-state-set]").forEach(function (button) {
      button.addEventListener("click", function () {
        var group = button.getAttribute("data-state-set");
        qsa('[data-state-group="' + group + '"] [data-state]').forEach(function (panel) {
          panel.hidden = panel.getAttribute("data-state") !== button.getAttribute("data-state-value");
        });
        qsa('[data-state-set="' + group + '"]').forEach(function (candidate) {
          candidate.setAttribute("aria-pressed", candidate === button ? "true" : "false");
        });
      });
    });

    // Dialog open/close: [data-dialog-open="id"] / [data-dialog-close].
    qsa("[data-dialog-open]").forEach(function (trigger) {
      trigger.addEventListener("click", function () {
        var dialog = document.getElementById(trigger.getAttribute("data-dialog-open"));
        if (dialog) dialog.hidden = false;
      });
    });
    qsa("[data-dialog-close]").forEach(function (trigger) {
      trigger.addEventListener("click", function () {
        var dialog = trigger.closest("[data-dialog]");
        if (dialog) dialog.hidden = true;
      });
    });
  });
})();
