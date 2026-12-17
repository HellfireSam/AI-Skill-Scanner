import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { createOwnedMcqQuestion, createReadyWeightedCopy } from "./support/owned-questions";
import {
  expectSimpleAnswerKeySurface,
  expectWeightedSingleTurnWorkspace,
} from "./support/answer-key-session";

/**
 * Browser coverage for the **all-assessment quiz journey** on a mixed Assessment
 * (#376/#377/#378): a Multiple-choice Question followed by a Single prompt
 * Question, both under the quiz band arrows and the header's one Submit
 * assessment.
 *
 *   admin creates and publishes a two-Question Assessment owning a fresh MCQ and
 *     a Ready copy of the seeded Single prompt configuration (#394), delivered to
 *     the **IT review Employee**; the Single prompt's Agent response is replayed
 *     from the committed provider fixture
 *   → employee enters from the home Upcoming Assessments row, answers Question 1 with the
 *     Next arrow recording it (no per-Question submit), reviews it with Previous
 *     (saved selection shown), returns to Question 2
 *   → Next always advances when navigation is ready (#420): the empty Multiple
 *     choice can be skipped, while a non-empty Single prompt below 10 characters
 *     keeps its minimum-length block
 *   → Question 2 has no per-Question Submit; Submit assessment stays available at
 *     any stage; no score or result appears before Submit
 *   → Submit assessment runs the prompt, saves the answer and (with every
 *     Question answered) proceeds directly to the Assessment report (the judge
 *     may still be scoring in fixture mode)
 *
 * The Single prompt judge is not replayed in fixture mode, so the Assessment can
 * stay in Amara's "Scoring in Progress" list after this journey. It is delivered
 * to the IT review Employee instead of Amara, the review Employee the walkthrough
 * and report journeys use, so its scoring state cannot change their Assessments
 * lists or outstanding counts.
 *
 * Every in-progress Attempt uses this quiz journey; the direct take and Admin
 * Preview Runs keep their existing per-Question behaviour.
 */

const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL?.trim() || "admin@hk.pwc.com";
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD || "admin";
const EMPLOYEE_EMAIL = process.env.REVIEW_IT_EMPLOYEE_EMAIL?.trim() || "keiko.duarte@hk.pwc.com";
const EMPLOYEE_PASSWORD = process.env.REVIEW_IT_EMPLOYEE_PASSWORD || "ReviewPassword123!";

const MCQ_TITLE = "JSON incident extraction prompt";
const SINGLE_PROMPT_TITLE = "Finance Vendor Invoice Audit";
// The committed provider fixture is keyed to this exact prompt for the seeded
// Single prompt Question (see data/provider-fixtures/acceptance.json).
const PROMPT = "Reconcile the invoice lines to the contract and list each discrepancy with its source row.";

test.use({ viewport: { width: 1440, height: 950 } });

async function signIn(page: Page, email: string, password: string, landing: RegExp): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(landing, { timeout: 120_000 });
}

