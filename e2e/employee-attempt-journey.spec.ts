import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { createDraftAssessment, createOwnedMcqQuestion } from "./support/owned-questions";
import { expectAnswerKeyReport } from "./support/answer-key-report";
import { expectSimpleAnswerKeySurface } from "./support/answer-key-session";

/**
 * Browser coverage for the employee **Attempt journey** (#343, T-20261214-006;
 * settled decisions 1–6, 8–10 and 23–24; newest UI port).
 *
 * The seeded pilot stack is shared by every spec, so this journey builds its own
 * Assessment and its own employee and never depends on a seeded Assessment's
 * mutable state:
 *
 *   admin invites an IT employee → creates, saves and publishes an MCQ-only
 *     Assessment with a display-only past due date and a 2-Attempt policy
 *   → employee signs in to the employee home and enters the outstanding
 *     Assessment from the Upcoming Assessments card
 *   → there is no overview page: the entry route starts Attempt 1 and opens
 *     Question 1 of 1 directly
 *   → the session header owns the one Time remaining countdown; the Attempt band
 *     below shows Assessment, Question/Attempt position, the Previous/Next
 *     arrows (both inert on a one-Question quiz) and Exit assessment (no clock,
 *     no Exit link)
 *   → Exit assessment opens a truthful confirmation dialog (Keep working primary
 *     / Exit assessment secondary; the Attempt stays resumable and the timer
 *     keeps running); leaving and resuming continues the same countdown
 *   → the answer-key Question uses the simple single-column surface (#422):
 *     statement + options in one card, with no rail, Materials, Expected
 *     output or Brief/Materials header controls
 *   → an early Submit on the unanswered Question opens one confirmation dialog
 *     (1 Question is unanswered and will count as 0; Keep working primary /
 *     Submit assessment secondary); Keep working keeps the Attempt in progress
 *   → answer the Question and use the one header **Submit assessment** (no
 *     per-Question Submit & evaluate and no handoff overlay): with every Question
 *     answered it proceeds directly and lands on the per-Attempt Assessment
 *     report (no per-Question report link, no Retake)
 *   → return home, open the Assessments list, New attempt starts Attempt 2 and
 *     its early Submit confirms, finishes as employee and opens the report with
 *     the unanswered Question counted 0
 *   → Attempts exhausted: no New attempt and the start API refuses with
 *     ATTEMPT_LIMIT_REACHED.
 *
 * The real 30-minute deadline is not waited out in the browser; the shared
 * foundation suite (`npm run test:assessment-attempts`) proves the server-side
 * lazy auto-submit and unfinished-Question zero rule, and the deadline spec
 * proves the route/report handoff. This journey proves the one clock runs across
 * Exit/Resume and that the early Submit confirmation and settlement work.
 */

const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL?.trim() || "admin@hk.pwc.com";
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD || "admin";

// Strict ownership (#394): the dedicated Assessment owns a fresh Question.
let MCQ_KEY = "json-incident-extraction-journey-pending";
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

function assessmentRow(page: Page, name: string) {
  return page
    .locator("[data-assessment-row]")
    .filter({ has: page.getByRole("link", { name, exact: true }) });
}

