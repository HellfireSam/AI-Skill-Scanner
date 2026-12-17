import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { createOwnedMcqQuestion } from "./support/owned-questions";
import { expectAnswerKeyReport } from "./support/answer-key-report";
import { expectSimpleAnswerKeySurface } from "./support/answer-key-session";

/**
 * Browser coverage for the **MCQ quiz walkthrough** (#372/#373, building on the
 * multi-Question journey #369 and the deferred-scoring contract #366).
 *
 * The pilot seed carries only one deterministic Multiple-choice Question, so
 * this spec builds its own Assessment from two fresh Multiple-choice Questions
 * (created through the same admin create seam the New question form uses, each
 * with a deterministic answer key so the report completes without a live judge),
 * delivers it to a fresh named employee and walks it:
 *
 *   admin signs in → invites a fresh IT employee → creates two deterministic
 *     Multiple-choice Questions → creates, saves and publishes a two-Question
 *     Assessment delivered to that employee by name
 *   → the employee enters from the home Upcoming Assessments row with no Attempt
 *     overview (Start resolves straight into Question 1 of 2 of Attempt 1)
 *   → the quiz band offers Previous/Next arrows; selecting an answer and
 *     clicking **Next** records the answer with no score, no per-Question submit
 *     and no handoff overlay, and opens Question 2
 *   → the **Previous** arrow reopens Question 1 showing its saved answer; a
 *     changed answer is recorded as the new answer
 *   → Next always advances when navigation is ready: an empty Multiple choice
 *     Question can be skipped (no Session record, Question stays unanswered)
 *   → an early Submit while Question 2 is unanswered opens one confirmation
 *     dialog (1 Question is unanswered and will count as 0; Keep working primary
 *     / Submit assessment secondary); Keep working keeps the Attempt in progress
 *   → answering Question 2 leaves the one **Submit assessment** available; with
 *     every Question answered it proceeds directly, persists the answer and opens
 *     exactly one consolidated Assessment report (Attempt 1 of 1): the answer-key
 *     Questions complete immediately with Final Score 100, the one-card
 *     answer-key report (Fluent label, peer fallback and foundation Next steps),
 *     and no per-Question report link
 *   → Back to home shows the all-clear Upcoming Assessments card and the
 *     completed status; the Assessments list holds the Completed row with the
 *     Final Score and View report to the same report; the policy is exhausted
 *     and no surface ever links a `/sessions/...` per-Question report.
 *
 * The employee Attempt is the only scoring unit the employee can see: scoring
 * happens at Submit assessment, never when a Question finishes.
 */

const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL?.trim() || "admin@hk.pwc.com";
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD || "admin";

const EMPLOYEE_NAME = "Multi Question Examiner";
const EMPLOYEE_PASSWORD = "multi-question-employee-password";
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

interface ApiResult<T = Record<string, unknown>> {
  status: number;
  body: T;
}

