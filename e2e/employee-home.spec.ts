import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { addExamineeInBuilder, createDraftAssessment, createOwnedMcqQuestion, selectedExamineesRows } from "./support/owned-questions";

/**
 * Browser coverage for the revised Employee home (T-20261217-001 revision of
 * #345; settled T-20261214-006 refined UI; full-width at all viewports).
 *
 * Against the seeded pilot stack:
 *
 * 1. an admin creates a fresh **IT** employee and a dedicated one-Question
 *    Multiple-choice Assessment delivered to that employee by name, with a past
 *    display-only due date and 2 Attempts — the fresh employee was created after
 *    every published snapshot, so the home has exactly this one delivered
 *    Assessment;
 * 2. the employee signs in to the home: real identity, the shared header chrome
 *    (Dashboard, Assessments, Course Library, no Insights, orange top-nav
 *    underline), the revised five-card dashboard (Your AI Fluency Score,
 *    Learning progress, Key takeaways with Next Steps, Upcoming Assessments,
 *    Your Performance) with honest empty states and no static course counters;
 * 3. the Upcoming Assessments row carries only the status, title and Start
 *    action (no due-date or Assessment meta, no Question/Attempt counts, no
 *    Retake and no per-Question report link); the page head carries no action;
 * 4. starting the Assessment flips the row to `In progress` with Resume; one
 *    completed Attempt removes it from Upcoming Assessments (completed rows are
 *    not shown on the home), the status strip names the completed Assessment,
 *    and the dashboard updates with the real AI Fluency Score, label
 *    descriptions, Your Performance, Assessment progress and Key takeaways'
 *    Next Steps courses;
 * 5. the home fits the single screen at 1440×900 (no page scroll, no clipped
 *    row/action), stays full-bleed at 1920×1080, and fits 1280×800, 1366×768,
 *    1440×790 and 1390×720 without a page scroll; the shared 56px header stays
 *    fixed;
 * 6. a fresh **Business** employee (created after every published snapshot) has
 *    nothing delivered and sees the empty states, whose All Assessments and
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
  await admin.getByRole("button", { name: "New account", exact: true }).click();
  await admin.getByLabel("Name").fill(input.name);
  await admin.getByLabel("Email").fill(input.email);
  await admin.getByLabel("Job title").fill(EMPLOYEE_JOB_TITLE);
  await admin.locator("#employee-access-drawer").getByLabel("Function").selectOption({ label: input.functionName });
  await admin.locator("#employee-access-drawer").getByLabel("Department").selectOption({ label: input.department });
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
 * Creates a dedicated Assessment delivered to one named employee: one owned
 * Multiple-choice Question, a display-only due date and the given Attempt
 * maximum. Returns its id.
 */
