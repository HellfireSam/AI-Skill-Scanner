/**
 * Render the review artifacts to PNG.
 *
 *   npm run review:capture            # every artifact
 *   npm run review:capture 228 263    # just these ticket folders
 *
 * Starts the static review server, opens each surface in Chromium at the width
 * it ships at, waits for the self-hosted fonts, and screenshots the product
 * surface (not the review chrome) into the artifact folder. Review material
 * only; not part of the application.
 */
import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";

const ROOT = resolve(process.cwd());
const BASE = process.env.REVIEW_BASE_URL || "http://127.0.0.1:4175";
const ROUND = "/docs/review/round-1";

/**
 * One job per PNG: the surface page, the query that selects a view/state, the
 * viewport width the surface ships at, and the output file.
 */
const JOBS = [
  // #228 — rubric rule metadata row
  { ticket: "228", path: "/228-rubric-rule-row/surface.html", view: "scoring", width: 1440, height: 1200, out: "228-rubric-rule-row/228-rubric-rule-row-1440.png" },
  { ticket: "228", path: "/228-rubric-rule-row/surface.html", view: "anatomy", width: 1440, height: 700, out: "228-rubric-rule-row/228-rubric-rule-row-comparison-1440.png" },
  { ticket: "228", path: "/228-rubric-rule-row/surface.html", view: "scoring", width: 390, height: 844, out: "228-rubric-rule-row/228-rubric-rule-row-390.png" },

  // #263 — consolidated Multiple Choice workbench
  { ticket: "263", path: "/263-mcq-workbench/surface.html", view: "desktop", width: 1440, height: 1400, out: "263-mcq-workbench/263-mcq-workbench-1440.png" },
  { ticket: "263", path: "/263-mcq-workbench/surface.html", view: "desktop", width: 390, height: 844, out: "263-mcq-workbench/263-mcq-workbench-390.png" },
  { ticket: "263", path: "/263-mcq-workbench/surface.html", view: "multiselect", width: 1440, height: 1200, out: "263-mcq-workbench/263-mcq-workbench-multi-select-1440.png" },
  { ticket: "263", path: "/263-mcq-workbench/surface.html", view: "blocked", width: 1440, height: 1000, out: "263-mcq-workbench/263-mcq-workbench-not-ready-1440.png" },

  // #273 — Material picker
  { ticket: "273", path: "/273-material-picker/surface.html", view: "prompt-closed", width: 1440, height: 900, out: "273-material-picker/273-material-picker-closed-1440.png" },
  { ticket: "273", path: "/273-material-picker/surface.html", view: "prompt-picker", width: 1440, height: 1000, out: "273-material-picker/273-material-picker-open-1440.png" },
  { ticket: "273", path: "/273-material-picker/surface.html", view: "prompt-inserted", width: 1440, height: 900, out: "273-material-picker/273-material-picker-inserted-1440.png" },
  { ticket: "273", path: "/273-material-picker/surface.html", view: "criteria-picker", width: 1440, height: 1000, out: "273-material-picker/273-material-picker-criteria-1440.png" },
  { ticket: "273", path: "/273-material-picker/surface.html", view: "empty", width: 1440, height: 760, out: "273-material-picker/273-material-picker-empty-1440.png" },
  { ticket: "273", path: "/273-material-picker/surface.html", view: "prompt-picker", width: 390, height: 844, out: "273-material-picker/273-material-picker-390.png" },

  // #236 — configuration templates portal (revision 3: safe + two bold)
  { ticket: "236", path: "/236-platform-defaults/surface.html", view: "list", option: "safe", width: 1440, height: 1150, out: "236-platform-defaults/236-safe-list-1440.png" },
  { ticket: "236", path: "/236-platform-defaults/surface.html", view: "list", option: "safe", defaultIndex: "2", width: 1440, height: 1150, out: "236-platform-defaults/236-safe-default-moved-1440.png" },
  { ticket: "236", path: "/236-platform-defaults/surface.html", view: "editor", option: "safe", width: 1440, height: 1850, out: "236-platform-defaults/236-safe-editor-1440.png" },
  { ticket: "236", path: "/236-platform-defaults/surface.html", view: "list", option: "safe", width: 390, height: 844, out: "236-platform-defaults/236-safe-list-390.png" },
  { ticket: "236", path: "/236-platform-defaults/surface.html", view: "list", option: "studio", width: 1440, height: 1100, out: "236-platform-defaults/236-studio-list-1440.png" },
  { ticket: "236", path: "/236-platform-defaults/surface.html", view: "editor", option: "studio", width: 1440, height: 1800, out: "236-platform-defaults/236-studio-editor-1440.png" },
  { ticket: "236", path: "/236-platform-defaults/surface.html", view: "list", option: "ledger", width: 1440, height: 1050, out: "236-platform-defaults/236-ledger-list-1440.png" },
  { ticket: "236", path: "/236-platform-defaults/surface.html", view: "editor", option: "ledger", width: 1440, height: 1800, out: "236-platform-defaults/236-ledger-editor-1440.png" },

  // #242 — assignment/assessment design spike
  { ticket: "242", path: "/242-assignment-spike/surface.html", view: "list", width: 1440, height: 1100, out: "242-assignment-spike/242-assignments-list-1440.png" },
  { ticket: "242", path: "/242-assignment-spike/surface.html", view: "builder", width: 1440, height: 2200, out: "242-assignment-spike/242-assignment-builder-1440.png" },
  { ticket: "242", path: "/242-assignment-spike/surface.html", view: "questions", width: 1440, height: 1000, out: "242-assignment-spike/242-question-picker-1440.png" },
  { ticket: "242", path: "/242-assignment-spike/surface.html", view: "audience", width: 1440, height: 1000, out: "242-assignment-spike/242-audience-picker-1440.png" },
  { ticket: "242", path: "/242-assignment-spike/surface.html", view: "audience-employees", width: 1440, height: 1000, out: "242-assignment-spike/242-audience-picker-employees-1440.png" },
  { ticket: "242", path: "/242-assignment-spike/surface.html", view: "granularity", width: 1440, height: 1500, out: "242-assignment-spike/242-granularity-editor-1440.png" },
  { ticket: "242", path: "/242-assignment-spike/surface.html", view: "builder", width: 390, height: 844, out: "242-assignment-spike/242-assignment-builder-390.png" },

  // #269 — guardrails prototype (static states of the clickable prototype)
  { ticket: "269", path: "/269-guardrails-prototype/index.html", view: "author", width: 1440, height: 1400, out: "269-guardrails-prototype/269-guardrails-authoring-1440.png" },
  { ticket: "269", path: "/269-guardrails-prototype/index.html", view: "author-blocked", width: 1440, height: 1400, out: "269-guardrails-prototype/269-guardrails-validation-failed-1440.png" },
  { ticket: "269", path: "/269-guardrails-prototype/index.html", view: "blocked", width: 1440, height: 1000, out: "269-guardrails-prototype/269-guardrails-blocked-1440.png" },
  { ticket: "269", path: "/269-guardrails-prototype/index.html", view: "report", width: 1440, height: 1400, out: "269-guardrails-prototype/269-guardrails-report-1440.png" },

  // #271 — unified single-turn session prototype (static states)
  { ticket: "271", path: "/271-single-turn-session-prototype/index.html", view: "mcq", width: 1440, height: 1000, out: "271-single-turn-session-prototype/271-mcq-preview-1440.png" },
  { ticket: "271", path: "/271-single-turn-session-prototype/index.html", view: "single", width: 1440, height: 1000, out: "271-single-turn-session-prototype/271-single-prompt-preview-1440.png" },
  { ticket: "271", path: "/271-single-turn-session-prototype/index.html", view: "confirm", width: 1440, height: 1000, out: "271-single-turn-session-prototype/271-submit-confirm-1440.png" },
  { ticket: "271", path: "/271-single-turn-session-prototype/index.html", view: "report", width: 1440, height: 1200, out: "271-single-turn-session-prototype/271-report-1440.png" },
  { ticket: "271", path: "/271-single-turn-session-prototype/index.html", view: "mcq", width: 390, height: 844, out: "271-single-turn-session-prototype/271-mcq-390.png" },
];

