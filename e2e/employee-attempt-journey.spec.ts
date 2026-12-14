import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

/**
 * Browser coverage for the employee **Attempt journey** (#343, T-20261214-006;
 * settled decisions 1–6, 8–10 and 23–24).
 *
 * The seeded pilot stack is shared by every spec, so this journey builds its own
 * Assessment and its own employee and never depends on a seeded Assessment's
 * mutable state:
 *
 *   admin invites an IT employee → creates, saves and publishes an MCQ-only
 *     Assessment with a display-only past due date and a 2-Attempt policy
 *   → employee signs in to the employee home and enters the outstanding
 *     Assessment from the Outstanding work card
 *   → the Attempt overview shows the past due date, policy and Start; Start
 *     creates exactly one in-progress Attempt and opens Question 1 of 1
 *   → the Attempt shell shows the Assessment, Question/Attempt position, one
 *     countdown and Exit; leaving and resuming keeps the countdown running
 *   → Single-turn Expected output is visible in the rail throughout
 *   → Submit before every Question is finished is refused (ATTEMPT_INCOMPLETE)
 *   → answer the Question, land on the last-Question completion, Submit
 *     assessment and open the per-Attempt Assessment report (no per-Question
 *     report link, no Retake on the report)
 *   → return home, open the Assessments list, Retake to Attempt 2, complete it
 *   → Attempts exhausted: no Retake and the start API refuses with
 *     ATTEMPT_LIMIT_REACHED.
 *
 * The real 30-minute deadline is not waited out in the browser; the shared
 * foundation suite (`npm run test:assessment-attempts`) proves the server-side
 * lazy auto-submit and unfinished-Question zero rule, and this journey proves the
 * one clock runs across Exit/Resume and that the incomplete Submit is surfaced.
 */

const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL?.trim() || "admin@hk.pwc.com";
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD || "admin";

const MCQ_KEY = "it-json-incident-extraction";
const MCQ_TITLE = "JSON incident extraction prompt";
const EMPLOYEE_NAME = "Attempt Journey Examiner";
const EMPLOYEE_PASSWORD = "attempt-journey-employee-password";
const EMPLOYEE_JOB_TITLE = "Senior Consultant";
const EMPLOYEE_FUNCTION = "IT";
const EMPLOYEE_DEPARTMENT = "IT Service Desk";

test.use({ viewport: { width: 1440, height: 950 } });

async function signIn(page: Page, email: string, password: string, landing: RegExp): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(landing, { timeout: 120_000 });
}

function clockSeconds(label: string | null): number {
  const text = (label ?? "").trim();
  const match = /^(?:(\d+):)?(\d+):(\d{2})$/.exec(text);
  if (!match) return Number.NaN;
  // MM:SS (the pilot Assessment's 30-minute limit never reaches an hour).
  if (match[1] === undefined) return Number(match[2]) * 60 + Number(match[3]);
  return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
}

