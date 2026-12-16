import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { createOwnedMcqQuestion } from "./support/owned-questions";

/**
 * Browser coverage for the Employee home (#345; settled T-20261214-006 refined
 * UI, full-width at all viewports).
 *
 * Against the seeded pilot stack:
 *
 * 1. an admin creates a fresh **IT** employee and a dedicated one-Question
 *    Multiple-choice Assessment delivered to that employee by name, with a past
 *    display-only due date and 2 Attempts — the fresh employee was created after
 *    every published snapshot, so the home has exactly this one delivered
 *    Assessment;
 * 2. the employee signs in to the home: real identity, the shared admin header
 *    chrome (Dashboard, Assessments, Course Library, no Insights, orange top-nav
 *    underline), the four analytics cards with honest empty states for a fresh
 *    employee (no static 78 or invented coaching), and the static course journey;
 * 3. the Outstanding work row carries the simplified newest treatment —
 *    `Not started` + `Assessment · Due 3 days ago`, the muted overdue due date,
 *    Start -> the Attempt entry route and the live status strip — with no
 *    Questions/Attempt counts, no Retake and no per-Question Session-report
 *    link; the page head itself carries no action buttons;
 * 4. starting the Assessment flips the row to `In progress` with Resume; one
 *    completed Attempt then flips it to `Completed` with `Assessment · Completed
 *    … · Final Score … · from Attempt 1` and View report, with the status strip
 *    naming the completed Assessment and the All Assessments link pointing at
 *    the Completed tab;
 * 5. the home fits the single screen at 1440×900 (no page scroll, no clipped
 *    row/action) and stays full-bleed at 1920×1080 with the 1440 design type
 *    sizes (no 1450px frame and no proportional scaling); the shared 56px header
 *    stays fixed;
 * 6. a fresh **Business** employee (created after every published snapshot) has
 *    nothing delivered and sees the empty state, whose All Assessments and
 *    View Assessments actions open the Outstanding tab.
 *
 * It links to `/employee/assessments` and the per-Attempt report routes. The
 * pilot seed is shared; this spec builds its own Attempt state so it passes on
 * the current seed and after the rebuild.
 */

const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL?.trim() || "admin@hk.pwc.com";
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD || "admin";

let MCQ_KEY = "json-incident-extraction-home-pending";
const MCQ_TITLE = "JSON incident extraction prompt";
const EMPLOYEE_PASSWORD = "employee-home-password";
const EMPLOYEE_JOB_TITLE = "Senior Consultant";

const OUTSTANDING_TAB = "/employee/assessments?tab=outstanding";
const COMPLETED_TAB = "/employee/assessments?tab=completed";
const COURSE_LIBRARY = "/employee/course-library";

test.use({ viewport: { width: 1440, height: 950 } });

async function signIn(page: Page, email: string, password: string, landing: RegExp): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(landing, { timeout: 120_000 });
}

/** Creates a fresh employee through the admin invite form and returns the invite URL. */
async function createEmployee(
  admin: Page,
  input: { name: string; email: string; functionName: string; department: string },
): Promise<string> {
  await admin.goto("/admin/people");
  await admin.getByLabel("Name").fill(input.name);
  await admin.getByLabel("Email").fill(input.email);
  await admin.getByLabel("Job title").fill(EMPLOYEE_JOB_TITLE);
  await admin.getByLabel("Function").selectOption({ label: input.functionName });
  await admin.getByLabel("Department").selectOption({ label: input.department });
  await admin.getByRole("button", { name: "Create account & invite" }).click();
  const inviteLink = admin.locator("code").filter({ hasText: "/invite/" }).first();
  await expect(inviteLink).toBeVisible();
  const inviteUrl = (await inviteLink.textContent())?.trim();
  expect(inviteUrl).toBeTruthy();
  return inviteUrl!;
}

