import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { createOwnedMcqQuestion } from "./support/owned-questions";
import { Client } from "pg";

/**
 * Browser coverage for the Assessment-level **deadline path** (#343/#348).
 *
 * An Attempt's clock is server-authoritative: the deadline is stored on the
 * Attempt and every read lazily auto-submits a due Attempt. Waiting out the
 * real minimum 5-minute limit would make the browser suite impractical, so this
 * spec starts a real dedicated Attempt and moves its stored `deadline_at` into
 * the past (the same lazy-expiry path the Attempt shell bar and the take route
 * read on reload). It proves:
 *
 * - the entry route starts straight into the Question (no overview page);
 * - the take route past the deadline redirects to the Attempt's Assessment report;
 * - the Attempt auto-submits with `submission_reason = time_limit`;
 * - the unanswered Question counts 0 (score 0.0, Final Score 0) with no
 *   per-Question explanation in the report;
 * - the Attempt is no longer startable (its policy max is 1).
 *
 * The scoring-in-progress state (pending judge) is proved by the pure report
 * suite (`npm run test:employee-assessment-report`) and the Attempt foundation
 * suite (`npm run test:assessment-attempts`).
 */

const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL?.trim() || "admin@hk.pwc.com";
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD || "admin";

// Strict ownership (#394): the dedicated Assessment owns a fresh Question.
let MCQ_KEY = "json-incident-extraction-deadline-pending";
const MCQ_TITLE = "JSON incident extraction prompt";
const EMPLOYEE_PASSWORD = "deadline-employee-password";
const EMPLOYEE_JOB_TITLE = "Senior Consultant";
const EMPLOYEE_FUNCTION = "IT";
const EMPLOYEE_DEPARTMENT = "IT Service Desk";

test.use({ viewport: { width: 1440, height: 950 } });

function databaseUrl(): string {
  if (process.env.DATABASE_URL?.trim()) return process.env.DATABASE_URL.trim();
  try {
    const text = fs.readFileSync(path.join(process.cwd(), ".env.local"), "utf8");
    const match = /^DATABASE_URL=(.+)$/m.exec(text);
    if (match) return match[1].trim();
  } catch {
    // fall back to the local pilot default
  }
  return "postgres://pfe:pfe@127.0.0.1:5432/pfe_dev";
}

async function signIn(page: Page, email: string, password: string, landing: RegExp): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(landing, { timeout: 120_000 });
}

async function expireAttemptDeadline(assessmentId: number): Promise<void> {
  const client = new Client({ connectionString: databaseUrl() });
  await client.connect();
  try {
    const result = await client.query(
      "update assessment_attempts set deadline_at = now() - interval '2 minutes' where assessment_id = $1 and status = 'in_progress'",
      [assessmentId],
    );
    expect(result.rowCount).toBe(1);
  } finally {
    await client.end();
  }
}