async function apiFetch<T = Record<string, unknown>>(
  page: Page,
  input: { url: string; method?: string; body?: unknown },
): Promise<ApiResult<T>> {
  return page.evaluate(
    async ({ url, method, body }) => {
      const response = await fetch(url, {
        method: method ?? "GET",
        headers:
          body === undefined
            ? { accept: "application/json" }
            : { "Content-Type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const text = await response.text();
      let parsed: unknown = {};
      try {
        parsed = text ? JSON.parse(text) : {};
      } catch {
        parsed = { raw: text };
      }
      return { status: response.status, body: parsed as Record<string, unknown> };
    },
    input,
  ) as Promise<ApiResult<T>>;
}

interface AttemptState {
  status?: string | null;
  resultState?: string | null;
  score?: number | null;
  questionsDone?: number;
  questionsTotal?: number;
  submitEligible?: boolean;
  submissionReason?: string | null;
}

/** The employee's own server-authoritative read of one Attempt. */
async function readAttemptState(
  page: Page,
  assessmentId: number,
  attemptNumber: number,
): Promise<AttemptState | undefined> {
  return page.evaluate(
    async (url) => {
      const response = await fetch(url);
      const body = (await response.json()) as { state?: AttemptState };
      return body.state;
    },
    `/api/employee/assessments/${assessmentId}/attempts/${attemptNumber}`,
  );
}

/** Asserts the page shows none of the employee-visible scoring surfaces. */
async function expectNoScoreOrResult(page: Page): Promise<void> {
  await expect(page.locator('a[href^="/sessions/"]')).toHaveCount(0);
  await expect(page.locator('a[href*="/result"]')).toHaveCount(0);
  for (const text of [
    "Final Score",
    "This Attempt's overall score",
    "Your learner label",
    "Result breakdown",
    "What you did well",
    "What to work on",
    "Measurement certificate",
    "Weighted total",
    "Evaluation failed",
    "Awaiting judge scoring",
  ]) {
    await expect(page.getByText(text)).toHaveCount(0);
  }
  await expect(page.getByRole("heading", { name: "Assessment report" })).toHaveCount(0);
}

test("multi-Question Attempt: arrow navigation, saved answers, early-Submit refusal and one consolidated report at Submit", async ({
  browser,
}) => {
  test.setTimeout(600_000);
  const baseURL = test.info().project.use.baseURL;
  const adminContext = await browser.newContext({ baseURL });
  const admin = await adminContext.newPage();
  const employeeContext = await browser.newContext({ baseURL });
  const employee = await employeeContext.newPage();
  const stamp = `${Date.now()}.${Math.random().toString(16).slice(2, 8)}`;
  const employeeEmail = `multi-question.${stamp}@hk.pwc.com`;
  const assessmentName = `Multi-question journey ${stamp}`;
  const questionOneTitle = `Multi-question MCQ A ${stamp}`;
  const questionTwoTitle = `Multi-question MCQ B ${stamp}`;
  const visitedUrls: string[] = [];
  employee.on("framenavigated", (frame) => {
    if (frame === employee.mainFrame()) visitedUrls.push(frame.url());
  });
  let assessmentId = 0;
  let questionOneKey = "";
  let questionTwoKey = "";

  try {
    await test.step("admin invites a fresh IT employee and creates two deterministic Multiple-choice Questions", async () => {
      await signIn(admin, ADMIN_EMAIL, ADMIN_PASSWORD, /\/admin\/dashboard$/);

      await admin.goto("/admin/people");
      await admin.getByRole("button", { name: "New account", exact: true }).click();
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

      // The invite is redeemed out of band, exactly as an employee would; the
      // employee must exist before the publish snapshot that delivers to them.
      await employee.goto(inviteUrl!);
      await employee.locator('input[name="password"]').fill(EMPLOYEE_PASSWORD);
      await employee.locator('input[name="confirm"]').fill(EMPLOYEE_PASSWORD);
      await employee.getByRole("button", { name: "Set password" }).click();
      await expect(employee).toHaveURL(/\/login\?invited=1/);
      await signIn(employee, employeeEmail, EMPLOYEE_PASSWORD, /\/employee$/);
      await expect(employee).toHaveURL(/\/employee$/);
    });

    await test.step("admin creates, saves and publishes the dedicated two-Question Assessment for the employee by name", async () => {
      await admin.goto("/admin/assessments");
      await admin.getByRole("link", { name: "New assessment" }).click();
      await expect(admin.getByRole("heading", { name: "New assessment", exact: true })).toBeVisible();
      await admin.getByLabel("Name").fill(assessmentName);
      await admin.getByRole("button", { name: "Create assessment" }).click();
      await expect(admin).toHaveURL(/\/admin\/assessments\/\d+\?section=details/);
      assessmentId = Number(new URL(admin.url()).pathname.split("/").pop());
      expect(Number.isInteger(assessmentId) && assessmentId > 0).toBe(true);

      const sections = admin.getByRole("tablist", { name: "Assessment sections" });
      await sections.getByRole("tab", { name: "Questions", exact: true }).click();
      const ordered = admin.getByRole("list", { name: "Ordered Questions" }).getByRole("listitem");

      // Strict Question ownership (#394): Question 1 then Question 2 are created
      // inside this Assessment (answer key B, then A), so they join the ordered
      // membership at once and are Ready as soon as the key is complete.
      questionOneKey = await createOwnedMcqQuestion(admin, {
        assessmentId,
        title: questionOneTitle,
        correct: "B",
      });
      questionTwoKey = await createOwnedMcqQuestion(admin, {
        assessmentId,
        title: questionTwoTitle,
        correct: "A",
      });
      expect(questionOneKey).not.toBe(questionTwoKey);
      await admin.reload();
      await admin.getByRole("tablist", { name: "Assessment sections" }).getByRole("tab", { name: "Questions", exact: true }).click();
      await expect(ordered).toHaveCount(2);
      await expect(ordered.nth(0)).toContainText(questionOneTitle);
      await expect(ordered.nth(1)).toContainText(questionTwoTitle);
      await admin.getByRole("button", { name: "Save draft" }).first().click();
      await expect(admin.getByText("Saved just now")).toBeVisible();

      // Deliver by name only, so the Assessment reaches this employee alone.
      await sections.getByRole("tab", { name: "Examinees", exact: true }).click();
      await admin.getByLabel("Search the directory").fill(employeeEmail);
      const searchResult = admin
        .getByRole("list", { name: "Search results" })
        .getByRole("listitem")
        .filter({ hasText: employeeEmail })
        .first();
      await expect(searchResult).toBeVisible();
      await searchResult.getByRole("button", { name: "Add", exact: true }).click();
      await expect(
        admin.getByRole("list", { name: "Named Examinees" }).getByRole("listitem"),
      ).toHaveCount(1);
      await admin.getByRole("button", { name: "Save draft" }).first().click();
      await expect(admin.getByText("Saved just now")).toBeVisible();

      // Publish the frozen version that delivers to the named employee.
      await sections.getByRole("tab", { name: "Publish", exact: true }).click();
      const publish = admin.getByRole("button", { name: "Publish assessment" });
      await expect(publish).toBeEnabled();
      await publish.click();
      await expect(admin.getByText(/Published as version/)).toBeVisible();
    });

    await test.step("the employee enters from the home Upcoming Assessments row — no Attempt overview, Question 1 of 2 of Attempt 1", async () => {
      await employee.goto("/employee");
      const card = employee.getByRole("region", { name: "Upcoming Assessments" });
      const row = card.locator("[data-home-row]").filter({ hasText: assessmentName });
      await expect(row).toHaveCount(1);
      await expect(row).toHaveAttribute("data-home-state", "not_started");
      await expect(row).toContainText("Not started");
      await expect(row.getByRole("link", { name: `Start ${assessmentName}` })).toBeVisible();
      await row.getByRole("link", { name: `Start ${assessmentName}` }).click();

      // No Attempt overview: Start resolves straight into the first Question.
      await expect(employee).toHaveURL(
        new RegExp(`/employee/questions/${questionOneKey}\\?assessmentId=${assessmentId}&attempt=1$`),
        { timeout: 30_000 },
      );
      await expect(employee.getByText("Attempt overview")).toHaveCount(0);
      await expect(employee.getByRole("button", { name: "Start assessment", exact: true })).toHaveCount(
        0,
      );

      await expect(employee.getByRole("heading", { name: questionOneTitle })).toBeVisible();
      await expectSimpleAnswerKeySurface(employee);
      const shell = employee.locator("[data-attempt-shell]");
      await expect(shell).toBeVisible();
      await expect(shell).toContainText("Assessment");
      await expect(shell).toContainText(assessmentName);
      await expect(shell).toContainText("Question 1 of 2");
      await expect(shell).toContainText("Attempt 1 of 1");
      await expect(shell.getByRole("button", { name: "Exit assessment", exact: true })).toBeVisible();
      await expect(employee.locator('a[href^="/sessions/"]')).toHaveCount(0);
      expect(visitedUrls.some((url) => url.includes("/sessions/"))).toBe(false);
    });

    await test.step("the quiz band offers Previous/Next arrows and no per-Question Submit & evaluate", async () => {
      const shell = employee.locator("[data-attempt-shell]");
      await expect(shell.getByRole("button", { name: "Previous question" })).toBeDisabled();
      // Next always advances when navigation is ready (#420): an empty Multiple
      // choice is a skip, not a blocker. Submit is always available in progress.
      await expect(shell.getByRole("button", { name: "Next question" })).toBeEnabled();
      await expect(employee.getByRole("button", { name: "Submit & evaluate" })).toHaveCount(0);
      await expect(employee.getByRole("button", { name: "Submit assessment", exact: true })).toBeEnabled();
      await expect(employee.getByText("Answer every question to submit")).toHaveCount(0);
      await expectNoScoreOrResult(employee);
    });

    await test.step("selecting an answer and clicking Next records the answer, opens Question 2 and shows no score", async () => {
      // Question 1's answer key is option B; choose A now and change it after going back.
      await employee.getByRole("button", { name: /^A\b/ }).click();
      const next = employee.locator("[data-attempt-shell]").getByRole("button", { name: "Next question" });
      await expect(next).toBeEnabled();
      await next.click();
      await expect(employee).toHaveURL(
        new RegExp(`/employee/questions/${questionTwoKey}\\?assessmentId=${assessmentId}&attempt=1$`),
        { timeout: 30_000 },
      );
      await expect(employee.getByRole("heading", { name: questionTwoTitle })).toBeVisible();
      await expectSimpleAnswerKeySurface(employee);
      await expect(employee.getByText("Attempt overview")).toHaveCount(0);
      const shell = employee.locator("[data-attempt-shell]");
      await expect(shell).toContainText("Question 2 of 2");
      await expect(shell).toContainText("Attempt 1 of 1");
      await expect(employee.getByRole("button", { name: "Submit assessment", exact: true })).toBeEnabled();

      const state = await readAttemptState(employee, assessmentId, 1);
      expect(state?.status).toBe("in_progress");
      expect(state?.resultState).toBeNull();
      expect(state?.score).toBeNull();
      expect(state?.questionsDone).toBe(1);
      expect(state?.questionsTotal).toBe(2);
      await expectNoScoreOrResult(employee);
    });

    await test.step("the Previous arrow reopens Question 1 with its saved answer; changing it records the new answer", async () => {
      await employee.locator("[data-attempt-shell]").getByRole("button", { name: "Previous question" }).click();
      await expect(employee).toHaveURL(
        new RegExp(`/employee/questions/${questionOneKey}\\?assessmentId=${assessmentId}&attempt=1$`),
        { timeout: 30_000 },
      );
      await expect(employee.getByRole("heading", { name: questionOneTitle })).toBeVisible();
      // The saved answer (A) is shown selected.
      await expect(employee.getByRole("button", { name: /^A\b/ })).toHaveAttribute("aria-pressed", "true");
      // Change it to the correct key (B) and move on to Question 2.
      await employee.getByRole("button", { name: /^B\b/ }).click();
      await employee.locator("[data-attempt-shell]").getByRole("button", { name: "Next question" }).click();
      await expect(employee).toHaveURL(
        new RegExp(`/employee/questions/${questionTwoKey}\\?assessmentId=${assessmentId}&attempt=1$`),
        { timeout: 30_000 },
      );
      const state = await readAttemptState(employee, assessmentId, 1);
      expect(state?.status).toBe("in_progress");
      expect(state?.questionsDone).toBe(1);
      expect(state?.score).toBeNull();
      await expectNoScoreOrResult(employee);
    });

    await test.step("an early Submit while Question 2 is unanswered opens one confirmation; Keep working keeps the Attempt in progress", async () => {
      const submit = employee.getByRole("button", { name: "Submit assessment", exact: true });
      await expect(submit).toBeEnabled();
      await submit.click();
      const dialog = employee.getByRole("dialog", { name: "Submit assessment?" });
      await expect(dialog).toBeVisible();
      await expect(dialog).toContainText("1 Question is unanswered and will count as 0");
      const keepWorking = dialog.getByRole("button", { name: "Keep working", exact: true });
      await expect(keepWorking).toHaveClass(/btn-primary/);
      const confirm = dialog.getByRole("button", { name: "Submit assessment", exact: true });
      await expect(confirm).toHaveClass(/btn-secondary/);
      await keepWorking.click();
      await expect(dialog).toHaveCount(0);

      // Still in progress with no result and no report: the page stays on Question 2.
      const state = await readAttemptState(employee, assessmentId, 1);
      expect(state?.status).toBe("in_progress");
      expect(state?.resultState).toBeNull();
      expect(state?.score).toBeNull();
      expect(state?.questionsDone).toBe(1);
      expect(state?.submitEligible).toBe(true);
      await expect(employee.getByRole("heading", { name: questionTwoTitle })).toBeVisible();
      await expect(employee).toHaveURL(
        new RegExp(`/employee/questions/${questionTwoKey}\\?assessmentId=${assessmentId}&attempt=1$`),
      );
      await expectNoScoreOrResult(employee);
    });

    await test.step("answering Question 2 leaves the one Submit assessment available — still no score before Submit", async () => {
      // Question 2's answer key is option A.
      await employee.getByRole("button", { name: /^A\b/ }).click();
      const submit = employee.getByRole("button", { name: "Submit assessment", exact: true });
      await expect(submit).toBeEnabled();
      await expect(employee.getByRole("button", { name: "Submit & evaluate" })).toHaveCount(0);
      await expect(employee.getByRole("dialog")).toHaveCount(0);
      await expectNoScoreOrResult(employee);

      // The answer is saved only when the employee moves or submits, so the
      // server-side Attempt still reports Question 2 unanswered until Submit;
      // submitEligible is true for every in-progress Attempt before the deadline.
      const beforeSubmit = await readAttemptState(employee, assessmentId, 1);
      expect(beforeSubmit?.status).toBe("in_progress");
      expect(beforeSubmit?.resultState).toBeNull();
      expect(beforeSubmit?.score).toBeNull();
      expect(beforeSubmit?.questionsDone).toBe(1);
      expect(beforeSubmit?.submitEligible).toBe(true);
    });

    await test.step("Submit assessment opens exactly one consolidated Assessment report and scoring completes", async () => {
      await employee.getByRole("button", { name: "Submit assessment", exact: true }).click();
      await expect(employee).toHaveURL(
        new RegExp(`/employee/assessments/${assessmentId}/result\\?attempt=1$`),
        { timeout: 60_000 },
      );

      // Exactly one consolidated Assessment report — one report heading and the
      // only report link on the page is this Attempt's own Attempts selector item.
      await expect(
        employee.getByRole("heading", { name: "Assessment report", level: 1 }),
      ).toHaveCount(1);
      await expect(
        employee.getByRole("heading", { name: "Assessment report", level: 1 }),
      ).toBeVisible();
      const reportLinks = employee.locator('a[href*="/result"]');
      await expect(reportLinks).toHaveCount(1);
      await expect(reportLinks.first()).toHaveAttribute(
        "href",
        `/employee/assessments/${assessmentId}/result?attempt=1`,
      );

      // Scoring starts at Submit: the deterministically scored Multiple-choice
      // Attempt completes immediately with Final Score 100.
      await expect(
        employee.getByText("Attempt 1 of 1 · highest score · Final Score 100"),
      ).toBeVisible({ timeout: 60_000 });
      await expect(
        employee.getByText(new RegExp(`^${escapeRegExp(assessmentName)} · Attempt 1 of 1 · Completed `)),
      ).toBeVisible();
      await expect(
        employee.getByRole("img", { name: "This Attempt's overall score 100.0 out of 100" }),
      ).toBeVisible();

      // The consolidated Attempt state: submitted at the employee's request and
      // completed with the deterministic score.
      const settled = await readAttemptState(employee, assessmentId, 1);
      expect(settled?.status).toBe("submitted");
      expect(settled?.submissionReason).toBe("employee");
      expect(settled?.resultState).toBe("completed");
      expect(settled?.score).toBe(100);

      // A repeat Submit is idempotent: it succeeds, keeps the same single
      // submitted Attempt and does not re-score or change the completed result.
      const repeatedSubmit = await employee.evaluate(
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
      expect(repeatedSubmit.status).toBe(200);
      expect(repeatedSubmit.body.ok).toBe(true);
      const afterRepeat = await readAttemptState(employee, assessmentId, 1);
      expect(afterRepeat?.status).toBe("submitted");
      expect(afterRepeat?.resultState).toBe("completed");
      expect(afterRepeat?.score).toBe(100);

      // Attempts selector: this Attempt, selected, carrying the Highest score flag.
      const attempts = employee.getByRole("group", { name: "Attempts" });
      await expect(attempts).toBeVisible();
      const attemptOne = attempts.getByRole("link", { name: /^Attempt 1\b/ });
      await expect(attempts.getByRole("link")).toHaveCount(1);
      await expect(attemptOne).toHaveAttribute("aria-pressed", "true");
      await expect(attemptOne).toHaveAttribute(
        "href",
        `/employee/assessments/${assessmentId}/result?attempt=1`,
      );
      await expect(attemptOne).toContainText("Highest score");

      // Answer-key report: the Fluent label with all four definitions, the peer
      // fallback below the wheel and the three Foundational AI Skills Next steps;
      // no Recommended courses, no per-Question result heading or Session link.
      await expectAnswerKeyReport(employee, "Fluent");
      await expect(employee.getByText("Assessment comparison", { exact: true })).toBeVisible();
      await expect(
        employee.getByText(
          "No peer attempts yet. The peer average and percentile appear once another employee has submitted this Assessment.",
        ),
      ).toBeVisible();
      await expect(employee.getByRole("link", { name: /View Attempts/i })).toHaveCount(0);
      await expect(employee.getByRole("link", { name: /Retake|New attempt/i })).toHaveCount(0);
      await expect(employee.getByRole("button", { name: /Retake|New attempt/i })).toHaveCount(0);
      await expect(employee.locator('a[href^="/sessions/"]')).toHaveCount(0);
      await expect(employee.getByRole("link", { name: "Back to home", exact: true })).toHaveAttribute(
        "href",
        "/employee",
      );
      await expect(
        employee.getByRole("link", { name: "Return to Assessments", exact: true }),
      ).toHaveAttribute("href", "/employee/assessments?tab=completed");
      const reportText = await employee.locator("body").innerText();
      expect(reportText).not.toMatch(/\bdemo\b/i);
      expect(reportText).not.toContain("Assessment result");
    });

    await test.step("Back to home shows the all-clear Upcoming card and the completed status; the report is on the list", async () => {
      await employee.getByRole("link", { name: "Back to home", exact: true }).click();
      await expect(employee).toHaveURL(/\/employee$/);

      // T-20261217-001: completed rows are removed from the home.
      const card = employee.getByRole("region", { name: "Upcoming Assessments" });
      await expect(card.locator(`[data-home-row="${assessmentId}"]`)).toHaveCount(0);
      await expect(card.getByText("No Assessments outstanding", { exact: true })).toBeVisible();
      await expect(card.getByRole("link", { name: `View report for ${assessmentName}` })).toHaveCount(0);
      // With only the completed result left, All Assessments follows the home
      // state to the Completed tab (the shipped state-following target).
      await expect(card.getByRole("link", { name: /All Assessments/ })).toHaveAttribute(
        "href",
        "/employee/assessments?tab=completed",
      );
      // The live status strip names the completed Assessment.
      const status = employee.locator("[data-home-status]");
      await expect(status).toHaveAttribute("data-home-status", "completed");
      await expect(status).toContainText(
        new RegExp(`${escapeRegExp(assessmentName)} completed \\d{1,2} [A-Z][a-z]{2} \\d{4}`),
      );
      await expect(employee.locator('a[href^="/sessions/"]')).toHaveCount(0);
    });

    await test.step("the Assessments list Completed row reflects the finished Attempt — Final Score, View report and no further Attempt", async () => {
      await employee
        .getByRole("navigation", { name: "Primary" })
        .getByRole("link", { name: "Assessments", exact: true })
        .click();
      await expect(employee).toHaveURL(/\/employee\/assessments$/);
      await expect(employee.getByRole("heading", { name: "Assessments", level: 1 })).toBeVisible();

      // Nothing is outstanding; the finished Assessment lives in Completed.
      const outstandingPanel = employee.getByRole("tabpanel", { name: "Outstanding", exact: true });
      await expect(outstandingPanel).toBeVisible();
      await expect(
        outstandingPanel.locator(`[data-assessment-row][data-assessment-id="${assessmentId}"]`),
      ).toHaveCount(0);

      await employee.getByRole("tab", { name: "Completed", exact: true }).click();
      await expect(employee).toHaveURL(/\/employee\/assessments\?tab=completed$/);
      const completedPanel = employee.getByRole("tabpanel", { name: "Completed", exact: true });
      await expect(completedPanel.getByRole("table", { name: "Completed Assessments" })).toBeVisible();

      const row = completedPanel.locator(
        `[data-assessment-row][data-assessment-id="${assessmentId}"]`,
      );
      await expect(row).toHaveCount(1);
      await expect(row).toHaveAttribute("data-state", "completed");
      await expect(row.locator("[data-status-cell]")).toHaveText("Completed");
      await expect(row.locator("[data-completion-date]")).toHaveText(
        /^\d{1,2} [A-Z][a-z]+ \d{4}$/,
      );
      await expect(row.locator("[data-attempts-used]")).toHaveText("1 of 1");
      const finalScore = row.locator("[data-score]");
      await expect(finalScore).toHaveText(/^\d+(?:\.\d)?$/);
      await expect(finalScore).toContainText("100");
      await expect(finalScore).not.toContainText("from Attempt");
      await expect(row.getByRole("link", { name: /^View report\b/ })).toHaveAttribute(
        "href",
        `/employee/assessments/${assessmentId}/result?attempt=1`,
      );
      // The 1-Attempt policy is exhausted: New attempt stays present but disabled.
      await expect(row.locator('[data-action="new_attempt"]')).toHaveAttribute(
        "aria-disabled",
        "true",
      );
      await expect(row.getByRole("link", { name: /^Retake\b/ })).toHaveCount(0);
      await expect(row.getByRole("button")).toHaveCount(0);
      await expect(employee.locator('a[href^="/sessions/"]')).toHaveCount(0);
      const listText = await employee.locator("body").innerText();
      expect(listText).not.toMatch(/\bdemo\b/i);
      expect(listText).not.toContain("Assessment result");

      // The list's View report link resolves back to the same consolidated report.
      await row.getByRole("link", { name: /^View report\b/ }).click();
      await expect(employee).toHaveURL(
        new RegExp(`/employee/assessments/${assessmentId}/result\\?attempt=1$`),
      );
      await expect(
        employee.getByRole("heading", { name: "Assessment report", level: 1 }),
      ).toBeVisible();
      await expect(
        employee.getByText("Attempt 1 of 1 · highest score · Final Score 100"),
      ).toBeVisible();

      // No employee surface ever navigated to a per-Question Session report.
      expect(visitedUrls.some((url) => url.includes("/sessions/"))).toBe(false);
      await expect(employee.locator('a[href^="/sessions/"]')).toHaveCount(0);
    });
  } finally {
    await adminContext.close();
    await employeeContext.close();
  }
});