/** Redeems the one-time invite out of band and signs in. */
async function redeemAndSignIn(
  employee: Page,
  inviteUrl: string,
  email: string,
): Promise<void> {
  await employee.goto(inviteUrl);
  await employee.locator('input[name="password"]').fill(EMPLOYEE_PASSWORD);
  await employee.locator('input[name="confirm"]').fill(EMPLOYEE_PASSWORD);
  await employee.getByRole("button", { name: "Set password" }).click();
  await expect(employee).toHaveURL(/\/login\?invited=1/);
  await signIn(employee, email, EMPLOYEE_PASSWORD, /\/employee$/);
  await expect(employee).toHaveURL(/\/employee$/);
}

/**
 * Creates a dedicated Assessment delivered to one named employee: one seeded
 * Multiple-choice Question, a past display-only due date and the given Attempt
 * maximum. Returns its id.
 */
async function createDedicatedAssessment(
  admin: Page,
  input: { name: string; dueDate: string; examineeEmail: string; maxAttempts: number },
): Promise<number> {
  await admin.goto("/admin/assessments");
  await admin.getByRole("link", { name: "New assessment" }).click();
  await expect(admin.getByRole("heading", { name: "New assessment", exact: true })).toBeVisible();
  await admin.getByLabel("Name").fill(input.name);
  await admin.getByRole("button", { name: "Create assessment" }).click();
  await expect(admin).toHaveURL(/\/admin\/assessments\/\d+\?section=details/);
  const assessmentId = Number(new URL(admin.url()).pathname.split("/").pop());
  expect(Number.isInteger(assessmentId) && assessmentId > 0).toBe(true);

  const sections = admin.getByRole("tablist", { name: "Assessment sections" });

  // Details: the display-only due date in the past (overdue wording on the home).
  await admin.getByLabel("Due date").fill(input.dueDate);
  await admin.getByRole("button", { name: "Save draft" }).first().click();
  await expect(admin.getByText("Saved just now")).toBeVisible();

  // Questions: a fresh owned Multiple choice Question (#394) with option B correct.
  MCQ_KEY = await createOwnedMcqQuestion(admin, { assessmentId, title: MCQ_TITLE, correct: "B" });
  await admin.reload();
  await admin.getByRole("tablist", { name: "Assessment sections" }).getByRole("tab", { name: "Questions", exact: true }).click();
  await expect(
    admin.getByRole("list", { name: "Ordered Questions" }).getByRole("listitem"),
  ).toHaveCount(1);
  await admin.getByRole("button", { name: "Save draft" }).first().click();
  await expect(admin.getByText("Saved just now")).toBeVisible();

  // Examinees: deliver by name only, so the Assessment reaches this employee alone.
  await sections.getByRole("tab", { name: "Examinees", exact: true }).click();
  await admin.getByLabel("Search the directory").fill(input.examineeEmail);
  const results = admin.getByRole("list", { name: "Search results" });
  const target = results.getByRole("listitem").filter({ hasText: input.examineeEmail }).first();
  await expect(target).toBeVisible();
  await target.getByRole("button", { name: "Add", exact: true }).click();
  await expect(
    admin.getByRole("list", { name: "Named Examinees" }).getByRole("listitem"),
  ).toHaveCount(1);
  await admin.getByRole("button", { name: "Save draft" }).first().click();
  await expect(admin.getByText("Saved just now")).toBeVisible();

  // Attempt policy: the typed maximum (default aggregation Highest).
  await sections.getByRole("tab", { name: "Attempt policy", exact: true }).click();
  await admin.getByLabel("Maximum attempts").fill(String(input.maxAttempts));
  await admin.getByRole("button", { name: "Save draft" }).first().click();
  await expect(admin.getByText("Saved just now")).toBeVisible();

  // Publish the frozen version that delivers to the named employee.
  await sections.getByRole("tab", { name: "Publish", exact: true }).click();
  const publish = admin.getByRole("button", { name: "Publish assessment" });
  await expect(publish).toBeEnabled();
  await publish.click();
  await expect(admin.getByText(/Published as version/)).toBeVisible();
  return assessmentId;
}