test("employee Attempt deadline: lazy expiry auto-submits and the unanswered Question counts 0", async ({
  browser,
}) => {
  test.setTimeout(360_000);
  const baseURL = test.info().project.use.baseURL;
  const adminContext = await browser.newContext({ baseURL });
  const admin = await adminContext.newPage();
  const employeeContext = await browser.newContext({ baseURL });
  const employee = await employeeContext.newPage();
  const stamp = `${Date.now()}.${Math.random().toString(16).slice(2, 8)}`;
  const employeeEmail = `deadline.${stamp}@hk.pwc.com`;
  const employeeName = `Deadline Examiner ${stamp}`;
  const assessmentName = `Deadline check ${stamp}`;
  let assessmentId = 0;

  try {
    await test.step("admin invites an IT employee and publishes a one-Question 1-Attempt Assessment for them", async () => {
      await signIn(admin, ADMIN_EMAIL, ADMIN_PASSWORD, /\/admin\/dashboard$/);
      await admin.goto("/admin/people");
      await admin.getByLabel("Name").fill(employeeName);
      await admin.getByLabel("Email").fill(employeeEmail);
      await admin.getByLabel("Job title").fill(EMPLOYEE_JOB_TITLE);
      await admin.getByLabel("Function").selectOption({ label: EMPLOYEE_FUNCTION });
      await admin.getByLabel("Department").selectOption({ label: EMPLOYEE_DEPARTMENT });
      await admin.getByRole("button", { name: "Create account & invite" }).click();
      const inviteLink = admin.locator("code").filter({ hasText: "/invite/" }).first();
      await expect(inviteLink).toBeVisible();
      const inviteUrl = (await inviteLink.textContent())?.trim();
      expect(inviteUrl).toBeTruthy();

      await admin.goto("/admin/assessments");
      await admin.getByRole("link", { name: "New assessment" }).click();
      await expect(admin.getByRole("heading", { name: "New assessment", exact: true })).toBeVisible();
      await admin.getByLabel("Name").fill(assessmentName);
      await admin.getByRole("button", { name: "Create assessment" }).click();
      await expect(admin).toHaveURL(/\/admin\/assessments\/\d+\?section=details/);
      assessmentId = Number(new URL(admin.url()).pathname.split("/").pop());
      expect(Number.isInteger(assessmentId) && assessmentId > 0).toBe(true);

      const sections = admin.getByRole("tablist", { name: "Assessment sections" });
      MCQ_KEY = await createOwnedMcqQuestion(admin, {
        assessmentId,
        title: MCQ_TITLE,
        correct: "B",
      });
      await admin.reload();
      await admin
        .getByRole("tablist", { name: "Assessment sections" })
        .getByRole("tab", { name: "Questions", exact: true })
        .click();
      await expect(
        admin.getByRole("list", { name: "Ordered Questions" }).getByRole("listitem"),
      ).toHaveCount(1);
      await admin.getByRole("button", { name: "Save draft" }).first().click();
      await expect(admin.getByText("Saved just now")).toBeVisible();

      await sections.getByRole("tab", { name: "Examinees", exact: true }).click();
      await admin.getByLabel("Search the directory").fill(employeeEmail);
      const result = admin
        .getByRole("list", { name: "Search results" })
        .getByRole("listitem")
        .filter({ hasText: employeeEmail })
        .first();
      await expect(result).toBeVisible();
      await result.getByRole("button", { name: "Add", exact: true }).click();
      await expect(
        admin.getByRole("list", { name: "Named Examinees" }).getByRole("listitem"),
      ).toHaveCount(1);
      await admin.getByRole("button", { name: "Save draft" }).first().click();
      await expect(admin.getByText("Saved just now")).toBeVisible();

      await sections.getByRole("tab", { name: "Publish", exact: true }).click();
      await admin.getByRole("button", { name: "Publish assessment" }).click();
      await expect(admin.getByText(/Published as version/)).toBeVisible();

      await employee.goto(inviteUrl!);
      await employee.locator('input[name="password"]').fill(EMPLOYEE_PASSWORD);
      await employee.locator('input[name="confirm"]').fill(EMPLOYEE_PASSWORD);
      await employee.getByRole("button", { name: "Set password" }).click();
      await expect(employee).toHaveURL(/\/login\?invited=1/);
      await signIn(employee, employeeEmail, EMPLOYEE_PASSWORD, /\/employee$/);
    });

    await test.step("the employee starts Attempt 1 and opens the Question without answering", async () => {
      const card = employee.getByRole("region", { name: "Outstanding work" });
      const row = card.locator("[data-home-row]").filter({ hasText: assessmentName });
      await expect(row).toBeVisible();
      await row.getByRole("link", { name: `Start ${assessmentName}` }).click();
      // No overview page: Start resolves straight into Question 1 of Attempt 1.
      await expect(employee).toHaveURL(
        new RegExp(`/employee/questions/${MCQ_KEY}\\?assessmentId=${assessmentId}&attempt=1$`),
        { timeout: 30_000 },
      );
      await expect(employee.getByRole("button", { name: "Start assessment" })).toHaveCount(0);
      await expect(employee.getByRole("heading", { name: MCQ_TITLE })).toBeVisible();
      const shell = employee.locator("[data-attempt-shell]");
      await expect(shell).toContainText("Question 1 of 1");
      await expect(shell).toContainText("Attempt 1 of 1");
      await expect(shell.getByRole("button", { name: "Exit assessment", exact: true })).toBeVisible();
      // The session header owns the one countdown now.
      await expect(employee.getByText("Time remaining", { exact: true })).toHaveCount(1);
      await expect(shell.getByText("Time remaining", { exact: true })).toHaveCount(0);
      await expect(employee.getByText("Expected output", { exact: true })).toBeVisible();
    });

    await test.step("past the stored deadline the take route auto-submits and opens the Assessment report", async () => {
      await expireAttemptDeadline(assessmentId);
      // The next server read lazily expires the Attempt with its live Sessions
      // and redirects the expired Question to the per-Attempt report.
      await employee.reload();
      await expect(employee).toHaveURL(
        new RegExp(`/employee/assessments/${assessmentId}/result\\?attempt=1$`),
        { timeout: 60_000 },
      );
      await expect(employee.getByRole("heading", { name: "Assessment report", level: 1 })).toBeVisible();
      await expect(
        employee.getByText("Attempt 1 of 1 · highest score · Final Score 0"),
      ).toBeVisible();
      // The unanswered Question counts 0: one general zero-flag note, with no
      // per-Question explanation naming the Question.
      await expect(
        employee.getByRole("img", { name: "This Attempt's overall score 0.0 out of 100" }),
      ).toBeVisible();
      await expect(
        employee.getByText(/Includes 1 Question that counted as 0 in this Attempt's result/),
      ).toBeVisible();
      await expect(employee.getByText(MCQ_TITLE)).toHaveCount(0);
      await expect(employee.locator('a[href^="/sessions/"]')).toHaveCount(0);
      // v5 Dossier C: a below-full MCQ-only Attempt maps to the catalogue's MCQ
      // course in Next steps (category · length, linked to its Course Library row),
      // with no Recommended courses and no per-Question result heading.
      await expect(employee.getByText("Next steps", { exact: true })).toBeVisible();
      const nextStepLink = employee.getByRole("link", {
        name: "Choosing the Right Prompt: Evidence over Folklore",
      });
      await expect(nextStepLink).toHaveAttribute(
        "href",
        "/employee/course-library#choosing-the-right-prompt",
      );
      await expect(nextStepLink.locator("xpath=ancestor::li")).toContainText(
        "Building AI Skills · 30 min",
      );
      await expect(employee.getByText("Recommended courses")).toHaveCount(0);
      await expect(employee.getByText("This Attempt's result", { exact: true })).toHaveCount(0);
      const reportText = await employee.locator("body").innerText();
      expect(reportText).not.toContain("Assessment result");
      expect(reportText).not.toMatch(/\bdemo\b/i);

      // The server-authoritative state records the time-limit submission and the
      // zero-rule; the Attempt is finished and no longer editable.
      const state = await employee.evaluate(
        async (url) => {
          const response = await fetch(url);
          return (await response.json()) as {
            ok?: boolean;
            state?: {
              status?: string;
              submissionReason?: string | null;
              resultState?: string | null;
              score?: number | null;
              unansweredCount?: number;
            };
          };
        },
        `/api/employee/assessments/${assessmentId}/attempts/1`,
      );
      expect(state.ok).toBe(true);
      expect(state.state?.status).toBe("submitted");
      expect(state.state?.submissionReason).toBe("time_limit");
      expect(state.state?.resultState).toBe("completed");
      expect(state.state?.score).toBe(0);
      expect(state.state?.unansweredCount).toBe(1);

      // The 1-Attempt policy is exhausted (no Retake) and the start API refuses.
      await employee.getByRole("link", { name: "Return to Assessments" }).click();
      await expect(employee).toHaveURL(/\/employee\/assessments\?tab=completed$/);
      const listRow = employee
        .locator("[data-assessment-row]")
        .filter({ has: employee.getByRole("link", { name: assessmentName, exact: true }) });
      await expect(listRow).toHaveAttribute("data-state", "completed");
      await expect(listRow.getByRole("link", { name: /^Retake/ })).toHaveCount(0);
      await expect(listRow.getByRole("link", { name: /^New attempt/ })).toHaveCount(0);
      await expect(listRow.locator("[data-attempts-used]")).toContainText("1 of 1 used");
      const refusal = await employee.evaluate(
        async (url) => {
          const response = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({}),
          });
          return { status: response.status, body: (await response.json()) as Record<string, unknown> };
        },
        `/api/employee/assessments/${assessmentId}/attempts`,
      );
      expect(refusal.status).toBe(409);
      expect(refusal.body.code).toBe("ATTEMPT_LIMIT_REACHED");
    });
  } finally {
    await adminContext.close();
    await employeeContext.close();
  }
});
