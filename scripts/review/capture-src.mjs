/**
 * Capture the shipped application pages as static, interactive source-tree pages.
 *
 * The app is only needed at capture time. The output under docs/review/src/ is
 * served by the review server with no backend, database or login.
 *
 *   npm run review:capture-src
 *
 * Credentials come from .env.local (SEED_ADMIN_*, REVIEW_EMPLOYEE_*,
 * REVIEW_IT_EMPLOYEE_*). The capture runs against REVIEW_APP_URL (default
 * http://127.0.0.1:3100).
 */
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import { copyFile, mkdir, readdir, writeFile } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PAGES } from "./src-pages.mjs";
import { REVIEW_EMAIL_ENV, resetReviewAttempts } from "./reset-demo-attempts.mjs";

const ROOT = resolve(process.cwd());
const OUT = resolve(ROOT, "docs/review/src");
const PAGES_DIR = resolve(OUT, "pages");
const ASSETS = resolve(OUT, "assets");
const APP = (process.env.REVIEW_APP_URL || "http://127.0.0.1:3100").replace(/\/$/, "");
const RESET_DEMO = process.argv.includes("--reset-demo");

function env(name, fallback = "") {
  const processValue = process.env[name];
  if (processValue) return processValue;
  try {
    const file = requireEnvFile();
    return file[name] || fallback;
  } catch {
    return fallback;
  }
}

