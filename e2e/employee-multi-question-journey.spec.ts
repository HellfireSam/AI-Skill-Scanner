import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

/**
 * Browser coverage for the **multi-Question employee acceptance journey** (#369),
 * proving the deferred-scoring contract of #366 end to end.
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
 *   → the employee enters from the home Outstanding work row with no Attempt
 *     overview (Start resolves straight into Question 1 of 2 of Attempt 1)
 *   → answering Question 1 and clicking Submit & evaluate shows the Question
 *     handoff only — no score, answer key, feedback, judge progress, result
 *     panel or report/Session link (`Stay on this question` shows the finished
 *     strip with no result either); **Next question** opens Question 2
 *   → an early Submit while Question 2 is unfinished is refused (409
 *     ATTEMPT_INCOMPLETE naming the missing Question)
 *   → answering Question 2 opens the last-Question Submit confirmation — still
 *     no score anywhere and the Attempt state reports no result before Submit
 *   → **Submit assessment** opens exactly one consolidated Assessment report
 *     (Attempt 1 of 1): the report completes immediately for the answer-key
 *     Questions with Final Score 100, no learner label, no recommended next
 *     steps, and no per-Question report link
 *   → Back to home and the Assessments list reflect the finished Attempt (Final
 *     Score, Completed row, View report to the same report); the policy is
 *     exhausted and no surface ever links a `/sessions/...` per-Question report.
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

/**
 * Creates one deterministic Multiple-choice Question through the admin create
 * seam (`POST /api/questions`, the same call the New question form makes). The
 * answer key marks exactly one option per Question, so the pinned Attempt scores
 * deterministically at Submit with no judge involved.
 */
