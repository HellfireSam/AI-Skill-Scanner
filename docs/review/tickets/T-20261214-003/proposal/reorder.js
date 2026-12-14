/* ============================================================================
   T-20261214-001 — proposal-local reorder engine (dependency-free).

   One interaction for every drag-to-reorder surface in the app:
     · a drag starts only from the visible grip — never from a click in the row;
     · the other rows animate to their new positions (FLIP, measure → reorder →
       invert → play, ~150–200 ms) with a lifted drag ghost and a placeholder;
     · keyboard path: focus the grip and press Alt / Ctrl / Cmd + Arrow (or
       Home / End) to move the row one slot — the session tab-strip pattern;
     · prefers-reduced-motion: the reorder still works, with no animation.

   Usage:
     Reorder.attach(listElement, {
       item: "[data-reorder-item]",          // direct children that reorder
       grip: "[data-reorder-grip]",          // the only drag origin
       label: function (item) { ... },       // announcement / a11y label
       onReorder: function (item) { ... }    // renumber etc. after a move
     });
   ========================================================================== */
(function () {
  "use strict";

  var DURATION = 170;

  function reduced() {
    return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }
  function duration() {
    return reduced() ? 0 : DURATION;
  }
  function motion() {
    return document.body.getAttribute("data-motion") || "B";
  }
  function itemsOf(container, selector) {
    return Array.prototype.filter.call(container.children, function (el) {
      return el.matches && el.matches(selector);
    });
  }
  function midpoint(el) {
    var rect = el.getBoundingClientRect();
    return rect.top + rect.height / 2;
  }
  function labelOf(item, opts) {
    if (opts && typeof opts.label === "function") return opts.label(item) || "Item";
    return item.getAttribute("data-item-label") || "Item";
  }
  function announce(message) {
    var live = document.querySelector("[data-reorder-live]");
    if (live) live.textContent = message;
  }

  /* FLIP: measure first rects, run the DOM change, invert the delta on every
     row that moved, then play to identity. No animation under reduced motion. */
  function flip(container, selector, mutate) {
    var els = itemsOf(container, selector);
    var before = new Map();
    els.forEach(function (el) {
      before.set(el, el.getBoundingClientRect());
    });
    mutate();
    itemsOf(container, selector).forEach(function (el) {
      var first = before.get(el);
      if (!first) return;
      var last = el.getBoundingClientRect();
      var dx = first.left - last.left;
      var dy = first.top - last.top;
      if ((!dx && !dy) || duration() === 0) return;
      el.animate(
        [
          { transform: "translate(" + dx + "px," + dy + "px)" },
          { transform: "translate(0,0)" }
        ],
        { duration: duration(), easing: "cubic-bezier(.2,0,.2,1)" }
      );
    });
  }

  function attach(container, options) {
    if (!container || container.__reorderBound) return;
    container.__reorderBound = true;
    var opts = options || {};
    var selector = opts.item || "[data-reorder-item]";
    var gripSelector = opts.grip || "[data-reorder-grip]";
    var drag = null;

    function gripOf(target) {
      if (!target || !target.closest) return null;
      var grip = target.closest(gripSelector);
      if (!grip || !container.contains(grip)) return null;
      return grip;
    }

    function start(item, grip, event) {
      if (drag) return;
      var rect = item.getBoundingClientRect();
      var ghost = null;
      if (motion() !== "C") {
        ghost = item.cloneNode(true);
        ghost.classList.add("reorder-ghost");
        ghost.removeAttribute("data-reorder-item");
        ghost.querySelectorAll("[id]").forEach(function (node) {
          node.removeAttribute("id");
        });
        ghost.style.left = rect.left + "px";
        ghost.style.top = rect.top + "px";
        ghost.style.width = rect.width + "px";
        ghost.style.height = rect.height + "px";
        document.body.appendChild(ghost);
      }
      item.classList.add("reorder-lifted");
      document.body.classList.add("is-reordering");
      drag = {
        item: item,
        grip: grip,
        ghost: ghost,
        offsetY: event.clientY - rect.top,
        pointerId: event.pointerId,
        moved: false
      };
      window.addEventListener("pointermove", move, { passive: false });
      window.addEventListener("pointerup", end);
      window.addEventListener("pointercancel", end);
    }

    function move(event) {
      if (!drag || (event.pointerId != null && event.pointerId !== drag.pointerId)) return;
      event.preventDefault();
      if (drag.ghost) drag.ghost.style.top = Math.round(event.clientY - drag.offsetY) + "px";
      var others = itemsOf(container, selector).filter(function (el) {
        return el !== drag.item;
      });
      var target = 0;
      for (var i = 0; i < others.length; i += 1) {
        if (event.clientY > midpoint(others[i])) target = i + 1;
      }
      var current = itemsOf(container, selector).indexOf(drag.item);
      if (target === current) return;
      flip(container, selector, function () {
        container.insertBefore(drag.item, others[target] || null);
      });
      drag.moved = true;
    }

    function end(event) {
      if (!drag) return;
      if (event && event.pointerId != null && event.pointerId !== drag.pointerId) return;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      var current = drag;
      drag = null;
      var item = current.item;
      var finished = false;
      function finish() {
        if (finished) return;
        finished = true;
        item.classList.remove("reorder-lifted");
        if (current.ghost && current.ghost.parentNode) current.ghost.parentNode.removeChild(current.ghost);
        document.body.classList.remove("is-reordering");
      }
      if (current.ghost) {
        var finalRect = item.getBoundingClientRect();
        var ghostRect = current.ghost.getBoundingClientRect();
        var dx = finalRect.left - ghostRect.left;
        var dy = finalRect.top - ghostRect.top;
        if (duration() === 0) {
          finish();
        } else {
          var animation = current.ghost.animate(
            [
              { transform: "translate(0,0)", opacity: 0.95 },
              { transform: "translate(" + dx + "px," + dy + "px)", opacity: 0.25 }
            ],
            { duration: 140, easing: "cubic-bezier(.2,0,.2,1)" }
          );
          animation.onfinish = finish;
          animation.oncancel = finish;
          window.setTimeout(finish, 220);
        }
      } else {
        finish();
      }
      if (current.moved && typeof opts.onReorder === "function") opts.onReorder(item);
      var position = itemsOf(container, selector).indexOf(item) + 1;
      announce(labelOf(item, opts) + " moved to position " + position + " of " + itemsOf(container, selector).length + ".");
      if (current.grip && document.body.contains(current.grip)) {
        try {
          current.grip.focus({ preventScroll: true });
        } catch (error) {
          current.grip.focus();
        }
      }
    }

    container.addEventListener("pointerdown", function (event) {
      if (event.button != null && event.button !== 0) return;
      var grip = gripOf(event.target);
      if (!grip) return;
      var item = grip.closest(selector);
      if (!item || item.parentNode !== container) return;
      event.preventDefault();
      start(item, grip, event);
    });

    /* Keyboard path: Alt / Ctrl / Cmd + Arrow (or Home / End) with focus on
       the grip moves the row one slot, keeping focus on the grip. */
    container.addEventListener("keydown", function (event) {
      var grip = gripOf(event.target);
      if (!grip) return;
      var modifier = event.altKey || event.ctrlKey || event.metaKey;
      var key = event.key;
      var allowed = ["ArrowUp", "ArrowDown", "Home", "End"];
      if (!modifier || allowed.indexOf(key) === -1) return;
      var item = grip.closest(selector);
      if (!item || item.parentNode !== container) return;
      event.preventDefault();
      var els = itemsOf(container, selector);
      var index = els.indexOf(item);
      var target = key === "Home" ? 0 : key === "End" ? els.length - 1 : index + (key === "ArrowDown" ? 1 : -1);
      if (target < 0 || target >= els.length || target === index) {
        announce(labelOf(item, opts) + " is already at the " + (key === "ArrowDown" || key === "End" ? "end" : "start") + ".");
        return;
      }
      flip(container, selector, function () {
        if (key === "ArrowDown") container.insertBefore(els[index + 1], item);
        else if (key === "ArrowUp") container.insertBefore(item, els[index - 1]);
        else if (key === "Home") container.insertBefore(item, els[0]);
        else container.appendChild(item);
      });
      if (typeof opts.onReorder === "function") opts.onReorder(item);
      announce(labelOf(item, opts) + " moved to position " + (itemsOf(container, selector).indexOf(item) + 1) + " of " + els.length + ".");
      grip.focus({ preventScroll: true });
    });
  }

  window.Reorder = { attach: attach, reduced: reduced };
})();