let envCache = null;
function requireEnvFile() {
  if (envCache) return envCache;
  const text = readFileSync(resolve(ROOT, ".env.local"), "utf8");
  envCache = Object.fromEntries(
    text
      .split("\n")
      .filter((line) => line.includes("=") && !line.trim().startsWith("#"))
      .map((line) => {
        const index = line.indexOf("=");
        return [line.slice(0, index), line.slice(index + 1).replace(/^["']|["']$/g, "")];
      }),
  );
  return envCache;
}

async function login(browser, { email, password, expected, state }) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  await page.goto(`${APP}/login`, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(password);
  await page.locator('button[type="submit"]').click();
  await page.waitForTimeout(4200);
  let url = page.url();
  if (url.includes("/login")) {
    throw new Error(`Could not sign in ${email}; still at ${url}`);
  }
  if (expected) {
    const target = expected === "/admin/" ? "/admin/dashboard" : expected;
    if (!url.includes(expected)) {
      await page.goto(`${APP}${target}`, { waitUntil: "domcontentloaded", timeout: 60000 });
      await page.waitForTimeout(900);
      url = page.url();
    }
    if (!url.includes(expected)) {
      throw new Error(`Signed in ${email}, expected ${expected}, got ${url}`);
    }
  }
  await context.storageState({ path: state });
  await page.close();
  return context;
}

async function contextFor(browser, auth, states) {
  if (auth === "public") return browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const key = auth;
  if (!states[key]) {
    states[key] = await makeAuthContext(browser, key);
  }
  return browser.newContext({
    viewport: { width: 1440, height: 1000 },
    storageState: states[key],
  });
}

async function makeAuthContext(browser, key) {
  const credentials = {
    admin: {
      email: env("REVIEW_ADMIN_EMAIL", env("SEED_ADMIN_EMAIL")),
      password: env("REVIEW_ADMIN_PASSWORD", env("SEED_ADMIN_PASSWORD")),
      expected: "/admin/",
      state: "/tmp/review-admin-state.json",
    },
    employee: {
      email: env("REVIEW_EMPLOYEE_EMAIL"),
      password: env("REVIEW_EMPLOYEE_PASSWORD"),
      expected: "/employee",
      state: "/tmp/review-employee-state.json",
    },
    "employee-it": {
      email: env("REVIEW_IT_EMPLOYEE_EMAIL"),
      password: env("REVIEW_IT_EMPLOYEE_PASSWORD"),
      expected: "/employee",
      state: "/tmp/review-employee-it-state.json",
    },
  }[key];
  if (!credentials || !credentials.email || !credentials.password) {
    throw new Error(`Missing ${key} capture credentials in .env.local`);
  }
  // Reuse an existing signed-in state when it is still valid.
  try {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
      storageState: credentials.state,
    });
    const page = await context.newPage();
    await page.goto(`${APP}${credentials.expected === "/admin/" ? "/admin/dashboard" : "/employee"}`, {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    });
    await page.waitForTimeout(500);
    if (!page.url().includes("/login")) {
      await context.close();
      return credentials.state;
    }
    await context.close();
  } catch {
    // Fall through to a fresh login.
  }
  const context = await login(browser, credentials);
  await context.close();
  return credentials.state;
}

function stripBody(html) {
  return html
    .replace(/<script\b[\s\S]*?<\/script>/gi, "")
    .replace(/<nextjs-portal[\s\S]*?<\/nextjs-portal>/gi, "")
    .replace(/<next-route-announcer[\s\S]*?<\/next-route-announcer>/gi, "")
    .replace(/<div[^>]*data-nextjs-toast[^>]*>[\s\S]*?<\/div>/gi, "")
    .trim();
}


async function captureBody(page) {
  const payload = await page.evaluate(() => {
    const clone = document.body.cloneNode(true);
    clone
      .querySelectorAll("script, nextjs-portal, next-route-announcer, [data-nextjs-toast], [data-nextjs-dialog-overlay], [data-nextjs-dev-tools-button]")
      .forEach((element) => element.remove());
    return { html: clone.innerHTML, title: document.title };
  });
  return { ...payload, html: stripBody(payload.html) };
}

async function capturePage(context, definition) {
  const page = await context.newPage();
  let warning = null;
  let resolvedPath = definition.path;
  try {
    if (definition.startAssessment) {
      // Employee session pages are delivered Attempt Questions; start a fresh
      // Attempt for the review employee on the named pilot Assessment. Deleting
      // the employee's Attempts for that Assessment is guarded by --reset-demo.
      if (!RESET_DEMO) {
        throw new Error(
          `capture ${definition.id} starts a fresh Attempt; rerun with --reset-demo to reset the review employee's Attempts for "${definition.startAssessment}"`,
        );
      }
      await resetReviewAttempts({
        connectionString: env("DATABASE_URL"),
        email: env(REVIEW_EMAIL_ENV[definition.auth] ?? ""),
        assessmentName: definition.startAssessment,
      });
      await page.goto(`${APP}/employee/assessments`, { waitUntil: "domcontentloaded", timeout: 60000 });
      await page.waitForSelector("body", { timeout: 30000 });
      await page.waitForTimeout(1200);
      const startLink = page.locator(`a[aria-label="Start ${definition.startAssessment}"]`).first();
      if ((await startLink.count()) === 0) {
        const resume = page.locator(`a[aria-label="Resume ${definition.startAssessment}"]`).first();
        if ((await resume.count()) === 0) throw new Error(`No Start link for ${definition.startAssessment}`);
        await resume.click();
      } else {
        await startLink.click();
      }
      await page.waitForURL(/\/employee\/questions\//, { timeout: 60000 });
      await page.waitForSelector("body", { timeout: 30000 });
      resolvedPath = page.url().replace(APP, "");
    } else {
      await page.goto(`${APP}${definition.path}`, { waitUntil: "domcontentloaded", timeout: 60000 });
      await page.waitForSelector("body", { timeout: 30000 });
      // Some captures are a concrete instance of a list page (an Assessment builder,
      // a Session report or an Assessment report): resolve the first list link so
      // the static page shows a real delivered item.
      if (definition.resolve?.link) {
        await page.waitForTimeout(1200);
        const href = await page.locator(definition.resolve.link).first().getAttribute("href").catch(() => null);
        if (href) {
          resolvedPath = href;
          await page.goto(`${APP}${href}`, { waitUntil: "domcontentloaded", timeout: 60000 });
          await page.waitForSelector("body", { timeout: 30000 });
        }
      }
    }
    if (definition.waitFor) {
      const found = await page.waitForSelector(definition.waitFor, { timeout: 20000 }).then(() => true).catch(() => false);
      if (!found) {
        await page.reload({ waitUntil: "domcontentloaded", timeout: 60000 });
        await page.waitForTimeout(1500);
        await page.waitForSelector(definition.waitFor, { timeout: 20000 }).catch(() => {});
      }
    }
    await page.waitForTimeout(definition.waitFor ? 2500 : 1500);
    if (page.url().includes("/login")) {
      warning = `redirected to sign in from ${definition.path}`;
    }
    const tabLocator = page.locator('[role="tab"]');
    const tabCount = await tabLocator.count();
    const tabs = [];
    let initialIndex = 0;
    if (tabCount > 1) {
      for (let index = 0; index < tabCount; index += 1) {
        const tab = tabLocator.nth(index);
        tabs.push((await tab.textContent())?.trim() || `Tab ${index + 1}`);
      }
      for (let index = 0; index < tabCount; index += 1) {
        const tab = page.locator('[role="tab"]').nth(index);
        const selected = (await tab.getAttribute("aria-selected")) === "true";
        if (selected) initialIndex = index;
      }
    }
    const variants = [];
    if (tabCount > 1) {
      for (let index = 0; index < tabCount; index += 1) {
        const tab = page.locator('[role="tab"]').nth(index);
        await tab.click().catch(() => {});
        await page.waitForTimeout(800);
        variants.push(await captureBody(page));
      }
    } else {
      variants.push(await captureBody(page));
    }
    return { definition, variants, tabs, initialIndex, warning, resolvedPath };
  } catch (error) {
    return { definition, variants: [], tabs: [], initialIndex: 0, warning: String(error.message || error), resolvedPath };
  } finally {
    await page.close();
  }
}

async function captureStyles(contexts) {
  // The admin dashboard and the employee home load different CSS chunks (each page's
  // CSS Module is route-scoped), so collect the stylesheets from one page of each
  // authenticated surface. Without the employee chunk the captured employee pages
  // would render without their dashboard styles.
  const hrefs = new Set();
  const inline = [];
  for (const { context, path } of contexts) {
    const page = await context.newPage();
    await page.goto(`${APP}${path}`, { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.waitForTimeout(500);
    const data = await page.evaluate(() => ({
      links: [...document.querySelectorAll('link[rel="stylesheet"]')].map((link) => link.href),
      inline: [...document.querySelectorAll("style")].map((style) => style.textContent || "").join("\n"),
    }));
    inline.push(data.inline);
    for (const href of data.links) hrefs.add(href);
    await page.close();
  }
  let css = inline.join("\n");
  for (const href of hrefs) {
    const response = await contexts[0].context.request.get(href);
    if (response.ok()) css += "\n" + (await response.text());
  }
  // The captured pages load one shared stylesheet from the assets directory, so the
  // public font URLs become relative to it. Production CSS emits the unquoted form.
  css = css.replaceAll('url("/fonts/', 'url("fonts/');
  css = css.replaceAll("url('/fonts/", 'url("fonts/');
  css = css.replaceAll("url(/fonts/", "url(fonts/");
  // Next copies imported images into .next/static/media under a hashed name. Copy
  // those bytes next to the captured stylesheet and make the URLs relative so the
  // static source tree renders the same art as the shipped page.
  const media = new Map();
  for (const match of css.matchAll(/url\(\/?_next\/static\/media\/([^)]+)\)/g)) {
    const file = match[1].replace(/["']/g, "");
    if (!media.has(file)) media.set(file, true);
  }
  if (media.size > 0) {
    const mediaOut = resolve(ASSETS, "media");
    await mkdir(mediaOut, { recursive: true });
    for (const file of media.keys()) {
      const source = resolve(ROOT, ".next/static/media", file);
      if (existsSync(source)) await copyFile(source, resolve(mediaOut, file));
    }
    css = css.replaceAll(/url\(\/?_next\/static\/media\/([^)]+)\)/g, (_match, file) => {
      return `url(media/${String(file).replace(/["']/g, "")})`;
    });
  }
  await mkdir(ASSETS, { recursive: true });
  await writeFile(resolve(ASSETS, "captured.css"), css);
  const fonts = resolve(ROOT, "public/fonts");
  const fontOut = resolve(ASSETS, "fonts");
  await mkdir(fontOut, { recursive: true });
  for (const file of await readdir(fonts)) {
    if (file.endsWith(".woff2")) await copyFile(resolve(fonts, file), resolve(fontOut, file));
  }
  return css.length;
}

function pageHtml(captured) {
  const variants = captured.variants;
  const initial = variants[captured.initialIndex] || variants[0];
  const data = {
    tabs: captured.tabs,
    initialIndex: captured.initialIndex,
    variants: variants.map((variant) => variant.html),
  };
  const title = `${captured.definition.label} — source snapshot`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${title.replace(/</g, "&lt;")}</title>
<link rel="stylesheet" href="../assets/captured.css" />
<style>html, body { margin: 0; min-height: 100%; background: var(--white); }</style>
</head>
<body>
<div id="src-root">${initial ? initial.html : '<p style="padding:24px">This page could not be captured.</p>'}</div>
<script type="application/json" id="src-variants">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>
<script src="../assets/mock.js"></script>
</body>
</html>`;
}

async function main() {
  await mkdir(PAGES_DIR, { recursive: true });
  const browser = await chromium.launch();
  const states = {};
  const admin = await contextFor(browser, "admin", states);
  const styleContexts = [{ context: admin, path: "/admin/dashboard" }];
  try {
    const employeeStyles = await contextFor(browser, "employee", states);
    styleContexts.push({ context: employeeStyles, path: "/employee" });
    // The per-Assessment result is its own route with a route-scoped CSS Module;
    // without its stylesheet the captured report page would render unstyled, so
    // collect the current report href from the employee's Completed list.
    const stylePage = await employeeStyles.newPage();
    await stylePage.goto(`${APP}/employee/assessments?tab=completed`, { waitUntil: "domcontentloaded", timeout: 60000 });
    await stylePage.waitForTimeout(1200);
    const resultHref = await stylePage.locator('a[aria-label^="View report for"]').first().getAttribute("href").catch(() => null);
    await stylePage.close();
    if (resultHref) styleContexts.push({ context: employeeStyles, path: resultHref });
  } catch (error) {
    console.warn(`employee styles skipped: ${String(error.message || error)}`);
  }
  const cssLength = await captureStyles(styleContexts);
  await admin.close();
  for (const context of new Set(styleContexts.slice(1).map((entry) => entry.context))) await context.close();

  const only = process.argv.slice(2).filter((argument) => !argument.startsWith("--"));
  const definitions = only.length ? PAGES.filter((page) => only.includes(page.id)) : PAGES;
  const captures = [];
  for (const definition of definitions) {
    let context;
    try {
      context = await contextFor(browser, definition.auth, states);
    } catch (error) {
      console.warn(`skip ${definition.id}: ${String(error.message || error)}`);
      continue;
    }
    const captured = await capturePage(context, definition);
    await context.close();
    if (captured.warning) console.warn(`warn ${definition.id}: ${captured.warning}`);
    if (!captured.variants.length) {
      console.warn(`skip ${definition.id}: no page captured`);
      continue;
    }
    await writeFile(resolve(PAGES_DIR, `${definition.id}.html`), pageHtml(captured));
    captures.push(captured);
    console.log(`captured ${definition.id}${captured.tabs.length > 1 ? ` (${captured.tabs.length} tabs)` : ""}`);
  }
  await browser.close();

  const sourceCommit = execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim();
  const manifestPath = resolve(OUT, "manifest.json");
  let manifest;
  if (only.length) {
    manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    for (const captured of captures) {
      const { definition } = captured;
      manifest.nodes[definition.id] = {
        label: definition.label,
        group: definition.group,
        src: `pages/${definition.id}.html`,
        path: captured.resolvedPath || definition.path,
      };
    }
    manifest.updatedAt = new Date().toISOString();
    manifest.sourceCommit = sourceCommit;
  } else {
    const groups = [];
    const nodes = {};
    for (const captured of captures) {
      const { definition } = captured;
      let group = groups.find((candidate) => candidate.label === definition.group);
      if (!group) {
        group = { label: definition.group, nodes: [] };
        groups.push(group);
      }
      group.nodes.push(definition.id);
      nodes[definition.id] = {
        label: definition.label,
        group: definition.group,
        src: `pages/${definition.id}.html`,
        path: captured.resolvedPath || definition.path,
      };
    }
    manifest = {
      title: "Source tree",
      description: "Captured from the shipped application. Static, dummy data, no backend.",
      updatedAt: new Date().toISOString(),
      sourceCommit,
      capturedFrom: APP,
      defaultNode: "admin-dashboard",
      groups,
      nodes,
    };
  }
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
  console.log(`captured ${captures.length} pages; CSS ${cssLength} bytes; source ${sourceCommit}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
