/**
 * Smoke-test the static source tree and its captured pages. No application
 * server is used: this only talks to the review server on REVIEW_BASE_URL.
 *
 *   npm run review:serve   # in another terminal
 *   npm run review:test-src
 */
import { chromium } from "playwright";

const BASE = (process.env.REVIEW_BASE_URL || "http://127.0.0.1:4175").replace(/\/$/, "");
const TREE = `${BASE}/docs/review/src/`;

async function main() {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const failures = [];
  page.on("pageerror", (error) => failures.push(`page error: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") failures.push(`console: ${message.text()}`);
  });

  await page.goto(TREE, { waitUntil: "networkidle" });
  await page.waitForTimeout(500);

  const groups = await page.locator(".ts-group-label").allTextContents();
  if (!groups.some((label) => label.startsWith("Admin ·"))) failures.push("missing Admin branch");
  if (!groups.some((label) => label.startsWith("Employee ·"))) failures.push("missing Employee branch");
  if (!groups.includes("Admin · Question config")) failures.push("missing Question config group");
  if (groups.some((label) => /template settings/i.test(label))) failures.push("template settings leaked into source tree");

  await page.locator('[data-node="admin-dashboard"]').click();
  await page.waitForTimeout(300);
  const dashboardFrame = page.frames().find((frame) => frame.url().includes("/admin-dashboard.html"));
  if (!dashboardFrame) failures.push("dashboard capture did not load");
  else if (!(await dashboardFrame.locator("text=Dashboard").count())) failures.push("dashboard capture is empty");
  else {
    await dashboardFrame.locator('a[href="/admin/assessments"]').first().click().catch(() => {});
    await page.waitForTimeout(400);
    if (!(await page.locator("#stage-title").textContent()).includes("Assessments")) failures.push("captured app link did not navigate the tree");
  }

  await page.locator('[data-node="admin-config-single"]').click();
  await page.waitForTimeout(400);
  const configFrame = page.frames().find((frame) => frame.url().includes("/admin-config-single.html"));
  if (!configFrame) {
    failures.push("question config capture did not load");
  } else {
    const tabs = configFrame.locator('[role="tab"]');
    const tabCount = await tabs.count();
    if (tabCount < 2) failures.push("question config has no captured tabs");
    else {
      const before = await configFrame.locator("#src-root").innerText();
      await tabs.nth(1).click();
      await page.waitForTimeout(300);
      const after = await configFrame.locator("#src-root").innerText();
      if (before === after) failures.push("tab switch did not change the captured page");
    }
    const select = configFrame.locator("select").first();
    if (await select.count()) {
      const values = await select.locator("option").evaluateAll((options) => options.map((option) => option.value));
      if (values.length > 1) {
        await select.selectOption(values[1]);
        if ((await select.inputValue()) !== values[1]) failures.push("select did not change");
      }
    }
    const details = configFrame.locator("details").first();
    if (await details.count()) {
      await details.locator("summary").click();
      if (!(await details.evaluate((element) => element.open))) failures.push("details did not expand");
    }
  }

  await page.locator('[data-node="employee-session-conversation"]').click().catch(() => {});
  await page.waitForTimeout(500);
  const employeeFrame = page.frames().find((frame) => frame.url().includes("/employee-session-conversation.html"));
  if (!employeeFrame) failures.push("employee session capture did not load");
  else if (!(await employeeFrame.locator("text=Problem statement").count())) failures.push("employee session capture is missing the conversation rail");
  else if (!(await employeeFrame.locator('.composer-input').count())) failures.push("employee conversation composer is missing");
  else {
    const disclosure = employeeFrame.locator("details").first();
    if (await disclosure.count()) {
      await disclosure.locator("summary").click();
      if (!(await disclosure.evaluate((element) => element.open))) failures.push("employee conversation disclosure did not expand");
    }
    const ring = employeeFrame.locator(".session-token-ring").first();
    if (!(await ring.count())) failures.push("employee session token ring is missing");
    else {
      await ring.hover();
      await page.waitForTimeout(250);
      const tooltipVisible = await employeeFrame.locator(".token-tooltip").first().evaluate((element) => {
        const style = getComputedStyle(element);
        return style.display !== "none" && style.visibility !== "hidden" && Number(style.opacity) > 0;
      });
      if (!tooltipVisible) failures.push("session token tooltip did not appear on hover");
    }
  }

  await page.locator('[data-node="employee-session-mcq"]').click().catch(() => {});
  await page.waitForTimeout(500);
  const mcqFrame = page.frames().find((frame) => frame.url().includes("/employee-session-mcq.html"));
  if (!mcqFrame) failures.push("answer-key session capture did not load");
  else if (!(await mcqFrame.locator("[data-answer-key-surface]").count())) failures.push("answer-key session capture is missing the simple surface");
  else if (await mcqFrame.locator("#case-file-rail").count()) failures.push("answer-key session capture still renders the case-file rail");

  await page.locator("#panel-toggle").click();
  if (await page.locator("#tree").isVisible()) failures.push("hide panel did not hide the tree");
  await page.locator("#panel-toggle").click();

  await browser.close();
  if (failures.length) {
    console.error(failures.map((failure) => `FAIL ${failure}`).join("\n"));
    process.exit(1);
  }
  console.log("source tree smoke checks passed");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
