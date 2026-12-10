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