test("mixed MCQ + Single prompt Attempt: arrows, saved answers, no early judging and one Submit assessment", async ({
  browser,
}) => {
  test.setTimeout(600_000);
  const baseURL = test.info().project.use.baseURL;
  const adminContext = await browser.newContext({ baseURL });
  const admin = await adminContext.newPage();
  const employeeContext = await browser.newContext({ baseURL });
  const employee = await employeeContext.newPage();
  const assessmentName = `Mixed quiz journey ${Date.now()}.${Math.random().toString(16).slice(2, 8)}`;
  let assessmentId = 0;

  try {
    await test.step("admin creates and publishes the mixed two-Question Assessment for the review Employee", async () => {
      await signIn(admin, ADMIN_EMAIL, ADMIN_PASSWORD, /\/admin\/dashboard$/);
      await admin.goto("/admin/assessments/new");
      await expect(admin.getByRole("heading", { name: "New assessment", exact: true })).toBeVisible();
      await admin.getByLabel("Name").fill(assessmentName);
      await admin.getByRole("button", { name: "Create assessment" }).click();
      await expect(admin).toHaveURL(/\/admin\/assessments\/\d+\?section=details/);
      assessmentId = Number(admin.url().match(/\/admin\/assessments\/(\d+)/)?.[1] ?? Number.NaN);
      expect(Number.isInteger(assessmentId) && assessmentId > 0).toBe(true);

      const sections = admin.getByRole("tablist", { name: "Assessment sections" });
      await sections.getByRole("tab", { name: "Questions", exact: true }).click();
      // Strict Question ownership (#394): own a fresh MCQ and a Ready copy of the
      // seeded Single prompt configuration, in the order the employee answers them.
      await createOwnedMcqQuestion(admin, {
        assessmentId,
        title: MCQ_TITLE,
        correct: "B",
      });
      await createReadyWeightedCopy(admin, {
        assessmentId,
        sourceKey: "finance-vendor-invoice-audit",
      });
      await admin.reload();
      await admin
        .getByRole("tablist", { name: "Assessment sections" })
        .getByRole("tab", { name: "Questions", exact: true })
        .click();
      const ordered = admin.getByRole("list", { name: "Ordered Questions" }).getByRole("listitem");
      await expect(ordered).toHaveCount(2);
      await expect(ordered.nth(0)).toContainText(MCQ_TITLE);
      await expect(ordered.nth(1)).toContainText(SINGLE_PROMPT_TITLE);
      await admin.getByRole("button", { name: "Save draft" }).first().click();
      await expect(admin.getByText("Saved just now")).toBeVisible();

      await sections.getByRole("tab", { name: "Examinees", exact: true }).click();
      await admin.getByLabel("Search the directory").fill(EMPLOYEE_EMAIL);
      const searchResult = admin
        .getByRole("list", { name: "Search results" })
        .getByRole("listitem")
        .filter({ hasText: EMPLOYEE_EMAIL })
        .first();
      await expect(searchResult).toBeVisible();
      await searchResult.getByRole("button", { name: "Add", exact: true }).click();
      await expect(admin.getByRole("list", { name: "Named Examinees" }).getByRole("listitem")).toHaveCount(1);
      await admin.getByRole("button", { name: "Save draft" }).first().click();
      await expect(admin.getByText("Saved just now")).toBeVisible();

      await sections.getByRole("tab", { name: "Publish", exact: true }).click();
      await admin.getByRole("button", { name: "Publish assessment" }).click();
      await expect(admin.getByText(/Published as version/)).toBeVisible({ timeout: 30_000 });

    });

    await test.step("the employee enters the mixed Attempt and answers Question 1 with the Next arrow", async () => {
      await signIn(employee, EMPLOYEE_EMAIL, EMPLOYEE_PASSWORD, /\/employee$/);
      const row = employee
        .getByRole("region", { name: "Upcoming Assessments" })
        .locator("[data-home-row]")
        .filter({ hasText: assessmentName });
      await expect(row).toHaveCount(1);
      await row.getByRole("link", { name: `Start ${assessmentName}` }).click();
      await expect(employee).toHaveURL(
        new RegExp(`/employee/questions/[^?]+\\?assessmentId=${assessmentId}&attempt=1$`),
        { timeout: 30_000 },
      );
      await expect(employee.getByRole("heading", { name: MCQ_TITLE })).toBeVisible({ timeout: 60_000 });
      // The Multiple choice Question uses the simple single-column answer-key surface.
      await expectSimpleAnswerKeySurface(employee);
      const shell = employee.locator("[data-attempt-shell]");
      await expect(shell).toContainText("Question 1 of 2");
      await expect(shell.getByRole("button", { name: "Previous question" })).toBeDisabled();
      await expect(shell.getByRole("button", { name: "Next question" })).toBeEnabled();
      await expect(employee.getByRole("button", { name: "Submit & evaluate" })).toHaveCount(0);
      await expect(employee.getByRole("button", { name: "Submit assessment", exact: true })).toBeEnabled();
      await expect(employee.getByText("Answer every question to submit", { exact: true })).toHaveCount(0);

      // The seeded MCQ's options are A and B; either answer is a recorded answer.
      await employee.getByRole("button", { name: /^A\b/ }).click();
      const next = shell.getByRole("button", { name: "Next question" });
      await expect(next).toBeEnabled();
      await next.click();
      await expect(employee).toHaveURL(
        new RegExp(`/employee/questions/[^?]+\\?assessmentId=${assessmentId}&attempt=1$`),
        { timeout: 30_000 },
      );
      await expect(employee.getByRole("heading", { name: SINGLE_PROMPT_TITLE })).toBeVisible({ timeout: 60_000 });
      await expect(shell).toContainText("Question 2 of 2");
      // The weighted Single prompt keeps the workspace: rail, Materials and Expected output.
      await expectWeightedSingleTurnWorkspace(employee);

      const state = await employee.evaluate(
        async (url) => {
          const response = await fetch(url);
          return (await response.json()) as {
            state?: { questionsDone?: number; resultState?: string | null; score?: number | null };
          };
        },
        `/api/employee/assessments/${assessmentId}/attempts/1`,
      );
      expect(state.state?.questionsDone).toBe(1);
      expect(state.state?.resultState).toBeNull();
      expect(state.state?.score).toBeNull();
    });

    await test.step("the Previous arrow reopens the saved Multiple-choice answer; Next returns to the Single prompt", async () => {
      const shell = employee.locator("[data-attempt-shell]");
      await shell.getByRole("button", { name: "Previous question" }).click();
      await expect(employee.getByRole("heading", { name: MCQ_TITLE })).toBeVisible({ timeout: 30_000 });
      await expectSimpleAnswerKeySurface(employee);
      await expect(employee.getByRole("button", { name: /^A\b/ })).toHaveAttribute("aria-pressed", "true");
      await shell.getByRole("button", { name: "Next question" }).click();
      await expect(employee.getByRole("heading", { name: SINGLE_PROMPT_TITLE })).toBeVisible({ timeout: 30_000 });
      await expectWeightedSingleTurnWorkspace(employee);
    });

    await test.step("Question 2 has no per-Question submit; Submit assessment enables on a valid prompt and opens the report", async () => {
      const submit = employee.getByRole("button", { name: "Submit assessment", exact: true });
      await expect(employee.getByRole("button", { name: "Submit & evaluate" })).toHaveCount(0);
      await expect(submit).toBeEnabled();
      await expect(employee.getByText("Answer every question to submit", { exact: true })).toHaveCount(0);

      // PROMPT is the committed fixture's request; do not change it without
      // re-recording the fixture in data/provider-fixtures/acceptance.json.
      await employee.getByLabel("Your prompt").fill(PROMPT);
      await expect(submit).toBeEnabled();

      // No judging or score before Submit.
      for (const absent of [
        "Final Score",
        "This Attempt's overall score",
        "Your learner label",
        "Result breakdown",
        "Measurement certificate",
        "Weighted total",
      ]) {
        await expect(employee.getByText(absent)).toHaveCount(0);
      }
      await expect(employee.locator('a[href^="/sessions/"]')).toHaveCount(0);
      await expect(employee.locator('a[href*="/result"]')).toHaveCount(0);

      await submit.click();
      await expect(employee).toHaveURL(
        new RegExp(`/employee/assessments/${assessmentId}/result\\?attempt=1$`),
        { timeout: 120_000 },
      );
      await expect(employee.getByRole("heading", { name: "Assessment report", level: 1 })).toBeVisible();
      await expect(employee.locator('a[href^="/sessions/"]')).toHaveCount(0);
      // The Single prompt judge is not replayed in fixture mode, so the report may
      // still be scoring; the one consolidated report is open either way.
      await expect(employee.getByText(/Scoring in progress|Next steps/).first()).toBeVisible();
    });
  } finally {
    await adminContext.close();
    await employeeContext.close();
  }
});