async function createMcqQuestion(
  page: Page,
  title: string,
  correctLabel: "A" | "B",
): Promise<string> {
  const result = await apiFetch<{ ok?: boolean; key?: string; error?: string }>(page, {
    url: "/api/questions",
    method: "POST",
    body: {
      title,
      functionId: null,
      type: "multiple_choice",
      statement: `Which option is the correct answer for ${title}? Select exactly one option.`,
      desiredAnswer: `Option ${correctLabel} is the correct choice.`,
      options: [
        { label: "A", text: "The correct answer", isCorrect: correctLabel === "A" },
        { label: "B", text: "The wrong answer", isCorrect: correctLabel === "B" },
      ],
      rationale: `The key marks option ${correctLabel} as correct.`,
    },
  });
  expect(result.status, JSON.stringify(result.body)).toBe(200);
  expect(result.body.ok).toBe(true);
  expect(typeof result.body.key).toBe("string");
  return result.body.key!;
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

test("multi-Question Attempt: handoff-only Question finishes, early-Submit refusal and one consolidated report at Submit", async ({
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

      // Question 1's answer key is B; Question 2's is A. Both are Ready as soon as
      // the key is complete (deterministic answer key), so both can be published.
      questionOneKey = await createMcqQuestion(admin, questionOneTitle, "B");
      questionTwoKey = await createMcqQuestion(admin, questionTwoTitle, "A");
      expect(questionOneKey).not.toBe(questionTwoKey);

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

      // Question 1 then Question 2, in the order the employee answers them.
      await admin
        .getByLabel("Add a Question")
        .selectOption({ label: `${questionOneTitle} · Multiple choice` });
      await admin.getByRole("button", { name: "Add question" }).click();
      await expect(ordered).toHaveCount(1);
      await admin
        .getByLabel("Add a Question")
        .selectOption({ label: `${questionTwoTitle} · Multiple choice` });
      await admin.getByRole("button", { name: "Add question" }).click();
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

    await test.step("the employee enters from the home Outstanding row — no Attempt overview, Question 1 of 2 of Attempt 1", async () => {
      await employee.goto("/employee");
      const card = employee.getByRole("region", { name: "Outstanding work" });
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

    await test.step("finishing Question 1 shows the handoff only — no score, result or report link", async () => {
      const startRequest = employee.waitForRequest(
        (request) => request.url().endsWith("/api/sessions") && request.method() === "POST",
      );
      // Question 1's answer key is option B.
      await employee.getByRole("button", { name: /^B\b/ }).click();
      await employee.getByRole("button", { name: "Submit & evaluate" }).click();
      const startBody = (await startRequest).postDataJSON() as {
        questionKey?: string;
        assessmentId?: unknown;
        attempt?: unknown;
      };
      expect(startBody.questionKey).toBe(questionOneKey);
      expect(startBody.assessmentId).toBe(assessmentId);
      expect(startBody.attempt).toBe(1);

      // The Question-finished handoff: Next question / Stay on this question.
      const handoff = employee.getByRole("dialog", { name: "Question 1 finished" });
      await expect(handoff).toBeVisible({ timeout: 120_000 });
      await expect(handoff).toContainText("1 of 2 finished");
      await expect(handoff).toContainText("Attempt 1 of 1");
      await expect(handoff.getByRole("link", { name: "Next question" })).toBeVisible();
      await expect(
        handoff.getByRole("button", { name: "Stay on this question", exact: true }),
      ).toBeVisible();
      // The handoff is not an early Submit entry point.
      await expect(handoff.getByRole("button", { name: "Submit assessment" })).toHaveCount(0);
      // Only the handoff: no score, answer key, feedback, judge progress or result.
      for (const absent of [
        "Final Score",
        "overall score",
        "Result breakdown",
        "Your learner label",
        "What you did well",
        "What to work on",
        "Measurement certificate",
        "Weighted total",
        "Evaluation failed",
        "Awaiting judge scoring",
      ]) {
        await expect(handoff.getByText(absent)).toHaveCount(0);
      }
      await expectNoScoreOrResult(employee);

      // The server-side Attempt holds no score or result before Submit.
      const beforeSubmit = await readAttemptState(employee, assessmentId, 1);
      expect(beforeSubmit?.status).toBe("in_progress");
      expect(beforeSubmit?.resultState).toBeNull();
      expect(beforeSubmit?.score).toBeNull();
      expect(beforeSubmit?.questionsDone).toBe(1);
      expect(beforeSubmit?.questionsTotal).toBe(2);
    });

    await test.step("Stay on this question shows no score/answer key/feedback/result; Next question opens Question 2", async () => {
      const handoff = employee.getByRole("dialog", { name: "Question 1 finished" });
      await handoff.getByRole("button", { name: "Stay on this question", exact: true }).click();
      await expect(employee.getByRole("dialog", { name: "Question 1 finished" })).toHaveCount(0);

      // The finished strip stays available (Next question / no Submit on a
      // non-last Question) and still reveals no scoring surface.
      await expect(employee.getByText("Question finished", { exact: true })).toBeVisible();
      await expect(employee.getByRole("link", { name: "Next question" })).toBeVisible();
      await expect(employee.getByRole("button", { name: "Submit assessment" })).toHaveCount(0);
      await expectNoScoreOrResult(employee);
      await expect(employee).toHaveURL(
        new RegExp(`/employee/questions/${questionOneKey}\\?assessmentId=${assessmentId}&attempt=1$`),
      );

      await employee.getByRole("link", { name: "Next question" }).click();
      await expect(employee).toHaveURL(
        new RegExp(`/employee/questions/${questionTwoKey}\\?assessmentId=${assessmentId}&attempt=1$`),
        { timeout: 30_000 },
      );
      await expect(employee.getByText("Attempt overview")).toHaveCount(0);
      await expect(employee.getByRole("heading", { name: questionTwoTitle })).toBeVisible();
      const shell = employee.locator("[data-attempt-shell]");
      await expect(shell).toContainText(assessmentName);
      await expect(shell).toContainText("Question 2 of 2");
      await expect(shell).toContainText("Attempt 1 of 1");
      await expectNoScoreOrResult(employee);
    });

    await test.step("an early Submit while Question 2 is unfinished is refused with ATTEMPT_INCOMPLETE", async () => {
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
      expect(refusal.body.missingQuestionKeys).toEqual([questionTwoKey]);

      // Still in progress with no result and no report: the page stays on Question 2.
      const state = await readAttemptState(employee, assessmentId, 1);
      expect(state?.status).toBe("in_progress");
      expect(state?.resultState).toBeNull();
      expect(state?.score).toBeNull();
      expect(state?.questionsDone).toBe(1);
      expect(state?.submitEligible).toBe(false);
      await expect(employee.getByRole("heading", { name: questionTwoTitle })).toBeVisible();
      await expect(employee).toHaveURL(
        new RegExp(`/employee/questions/${questionTwoKey}\\?assessmentId=${assessmentId}&attempt=1$`),
      );
      await expectNoScoreOrResult(employee);
    });

    await test.step("finishing Question 2 opens the Submit assessment confirmation — still no score before Submit", async () => {
      const startRequest = employee.waitForRequest(
        (request) => request.url().endsWith("/api/sessions") && request.method() === "POST",
      );
      // Question 2's answer key is option A.
      await employee.getByRole("button", { name: /^A\b/ }).click();
      await employee.getByRole("button", { name: "Submit & evaluate" }).click();
      const startBody = (await startRequest).postDataJSON() as {
        questionKey?: string;
        assessmentId?: unknown;
        attempt?: unknown;
      };
      expect(startBody.questionKey).toBe(questionTwoKey);
      expect(startBody.assessmentId).toBe(assessmentId);
      expect(startBody.attempt).toBe(1);

      // The last Question opens the explicit Submit confirmation, never a score
      // or a per-Question report.
      const submitDialog = employee.getByRole("dialog", { name: `Submit ${assessmentName}?` });
      await expect(submitDialog).toBeVisible({ timeout: 120_000 });
      await expect(submitDialog.getByText("All Questions finished", { exact: true })).toBeVisible();
      await expect(submitDialog).toContainText("2 of 2 finished");
      await expect(submitDialog).toContainText("Attempt 1 of 1");
      await expect(
        submitDialog.getByRole("button", { name: "Submit assessment", exact: true }),
      ).toBeVisible();
      await expect(
        submitDialog.getByRole("button", { name: "Keep working", exact: true }),
      ).toBeVisible();
      await expect(submitDialog.getByRole("link", { name: "Next question" })).toHaveCount(0);
      await expect(submitDialog.getByText("Final Score")).toHaveCount(0);
      await expectNoScoreOrResult(employee);

      // Before Submit the Attempt is still in progress with both Questions
      // finished and no score or result stored anywhere the employee can read.
      const beforeSubmit = await readAttemptState(employee, assessmentId, 1);
      expect(beforeSubmit?.status).toBe("in_progress");
      expect(beforeSubmit?.resultState).toBeNull();
      expect(beforeSubmit?.score).toBeNull();
      expect(beforeSubmit?.questionsDone).toBe(2);
      expect(beforeSubmit?.questionsTotal).toBe(2);
      expect(beforeSubmit?.submitEligible).toBe(true);
    });

    await test.step("Submit assessment opens exactly one consolidated Assessment report and scoring completes", async () => {
      await employee
        .getByRole("dialog", { name: `Submit ${assessmentName}?` })
        .getByRole("button", { name: "Submit assessment", exact: true })
        .click();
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

      // MCQ-only report: no learner label, no weighted breakdown, the Next steps
      // fallback (both Questions were answered correctly), no Recommended courses
      // and no per-Question result heading or Session-report link.
      await expect(employee.getByText("No learner label for this Assessment")).toBeVisible();
      await expect(employee.getByText("Multiple choice-only Assessment", { exact: true })).toBeVisible();
      await expect(employee.getByText("Next steps", { exact: true })).toBeVisible();
      await expect(
        employee.getByText("No recommended next steps for this Attempt.", { exact: true }),
      ).toBeVisible();
      await expect(
        employee.getByText(
          "Recommendations appear here when an Attempt identifies a gap that a course can help close.",
          { exact: true },
        ),
      ).toBeVisible();
      await expect(employee.getByText("Recommended courses")).toHaveCount(0);
      await expect(employee.getByText("This Attempt's result", { exact: true })).toHaveCount(0);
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

    await test.step("Back to home reflects the finished Attempt — Completed row, Final Score and View report", async () => {
      await employee.getByRole("link", { name: "Back to home", exact: true }).click();
      await expect(employee).toHaveURL(/\/employee$/);

      const card = employee.getByRole("region", { name: "Outstanding work" });
      const row = card.locator(`[data-home-row="${assessmentId}"]`);
      await expect(row).toHaveCount(1);
      await expect(row).toHaveAttribute("data-home-state", "completed");
      await expect(row).toContainText("Completed");
      await expect(row).toContainText(
        /Assessment · Completed \d{1,2} [A-Z][a-z]{2} \d{4} · Final Score 100 · from Attempt 1/,
      );
      await expect(row.getByRole("link", { name: /^(Start|Resume)\b/ })).toHaveCount(0);
      await expect(row.getByRole("link", { name: `View report for ${assessmentName}` })).toHaveAttribute(
        "href",
        `/employee/assessments/${assessmentId}/result?attempt=1`,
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
      await expect(row.locator("[data-state-line]")).toHaveText(
        /^Completed \d{1,2} [A-Z][a-z]{2} \d{4}$/,
      );
      await expect(row.locator("[data-attempts-used]")).toHaveText("1 of 1 used");
      const finalScore = row.locator("[data-final-score]");
      await expect(finalScore).toContainText("Final Score");
      await expect(finalScore).toContainText("100");
      await expect(finalScore).toContainText("from Attempt 1 · highest score");
      await expect(row.getByRole("link", { name: /^View report\b/ })).toHaveAttribute(
        "href",
        `/employee/assessments/${assessmentId}/result?attempt=1`,
      );
      // The 1-Attempt policy is exhausted: no New attempt, no Retake, no buttons.
      await expect(row.getByRole("link", { name: /^New attempt\b/ })).toHaveCount(0);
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