/** The home's computed sizing/fit facts (full-width content + the fixed 56px chrome). */
async function homeMetrics(page: Page) {
  return page.evaluate(() => {
    const root = document.getElementById("employee-home-root");
    const headerInner = document.querySelector("header")?.firstElementChild ?? null;
    const main = document.querySelector("main");
    const mainRect = main ? main.getBoundingClientRect() : null;
    const title = document.querySelector("h1");
    const card = document.querySelector('[aria-labelledby="employee-outstanding-title"]');
    const due = card?.querySelector("[data-home-due]");
    const rows = [...document.querySelectorAll("[data-home-row]")];
    return {
      titleFont: title ? parseFloat(getComputedStyle(title).fontSize) : 0,
      headerHeight: headerInner ? headerInner.getBoundingClientRect().height : 0,
      cardWidth: card ? card.getBoundingClientRect().width : 0,
      mainWidth: mainRect ? mainRect.width : 0,
      mainLeft: mainRect ? mainRect.left : 0,
      pageScrolls: document.documentElement.scrollHeight > window.innerHeight + 0.5,
      rootClips: root ? root.scrollHeight > root.clientHeight + 1 : false,
      dueScrolls: due ? due.scrollHeight > due.clientHeight + 1 : false,
      rowsClipped: rows.some((row) => row.scrollHeight > row.clientHeight + 1),
      actionsClipped: rows.some((row) => {
        const action = row.querySelector("a");
        if (!action) return false;
        const rowRect = row.getBoundingClientRect();
        const actionRect = action.getBoundingClientRect();
        return (
          actionRect.top < rowRect.top - 0.5 ||
          actionRect.bottom > rowRect.bottom + 0.5 ||
          actionRect.left < rowRect.left - 0.5 ||
          actionRect.right > rowRect.right + 0.5
        );
      }),
    };
  });
}

