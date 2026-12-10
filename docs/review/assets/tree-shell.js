/* Shared source/rework tree shell. The page supplies a manifest URL and the
   mode name; the shell owns tree rendering, hash routing, the frame and the
   hide-panel preference. */
(function () {
  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, function (character) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[character];
    });
  }

  async function mount(options) {
    var response = await fetch(options.manifestUrl, { cache: "no-store" });
    if (!response.ok) throw new Error("Could not load " + options.manifestUrl);
    var manifest = await response.json();
    var nodes = manifest.nodes || {};
    var groups = manifest.groups || [];
    var treeBody = document.getElementById("tree-body");
    var frame = document.getElementById("stage-frame");
    var title = document.getElementById("stage-title");
    var meta = document.getElementById("stage-meta");
    var reviewLink = document.getElementById("stage-review");
    var filter = document.getElementById("tree-filter");
    var mode = options.mode || "tree";

    function renderTree() {
      var parts = [];
      groups.forEach(function (group) {
        parts.push('<div class="ts-tree-section"><span class="ts-group-label">' + escapeHtml(group.label) + "</span>");
        group.nodes.forEach(function (id) {
          var node = nodes[id];
          if (!node) return;
          parts.push(
            '<div class="' + (node.parent ? "ts-child" : "") + '">' +
              '<a class="ts-node" href="#/' + encodeURIComponent(id) + '" data-node="' + escapeHtml(id) + '">' +
                "<span>" + escapeHtml(node.label) + "</span>" +
                (node.parent ? '<span class="ts-kind">inside ' + escapeHtml(nodes[node.parent] ? nodes[node.parent].label : node.parent) + "</span>" : "") +
              "</a>" +
            "</div>"
          );
        });
        parts.push("</div>");
      });
      parts.push(
        '<div class="ts-footer">' +
          '<a href="../WORKFLOW.md">How this workflow works</a>' +
          '<span>' + escapeHtml(options.footer || "Select a node to render the screen.") + "</span>" +
        "</div>"
      );
      treeBody.innerHTML = parts.join("");
    }

    function resolveNode() {
      var id = (location.hash || "").replace(/^#\/?/, "");
      try { id = decodeURIComponent(id); } catch (error) { /* keep the raw value */ }
      return nodes[id] ? id : (manifest.defaultNode || (groups[0] && groups[0].nodes[0]));
    }

    function setNode(id, updateHash) {
      var nodeId = nodes[id] ? id : (manifest.defaultNode || (groups[0] && groups[0].nodes[0]));
      var node = nodes[nodeId];
      if (!node) return;
      if (updateHash !== false && location.hash !== "#/" + encodeURIComponent(nodeId)) {
        history.pushState(null, "", "#/" + encodeURIComponent(nodeId));
      }
      Array.prototype.forEach.call(document.querySelectorAll("#tree-body [data-node]"), function (link) {
        if (link.dataset.node === nodeId) link.setAttribute("aria-current", "page");
        else link.removeAttribute("aria-current");
      });
      title.textContent = node.label;
      meta.textContent = node.parent && nodes[node.parent] ? "Inside " + nodes[node.parent].label : (node.group || manifest.title || "");
      if (node.review) {
        reviewLink.hidden = false;
        reviewLink.href = node.review;
        reviewLink.textContent = node.reviewLabel || "Review this screen";
      } else {
        reviewLink.hidden = true;
      }
      frame.setAttribute("title", node.label + " screen");
      if (frame.getAttribute("src") !== node.src) frame.setAttribute("src", node.src);
    }

    renderTree();
    setNode(resolveNode(), false);

    var toggle = document.getElementById("panel-toggle");
    var storageKey = "review-tree-hidden:" + mode;
    var hidden = localStorage.getItem(storageKey) === "1";
    function setPanelHidden(next) {
      hidden = next;
      document.body.classList.toggle("ts-hidden", hidden);
      toggle.textContent = hidden ? "Show panel" : "Hide panel";
      toggle.setAttribute("aria-expanded", String(!hidden));
      localStorage.setItem(storageKey, hidden ? "1" : "0");
    }
    toggle.addEventListener("click", function () { setPanelHidden(!hidden); });
    setPanelHidden(hidden);

    filter.addEventListener("input", function (event) {
      var query = event.target.value.trim().toLowerCase();
      Array.prototype.forEach.call(document.querySelectorAll("#tree-body .ts-tree-section"), function (section) {
        var visible = 0;
        Array.prototype.forEach.call(section.querySelectorAll(".ts-node"), function (link) {
          var node = nodes[link.dataset.node];
          var match = !query || (node && node.label.toLowerCase().indexOf(query) !== -1);
          link.parentElement.hidden = !match;
          if (match) visible += 1;
        });
        section.hidden = visible === 0;
      });
    });

    window.addEventListener("hashchange", function () { setNode(resolveNode(), false); });
    window.addEventListener("message", function (event) {
      if (!event.data) return;
      if (event.data.type === "flow:navigate") {
        if (typeof event.data.node === "string" && nodes[event.data.node]) setNode(event.data.node);
        return;
      }
      if (event.data.type === "source:navigate" && typeof event.data.path === "string") {
        var wanted = event.data.path.split("#")[0];
        var match = Object.keys(nodes).find(function (id) {
          var nodePath = (nodes[id].path || "").split("#")[0];
          return nodePath === wanted;
        });
        if (match) setNode(match);
      }
    });
  }

  window.ReviewTree = { mount: mount };
})();
