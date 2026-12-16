"use client";

import { useEffect } from "react";

/**
 * The approved T-20261214-008 row-anchor behaviour.
 *
 * An Assessment report's recommended course links to
 * `/employee/course-library#<slug>`. On arrival (and whenever the fragment
 * changes) the matching table row is scrolled to the centre of the viewport
 * and focused without a second scroll, so keyboard and screen-reader users
 * land on the row too. The `:target` wash is pure CSS and needs no JS.
 */
export function CourseLibraryAnchor() {
  useEffect(() => {
    const reveal = () => {
      const raw = window.location.hash.slice(1);
      if (!raw) return;
      let id = raw;
      try {
        id = decodeURIComponent(raw);
      } catch {
        // A malformed escape stays as written; getElementById simply misses.
      }
      const target = document.getElementById(id);
      if (!target) return;
      target.scrollIntoView({ block: "center" });
      if (target instanceof HTMLElement) target.focus({ preventScroll: true });
    };

    const frame = window.requestAnimationFrame(reveal);
    window.addEventListener("hashchange", reveal);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("hashchange", reveal);
    };
  }, []);

  return null;
}