test("employee Attempt journey: start, clock, submit, report, retake and attempts exhausted", async ({
  browser,
}) => {
  test.setTimeout(360_000);
  const baseURL = test.info().project.use.baseURL;
  const adminContext = await browser.newContext({ baseURL });
  const admin = await adminContext.newPage();
  const employeeContext = await browser.newContext({ baseURL });
  const employee = await employeeContext.newPage();
  const employeeEmail = `attempt-journey.${Date.now()}.${Math.random().toString(16).slice(2, 8)}@hk.pwc.com`;
  const assessmentName = `Attempt journey ${Date.now()}`;
  let assessmentId: number | null = null;

  try {
    await test.step("admin invites an IT employee", async () => {
      await signIn(admin, ADMIN_EMAIL, ADMIN_PASSWORD, /\/admin\/dashboard$/);
      await admin.goto("/admin/people");
      await admin.getByLabel("Name").fill(EMPLOYEE_NAME);
      await admin.getByLabel("Email").fill(employeeEmail);
      await admin.getByLabel("Job title").fill(EMPLOYEE_JOB_TITLE);
      await admin.getByLabel("Function").selectOption({ label: EMPLOYEE_FUNCTION });
      await admin.getByLabel("Department").selectOption({ label: EMPLOYEE_DEPARTMENT });
      await admin.getByRole("button", { name: "Create account & invite" }).click();
      const inviteLink = admin.locator("code").filter({ hasText: "/invite/" }).first();
      await expect(inviteLink).toBeVisible();
      const inviteUrl = (await inviteLink.textContent())?.trim();
      expect(inviteUrl).toBeTruthy();

      await employee.goto(inviteUrl!);
      await employee.locator('input[name="password"]').fill(EMPLOYEE_PASSWORD);
      await employee.locator('input[name="confirm"]').fill(EMPLOYEE_PASSWORD);
      await employee.getByRole("button", { name: "Set password" }).click();
      await expect(employee).toHaveURL(/\/login\?invited=1/);
      await signIn(employee, employeeEmail, EMPLOYEE_PASSWORD, /\/employee$/);
      await expect(employee).toHaveURL(/\/employee$/);
    });

    await test.step("admin creates, saves and publishes an MCQ Assessment with a past due date and 2 Attempts", async () => {
      await admin.goto("/admin/assessments");
      await admin.getByRole("link", { name: "New assessment" }).click();
      await expect(admin.getByRole("heading", { name: "New assessment", exact: true })).toBeVisible();
      await admin.getByLabel("Name").fill(assessmentName);
      await admin.getByRole("button", { name: "Create assessment" }).click();
      await expect(admin).toHaveURL(/\/admin\/assessments\/\d+\?section=details/);
      assessmentId = Number(admin.url().match(/\/admin\/assessments\/(\d+)/)?.[1] ?? Number.NaN);
      expect(Number.isInteger(assessmentId) && assessmentId > 0).toBe(true);

      // The due date is display-only and the past date reads "Due N days ago".
      await admin.getByLabel("Due date").fill("2020-01-01");

      const index = admin.getByRole("tablist", { name: "Assessment sections" });
      await index.getByRole("tab", { name: "Questions", exact: true }).click();
      await admin.getByLabel("Add a Question").selectOption({ label: `${MCQ_TITLE} · Multiple choice` });
      await admin.getByRole("button", { name: "Add question" }).click();
      await expect(admin.getByRole("list", { name: "Ordered Questions" }).getByRole("listitem")).toHaveCount(1);
      await admin.getByRole("button", { name: "Save draft" }).first().click();
      await expect(admin.getByText("Saved just now")).toBeVisible();

      await index.getByRole("tab", { name: "Examinees", exact: true }).click();
      await admin.getByLabel("Search the directory").fill(EMPLOYEE_NAME);
      const searchResult = admin
        .getByRole("list", { name: "Search results" })
        .getByRole("listitem")
        .filter({ hasText: employeeEmail })
        .first();
      await expect(searchResult).toBeVisible();
      await searchResult.getByRole("button", { name: "Add", exact: true }).click();
      await expect(admin.getByRole("list", { name: "Named Examinees" }).getByRole("listitem")).toHaveCount(1);

      await index.getByRole("tab", { name: "Attempt policy", exact: true }).click();
      await admin.getByLabel("Maximum attempts").fill("2");
      await admin.getByRole("button", { name: "Save draft" }).first().click();
      await expect(admin.getByText("Saved just now")).toBeVisible();

      await index.getByRole("tab", { name: "Publish", exact: true }).click();
      await expect(admin.getByText("Time limit", { exact: true })).toBeVisible();
      await expect(admin.getByText("30 minutes", { exact: true })).toBeVisible();
      await expect(admin.getByText("2020-01-01", { exact: true })).toBeVisible();
      await admin.getByRole("button", { name: "Publish assessment" }).click();
      await expect(admin.getByText(/Published as version/)).toBeVisible();
    });

    await test.step("the employee enters the outstanding Assessment from the home card", async () => {
      await employee.goto("/employee");
      await expect(employee.getByRole("heading", { name: "Outstanding work" })).toBeVisible();
      // The outstanding row carries the muted, display-only overdue date.
      const homeRow = employee.locator(`[data-home-row]`).filter({ hasText: assessmentName }).first();
      await expect(homeRow).toBeVisible();
      await expect(homeRow.getByText(/^Due \d+ days? ago$/)).toBeVisible();
      await homeRow.getByRole("link", { name: `Start ${assessmentName}` }).click();
      await expect(employee).toHaveURL(
        new RegExp(`/employee/assessments/${assessmentId}$`),
      );

      // The overview shows the policy, due date and Start action.
      await expect(employee.getByRole("heading", { name: assessmentName, level: 1 })).toBeVisible();
      await expect(employee.getByText("2 attempts · Highest score")).toBeVisible();
      await expect(employee.getByText(/^Due \d+ days? ago$/)).toBeVisible();
      await expect(employee.getByRole("button", { name: "Start assessment" })).toBeVisible();
      const pageText = await employee.locator("body").innerText();
      expect(pageText).not.toMatch(/\bdemo\b/i);
    });

    await test.step("Start opens Question 1 in the Attempt shell with one countdown and Exit", async () => {
      await employee.getByRole("button", { name: "Start assessment" }).click();
      await expect(employee).toHaveURL(
        new RegExp(`/employee/questions/${MCQ_KEY}\\?assessmentId=${assessmentId}&attempt=1$`),
      );
      const shell = employee.locator("[data-attempt-shell]");
      await expect(shell).toBeVisible();
      await expect(shell).toContainText(assessmentName);
      await expect(shell).toContainText("Question 1 of 1");
      await expect(shell).toContainText("Attempt 1 of 2");
      await expect(shell.getByText("Time remaining", { exact: true })).toBeVisible();
      await expect(shell.locator("[data-attempt-clock]")).toHaveText(/^\d+:\d{2}$/);
      await expect(shell.getByRole("link", { name: "Exit", exact: true })).toBeVisible();
      // The Session header's own time block is hidden: the Attempt owns the one clock.
      await expect(employee.getByText("Time remaining", { exact: true })).toHaveCount(1);
      // No pause or abandon control exists.
      await expect(employee.getByRole("button", { name: /pause|abandon/i })).toHaveCount(0);
      // Single-turn Expected output shows in the rail throughout (supersedes #226).
      await expect(employee.getByText("Expected output", { exact: true })).toBeVisible();
      await expect(employee.getByText(/Desired answer/)).toHaveCount(0);
    });

    await test.step("Exit leaves the clock running and Resume reopens the current Question", async () => {
      const before = clockSeconds(await employee.locator("[data-attempt-clock]").textContent());
      expect(Number.isFinite(before)).toBe(true);
      await employee.locator("[data-attempt-shell]").getByRole("link", { name: "Exit", exact: true }).click();
      await expect(employee).toHaveURL(/\/employee$/);
      // The outstanding row is now in progress and offers Resume.
      const homeRow = employee.locator(`[data-home-row]`).filter({ hasText: assessmentName }).first();
      await expect(homeRow).toContainText(/In progress/i);
      await employee.waitForTimeout(2_200);
      await homeRow.getByRole("link", { name: `Resume ${assessmentName}` }).click();
      await expect(employee).toHaveURL(new RegExp(`/employee/assessments/${assessmentId}$`));
      await expect(employee.getByRole("button", { name: "Resume assessment" })).toBeVisible();
      await employee.getByRole("button", { name: "Resume assessment" }).click();
      await expect(employee).toHaveURL(
        new RegExp(`/employee/questions/${MCQ_KEY}\\?assessmentId=${assessmentId}&attempt=1$`),
      );
      const after = clockSeconds(await employee.locator("[data-attempt-clock]").textContent());
      expect(Number.isFinite(after)).toBe(true);
      expect(after).toBeLessThan(before);
      await expect(employee.locator("[data-attempt-shell]")).toContainText("Attempt 1 of 2");
    });

    await test.step("Submit before the Question is finished is refused with ATTEMPT_INCOMPLETE", async () => {
      const refusal = await employee.evaluate(
        async ({ url }) => {
          const response = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({}),
          });
          return { status: response.status, body: (await response.json()) as Record<string, unknown> };
        },
        { url: `/api/employee/assessments/${assessmentId}/attempts/1/submit` },
      );
      expect(refusal.status).toBe(409);
      expect(refusal.body.code).toBe("ATTEMPT_INCOMPLETE");
      expect(refusal.body.missingQuestionKeys).toEqual([MCQ_KEY]);
      // The page is still the unanswered Question.
      await expect(employee.getByRole("button", { name: "Submit & evaluate" })).toBeVisible();
    });

    await test.step("answer the Question, Submit assessment and open the per-Attempt report", async () => {
      const startRequest = employee.waitForRequest(
        (request) => request.url().endsWith("/api/sessions") && request.method() === "POST",
      );
      // Option B is the seeded correct prompt.
      await employee.getByRole("button", { name: /^B\b/ }).click();
      await employee.getByRole("button", { name: "Submit & evaluate" }).click();
      const startBody = (await startRequest).postDataJSON() as {
        questionKey?: string;
        assessmentId?: unknown;
        attempt?: unknown;
      };
      expect(startBody.questionKey).toBe(MCQ_KEY);
      expect(startBody.assessmentId).toBe(assessmentId);
      expect(startBody.attempt).toBe(1);

      // The last Question offers Submit assessment and never a per-Question report link.
      await expect(employee.getByText("Last Question complete")).toBeVisible({ timeout: 120_000 });
      await expect(employee.getByRole("button", { name: "Submit assessment" })).toBeVisible();
      await expect(employee.locator('a[href^="/sessions/"]')).toHaveCount(0);

      await employee.getByRole("button", { name: "Submit assessment" }).click();
      await expect(employee).toHaveURL(
        new RegExp(`/employee/assessments/${assessmentId}/result\\?attempt=1$`),
      );
      await expect(employee.getByRole("heading", { name: "Assessment report" })).toBeVisible();
      // The report never offers Retake; Retake lives on the Assessments list.
      await expect(employee.getByRole("link", { name: /Retake/i })).toHaveCount(0);
      await expect(employee.getByRole("button", { name: /Retake/i })).toHaveCount(0);
    });

    await test.step("home shows the completed row and the Assessments list offers Retake", async () => {
      await employee.getByRole("link", { name: "Back to home" }).click();
      await expect(employee).toHaveURL(/\/employee$/);
      await expect(
        employee.getByRole("link", { name: `View report for ${assessmentName}` }),
      ).toBeVisible();

      await employee
        .getByRole("navigation", { name: "Primary" })
        .getByRole("link", { name: "Assessments" })
        .click();
      await expect(employee).toHaveURL(/\/employee\/assessments$/);
      const row = employee.getByRole("article", { name: assessmentName });
      await expect(row).toBeVisible();
      await expect(row.getByText(/^Due \d+ days? ago$/)).toBeVisible();
      await expect(row.getByRole("link", { name: `View report for ${assessmentName}` })).toBeVisible();
      await row.getByRole("link", { name: `Retake ${assessmentName}` }).click();
    });

    await test.step("Retake starts Attempt 2 and the journey submits its own report", async () => {
      await expect(employee).toHaveURL(
        new RegExp(`/employee/questions/${MCQ_KEY}\\?assessmentId=${assessmentId}&attempt=2$`),
        { timeout: 30_000 },
      );
      const shell = employee.locator("[data-attempt-shell]");
      await expect(shell).toContainText("Attempt 2 of 2");
      await expect(shell).toContainText("Question 1 of 1");
      await employee.getByRole("button", { name: /^B\b/ }).click();
      await employee.getByRole("button", { name: "Submit & evaluate" }).click();
      await expect(employee.getByText("Last Question complete")).toBeVisible({ timeout: 120_000 });
      await employee.getByRole("button", { name: "Submit assessment" }).click();
      await expect(employee).toHaveURL(
        new RegExp(`/employee/assessments/${assessmentId}/result\\?attempt=2$`),
      );
      await expect(employee.getByRole("heading", { name: "Assessment report" })).toBeVisible();
    });

    await test.step("attempts exhausted: no Retake and the start API refuses", async () => {
      await employee.getByRole("link", { name: "Return to Assessments" }).click();
      await expect(employee).toHaveURL(/\/employee\/assessments$/);
      const row = employee.getByRole("article", { name: assessmentName });
      await expect(row).toBeVisible();
      await expect(row.getByRole("link", { name: `Retake ${assessmentName}` })).toHaveCount(0);
      await expect(row.getByRole("link", { name: `View report for ${assessmentName}` })).toBeVisible();
      // Expanding the completed row shows both Attempts and the exhausted remaining state.
      await row.getByRole("button", { name: /View 2 Attempts/i }).click();
      await expect(row.getByText(/No Attempts remain/i)).toBeVisible();
      await expect(row.getByText("Attempt 1", { exact: true })).toBeVisible();
      await expect(row.getByText("Attempt 2", { exact: true })).toBeVisible();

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
      expect(refusal.body.maxAttempts).toBe(2);
      expect(refusal.body.attemptsUsed).toBe(2);
    });
  } finally {
    await adminContext.close();
    await employeeContext.close();
  }
});
