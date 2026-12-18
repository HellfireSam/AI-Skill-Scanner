import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

/**
 * Supplied seed-pack browser coverage.
 *
 * The feature journeys before this spec run against the frozen legacy-pilot
 * fixture. This final spec rebuilds the **shipped** `npm run seed` profile and
 * proves the browser shows exactly the supplied four Assessments and their
 * Questions — with no retired demo Assessment — and that the Business reviewer
 * sees the Finance April Conversation as outstanding.
 */

const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL?.trim() || "admin@hk.pwc.com";
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD || "admin";
const EMPLOYEE_EMAIL = process.env.REVIEW_EMPLOYEE_EMAIL?.trim() || "amara.okafor@hk.pwc.com";
const EMPLOYEE_PASSWORD = process.env.REVIEW_EMPLOYEE_PASSWORD || "ReviewPassword123!";

const SUPPLIED_ASSESSMENTS = [
  "AI Foundations Check",
  "Reusable Prompting Practice",
  "Finance April Revenue Review",
  "Meeting Notes to Action Items",
];
const RETIRED_ASSESSMENTS = [
  "Prompt foundations",
  "Vendor spend audit",
  "Incident response essentials",
  "Ordering essentials",
  "Q3 customer insight",
];

async function signIn(page: Page, email: string, password: string, landing: RegExp): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(landing, { timeout: 120_000 });
}

test.beforeAll(() => {
  // An external stack owns its dataset; never reseed a remote or shared host.
  if (process.env.E2E_BASE_URL?.trim()) return;
  const npm = process.platform === "win32" ? "npm.cmd" : "npm";
  execFileSync(npm, ["run", "seed"], { stdio: "inherit", env: process.env });
});

test.use({ viewport: { width: 1440, height: 950 } });

test("supplied seed: four Assessments, their Questions and the Finance April Conversation", async ({ page, browser }) => {
  test.setTimeout(300_000);
  await signIn(page, ADMIN_EMAIL, ADMIN_PASSWORD, /\/admin\//);

  await test.step("the Assessments list shows exactly the four supplied Assessments", async () => {
    await page.goto("/admin/assessments");
    for (const name of SUPPLIED_ASSESSMENTS) {
      await expect(page.getByRole("link", { name, exact: true })).toBeVisible();
    }
    for (const name of RETIRED_ASSESSMENTS) {
      await expect(page.getByRole("link", { name, exact: true })).toHaveCount(0);
    }
    const foundations = page.locator("tr").filter({ hasText: "AI Foundations Check" }).first();
    await expect(foundations.locator('td[data-label="Assessment type"]')).toHaveText("Foundational AI Skills");
    await expect(foundations.locator('td[data-label="Questions"]')).toHaveText("6");
    await expect(foundations.locator('td[data-label="Submission"]')).toHaveText("66 of 66");
    const finance = page.locator("tr").filter({ hasText: "Finance April Revenue Review" }).first();
    await expect(finance.locator('td[data-label="Questions"]')).toHaveText("1");
    await expect(finance.locator('td[data-label="Submission"]')).toHaveText("5 of 46");
  });

  await test.step("the AI Foundations Check builder lists the five Multiple choice and one Ordering Questions", async () => {
    await page.goto("/admin/assessments");
    await page.getByRole("link", { name: "Edit AI Foundations Check", exact: true }).click();
    await page.waitForURL(/\/admin\/assessments\/\d+/);
    await page.getByRole("tablist", { name: "Assessment sections" }).getByRole("tab", { name: "Questions", exact: true }).click();
    for (const title of [
      "Human review at 200 AI decisions an hour",
      "Why the same prompt gives different answers",
      "Choosing the clearest prompt",
      "Features for a workplace policy chatbot",
      "Memory strategy for an agentic AI solution",
      "Fact-based article workflow order",
    ]) {
      await expect(page.getByText(title, { exact: true }).first()).toBeVisible();
    }
  });

  await test.step("the Business reviewer has the three Business Assessments outstanding and the check completed", async () => {
    const employeeContext = await browser.newContext({ baseURL: test.info().project.use.baseURL });
    const employee = await employeeContext.newPage();
    try {
      await signIn(employee, EMPLOYEE_EMAIL, EMPLOYEE_PASSWORD, /\/employee/);
      await employee.goto("/employee/assessments");
      for (const name of [
        "Reusable Prompting Practice",
        "Finance April Revenue Review",
        "Meeting Notes to Action Items",
      ]) {
        await expect(employee.getByRole("row").filter({ hasText: name })).toBeVisible();
      }
      await employee.getByRole("tab", { name: "Completed" }).click();
      await expect(employee.getByRole("row").filter({ hasText: "AI Foundations Check" })).toBeVisible();
    } finally {
      await employeeContext.close();
    }
  });
});
