/* Review artifacts — shared behaviour. Throwaway review scaffolding, not product code.
 *
 * A surface page shows one view/state at a time. `?view=<id>` selects the
 * `[data-view]` section to show (the first is the default); `?chrome=0` hides the
 * review bar so a capture can frame the product surface alone. The capture script
 * waits for `window.__reviewReady` before taking a shot, so the self-hosted fonts
 * are in place.
 */
(function () {
  var params = new URLSearchParams(window.location.search);
  var requested = params.get("view");
  var views = Array.prototype.slice.call(document.querySelectorAll("[data-view]"));
  if (views.length > 0) {
    var chosen = requested && views.some(function (v) { return v.dataset.view === requested; })
      ? requested
      : views[0].dataset.view;
    views.forEach(function (view) {
      view.hidden = view.dataset.view !== chosen;
    });
  }
  var reviewBar = document.querySelector(".review-bar");
  if (reviewBar && !reviewBar.querySelector(".review-nav")) {
    // Keep the navigation correct both when opened directly and through the
    // code-server path proxy: find the review root in the current path.
    var marker = "/docs/review/";
    var markerIndex = location.pathname.indexOf(marker);
    var reviewRoot = markerIndex >= 0 ? location.pathname.slice(0, markerIndex) + marker : "/docs/review/";
    var reviewNav = document.createElement("span");
    reviewNav.className = "review-nav";
    reviewNav.innerHTML =
      '<a href="' + reviewRoot + '">Review home</a><span class="rv-sep">·</span>' +
      '<a href="' + reviewRoot + 'tickets/">Ticket board</a><span class="rv-sep">·</span>' +
      '<a href="' + reviewRoot + 'ARCHIVE.md">Archive</a><span class="rv-sep">·</span>' +
      '<a href="' + reviewRoot + 'WORKFLOW.md">Workflow</a>';
    reviewBar.appendChild(reviewNav);
  }
  if (params.get("chrome") === "0") {
    var bar = document.querySelector(".review-bar");
    if (bar) bar.hidden = true;
    var stage = document.querySelector(".review-stage");
    if (stage) stage.style.padding = "0";
  }
  if (params.get("controls") === "0") {
    var controls = document.querySelector(".proto-controls");
    if (controls) controls.hidden = true;
  }
  window.__reviewReady = (document.fonts && document.fonts.ready)
    ? document.fonts.ready.then(function () {
        document.documentElement.dataset.fontsReady = "1";
      })
    : Promise.resolve();
  // Inside the application-flow frame, links marked data-flow ask the flow shell
  // to render the corresponding screen. Review pages opened directly are unchanged.
  if (window.parent !== window) {
    document.addEventListener("click", function (event) {
      var link = event.target.closest("[data-flow]");
      if (!link) return;
      event.preventDefault();
      window.parent.postMessage({ type: "flow:navigate", node: link.dataset.flow }, "*");
    });
  }

  // A capture also waits one painted frame after the fonts settle.
  window.__reviewSettled = window.__reviewReady.then(function () {
    return new Promise(function (resolve) {
      requestAnimationFrame(function () { requestAnimationFrame(resolve); });
    });
  });
})();
