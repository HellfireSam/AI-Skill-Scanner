/* Static interaction adapter for captured source pages.
   No backend calls, no product scripts: tabs swap between captured states,
   native selects/details/checkboxes behave normally, and internal links ask the
   tree shell to navigate to the matching captured page. */
(function () {
  var dataElement = document.getElementById("src-variants");
  var root = document.getElementById("src-root");
  if (!dataElement || !root) return;

  var data;
  try {
    data = JSON.parse(dataElement.textContent || "{}");
  } catch (error) {
    data = { tabs: [], variants: [] };
  }

  function bindTabs() {
    var tabs = root.querySelectorAll('[role="tab"]');
    tabs.forEach(function (tab, index) {
      tab.addEventListener("click", function () {
        var variant = data.variants[index];
        if (!variant) return;
        root.innerHTML = variant;
        bindTabs();
      });
    });
  }
  bindTabs();

  /* Cursor-aligned tooltips.
     The captured pages keep the shipped stylesheet's `:hover` / `:focus-within`
     visibility, but the product tooltip now follows the pointer (the live app's
     `useCursorTooltip` seam). Inline `position: fixed` + left/top overrides the
     captured static anchor; the inline values are cleared on leave so the
     captured fallback is restored. Pointer handlers are delegated because the
     variant swap above replaces the captured markup. */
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

  document.addEventListener("click", function (event) {
    var link = event.target.closest("a[href]");
    if (!link) return;
    var href = link.getAttribute("href") || "";
    if (!href.startsWith("/") || href.startsWith("//")) return;
    event.preventDefault();
    var path = href.split("#")[0];
    if (window.parent) {
      window.parent.postMessage({ type: "source:navigate", path: path }, "*");
    }
  });

  document.addEventListener("submit", function (event) {
    event.preventDefault();
    event.stopPropagation();
  });
})();