test("employee home: refined Outstanding work, live states, nav, sizing and empty state (#345)", async ({
  browser,
}) => {
  test.setTimeout(600_000);
  const baseURL = test.info().project.use.baseURL;
  const adminContext = await browser.newContext({ baseURL });
  const admin = await adminContext.newPage();
  const employeeContext = await browser.newContext({ baseURL });
  const employee = await employeeContext.newPage();
  const emptyContext = await browser.newContext({ baseURL });
  const emptyEmployee = await emptyContext.newPage();
  const stamp = `${Date.now()}.${Math.random().toString(16).slice(2, 8)}`;
  const employeeEmail = `home.${stamp}@hk.pwc.com`;
  const employeeName = "Home Assessment Examiner";
  const assessmentName = `Home outstanding check ${stamp}`;
  const emptyEmail = `home.empty.${stamp}@hk.pwc.com`;
  const emptyName = "Home Empty Examiner";
  const pastDueDate = new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 10);

  try {
    let assessmentId = 0;

    await test.step("an admin creates a fresh IT employee and a dedicated overdue one-Question Assessment for them", async () => {
      await signIn(admin, ADMIN_EMAIL, ADMIN_PASSWORD, /\/admin\/dashboard$/);
      const inviteUrl = await createEmployee(admin, {
        name: employeeName,
        email: employeeEmail,
        functionName: "IT",
        department: "IT Service Desk",
      });
      assessmentId = await createDedicatedAssessment(admin, {
        name: assessmentName,
        dueDate: pastDueDate,
        examineeEmail: employeeEmail,
        maxAttempts: 2,
      });
      await redeemAndSignIn(employee, inviteUrl, employeeEmail);
    });

    await test.step("the home shows the real identity, shared 56px nav, refined cards and no retired copy", async () => {
      await expect(
        employee.getByRole("heading", { name: `Welcome back, ${employeeName.split(" ")[0]}` }),
      ).toBeVisible();
      // Real identity only — the retired cycle line is gone.
      await expect(employee.getByText(/^PwC Hong Kong · IT Service Desk, IT$/)).toBeVisible();

      // The four approved analytics cards and the two-column Key takeaways region.
      for (const card of [
        "Your AI fluency",
        "Learning progress",
        "Score breakdown",
        "Outstanding work",
      ]) {
        await expect(employee.getByRole("heading", { name: card, level: 2 })).toBeVisible();
      }
      await expect(
        employee.getByRole("heading", { name: "Key takeaways and next steps" }),
      ).toHaveCount(0);
      expect(await employee.getByRole("heading", { name: "Key takeaways", level: 2 }).count()).toBe(1);

      // A fresh employee has only the dedicated not-started Assessment delivered:
      // the real dashboard (#397) shows honest empty states — no static 78, no
      // invented coaching, no peers yet.
      const fluency = employee.getByRole("region", { name: "Your AI fluency" });
      await expect(fluency.getByText("No completed Assessments yet")).toBeVisible();
      await expect(fluency.getByRole("img", { name: /AI fluency 78/ })).toHaveCount(0);
      const breakdown = employee.getByRole("region", { name: "Score breakdown" });
      await expect(breakdown.getByText("No scores yet")).toBeVisible();
      const takeaways = employee.getByRole("region", { name: "Key takeaways" });
      await expect(takeaways.getByText("No feedback yet")).toBeVisible();

      // Learning progress: the Assessment journey is real (one Foundational
      // Assessment delivered, none completed); the course counter and course
      // journey keep the approved static figures (2 of 10; 1/3, 1/5, 0/2).
      const progress = employee.getByRole("region", { name: "Learning progress" });
      await expect(progress.getByText("Your assessment journey", { exact: true })).toBeVisible();
      for (const [category, count] of [
        ["Foundational AI Skills", "0 of 1"],
        ["Using AI Skills", "0 of 0"],
        ["Building AI Skills", "0 of 0"],
      ] as const) {
        await expect(
          progress.getByRole("img", { name: `${category}: ${count} completed` }),
        ).toBeVisible();
      }
      await expect(progress.getByText("Your course journey", { exact: true })).toBeVisible();
      for (const [category, count] of [
        ["Foundational AI Skills", "1 of 3"],
        ["Using AI Skills", "1 of 5"],
        ["Building AI Skills", "0 of 2"],
      ] as const) {
        await expect(progress.getByText(category, { exact: true }).first()).toBeVisible();
        await expect(
          progress.getByRole("img", { name: `${category}: ${count}` }),
        ).toBeVisible();
        await expect(progress.getByText(count, { exact: true }).first()).toBeVisible();
      }
      // Courses completed: 2, labelled "Courses completed", meta "(of 10 in the library)".
      const coursesCompleted = progress
        .getByText("Courses completed", { exact: true })
        .locator("..");
      await expect(coursesCompleted.getByText("2", { exact: true })).toBeVisible();
      await expect(coursesCompleted.getByText("(of 10 in the library)", { exact: true })).toBeVisible();

      // Shared employee header: Dashboard current, Assessments -> list,
      // Course Library -> library, no Insights.
      const primary = employee.getByRole("navigation", { name: "Primary" });
      await expect(primary.getByRole("link", { name: "Dashboard", exact: true })).toHaveAttribute(
        "aria-current",
        "page",
      );
      await expect(primary.getByRole("link", { name: "Assessments", exact: true })).toHaveAttribute(
        "href",
        "/employee/assessments",
      );
      await expect(
        primary.getByRole("link", { name: "Course Library", exact: true }),
      ).toHaveAttribute("href", COURSE_LIBRARY);
      await expect(primary.getByText("Insights", { exact: true })).toHaveCount(0);
      await expect(employee.getByText("Insights", { exact: true })).toHaveCount(0);

      // The page head has no action buttons: Course Library lives in the shared
      // navigation and the next actions live on the Outstanding work row.
      for (const link of await employee
        .getByRole("link", { name: "Course Library", exact: true })
        .all()) {
        await expect(link).toHaveAttribute("href", COURSE_LIBRARY);
      }
      await employee
        .getByRole("navigation", { name: "Primary" })
        .getByRole("link", { name: "Course Library", exact: true })
        .click();
      await expect(employee).toHaveURL(new RegExp(`${COURSE_LIBRARY}$`));
      await expect(employee.getByRole("heading", { name: "Course Library", level: 1 })).toBeVisible();
      await employee.goto("/employee");
      await expect(employee).toHaveURL(/\/employee$/);
      await expect(
        employee.getByRole("link", { name: "Continue learning", exact: true }),
      ).toHaveCount(0);
      await expect(
        employee.getByRole("link", { name: "Start assessment", exact: true }),
      ).toHaveCount(0);

      // No client-facing "demo" wording, none of the retired home extras and none
      // of the five old learner labels.
      const homeText = await employee.locator("body").innerText();
      expect(homeText).not.toMatch(/\bdemo\b/i);
      expect(homeText).not.toContain("Assessment result");
      expect(homeText).not.toMatch(/highest counts/i);
      expect(homeText).not.toMatch(/assessment cycle/i);
      expect(homeText).not.toMatch(/\bnext module\b/i);
      expect(homeText).not.toMatch(/\brefresh\b/i);
      expect(homeText).not.toMatch(/\bRetake\b/);
      expect(homeText).not.toMatch(/\b(Novice|Explorer|Practitioner|Advanced|Expert)\b/);
      expect(homeText).not.toMatch(/\b(Foundation|Core|Advanced)\b/);
    });

    await test.step("the outstanding row carries the simplified Assessment + due date, Start, and no counts or Retake", async () => {
      const card = employee.getByRole("region", { name: "Outstanding work" });
      await expect(card).toBeVisible();
      await expect(card.getByText("Live", { exact: true })).toHaveCount(0);
      await expect(card.getByRole("link", { name: /All Assessments/ })).toHaveAttribute(
        "href",
        OUTSTANDING_TAB,
      );

      const row = card.locator(`[data-home-row="${assessmentId}"]`);
      await expect(row).toHaveCount(1);
      await expect(row).toHaveAttribute("data-home-state", "not_started");
      await expect(row).toContainText("Not started");
      await expect(row).toContainText("Assessment");
      // Simplified row meta: no Question/Attempt counts.
      await expect(row).not.toContainText("Questions");
      await expect(row).not.toContainText("Attempts");
      await expect(row.locator("[data-questions-done]")).toHaveCount(0);
      await expect(row.locator("[data-attempts-used]")).toHaveCount(0);
      await expect(row.locator("[data-due-date]")).toHaveText("Due 3 days ago");
      await expect(row.locator("[data-due-date]")).toHaveAttribute("data-overdue", "true");

      // Head status strip carries the live count only.
      const status = employee.locator("[data-home-status]");
      await expect(status).toHaveAttribute("data-home-status", "outstanding");
      await expect(status).toContainText("1 Assessment outstanding");
      await expect(status).not.toContainText("Due");

      // The row's Start links to the Attempt entry route; there is no duplicated
      // head action.
      await expect(row.getByRole("link", { name: `Start ${assessmentName}` })).toHaveAttribute(
        "href",
        `/employee/assessments/${assessmentId}`,
      );
      await expect(
        employee.getByRole("link", { name: "Start assessment", exact: true }),
      ).toHaveCount(0);

      // No Retake, no per-Question Session report and no report link while outstanding.
      expect(await card.innerText()).not.toMatch(/\bRetake\b/);
      await expect(employee.locator('a[href^="/sessions/"]')).toHaveCount(0);
      await expect(employee.locator('a[href*="/employee/questions/"]')).toHaveCount(0);
      await expect(employee.locator('a[href*="/result"]')).toHaveCount(0);
    });

    await test.step("the home fits 1440×900 and stays full-bleed at 1920×1080 without scaling type", async () => {
      await employee.setViewportSize({ width: 1440, height: 900 });
      const narrow = await homeMetrics(employee);
      expect(narrow.headerHeight).toBe(56);
      expect(narrow.mainWidth).toBeCloseTo(1440, 0);
      expect(narrow.pageScrolls).toBe(false);
      expect(narrow.rootClips).toBe(false);
      expect(narrow.dueScrolls).toBe(false);
      expect(narrow.rowsClipped).toBe(false);
      expect(narrow.actionsClipped).toBe(false);

      await employee.setViewportSize({ width: 1920, height: 1080 });
      await expect
        .poll(async () => (await homeMetrics(employee)).mainWidth)
        .toBeCloseTo(1920, 0);
      const wide = await homeMetrics(employee);
      // Full-width: the content fills the viewport, the type stays at the 1440
      // design size, and the cards grow with the full-bleed grid.
      expect(wide.mainWidth).toBeCloseTo(1920, 0);
      expect(wide.mainLeft).toBeCloseTo(0, 0);
      expect(wide.titleFont).toBeCloseTo(narrow.titleFont, 2);
      expect(wide.cardWidth).toBeGreaterThan(narrow.cardWidth);
      expect(wide.headerHeight).toBe(56);
      expect(wide.pageScrolls).toBe(false);
      expect(wide.rootClips).toBe(false);
      expect(wide.dueScrolls).toBe(false);
      expect(wide.rowsClipped).toBe(false);
      expect(wide.actionsClipped).toBe(false);

      await employee.setViewportSize({ width: 1440, height: 950 });
      await expect
        .poll(async () => (await homeMetrics(employee)).mainWidth)
        .toBeCloseTo(1440, 0);
    });

    await test.step("starting the Assessment from the home row flips it to In progress with Resume", async () => {
      const card = employee.getByRole("region", { name: "Outstanding work" });
      const row = card.locator(`[data-home-row="${assessmentId}"]`);
      await row.getByRole("link", { name: `Start ${assessmentName}` }).click();
      // No Attempt overview: Start resolves straight into Question 1 of Attempt 1.
      await expect(employee).toHaveURL(
        new RegExp(`/employee/questions/${MCQ_KEY}\\?assessmentId=${assessmentId}&attempt=1$`),
        { timeout: 60_000 },
      );
      await expect(employee.getByRole("heading", { name: MCQ_TITLE })).toBeVisible();

      await employee.getByRole("link", { name: "Employee home", exact: true }).click();
      await expect(employee).toHaveURL(/\/employee$/);
      const homeRow = card.locator(`[data-home-row="${assessmentId}"]`);
      await expect(homeRow).toHaveAttribute("data-home-state", "in_progress");
      await expect(homeRow).toContainText("In progress");
      await expect(homeRow).toContainText("Assessment");
      await expect(homeRow).not.toContainText("Questions");
      await expect(homeRow).not.toContainText("Attempts");
      await expect(homeRow.locator("[data-due-date]")).toHaveText("Due 3 days ago");
      const resume = homeRow.getByRole("link", { name: `Resume ${assessmentName}` });
      await expect(resume).toBeVisible();
      await expect(resume).toHaveAttribute(
        "href",
        new RegExp(`^/employee/(assessments/${assessmentId}|questions/${MCQ_KEY})`),
      );
      await expect(
        employee.getByRole("link", { name: "Resume assessment", exact: true }),
      ).toHaveCount(0);
      // The simplified status strip still counts outstanding only — never the old
      // "in progress" wording.
      const status = employee.locator("[data-home-status]");
      await expect(status).toHaveAttribute("data-home-status", "outstanding");
      await expect(status).toContainText("1 Assessment outstanding");
      await expect(status).not.toContainText("in progress");
    });

    await test.step("finishing and submitting Attempt 1 shows Completed with Final Score, source Attempt and View report", async () => {
      const card = employee.getByRole("region", { name: "Outstanding work" });
      await card
        .locator(`[data-home-row="${assessmentId}"]`)
        .getByRole("link", { name: `Resume ${assessmentName}` })
        .click();
      await expect(employee).toHaveURL(
        new RegExp(`/employee/questions/${MCQ_KEY}\\?assessmentId=${assessmentId}&attempt=1$`),
        { timeout: 60_000 },
      );
      await expect(employee.getByRole("heading", { name: MCQ_TITLE })).toBeVisible();

      // The seeded Multiple-choice Question's correct answer is option B.
      await employee.getByRole("button", { name: /^B\b/ }).click();
      const submit = employee.getByRole("button", { name: "Submit assessment", exact: true });
      await expect(submit).toBeEnabled();
      await submit.click();
      await expect(employee).toHaveURL(
        new RegExp(`/employee/assessments/${assessmentId}/result\\?attempt=1$`),
        { timeout: 60_000 },
      );
      await expect(employee.getByRole("heading", { name: "Assessment report", level: 1 })).toBeVisible();
      await employee.getByRole("link", { name: "Back to home", exact: true }).click();
      await expect(employee).toHaveURL(/\/employee$/);

      const row = employee
        .getByRole("region", { name: "Outstanding work" })
        .locator(`[data-home-row="${assessmentId}"]`);
      await expect(row).toHaveCount(1);
      await expect(row).toHaveAttribute("data-home-state", "completed");
      await expect(row).toContainText("Completed");
      await expect(row).toContainText(
        /Assessment · Completed \d{1,2} [A-Z][a-z]{2} \d{4} · Final Score 100 · from Attempt 1/,
      );
      await expect(row).not.toContainText("Questions");
      await expect(row).not.toContainText("Attempts");
      await expect(row.getByRole("link", { name: /^(Start|Resume)\b/ })).toHaveCount(0);
      await expect(
        row.getByRole("link", { name: `View report for ${assessmentName}` }),
      ).toHaveAttribute("href", `/employee/assessments/${assessmentId}/result?attempt=1`);

      // Status strip names the completed Assessment and emphasises the date.
      const status = employee.locator("[data-home-status]");
      await expect(status).toHaveAttribute("data-home-status", "completed");
      await expect(status).toContainText(
        new RegExp(`${assessmentName} completed \\d{1,2} [A-Z][a-z]{2} \\d{4}`),
      );
      await expect(status.locator("b")).toHaveText(
        /^completed \d{1,2} [A-Z][a-z]{2} \d{4}$/,
      );

      // #397: the real dashboard updates on the new completed Attempt. It is an
      // MCQ-only Assessment: aggregate 100 (Fluent), no movement (first completion),
      // real peer percentiles with peer counts, a Foundational breakdown against
      // the 80 target, real Assessment progress, and an honest empty Key takeaways
      // because a Multiple choice Attempt stores no field overview/tip.
      const fluency = employee.getByRole("region", { name: "Your AI fluency" });
      await expect(fluency.getByText("Fluent", { exact: true }).first()).toBeVisible();
      await expect(
        fluency.getByRole("img", { name: "AI fluency 100 out of 100, Fluent level." }),
      ).toBeVisible();
      await expect(fluency.getByText("First completed Assessment")).toBeVisible();
      await expect(fluency.getByText(/percentile/).first()).toBeVisible();
      await expect(fluency.getByText(/peers?$/).first()).toBeVisible();
      const breakdown = employee.getByRole("region", { name: "Score breakdown" });
      await expect(breakdown.getByText("Foundational AI Skills", { exact: true })).toBeVisible();
      await expect(breakdown.getByText("Your score", { exact: true })).toBeVisible();
      await expect(breakdown.getByText(/above target/).first()).toBeVisible();
      const progress = employee.getByRole("region", { name: "Learning progress" });
      await expect(
        progress.getByRole("img", { name: "Foundational AI Skills: 1 of 1 completed" }),
      ).toBeVisible();
      const takeaways = employee.getByRole("region", { name: "Key takeaways" });
      await expect(takeaways.getByText("No feedback yet")).toBeVisible();

      // With nothing outstanding the report is reachable from the row's own
      // View report action (no duplicated head action) and the All Assessments
      // link targets the Completed tab; Retake/New attempt stays off.
      await expect(
        employee.getByRole("link", { name: "View report", exact: true }),
      ).toHaveCount(0);
      await expect(
        employee.getByRole("link", { name: /All Assessments/ }),
      ).toHaveAttribute("href", COMPLETED_TAB);
      expect(await card.innerText()).not.toMatch(/\bRetake\b/);
      expect(await card.innerText()).not.toMatch(/\bNew attempt\b/);
      await expect(employee.locator('a[href^="/sessions/"]')).toHaveCount(0);
    });

    await test.step("an employee with nothing delivered sees the empty state and its Outstanding-tab actions", async () => {
      // A fresh Business employee created after every published snapshot has no
      // delivered Assessment (the dedicated Assessment names one employee only).
      const inviteUrl = await createEmployee(admin, {
        name: emptyName,
        email: emptyEmail,
        functionName: "Business",
        department: "Finance",
      });
      await redeemAndSignIn(emptyEmployee, inviteUrl, emptyEmail);

      await expect(
        emptyEmployee.getByRole("heading", {
          name: `Welcome back, ${emptyName.split(" ")[0]}`,
        }),
      ).toBeVisible();
      await expect(emptyEmployee.getByText(/^PwC Hong Kong · Finance, Business$/)).toBeVisible();

      const card = emptyEmployee.getByRole("region", { name: "Outstanding work" });
      await expect(card).toBeVisible();
      await expect(card.locator("[data-home-row]")).toHaveCount(0);
      await expect(card.getByText("No Assessments outstanding", { exact: true })).toBeVisible();
      await expect(card.getByRole("link", { name: "All Assessments →" })).toHaveAttribute(
        "href",
        OUTSTANDING_TAB,
      );
      await expect(card.getByRole("link", { name: "View Assessments →" })).toHaveAttribute(
        "href",
        OUTSTANDING_TAB,
      );
      await expect(emptyEmployee.locator("[data-home-status]")).toHaveAttribute(
        "data-home-status",
        "empty",
      );
      await expect(emptyEmployee.locator("[data-home-status]")).toContainText(
        "No Assessments outstanding",
      );
      // No duplicated head action: the empty state's View Assessments → link is
      // inside the Outstanding work card.
      await expect(
        emptyEmployee.getByRole("link", { name: "View Assessments", exact: true }),
      ).toHaveCount(0);

      const primary = emptyEmployee.getByRole("navigation", { name: "Primary" });
      await expect(primary.getByRole("link", { name: "Assessments", exact: true })).toHaveAttribute(
        "href",
        "/employee/assessments",
      );
      await expect(
        emptyEmployee.getByRole("link", { name: "Continue learning", exact: true }),
      ).toHaveCount(0);
      await expect(
        emptyEmployee.getByRole("link", { name: "Start assessment", exact: true }),
      ).toHaveCount(0);
      const emptyText = await emptyEmployee.locator("body").innerText();
      expect(emptyText).not.toMatch(/\bdemo\b/i);
      expect(emptyText).not.toMatch(/\bRetake\b/);
    });
  } finally {
    await employeeContext.close();
    await emptyContext.close();
    await adminContext.close();
  }
});
