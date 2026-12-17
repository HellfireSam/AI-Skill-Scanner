import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { expectAnswerKeyReport } from "./support/answer-key-report";
import { expectSimpleAnswerKeySurface } from "./support/answer-key-session";

/**
 * Employee Assessment delivery (#336) on the Assessment-level Attempt model
 * (refined T-20261214-006 UI).
 *
 * The pilot stack seeds the published Assessment **Incident response
 * essentials** (IT Function, the deterministic Multiple choice Question)
 * through the normal publish seam. This journey:
 *
 * 1. invites an IT employee and republishes that Assessment so its frozen
 *    Examinee snapshot includes the new account (delivery is frozen at publish);
 * 2. checks the employee home's live **Upcoming Assessments**: the delivered
 *    Assessment's simplified row (status marker + name only, no Assessment
 *    meta, due date, Question or Attempt counts), its Start action, the shared
 *    nav and a page head without duplicated action buttons;
 * 3. starts Attempt 1 from the home Upcoming Assessments row and lands straight on
 *    Question 1 of 1 — the entry links resolve directly into the Question (no
 *    Attempt overview). The session header owns Employee home and the one Time
 *    remaining clock; the Attempt band keeps Question 1 of 1 and Exit assessment
 *    (no Assessment name or Attempt position); the Multiple choice Question renders the
 *    simple answer-key card (#422), with no rail, Materials, Expected output or
 *    Brief/Materials header controls;
 * 4. finishing the Question posts `assessmentId` and `attempt` on the Session
 *    start, the last-Question Submit confirmation opens the per-Attempt
 *    Assessment report, and the Final Score/context reach the home and the
 *    Assessments list — the 1-Attempt policy is exhausted and the start API
 *    refuses another Attempt;
 * 5. the admin's Session register still finds the employee's Session and its
 *    Session details carry the employee's Department and Job title.
 *
 * It runs against the shared pilot stack; every account it creates is fresh,
 * and the republished seeded Assessment is the one the seed already delivers to
 * the IT Function.
 */

const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL?.trim() || "admin@hk.pwc.com";
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD || "admin";

const ASSESSMENT_NAME = "Incident response essentials";
const MCQ_KEY = "it-json-incident-extraction";
const MCQ_TITLE = "JSON incident extraction prompt";
const EMPLOYEE_PASSWORD = "assessment-employee-password";
const EMPLOYEE_JOB_TITLE = "Senior Consultant";
const EMPLOYEE_FUNCTION = "IT";
const EMPLOYEE_DEPARTMENT = "IT Service Desk";

test.use({ viewport: { width: 1440, height: 950 } });

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function signIn(page: Page, email: string, password: string, landing: RegExp): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(landing, { timeout: 120_000 });
}

