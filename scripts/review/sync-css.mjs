/**
 * Keep the review copy of the product stylesheet in sync.
 *
 * The review pages use a copy of src/app/globals.css because the Next build
 * cannot be loaded as a static artefact. This script is the one-way sync:
 *
 *   src/app/globals.css  ->  docs/review/round-1/assets/app.css
 *
 * It removes the three Tailwind directives (the review page has no Tailwind
 * build) and makes the self-hosted font URLs relative to the review assets
 * folder. Run it after a product-token or component-style change, then recapture
 * the affected surfaces.
 *
 *   npm run review:sync-css
 *   npm run review:check-css   # CI/local drift check
 */
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const ROOT = resolve(process.cwd());
const source = resolve(ROOT, "src/app/globals.css");
const target = resolve(ROOT, "docs/review/round-1/assets/app.css");
const check = process.argv.includes("--check");

let css = readFileSync(source, "utf8");
// The review artifact has no Tailwind build; the product stylesheet starts with
// the three directives, then the shared token/component CSS.
css = css.replace(/^@tailwind\s+[^\n]*\n/gm, "");
// Next serves fonts from /fonts; the review assets keep them in assets/fonts.
css = css.replaceAll('url("/fonts/', 'url("fonts/');

const current = readFileSync(target, "utf8");
if (check) {
  if (current !== css) {
    console.error("review CSS is out of sync with src/app/globals.css — run npm run review:sync-css");
    process.exit(1);
  }
  console.log("review CSS is in sync with src/app/globals.css");
} else {
  writeFileSync(target, css);
  console.log("synced docs/review/round-1/assets/app.css from src/app/globals.css");
}