async function waitForServer() {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      await fetch(`${BASE}/health`);
      return;
    } catch {
      // not up yet
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 200));
  }
  throw new Error(`Review server did not start at ${BASE}`);
}

async function main() {
  const filter = process.argv.slice(2).filter((arg) => /^\d+$/.test(arg));
  const jobs = filter.length === 0 ? JOBS : JOBS.filter((job) => filter.includes(job.ticket));
  const server = spawn(process.execPath, ["scripts/review/serve.mjs"], {
    cwd: ROOT,
    stdio: ["ignore", "ignore", "inherit"],
  });
  try {
    await waitForServer();
    const browser = await chromium.launch();
    const results = [];
    for (const job of jobs) {
      const page = await browser.newPage({
        viewport: { width: job.width, height: job.height },
        deviceScaleFactor: 1,
      });
      const query = new URLSearchParams({ view: job.view, chrome: "0" });
      if (job.option) query.set("option", job.option);
      if (job.defaultIndex) query.set("default", job.defaultIndex);
      const url = `${BASE}${ROUND}${job.path}?${query.toString()}`;
      await page.goto(url, { waitUntil: "networkidle" });
      await page.evaluate(() => window.__reviewSettled ?? Promise.resolve());
      await page.waitForTimeout(120);
      const out = resolve(ROOT, "docs/review/round-1", job.out);
      await mkdir(dirname(out), { recursive: true });
      const target = page.locator(".capture-root:visible").first();
      if (await target.count()) {
        await target.screenshot({ path: out });
      } else {
        await page.screenshot({ path: out, fullPage: true });
      }
      results.push(out);
      await page.close();
      console.log(`captured ${job.out}`);
    }
    await browser.close();
    console.log(`\n${results.length} PNGs written.`);
  } finally {
    server.kill();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