async function createDedicatedAssessment(
  admin: Page,
  input: {
    name: string;
    dueDate: string;
    examineeEmail: string;
    maxAttempts: number;
    type?: "Foundational AI Skills" | "Using AI Skills" | "Building AI Skills";
    questionTitle?: string;
  },
): Promise<number> {
  const assessmentId = await createDraftAssessment(admin, input.name);

  const sections = admin.getByRole("tablist", { name: "Assessment sections" });

  // Details: the display-only due date and, when requested, the Assessment type.
  if (input.type !== undefined) {
    await admin.getByLabel("Assessment type").selectOption({ label: input.type });
  }
  await admin.getByLabel("Due date").fill(input.dueDate);
  await admin.getByRole("button", { name: "Save draft" }).first().click();
  await expect(admin.getByText("Saved just now")).toBeVisible();

  // Questions: a fresh owned Multiple choice Question (#394) with option B correct.
  MCQ_KEY = await createOwnedMcqQuestion(admin, {
    assessmentId,
    title: input.questionTitle ?? MCQ_TITLE,
    correct: "B",
  });
  await admin.reload();
  await admin.getByRole("tablist", { name: "Assessment sections" }).getByRole("tab", { name: "Questions", exact: true }).click();
  await expect(
    admin.getByRole("list", { name: "Ordered Questions" }).getByRole("listitem"),
  ).toHaveCount(1);
  await admin.getByRole("button", { name: "Save draft" }).first().click();
  await expect(admin.getByText("Saved just now")).toBeVisible();

  // Examinees: deliver by name only, so the Assessment reaches this employee alone.
  await sections.getByRole("tab", { name: "Examinees", exact: true }).click();
  await addExamineeInBuilder(admin, input.examineeEmail);
  await expect(selectedExamineesRows(admin)).toHaveCount(1);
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
    const due = card?.querySelector<HTMLElement>("[data-home-due]");
    const rows = [...document.querySelectorAll("[data-home-row]")];
    const cards = [...document.querySelectorAll("section[aria-labelledby]")];
    return {
      titleFont: title ? parseFloat(getComputedStyle(title).fontSize) : 0,
      headerHeight: headerInner ? headerInner.getBoundingClientRect().height : 0,
      cardWidth: card ? card.getBoundingClientRect().width : 0,
      mainWidth: mainRect ? mainRect.width : 0,
      mainLeft: mainRect ? mainRect.left : 0,
      pageScrolls: document.documentElement.scrollHeight > window.innerHeight + 0.5,
      rootClips: root ? root.scrollHeight > root.clientHeight + 1 : false,
      dueScrolls: due ? due.scrollHeight > due.clientHeight + 1 : false,
      dueOverflowY: due ? getComputedStyle(due).overflowY : "",
      dueFocusable: due ? due.tabIndex >= 0 : false,
      cardsInViewport: cards.every((entry) => {
        const rect = entry.getBoundingClientRect();
        return (
          rect.top >= -0.5 &&
          rect.bottom <= window.innerHeight + 0.5 &&
          rect.left >= -0.5 &&
          rect.right <= window.innerWidth + 0.5
        );
      }),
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

test("employee home: revised dashboard, upcoming rows, live states, nav, sizing and empty state (T-20261217-001)", async ({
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

      // The revised five cards (T-20261217-001): AI Fluency Score, Learning
      // progress, Key takeaways (three columns), Upcoming Assessments and Your
      // Performance.
      for (const card of [
        "Your AI Fluency Score",
        "Learning progress",
        "Key takeaways",
        "Upcoming Assessments",
        "Your Performance",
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
      const fluency = employee.getByRole("region", { name: "Your AI Fluency Score" });
      await expect(fluency.getByText("No completed Assessments yet")).toBeVisible();
      await expect(fluency.getByRole("img", { name: /AI fluency 78/ })).toHaveCount(0);
      const breakdown = employee.getByRole("region", { name: "Your Performance" });
      await expect(breakdown.getByText("No scores yet")).toBeVisible();
      const takeaways = employee.getByRole("region", { name: "Key takeaways" });
      await expect(takeaways.getByText("No feedback yet")).toBeVisible();

      // Learning progress: the Assessment journey is real (one Foundational
      // Assessment delivered, none completed); the course counter and its meta
      // line are gone, and Upcoming Assessments counts the outstanding rows.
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
      await expect(progress.getByText("Your course journey", { exact: true })).toHaveCount(0);
      await expect(progress.getByText("Courses completed", { exact: true })).toHaveCount(0);
      await expect(progress.getByText("Outstanding", { exact: true })).toHaveCount(0);
      await expect(
        progress.getByText("Upcoming Assessments", { exact: true }).locator("..").getByText("1", { exact: true }),
      ).toBeVisible();
      await expect(
        progress.getByText("Assessments completed", { exact: true }).locator("..").getByText("0", { exact: true }),
      ).toBeVisible();
      await expect(progress.getByText(/\bof 10 in the library\b|\b2 courses\b/)).toHaveCount(0);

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
      // navigation and the next actions live on the Upcoming Assessments rows.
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

    await test.step("the Upcoming Assessments row carries the status, title and Start only — no meta, counts or Retake", async () => {
      const card = employee.getByRole("region", { name: "Upcoming Assessments" });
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
      // The revised row carries the status, title and action only: no
      // Assessment meta, due-date line or Question/Attempt counts.
      await expect(row).not.toContainText("Assessment");
      await expect(row).not.toContainText("Due");
      await expect(row).not.toContainText("Questions");
      await expect(row).not.toContainText("Attempts");
      await expect(row.locator("[data-questions-done]")).toHaveCount(0);
      await expect(row.locator("[data-attempts-used]")).toHaveCount(0);
      await expect(row.locator("[data-due-date]")).toHaveCount(0);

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
      // #414 reserves the vertical scrollbar gutter on the root, so the content
      // width is the window width minus that gutter (the body's border-box
      // width, which the full-bleed main fills). Measure it rather than assuming
      // the bare viewport.
      const layoutWidth = () =>
        employee.evaluate(() => document.body.getBoundingClientRect().width);

      await employee.setViewportSize({ width: 1440, height: 900 });
      const narrow = await homeMetrics(employee);
      expect(narrow.headerHeight).toBe(56);
      expect(narrow.mainWidth).toBeCloseTo(await layoutWidth(), 0);
      expect(narrow.pageScrolls).toBe(false);
      expect(narrow.rootClips).toBe(false);
      expect(narrow.dueScrolls).toBe(false);
      expect(narrow.rowsClipped).toBe(false);
      expect(narrow.actionsClipped).toBe(false);

      await employee.setViewportSize({ width: 1920, height: 1080 });
      const wideExpected = await layoutWidth();
      await expect
        .poll(async () => (await homeMetrics(employee)).mainWidth)
        .toBeCloseTo(wideExpected, 0);
      const wide = await homeMetrics(employee);
      // Full-width: the content fills the layout viewport, the type stays at the
      // 1440 design size, and the cards grow with the full-bleed grid.
      expect(wide.mainWidth).toBeCloseTo(wideExpected, 0);
      expect(wide.mainLeft).toBeCloseTo(0, 0);
      expect(wide.titleFont).toBeCloseTo(narrow.titleFont, 2);
      expect(wide.cardWidth).toBeGreaterThan(narrow.cardWidth);
      expect(wide.headerHeight).toBe(56);
      expect(wide.pageScrolls).toBe(false);
      expect(wide.rootClips).toBe(false);
      expect(wide.dueScrolls).toBe(false);
      expect(wide.rowsClipped).toBe(false);
      expect(wide.actionsClipped).toBe(false);

      // The revised dashboard also fits the smaller desktop canvases without a
      // page scroll: 1280×800, 1366×768, the 1440×790 and 1390×720 viewer sizes.
      for (const [width, height] of [
        [1280, 800],
        [1366, 768],
        [1440, 790],
        [1390, 720],
      ] as const) {
        await employee.setViewportSize({ width, height });
        const fittedExpected = await layoutWidth();
        await expect
          .poll(async () => (await homeMetrics(employee)).mainWidth)
          .toBeCloseTo(fittedExpected, 0);
        const fitted = await homeMetrics(employee);
        expect(fitted.pageScrolls, `${width}×${height} page scroll`).toBe(false);
        expect(fitted.rootClips, `${width}×${height} root clip`).toBe(false);
        expect(fitted.dueScrolls, `${width}×${height} upcoming scroll`).toBe(false);
        expect(fitted.rowsClipped, `${width}×${height} row clip`).toBe(false);
        expect(fitted.actionsClipped, `${width}×${height} action clip`).toBe(false);
      }

      await employee.setViewportSize({ width: 1440, height: 950 });
      const finalExpected = await layoutWidth();
      await expect
        .poll(async () => (await homeMetrics(employee)).mainWidth)
        .toBeCloseTo(finalExpected, 0);
    });

    await test.step("starting the Assessment from the home row flips it to In progress with Resume", async () => {
      const card = employee.getByRole("region", { name: "Upcoming Assessments" });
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
      await expect(homeRow).not.toContainText("Assessment");
      await expect(homeRow).not.toContainText("Due");
      await expect(homeRow).not.toContainText("Questions");
      await expect(homeRow).not.toContainText("Attempts");
      await expect(homeRow.locator("[data-due-date]")).toHaveCount(0);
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

    await test.step("finishing and submitting Attempt 1 removes it from Upcoming Assessments and updates the dashboard", async () => {
      const card = employee.getByRole("region", { name: "Upcoming Assessments" });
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

      // T-20261217-001: completed rows are no longer on the home. With nothing
      // left to work on the Upcoming Assessments card shows its all-clear state,
      // and the completed report lives on the Assessments list. The card's
      // All Assessments link follows the home state, so a completed-only
      // employee lands on the Completed tab rather than an empty Outstanding one.
      await expect(card.locator(`[data-home-row="${assessmentId}"]`)).toHaveCount(0);
      await expect(card.getByText("No Assessments outstanding", { exact: true })).toBeVisible();
      await expect(card.getByRole("link", { name: /All Assessments/ })).toHaveAttribute(
        "href",
        COMPLETED_TAB,
      );
      await expect(
        card.getByRole("link", { name: `View report for ${assessmentName}` }),
      ).toHaveCount(0);
      expect(await card.innerText()).not.toMatch(/\bRetake\b/);
      expect(await card.innerText()).not.toMatch(/\bNew attempt\b/);

      // Status strip names the completed Assessment and emphasises the date.
      const status = employee.locator("[data-home-status]");
      await expect(status).toHaveAttribute("data-home-status", "completed");
      await expect(status).toContainText(
        new RegExp(`${assessmentName} completed \\d{1,2} [A-Z][a-z]{2} \\d{4}`),
      );
      await expect(status.locator("b")).toHaveText(
        /^completed \d{1,2} [A-Z][a-z]{2} \d{4}$/,
      );

      // The real dashboard updates on the new completed Attempt: AI Fluency
      // Score 100 (Fluent), the peer line reworded, no movement/percentile
      // columns, the four learner-label descriptions, Foundational progress and
      // the Foundational Next Steps courses.
      const fluency = employee.getByRole("region", { name: "Your AI Fluency Score" });
      await expect(fluency.getByText("Fluent", { exact: true }).first()).toBeVisible();
      await expect(
        fluency.getByRole("img", { name: "AI fluency 100 out of 100, Fluent level." }),
      ).toBeVisible();
      await expect(
        fluency.getByText(/^(Above \d+% of peers|No peer comparison yet)$/).first(),
      ).toBeVisible();
      await expect(fluency.getByText("First completed Assessment")).toHaveCount(0);
      await expect(fluency.getByText(/percentile/)).toHaveCount(0);
      for (const description of [
        "Knows basic AI concepts, experiments with AI tools and understands AI outputs need checking.",
        "Crafts clear, context-based prompts, knows AI's limits, and reviews AI outputs critically.",
        "Plans and evaluates AI outputs carefully, designs safe and reusable AI prompts, and builds simple workflows incorporating human oversight.",
        "Leads responsible AI projects with strong governance, data and access controls, and continually monitors AI performance.",
      ]) {
        await expect(fluency.getByText(description, { exact: true })).toBeVisible();
      }

      const breakdown = employee.getByRole("region", { name: "Your Performance" });
      await expect(breakdown.getByText("Foundational AI Skills", { exact: true })).toBeVisible();
      await expect(breakdown.getByText("Your score", { exact: true })).toBeVisible();
      await expect(breakdown.getByText("Score", { exact: true })).toBeVisible();
      await expect(breakdown.getByText("Peer average", { exact: true })).toBeVisible();
      await expect(breakdown.getByText("Your performance vs peers")).toHaveCount(0);
      await expect(breakdown.getByText(/above target|below target/)).toHaveCount(0);

      const progress = employee.getByRole("region", { name: "Learning progress" });
      await expect(
        progress.getByRole("img", { name: "Foundational AI Skills: 1 of 1 completed" }),
      ).toBeVisible();
      await expect(progress.getByText("Courses completed", { exact: true })).toHaveCount(0);
      await expect(
        progress.getByText("Upcoming Assessments", { exact: true }).locator("..").getByText("0", { exact: true }),
      ).toBeVisible();
      await expect(
        progress.getByText("Assessments completed", { exact: true }).locator("..").getByText("1", { exact: true }),
      ).toBeVisible();

      const takeaways = employee.getByRole("region", { name: "Key takeaways" });
      await expect(takeaways.getByText("No feedback yet")).toHaveCount(0);
      await expect(takeaways.getByText("What you do well", { exact: true })).toBeVisible();
      await expect(takeaways.getByText("What to improve", { exact: true })).toBeVisible();
      await expect(takeaways.getByText("Next Steps", { exact: true })).toBeVisible();
      await expect(
        takeaways.getByText("Complete an Assessment with scored feedback to see your strengths."),
      ).toBeVisible();
      await expect(
        takeaways.getByText("Complete an Assessment with scored feedback to see your improvements."),
      ).toBeVisible();
      await expect(takeaways.getByRole("link")).toHaveCount(3);
      const firstCourse = takeaways.getByRole("link", { name: /Prompting Foundations/ });
      await expect(firstCourse).toHaveAttribute(
        "href",
        "/employee/course-library#prompting-foundations",
      );
      await expect(takeaways.getByText("Prompting Foundations", { exact: true })).toBeVisible();
      await expect(
        takeaways.getByText("Prompting Foundations: Role, Task and Context", { exact: true }),
      ).toHaveCount(0);

      // No duplicated head action, no home View report and no Retake.
      await expect(
        employee.getByRole("link", { name: "View report", exact: true }),
      ).toHaveCount(0);
      await expect(employee.locator('a[href^="/sessions/"]')).toHaveCount(0);
    });

    await test.step("an employee with nothing delivered sees the empty states and the Outstanding-tab actions", async () => {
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

      const card = emptyEmployee.getByRole("region", { name: "Upcoming Assessments" });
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
      // inside the Upcoming Assessments card.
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

      // #431: an empty Upcoming card stays centred with no unnecessary scrollbar
      // at the desktop canvases.
      for (const [width, height] of [
        [1440, 900],
        [1390, 720],
      ] as const) {
        await emptyEmployee.setViewportSize({ width, height });
        await expect.poll(async () => (await homeMetrics(emptyEmployee)).dueScrolls, {
          message: `${width}×${height} empty Upcoming list should not scroll`,
        }).toBe(false);
        const emptyMetrics = await homeMetrics(emptyEmployee);
        expect(emptyMetrics.pageScrolls, `${width}×${height} empty page scroll`).toBe(false);
        expect(emptyMetrics.rootClips, `${width}×${height} empty root clip`).toBe(false);
        expect(emptyMetrics.cardsInViewport, `${width}×${height} empty cards in viewport`).toBe(true);
      }
      await emptyEmployee.setViewportSize({ width: 1440, height: 950 });
    });
  } finally {
    await employeeContext.close();
    await emptyContext.close();
    await adminContext.close();
  }
});

/** Where the Upcoming list is scrolled and whether its first/last rows are in view. */
async function dueReach(page: Page) {
  return page.evaluate(() => {
    const due = document.querySelector<HTMLElement>("[data-home-due]");
    const rows = [...document.querySelectorAll<HTMLElement>("[data-home-row]")];
    if (!due || rows.length === 0) return null;
    const dueRect = due.getBoundingClientRect();
    const inside = (element: Element): boolean => {
      const rect = element.getBoundingClientRect();
      return rect.top >= dueRect.top - 0.5 && rect.bottom <= dueRect.bottom + 0.5;
    };
    const first = rows[0]!;
    const last = rows[rows.length - 1]!;
    const firstAction = first.querySelector("a");
    const lastAction = last.querySelector("a");
    return {
      count: rows.length,
      scrollTop: due.scrollTop,
      firstInside: inside(first),
      lastInside: inside(last),
      firstActionInside: firstAction === null ? false : inside(firstAction),
      lastActionInside: lastAction === null ? false : inside(lastAction),
    };
  });
}

/**
 * Ticket #431: the desktop dashboard stays one screen with a long Upcoming
 * Assessments list (the list is the only internal scroll region), and every
 * assessment-journey row links through to that Assessment type's Outstanding
 * Assessments.
 */
test("employee dashboard: single-screen long Upcoming list and linked assessment-journey rows (#431)", async ({
  browser,
}) => {
  test.setTimeout(600_000);
  const baseURL = test.info().project.use.baseURL;
  const adminContext = await browser.newContext({ baseURL });
  const admin = await adminContext.newPage();
  const employeeContext = await browser.newContext({ baseURL });
  const employee = await employeeContext.newPage();
  const stamp = `${Date.now()}.${Math.random().toString(16).slice(2, 8)}`;
  const employeeEmail = `home.fit.${stamp}@hk.pwc.com`;
  const employeeName = "Dashboard Fit Examiner";
  const futureDueDate = new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10);
  // [Assessment type, outstanding count, delivered count]
  const journeyCounts = [
    ["Foundational AI Skills", 7, 7],
    ["Using AI Skills", 1, 1],
    ["Building AI Skills", 0, 1],
  ] as const;

  try {
    await test.step("an admin creates a fresh employee with nine Assessments (eight outstanding and one completed Building AI Skills)", async () => {
      await signIn(admin, ADMIN_EMAIL, ADMIN_PASSWORD, /\/admin\/dashboard$/);
      const inviteUrl = await createEmployee(admin, {
        name: employeeName,
        email: employeeEmail,
        functionName: "IT",
        department: "IT Service Desk",
      });
      let buildingAssessmentId = 0;
      for (let index = 0; index < 9; index += 1) {
        const assessmentId = await createDedicatedAssessment(admin, {
          name: `Dashboard fit ${stamp} ${index + 1}`,
          dueDate: futureDueDate,
          examineeEmail: employeeEmail,
          maxAttempts: 1,
          type:
            index < 7
              ? "Foundational AI Skills"
              : index === 7
                ? "Using AI Skills"
                : "Building AI Skills",
          questionTitle: `Dashboard fit question ${index + 1}`,
        });
        if (index === 8) buildingAssessmentId = assessmentId;
      }
      await redeemAndSignIn(employee, inviteUrl, employeeEmail);

      // Complete the one Building AI Skills Assessment so that type has a
      // delivered-but-completed row and no outstanding assessments; the journey
      // row must still open the filtered empty state, never the completed row.
      const buildingRow = employee.locator(`[data-home-row="${buildingAssessmentId}"]`);
      await expect(buildingRow).toBeVisible();
      await buildingRow.getByRole("link", { name: /^Start / }).click();
      await expect(employee).toHaveURL(/\/employee\/questions\//, { timeout: 60_000 });
      await employee.getByRole("button", { name: /^B\b/ }).click();
      await employee.getByRole("button", { name: "Submit assessment", exact: true }).click();
      await expect(employee).toHaveURL(
        new RegExp(`/employee/assessments/${buildingAssessmentId}/result\\?attempt=1$`),
        { timeout: 60_000 },
      );
      await employee.getByRole("link", { name: "Back to home", exact: true }).click();
      await expect(employee).toHaveURL(/\/employee$/);
    });

    await test.step("a long Upcoming list keeps the dashboard one screen and scrolls internally across desktop canvases", async () => {
      await employee.setViewportSize({ width: 1440, height: 900 });
      await employee.goto("/employee");
      await expect(
        employee.getByRole("heading", { name: `Welcome back, ${employeeName.split(" ")[0]}` }),
      ).toBeVisible();
      const due = employee.locator("[data-home-due]");
      await expect(due).toHaveAttribute("tabindex", "0");
      await expect(due).toHaveAttribute("aria-label", "Upcoming Assessments list");

      for (const [width, height] of [
        [1440, 900],
        [1920, 1080],
        [1280, 800],
        [1366, 768],
        [1440, 790],
        [1390, 720],
      ] as const) {
        await employee.setViewportSize({ width, height });
        await expect
          .poll(async () => (await homeMetrics(employee)).dueScrolls, {
            message: `${width}×${height} should make the Upcoming list scroll internally`,
          })
          .toBe(true);
        const metrics = await homeMetrics(employee);
        expect(metrics.pageScrolls, `${width}×${height} page scroll`).toBe(false);
        expect(metrics.rootClips, `${width}×${height} root clip`).toBe(false);
        expect(metrics.cardsInViewport, `${width}×${height} cards stay in the viewport`).toBe(true);
        expect(metrics.dueOverflowY, `${width}×${height} internal scroll region`).toBe("auto");
        expect(metrics.dueFocusable, `${width}×${height} focusable scroll region`).toBe(true);
        expect(metrics.rowsClipped, `${width}×${height} row clip`).toBe(false);
        expect(metrics.actionsClipped, `${width}×${height} action clip`).toBe(false);

        // The list starts at the top (no vertical-centring trap) and reaches the
        // last row at the bottom.
        await due.evaluate((element) => {
          element.scrollTop = 0;
        });
        const top = await dueReach(employee);
        expect(top?.count, `${width}×${height} rows`).toBe(8);
        expect(top?.firstInside, `${width}×${height} first row reachable at the top`).toBe(true);
        expect(top?.firstActionInside, `${width}×${height} first action reachable`).toBe(true);

        await due.evaluate((element) => {
          element.scrollTop = element.scrollHeight;
        });
        const bottom = await dueReach(employee);
        expect(bottom?.scrollTop ?? 0, `${width}×${height} list scrolled`).toBeGreaterThan(0);
        expect(bottom?.lastInside, `${width}×${height} last row reachable at the bottom`).toBe(true);
        expect(bottom?.lastActionInside, `${width}×${height} last action reachable`).toBe(true);
      }

      // Keyboard focus and native scrolling work in the focused scroll region.
      await employee.setViewportSize({ width: 1440, height: 900 });
      await due.evaluate((element) => {
        element.scrollTop = 0;
      });
      await due.focus();
      await expect(due).toBeFocused();
      await due.press("End");
      await expect
        .poll(async () => (await dueReach(employee))?.lastInside ?? false, {
          message: "End key scrolls the last row into view",
        })
        .toBe(true);
      expect((await dueReach(employee))?.scrollTop ?? 0).toBeGreaterThan(0);

      // Below the desktop breakpoint the stacked layout keeps normal page scroll
      // and no inner scroll region.
      await employee.setViewportSize({ width: 900, height: 900 });
      await expect.poll(async () => (await homeMetrics(employee)).dueScrolls).toBe(false);
      const narrow = await homeMetrics(employee);
      expect(narrow.dueOverflowY, "stacked narrow list has no internal scroll").toBe("visible");
      expect(narrow.pageScrolls, "stacked narrow layout scrolls as a normal page").toBe(true);
      expect(narrow.rootClips, "stacked narrow layout does not clip").toBe(false);

      await employee.setViewportSize({ width: 1440, height: 950 });
      await employee.goto("/employee");
    });

    await test.step("each assessment-journey row links to its filtered Outstanding Assessments", async () => {
      await expect(employee).toHaveURL(/\/employee$/);
      for (const [type, expected, delivered] of journeyCounts) {
        const progress = employee.getByRole("region", { name: "Learning progress" });
        const link = progress.getByRole("link", {
          name: `${type}: ${delivered - expected} of ${delivered} completed — view outstanding Assessments`,
          exact: true,
        });
        await expect(link).toBeVisible();
        await expect(link).toHaveAttribute(
          "href",
          `/employee/assessments?tab=outstanding&type=${encodeURIComponent(type)}`,
        );
        await expect(
          link.locator("a, button, input, select, textarea"),
          `${type} row has no nested interactive elements`,
        ).toHaveCount(0);
        await link.focus();
        await expect(link).toBeFocused();
        // One row is activated by keyboard; the rest by click.
        if (type === "Using AI Skills") await link.press("Enter");
        else await link.click();

        await expect.poll(() => new URL(employee.url()).pathname).toBe("/employee/assessments");
        await expect.poll(() => new URL(employee.url()).searchParams.get("tab")).toBe("outstanding");
        await expect.poll(() => new URL(employee.url()).searchParams.get("type")).toBe(type);
        await expect(employee.getByRole("tab", { name: "Outstanding", exact: true })).toHaveAttribute(
          "aria-selected",
          "true",
        );
        const controls = employee.getByRole("search", { name: "Assessments list controls" });
        await expect(controls.getByLabel("Assessment type")).toHaveValue(type);
        const panel = employee.locator('[data-tab-panel="outstanding"]');
        if (expected === 0) {
          await expect(controls.getByRole("status")).toHaveText("Showing 0 of 8 assessments");
          await expect(panel.getByRole("heading", { name: "No Assessments match" })).toBeVisible();
          await expect(panel.locator('[data-empty-reason="filtered"]')).toBeVisible();
          await expect(panel.locator("[data-assessment-row]")).toHaveCount(0);
        } else {
          await expect(controls.getByRole("status")).toHaveText(`Showing ${expected} of 8 assessments`);
          const rows = panel.locator("[data-assessment-row]");
          await expect(rows).toHaveCount(expected);
          const rowTypes = await rows.evaluateAll((elements) =>
            elements.map((element) => element.getAttribute("data-assessment-type")),
          );
          expect(rowTypes.every((rowType) => rowType === type)).toBe(true);
        }

        // Browser Back returns to the dashboard.
        await employee.goBack();
        await expect(employee).toHaveURL(/\/employee$/);
        await expect(
          employee.getByRole("heading", { name: `Welcome back, ${employeeName.split(" ")[0]}` }),
        ).toBeVisible();
      }

      // On arrival the type filter remains changeable and clearable, and the URL
      // is shareable: a fresh page restores the same filtered Outstanding view.
      await employee
        .getByRole("region", { name: "Learning progress" })
        .getByRole("link", {
          name: "Foundational AI Skills: 0 of 7 completed — view outstanding Assessments",
          exact: true,
        })
        .click();
      await expect.poll(() => new URL(employee.url()).searchParams.get("type")).toBe("Foundational AI Skills");
      const controls = employee.getByRole("search", { name: "Assessments list controls" });
      const typeFacet = controls.getByLabel("Assessment type");
      const panel = employee.locator('[data-tab-panel="outstanding"]');
      await typeFacet.selectOption({ label: "All types" });
      await expect(employee).not.toHaveURL(/type=/);
      await expect(controls.getByRole("status")).toHaveText("8 assessments");
      await expect(panel.locator("[data-assessment-row]")).toHaveCount(8);
      await typeFacet.selectOption({ label: "Using AI Skills" });
      await expect.poll(() => new URL(employee.url()).searchParams.get("type")).toBe("Using AI Skills");
      await expect(controls.getByRole("status")).toHaveText("Showing 1 of 8 assessments");
      const sharedUrl = employee.url();
      const sharedPage = await employeeContext.newPage();
      try {
        await sharedPage.goto(sharedUrl);
        await expect(sharedPage.getByRole("tab", { name: "Outstanding", exact: true })).toHaveAttribute(
          "aria-selected",
          "true",
        );
        await expect(
          sharedPage.getByRole("search", { name: "Assessments list controls" }).getByLabel("Assessment type"),
        ).toHaveValue("Using AI Skills");
        await expect(
          sharedPage.getByRole("search", { name: "Assessments list controls" }).getByRole("status"),
        ).toHaveText("Showing 1 of 8 assessments");
      } finally {
        await sharedPage.close();
      }
      await typeFacet.selectOption({ label: "All types" });
      await expect(controls.getByRole("status")).toHaveText("8 assessments");
    });
  } finally {
    await employeeContext.close();
    await adminContext.close();
  }
});
