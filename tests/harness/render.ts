/**
 * The one SSR render seam for the suites that render a shipping component with
 * `react-dom/server`. Centralising the import keeps the render runtime choice in
 * the harness instead of repeated in every render suite.
 */

export { renderToStaticMarkup } from "react-dom/server";