test("employee Attempt journey: start, clock, exit, overlays, submit, report, new attempt and exhausted", async ({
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
      await admin.getByRole("button", { name: "New account", exact: true }).click();
      await admin.getByLabel("Name").fill(EMPLOYEE_NAME);
      await admin.getByLabel("Email").fill(employeeEmail);
      await admin.getByLabel("Job title").fill(EMPLOYEE_JOB_TITLE);
      await admin.locator("#employee-access-drawer").getByLabel("Function").selectOption({ label: EMPLOYEE_FUNCTION });
      await admin.locator("#employee-access-drawer").getByLabel("Department").selectOption({ label: EMPLOYEE_DEPARTMENT });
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
      assessmentId = await createDraftAssessment(admin, assessmentName);

      // The due date is display-only and the past date reads "Due N days ago".
      await admin.getByLabel("Due date").fill("2020-01-01");
      await admin.getByRole("button", { name: "Save draft" }).first().click();
      await expect(admin.getByText("Saved just now")).toBeVisible();

      const index = admin.getByRole("tablist", { name: "Assessment sections" });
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

    await test.step("the employee enters from the home card — no overview, straight into Question 1 of Attempt 1", async () => {
      await employee.goto("/employee");
      await expect(employee.getByRole("heading", { name: "Upcoming Assessments" })).toBeVisible();
      // The revised home shows no due-date meta line; the row carries only
      // status, title and the Start action.
      const homeRow = employee.locator(`[data-home-row]`).filter({ hasText: assessmentName }).first();
      await expect(homeRow).toBeVisible();
      await expect(homeRow.getByText(/^Due \d+ days? ago$/)).toHaveCount(0);
      await expect(homeRow.locator("[data-due-date]")).toHaveCount(0);
      await homeRow.getByRole("link", { name: `Start ${assessmentName}` }).click();
      await expect(employee).toHaveURL(
        new RegExp(`/employee/questions/${MCQ_KEY}\\?assessmentId=${assessmentId}&attempt=1$`),
        { timeout: 30_000 },
      );
      // No Attempt overview UI exists on the entry route.
      await expect(employee.getByText("Attempt overview")).toHaveCount(0);
      await expect(employee.getByRole("button", { name: "Start assessment" })).toHaveCount(0);
      // The session header carries the current Question, its type, the one
      // Time remaining clock, the stated submit reason/button and Employee home.
      await expect(employee.getByRole("heading", { name: MCQ_TITLE })).toBeVisible();
      // #423: the single-turn header has no Question-type sub-line or type-marker
      // variant; the removed copy is absent.
      await expect(employee.locator(".session-title .sub")).toHaveCount(0);
      for (const removed of [
        "Multiple choice · single-select",
        "Multiple choice · multi-select",
        "Single-select",
        "Your selection",
        "Your answer is saved when you move between questions; scoring happens once you submit the assessment.",
      ]) {
        await expect(employee.getByText(removed, { exact: true })).toHaveCount(0);
      }
      await expect(employee.getByRole("link", { name: "Employee home", exact: true })).toHaveAttribute(
        "href",
        "/employee",
      );
      await expect(employee.getByText("Time remaining", { exact: true })).toHaveCount(1);
      await expect(employee.locator("[data-attempt-clock]")).toHaveText(/^\d+:\d{2}$/);
      await expect(employee.getByText("Answer every question to submit", { exact: true })).toHaveCount(0);
      await expect(employee.getByRole("button", { name: "Submit assessment", exact: true })).toBeEnabled();
    });

    await test.step("the Attempt band keeps the Question position, Previous/Next arrows and Exit assessment — no Assessment label/name, Attempt position or clock", async () => {
      const shell = employee.locator("[data-attempt-shell]");
      await expect(shell).toBeVisible();
      await expect(shell).toContainText("Question 1 of 1");
      await expect(shell).not.toContainText(assessmentName);
      await expect(shell).not.toContainText("Attempt 1 of 2");
      await expect(shell.getByText("Assessment", { exact: true })).toHaveCount(0);
      await expect(shell.getByRole("button", { name: "Exit assessment", exact: true })).toBeVisible();
      // The band carries no clock and no plain Exit link.
      await expect(shell.getByText("Time remaining", { exact: true })).toHaveCount(0);
      await expect(shell.locator("[data-attempt-clock]")).toHaveCount(0);
      await expect(shell.getByRole("link", { name: "Exit", exact: true })).toHaveCount(0);
      // The MCQ quiz band carries Previous/Next arrows, both inert on a single-Question
      // Assessment, and no pause/abandon control.
      await expect(shell.getByRole("button", { name: "Previous question" })).toBeDisabled();
      await expect(shell.getByRole("button", { name: "Next question" })).toBeDisabled();
      await expect(employee.getByRole("button", { name: /pause|abandon/i })).toHaveCount(0);
      // Answer-key Questions use the simple single-column surface (#422): the
      // statement and options sit in one card with no rail, Materials viewer,
      // Expected output or Brief/Materials header controls.
      const answerKeySurface = await expectSimpleAnswerKeySurface(employee);
      await expect(answerKeySurface.locator("[data-answer-key-statement]")).toContainText(
        `You are choosing the prompt for ${MCQ_TITLE}.`,
      );
      await expect(answerKeySurface.getByRole("button", { name: /^A\b/ })).toBeVisible();
      await expect(answerKeySurface.getByRole("button", { name: /^B\b/ })).toBeVisible();
      await expect(employee.getByText(/Desired answer/)).toHaveCount(0);
      const pageText = await employee.locator("body").innerText();
      expect(pageText).not.toMatch(/\bdemo\b/i);
      expect(pageText).not.toContain("Assessment result");
    });

    await test.step("Exit assessment opens a truthful dialog; leaving keeps the clock running and resuming reopens the Question", async () => {
      const shell = employee.locator("[data-attempt-shell]");
      const before = clockSeconds(await employee.locator("[data-attempt-clock]").textContent());
      expect(Number.isFinite(before)).toBe(true);

      await shell.getByRole("button", { name: "Exit assessment", exact: true }).click();
      const dialog = employee.getByRole("dialog", { name: "Exit this assessment?" });
      await expect(dialog).toBeVisible();
      await expect(dialog).toContainText(/stays in progress/i);
      await expect(dialog).toContainText(/time limit keeps running/i);
      await expect(dialog).not.toContainText("Attempt 1 of 2");
      await expect(dialog).not.toContainText("Attempt 2");
      await expect(dialog).toContainText("Question 1 of 1");
      // Truthful: leaving never submits; Keep working is primary, Exit secondary.
      await expect(dialog.getByRole("button", { name: /submit/i })).toHaveCount(0);
      await expect(dialog.getByRole("link", { name: /submit/i })).toHaveCount(0);
      await expect(dialog.getByText(/Submit and exit/i)).toHaveCount(0);
      const keepWorking = dialog.getByRole("button", { name: "Keep working", exact: true });
      await expect(keepWorking).toBeVisible();
      await expect(keepWorking).toHaveClass(/btn-primary/);
      const exitLink = dialog.getByRole("link", { name: "Exit assessment", exact: true });
      await expect(exitLink).toBeVisible();
      await expect(exitLink).toHaveClass(/btn-secondary/);

      // Keep working closes the dialog and stays on the Question.
      await keepWorking.click();
      await expect(employee.getByRole("dialog", { name: "Exit this assessment?" })).toHaveCount(0);
      await expect(employee).toHaveURL(
        new RegExp(`/employee/questions/${MCQ_KEY}\\?assessmentId=${assessmentId}&attempt=1$`),
      );
      await expect(employee.locator("[data-attempt-clock]")).toBeVisible();

      // Exit leaves to Employee home without submitting; the clock keeps running.
      await shell.getByRole("button", { name: "Exit assessment", exact: true }).click();
      await employee
        .getByRole("dialog", { name: "Exit this assessment?" })
        .getByRole("link", { name: "Exit assessment", exact: true })
        .click();
      await expect(employee).toHaveURL(/\/employee$/);
      const homeRow = employee.locator(`[data-home-row]`).filter({ hasText: assessmentName }).first();
      await expect(homeRow).toContainText(/In progress/i);
      await employee.waitForTimeout(2_200);
      await homeRow.getByRole("link", { name: `Resume ${assessmentName}` }).click();
      await expect(employee).toHaveURL(
        new RegExp(`/employee/questions/${MCQ_KEY}\\?assessmentId=${assessmentId}&attempt=1$`),
        { timeout: 30_000 },
      );
      const after = clockSeconds(await employee.locator("[data-attempt-clock]").textContent());
      expect(Number.isFinite(after)).toBe(true);
      expect(after).toBeLessThan(before);
      await expect(employee.locator("[data-attempt-shell]")).not.toContainText("Attempt 1 of 2");
    });

    await test.step("an early Submit on the unanswered Question opens one confirmation; Keep working keeps the Attempt in progress", async () => {
      const submit = employee.getByRole("button", { name: "Submit assessment", exact: true });
      await expect(submit).toBeEnabled();
      await submit.click();
      const dialog = employee.getByRole("dialog", { name: "Submit assessment?" });
      await expect(dialog).toBeVisible();
      await expect(dialog).toContainText("1 Question is unanswered and will count as 0");
      const keepWorking = dialog.getByRole("button", { name: "Keep working", exact: true });
      await expect(keepWorking).toHaveClass(/btn-primary/);
      await expect(dialog.getByRole("button", { name: "Submit assessment", exact: true })).toHaveClass(
        /btn-secondary/,
      );
      await keepWorking.click();
      await expect(dialog).toHaveCount(0);
      // The page is still the unanswered Question; the Attempt is still live.
      await expect(employee.getByRole("button", { name: "Submit assessment", exact: true })).toBeEnabled();
      await expect(employee).toHaveURL(
        new RegExp(`/employee/questions/${MCQ_KEY}\\?assessmentId=${assessmentId}&attempt=1$`),
      );
    });

    await test.step("answer the Question and use the one Submit assessment to open the report", async () => {
      const startRequest = employee.waitForRequest(
        (request) => request.url().endsWith("/api/sessions") && request.method() === "POST",
      );
      // Option B is the seeded correct prompt.
      await employee.getByRole("button", { name: /^B\b/ }).click();
      // No per-Question Submit and no handoff overlay: the only scoring action is Submit assessment.
      await expect(employee.getByRole("button", { name: "Submit & evaluate" })).toHaveCount(0);
      await expect(employee.getByRole("dialog", { name: `Submit ${assessmentName}?` })).toHaveCount(0);
      await expect(employee.locator('a[href^="/sessions/"]')).toHaveCount(0);
      await expect(employee.locator('a[href*="/result"]')).toHaveCount(0);
      // Deferred scoring (#366): no score, result or feedback before Submit.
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
      const startBody = (await startRequest).postDataJSON() as {
        questionKey?: string;
        assessmentId?: unknown;
        attempt?: unknown;
      };
      expect(startBody.questionKey).toBe(MCQ_KEY);
      expect(startBody.assessmentId).toBe(assessmentId);
      expect(startBody.attempt).toBe(1);
      await expect(employee).toHaveURL(
        new RegExp(`/employee/assessments/${assessmentId}/result\\?attempt=1$`),
      );
      await expect(employee.getByRole("heading", { name: "Assessment report" })).toBeVisible();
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
      // The report never offers Retake/New attempt; they live on the list.
      await expect(employee.getByRole("link", { name: /Retake|New attempt/i })).toHaveCount(0);
      await expect(employee.getByRole("button", { name: /Retake|New attempt/i })).toHaveCount(0);
    });

    await test.step("home removes the finished Assessment from Upcoming and the Assessments list offers New attempt", async () => {
      await employee.getByRole("link", { name: "Back to home" }).click();
      await expect(employee).toHaveURL(/\/employee$/);
      // T-20261217-001: completed rows are no longer on the home.
      const upcoming = employee.getByRole("region", { name: "Upcoming Assessments" });
      await expect(upcoming.locator(`[data-home-row="${assessmentId}"]`)).toHaveCount(0);
      await expect(upcoming.getByText("No Assessments outstanding", { exact: true })).toBeVisible();
      await expect(
        employee.getByRole("link", { name: `View report for ${assessmentName}` }),
      ).toHaveCount(0);

      await employee
        .getByRole("navigation", { name: "Primary" })
        .getByRole("link", { name: "Assessments" })
        .click();
      await expect(employee).toHaveURL(/\/employee\/assessments$/);
      await employee.getByRole("tab", { name: "Completed", exact: true }).click();
      const row = assessmentRow(employee, assessmentName);
      await expect(row).toBeVisible();
      await expect(row).toHaveAttribute("data-state", "completed");
      await expect(row.locator("[data-due-date]")).toHaveText(/^Due \d+ days? ago$/);
      await expect(row.getByRole("link", { name: `View report for ${assessmentName}` })).toBeVisible();
      await row.getByRole("link", { name: `New attempt ${assessmentName}` }).click();
    });

    await test.step("New attempt starts Attempt 2 directly and the journey submits its own report", async () => {
      await expect(employee).toHaveURL(
        new RegExp(`/employee/questions/${MCQ_KEY}\\?assessmentId=${assessmentId}&attempt=2$`),
        { timeout: 30_000 },
      );
      const shell = employee.locator("[data-attempt-shell]");
      await expect(shell).not.toContainText("Attempt 2 of 2");
      await expect(shell).toContainText("Question 1 of 1");
      // Retake / New attempt is never offered inside the journey.
      await expect(employee.getByRole("link", { name: /Retake|New attempt/i })).toHaveCount(0);
      await expect(employee.getByRole("button", { name: /Retake|New attempt/i })).toHaveCount(0);
      // Early Submit with the Question unanswered: the confirmation names the one
      // Question that will count as 0 and the secondary action submits the Attempt.
      await employee.getByRole("button", { name: "Submit assessment", exact: true }).click();
      const dialog = employee.getByRole("dialog", { name: "Submit assessment?" });
      await expect(dialog).toBeVisible();
      await expect(dialog).toContainText("1 Question is unanswered and will count as 0");
      await dialog.getByRole("button", { name: "Submit assessment", exact: true }).click();
      await expect(employee).toHaveURL(
        new RegExp(`/employee/assessments/${assessmentId}/result\\?attempt=2$`),
      );
      await expect(employee.getByRole("heading", { name: "Assessment report" })).toBeVisible();
      const attemptTwo = await employee.evaluate(async (url) => {
        const response = await fetch(url);
        const body = (await response.json()) as {
          state?: { status?: string; submissionReason?: string | null; score?: number | null };
        };
        return body.state;
      }, `/api/employee/assessments/${assessmentId}/attempts/2`);
      expect(attemptTwo?.status).toBe("submitted");
      expect(attemptTwo?.submissionReason).toBe("employee");
      expect(attemptTwo?.score).toBe(0);
    });

    await test.step("attempts exhausted: no New attempt and the start API refuses", async () => {
      await employee.getByRole("link", { name: "Return to Assessments" }).click();
      await expect(employee).toHaveURL(/\/employee\/assessments\?tab=completed$/);
      const row = assessmentRow(employee, assessmentName);
      await expect(row).toBeVisible();
      await expect(row.locator('[data-action="new_attempt"]')).toHaveAttribute(
        "aria-disabled",
        "true",
      );
      await expect(row.getByRole("link", { name: `View report for ${assessmentName}` })).toBeVisible();
      await expect(row.locator("[data-attempts-used]")).toContainText("2 of 2");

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