test("employee Assessments delivery: home, direct Question, Assessment report, updated home, list and refusal (#336)", async ({
  browser,
}) => {
  test.setTimeout(420_000);
  const baseURL = test.info().project.use.baseURL;
  const adminContext = await browser.newContext({ baseURL });
  const admin = await adminContext.newPage();
  const employeeContext = await browser.newContext({ baseURL });
  const employee = await employeeContext.newPage();
  const stamp = `${Date.now()}.${Math.random().toString(16).slice(2, 8)}`;
  const employeeEmail = `assessment.${stamp}@hk.pwc.com`;
  const employeeName = `Assessment Examiner ${stamp}`;

  try {
    await test.step("admin signs in, invites an IT employee and republishes the seeded Assessment", async () => {
      await signIn(admin, ADMIN_EMAIL, ADMIN_PASSWORD, /\/admin\/dashboard$/);

      await admin.goto("/admin/people");
      await admin.getByRole("button", { name: "New account", exact: true }).click();
      await admin.getByLabel("Name").fill(employeeName);
      await admin.getByLabel("Email").fill(employeeEmail);
      await admin.getByLabel("Job title").fill(EMPLOYEE_JOB_TITLE);
      await admin.locator("#employee-access-drawer").getByLabel("Function").selectOption({ label: EMPLOYEE_FUNCTION });
      await admin.locator("#employee-access-drawer").getByLabel("Department").selectOption({ label: EMPLOYEE_DEPARTMENT });
      await admin.getByRole("button", { name: "Create account & invite" }).click();
      const inviteLink = admin.locator("code").filter({ hasText: "/invite/" }).first();
      await expect(inviteLink).toBeVisible();
      const inviteUrl = (await inviteLink.textContent())?.trim();
      expect(inviteUrl).toBeTruthy();

      // Publishing is the freeze point, so the employee must exist before the
      // snapshot that will deliver to them is written.
      await admin.goto("/admin/assessments");
      await admin.getByRole("link", { name: ASSESSMENT_NAME, exact: true }).click();
      const sections = admin.getByRole("tablist", { name: "Assessment sections" });
      // #393: delivery is by explicit named Examinee, so add the new IT account
      // before publishing the snapshot that will deliver to them.
      await sections.getByRole("tab", { name: "Examinees", exact: true }).click();
      await admin.getByLabel("Search the directory").fill(employeeEmail);
      await admin
        .getByRole("list", { name: "Search results" })
        .getByRole("button", { name: "Add", exact: true })
        .click();
      await admin.getByRole("button", { name: "Save draft" }).first().click();
      await expect(admin.getByText("Saved just now")).toBeVisible();
      await sections.getByRole("tab", { name: "Publish", exact: true }).click();
      // The seeded Assessment is already published under version 1; publishing
      // again appends a new frozen version that includes the new account.
      const publish = admin.getByRole("button", { name: /^Publish (new version|assessment)$/ });
      await expect(publish).toBeEnabled();
      await publish.click();
      await expect(admin.getByText(/Published as version/)).toBeVisible();
      await admin.reload();
      await expect(admin.getByText(/Published · version/)).toBeVisible();

      // Redeem the invite out of band, exactly as an employee would.
      await employee.goto(inviteUrl!);
      await employee.locator('input[name="password"]').fill(EMPLOYEE_PASSWORD);
      await employee.locator('input[name="confirm"]').fill(EMPLOYEE_PASSWORD);
      await employee.getByRole("button", { name: "Set password" }).click();
      await expect(employee).toHaveURL(/\/login\?invited=1/);
      await signIn(employee, employeeEmail, EMPLOYEE_PASSWORD, /\/employee$/);
      await expect(employee).toHaveURL(/\/employee$/);
    });

    let assessmentId = 0;

    await test.step("the employee home shows the delivered Assessment as simplified outstanding work", async () => {
      await expect(employee.getByRole("heading", { name: /^Welcome back, / })).toBeVisible();
      await expect(
        employee.getByText(new RegExp(`PwC Hong Kong · ${EMPLOYEE_DEPARTMENT}, ${EMPLOYEE_FUNCTION}`)),
      ).toBeVisible();

      // The shared 56px employee header: Dashboard, Assessments and Course
      // Library; no Insights.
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
      ).toHaveAttribute("href", "/employee/course-library");
      await expect(primary.getByText("Insights", { exact: true })).toHaveCount(0);

      const card = employee.getByRole("region", { name: "Upcoming Assessments" });
      await expect(card).toBeVisible();
      const row = card.locator("[data-home-row]").filter({ hasText: ASSESSMENT_NAME });
      await expect(row).toHaveCount(1);
      await expect(row).toHaveAttribute("data-home-state", "not_started");
      await expect(row).toContainText("Not started");
      // The revised upcoming row carries no Assessment meta or counts.
      await expect(row).not.toContainText("Assessment");
      await expect(row).not.toContainText("Due");
      await expect(row).not.toContainText("Questions");
      await expect(row).not.toContainText("Attempts");
      await expect(row.locator("[data-questions-done]")).toHaveCount(0);
      await expect(row.locator("[data-attempts-used]")).toHaveCount(0);

      const rowId = await row.getAttribute("data-home-row");
      expect(rowId).toBeTruthy();
      assessmentId = Number(rowId);
      expect(Number.isInteger(assessmentId) && assessmentId > 0).toBe(true);

      // The row's Start action resolves into the Attempt journey (entry route or
      // the direct Question route).
      await expect(row.getByRole("link", { name: /^Start\b/ })).toBeVisible();
      await expect(row.getByRole("link", { name: /^Resume\b/ })).toHaveCount(0);

      // The page head has no duplicated actions: Course Library is in the shared
      // navigation and Start lives on the Upcoming Assessments row.
      await expect(
        employee.getByRole("link", { name: "Continue learning", exact: true }),
      ).toHaveCount(0);
      await expect(
        employee.getByRole("link", { name: "Start assessment", exact: true }),
      ).toHaveCount(0);
      await expect(employee.locator('a[href^="/sessions/"]')).toHaveCount(0);
      const homeText = await employee.locator("body").innerText();
      expect(homeText).not.toMatch(/\bdemo\b/i);
      expect(homeText).not.toContain("Assessment result");
      expect(homeText).not.toMatch(/highest counts|average counts/i);
    });

    await test.step("starting the Attempt enters directly at Question 1 and the Session start posts assessmentId + attempt", async () => {
      await employee
        .getByRole("region", { name: "Upcoming Assessments" })
        .locator(`[data-home-row="${assessmentId}"]`)
        .getByRole("link", { name: /^Start\b/ })
        .click();
      await expect(employee).toHaveURL(
        new RegExp(`/employee/questions/${MCQ_KEY}\\?assessmentId=${assessmentId}&attempt=1$`),
        { timeout: 30_000 },
      );

      // No Attempt overview: the entry resolves straight into the Question.
      await expect(employee.getByText("Attempt overview")).toHaveCount(0);
      await expect(employee.getByRole("button", { name: "Start assessment", exact: true })).toHaveCount(
        0,
      );

      // The session header owns Employee home and the one Time remaining clock.
      await expect(employee.getByRole("heading", { name: MCQ_TITLE })).toBeVisible();
      await expect(
        employee.getByRole("link", { name: "Employee home", exact: true }),
      ).toHaveAttribute("href", "/employee");
      await expect(employee.getByText("Time remaining", { exact: true })).toHaveCount(1);
      await expect(employee.locator("[data-attempt-clock]")).toHaveText(/^\d+:\d{2}$/);

      // The Attempt band keeps the Question position and Exit assessment
      // (button, not an Exit link; no clock; no Previous question; no Assessment
      // name or Attempt position).
      const shell = employee.locator("[data-attempt-shell]");
      await expect(shell).toBeVisible();
      await expect(shell).toContainText("Question 1 of 1");
      await expect(shell).not.toContainText(ASSESSMENT_NAME);
      await expect(shell).not.toContainText("Attempt 1 of 1");
      await expect(shell.getByText("Assessment", { exact: true })).toHaveCount(0);
      await expect(shell.getByRole("button", { name: "Exit assessment", exact: true })).toBeVisible();
      await expect(shell.getByRole("link", { name: "Exit", exact: true })).toHaveCount(0);
      await expect(shell.locator("[data-attempt-clock]")).toHaveCount(0);
      // The MCQ quiz band carries Previous/Next arrows, both inert on a single-Question Assessment.
      await expect(shell.getByRole("button", { name: "Previous question" })).toBeDisabled();
      await expect(shell.getByRole("button", { name: "Next question" })).toBeDisabled();

      // The Multiple choice Question renders the simple single-column answer-key
      // card (#422): no rail, Materials viewer, Expected output or header controls.
      await expectSimpleAnswerKeySurface(employee);

      // The Submit assessment starts the Session, records the answer and submits
      // the whole Attempt; the body carries the Assessment and its Attempt number.
      const sessionRequest = employee.waitForRequest(
        (request) => request.url().endsWith("/api/sessions") && request.method() === "POST",
      );
      // Option B is the seeded correct prompt: the score below is deterministic.
      await employee.getByRole("button", { name: /^B\b/ }).click();
      await expect(employee.getByRole("button", { name: "Submit & evaluate" })).toHaveCount(0);
      await expect(employee.getByRole("dialog", { name: `Submit ${ASSESSMENT_NAME}?` })).toHaveCount(0);
      await expect(employee.locator('a[href^="/sessions/"]')).toHaveCount(0);
      await expect(employee.locator('a[href*="/result"]')).toHaveCount(0);
      for (const absent of [
        "Final Score",
        "This Attempt's overall score",
        "Your learner label",
        "Result breakdown",
        "What you did well",
        "What to work on",
        "Measurement certificate",
        "Weighted total",
      ]) {
        await expect(employee.getByText(absent)).toHaveCount(0);
      }
      const submit = employee.getByRole("button", { name: "Submit assessment", exact: true });
      await expect(submit).toBeEnabled();
      await submit.click();
      const startBody = (await sessionRequest).postDataJSON() as {
        questionKey?: string;
        assessmentId?: unknown;
        attempt?: unknown;
      };
      expect(startBody.questionKey).toBe(MCQ_KEY);
      expect(startBody.assessmentId).toBe(assessmentId);
      expect(startBody.attempt).toBe(1);
      await expect(employee).toHaveURL(
        new RegExp(`/employee/assessments/${assessmentId}/result\\?attempt=1$`),
        { timeout: 60_000 },
      );
    });

    await test.step("the per-Attempt report opens and the Final Score reaches the home", async () => {
      await expect(employee.getByRole("heading", { name: "Assessment report", level: 1 })).toBeVisible();
      await expect(
        employee.getByText("Attempt 1 of 1 · average score · Final Score 100"),
      ).toBeVisible();
      await expect(
        employee.getByText(new RegExp(`^${escapeRegExp(ASSESSMENT_NAME)} · Attempt 1 of 1 · Completed `)),
      ).toBeVisible();
      await expect(
        employee.getByRole("img", { name: "This Attempt's overall score 100.0 out of 100" }),
      ).toBeVisible();

      // The one-card answer-key report: the Fluent label with all four
      // definitions, the peer fallback below the wheel and the three Foundational
      // AI Skills Next steps; no Recommended courses or per-Question heading.
      await expectAnswerKeyReport(employee, "Fluent");
      await expect(employee.getByText("Assessment comparison", { exact: true })).toBeVisible();
      await expect(
        employee.getByText(
          "No peer attempts yet. The peer average and percentile appear once another employee has submitted this Assessment.",
        ),
      ).toBeVisible();

      // The report's Attempts selector and actions: Back to home + Return to
      // Assessments only (its tab follows the state); no View Attempts, no Retake.
      const attempts = employee.getByRole("group", { name: "Attempts" });
      await expect(attempts).toBeVisible();
      const attempt1 = attempts.getByRole("link", { name: /^Attempt 1\b/ });
      await expect(attempt1).toHaveAttribute("aria-pressed", "true");
      await expect(attempt1).toHaveAttribute(
        "href",
        `/employee/assessments/${assessmentId}/result?attempt=1`,
      );
      await expect(employee.getByRole("link", { name: "Back to home", exact: true })).toHaveAttribute(
        "href",
        "/employee",
      );
      await expect(
        employee.getByRole("link", { name: "Return to Assessments", exact: true }),
      ).toHaveAttribute("href", "/employee/assessments?tab=completed");
      await expect(employee.getByRole("link", { name: /View Attempts/i })).toHaveCount(0);
      await expect(employee.getByRole("link", { name: /Retake|New attempt/i })).toHaveCount(0);
      await expect(employee.getByRole("button", { name: /Retake|New attempt/i })).toHaveCount(0);
      const reportText = await employee.locator("body").innerText();
      expect(reportText).not.toMatch(/\bdemo\b/i);
      expect(reportText).not.toContain("Assessment result");
      expect(reportText).not.toMatch(/highest counts|average counts/i);
      await expect(employee.locator('a[href^="/sessions/"]')).toHaveCount(0);

      await employee.getByRole("link", { name: "Back to home", exact: true }).click();
      await expect(employee).toHaveURL(/\/employee$/);
      // T-20261217-001: completed rows are no longer shown on the home; the
      // Upcoming Assessments card shows its all-clear state and the report is on
      // the Assessments list. With only the completed result left, its All
      // Assessments link follows the home state to the Completed tab.
      const card = employee.getByRole("region", { name: "Upcoming Assessments" });
      await expect(card.locator(`[data-home-row="${assessmentId}"]`)).toHaveCount(0);
      await expect(card.getByText("No Assessments outstanding", { exact: true })).toBeVisible();
      await expect(card.getByRole("link", { name: /All Assessments/ })).toHaveAttribute(
        "href",
        "/employee/assessments?tab=completed",
      );
      await expect(card.getByRole("link", { name: /^View report\b/ })).toHaveCount(0);
      // The status strip now names the completed Assessment and its date.
      const status = employee.locator("[data-home-status]");
      await expect(status).toContainText(
        new RegExp(`${escapeRegExp(ASSESSMENT_NAME)} completed \\d{1,2} [A-Z][a-z]{2} \\d{4}`),
      );
      await expect(status).not.toContainText("outstanding");
      await expect(employee.locator('a[href^="/sessions/"]')).toHaveCount(0);
      const homeText = await employee.locator("body").innerText();
      expect(homeText).not.toMatch(/\bdemo\b/i);
      expect(homeText).not.toContain("Assessment result");
    });

    await test.step("the Assessments list shows the Completed row and the 1-Attempt policy refuses another Attempt", async () => {
      await employee
        .getByRole("navigation", { name: "Primary" })
        .getByRole("link", { name: "Assessments", exact: true })
        .click();
      await expect(employee).toHaveURL(/\/employee\/assessments$/);
      await expect(employee.getByRole("heading", { name: "Assessments", level: 1 })).toBeVisible();

      // The list opens on Outstanding; this employee has nothing outstanding, so
      // the tab shows its honest empty state and never borrows the completed row.
      const outstandingPanel = employee.getByRole("tabpanel", { name: "Outstanding", exact: true });
      await expect(outstandingPanel).toBeVisible();
      await expect(
        outstandingPanel.getByRole("heading", { name: "No Assessments in this view" }),
      ).toBeVisible();
      await expect(
        outstandingPanel.locator(`[data-assessment-row][data-assessment-id="${assessmentId}"]`),
      ).toHaveCount(0);

      await employee.getByRole("tab", { name: "Completed", exact: true }).click();
      await expect(employee).toHaveURL(/\/employee\/assessments\?tab=completed$/);
      const completedPanel = employee.getByRole("tabpanel", { name: "Completed", exact: true });
      await expect(completedPanel).toBeVisible();
      await expect(completedPanel.getByRole("table", { name: "Completed Assessments" })).toBeVisible();
      const row = completedPanel.locator(
        `[data-assessment-row][data-assessment-id="${assessmentId}"]`,
      );
      await expect(row).toHaveAttribute("data-state", "completed");
      await expect(row.locator("[data-status-cell]")).toHaveText("Completed");
      await expect(row.locator("[data-completion-date]")).toHaveText(
        /^\d{1,2} [A-Z][a-z]+ \d{4}$/,
      );
      await expect(row.locator("[data-attempts-used]")).toHaveText("1 of 1");
      await expect(row.locator("[data-time-limit]")).toHaveText("30 min");
      await expect(row.locator("[data-due-date]")).toHaveText("No due date");
      await expect(row.locator("[data-due-date]")).toHaveAttribute("data-due-status", "none");
      const finalScore = row.locator("[data-score]");
      await expect(finalScore).toHaveText(/^\d+(?:\.\d)?$/);
      await expect(finalScore).toContainText("100");
      await expect(finalScore).not.toContainText("from Attempt");
      await expect(row.getByRole("link", { name: /^View report\b/ })).toHaveAttribute(
        "href",
        `/employee/assessments/${assessmentId}/result?attempt=1`,
      );
      await expect(row.locator('[data-action="new_attempt"]')).toHaveAttribute(
        "aria-disabled",
        "true",
      );
      await expect(row.getByRole("link", { name: /^Retake\b/ })).toHaveCount(0);
      await expect(row.getByRole("button")).toHaveCount(0);
      await expect(row.locator("[data-questions-done]")).toHaveCount(0);
      await expect(employee.locator("[data-attempts-region]")).toHaveCount(0);

      const listText = await employee.locator("body").innerText();
      expect(listText).not.toMatch(/\bdemo\b/i);
      expect(listText).not.toContain("Assessment result");
      expect(listText).not.toMatch(/highest counts|average counts/i);
      await expect(employee.locator('a[href^="/sessions/"]')).toHaveCount(0);

      const refusal = await employee.evaluate(
        async ({ url }) => {
          const response = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({}),
          });
          return { status: response.status, body: (await response.json()) as Record<string, unknown> };
        },
        { url: `/api/employee/assessments/${assessmentId}/attempts` },
      );
      expect(refusal.status).toBe(409);
      expect(refusal.body.code).toBe("ATTEMPT_LIMIT_REACHED");
      expect(refusal.body.maxAttempts).toBe(1);
      expect(refusal.body.attemptsUsed).toBe(1);
    });

    await test.step("the admin Session register finds the employee's Session and its Department/Job title facts", async () => {
      await admin.goto(`/admin/questions/${MCQ_KEY}/sessions`);
      await expect(admin.getByRole("heading", { name: "Employee Sessions", exact: true })).toBeVisible();
      await expect(admin.getByRole("heading", { name: "Preview Runs", exact: true })).toBeVisible();
      // The Session register uses the shared toolbar (#416): Employee, Score,
      // Sessions, the two Finished date bounds and Sort by; state is URL-held.
      const registerToolbar = admin.getByRole("search", { name: "Session register controls" });
      await expect(registerToolbar.getByLabel("Employee")).toBeVisible();
      await expect(registerToolbar.getByLabel("Score")).toBeVisible();
      await expect(registerToolbar.getByLabel("Sessions")).toBeVisible();
      await expect(registerToolbar.getByLabel("Finished from")).toBeVisible();
      await expect(registerToolbar.getByLabel("Finished to")).toBeVisible();
      await expect(registerToolbar.getByLabel("Sort by")).toHaveValue("finished_newest");
      await registerToolbar.getByLabel("Sort by").selectOption("score");
      await expect(admin).toHaveURL(/sort=score/);
      await admin.reload();
      const restoredToolbar = admin.getByRole("search", { name: "Session register controls" });
      await expect(restoredToolbar.getByLabel("Sort by")).toHaveValue("score");
      await restoredToolbar.getByLabel("Employee").fill(employeeName);
      await restoredToolbar.getByRole("button", { name: "Search" }).click();
      await expect(admin).toHaveURL(/employee=/);
      await expect(admin.getByRole("link", { name: "Clear" })).toBeVisible();
      await admin.getByRole("link", { name: "Clear" }).click();
      await expect(admin).not.toHaveURL(/employee=/);
      const sessionRow = admin
        .locator('section[aria-label="Employee Sessions"] tbody tr')
        .filter({ hasText: employeeName })
        .first();
      await expect(sessionRow).toBeVisible();
      await sessionRow.getByRole("link", { name: /^Open report for / }).click();
      await expect(admin).toHaveURL(/\/sessions\/\d+$/);

      // The admin Session report keeps the per-Question evidence, including the
      // employee's authored Job title and their Department under the Function.
      await admin.getByRole("tab", { name: "Session details" }).click();
      const jobTitleRow = admin.locator(".kv-row").filter({ hasText: "Job title" });
      await expect(jobTitleRow.getByText(EMPLOYEE_JOB_TITLE, { exact: true })).toBeVisible();
      const departmentRow = admin.locator(".kv-row").filter({ hasText: "Department" });
      await expect(departmentRow.getByText(EMPLOYEE_DEPARTMENT, { exact: true })).toBeVisible();
    });
  } finally {
    await adminContext.close();
    await employeeContext.close();
  }
});
