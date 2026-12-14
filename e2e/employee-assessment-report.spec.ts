import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

/**
 * Browser coverage for the employee **Assessment report** (#344, T-20261214-006;
 * settled decisions 7–15, 21–22; spec §4–§5).
 *
 * The seeded pilot stack is shared by every spec, so this spec builds its own
 * Assessment and its own employee (the same invite/create/publish seam every
 * employee journey uses) and never depends on a seeded Assessment's mutable
 * state:
 *
 *   admin invites an IT employee and resolves a seeded Business-only Assessment
 *     (undelivered to this employee) → creates, saves and publishes an MCQ-only
 *     Assessment with 2 Attempts
 *   → the employee starts Attempt 1; the bare report route opens the in-progress
 *     Attempt and renders `incomplete` with Continue assessment and no
 *     fabricated figures
 *   → Continue returns to the Attempt entry; resume, answer wrongly, Submit
 *     assessment → the per-Attempt report (Attempt 1 of 2): score 0, no learner
 *     label, no dimension rows, honest feedback, the catalogue's MCQ course link
 *     to its Course Library anchor, no Retake
 *   → View Attempts opens the Assessments list expanded to the row
 *   → Retake → Attempt 2 answered correctly → report 100; viewing Attempt 1 now
 *     shows the Final Score with its source Attempt; the bare route opens the
 *     latest Attempt
 *   → the employee's own `/sessions/[sessionId]` redirects to the Assessment
 *     report; the admin's Session report at the same URL still renders
 *   → undelivered/unknown Assessments, unknown Attempts and invalid attempt
 *     parameters are 404.
 *
 * The `scoring` state (pending judge) is proved by the pure report suite
 * (`npm run test:employee-assessment-report`) and the Attempt foundation suite,
 * because an MCQ-only Assessment has no judging step and a judged Question
 * would depend on the live fixture worker.
 */

const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL?.trim() || "admin@hk.pwc.com";
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD || "admin";

const MCQ_KEY = "it-json-incident-extraction";
const MCQ_TITLE = "JSON incident extraction prompt";
const UNDELIVERED_ASSESSMENT_NAME = "Prompt foundations";
const EMPLOYEE_NAME = "Report Spec Examiner";
const EMPLOYEE_PASSWORD = "report-spec-employee-password";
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

async function waitForLastQuestionComplete(page: Page): Promise<void> {
  await expect(page.getByText("Last Question complete")).toBeVisible({ timeout: 60_000 });
}

test("employee Assessment report: states, Final Score context, actions, course anchors and access scope", async ({
  browser,
}) => {
  test.setTimeout(600_000);
  const baseURL = test.info().project.use.baseURL;
  const adminContext = await browser.newContext({ baseURL });
  const admin = await adminContext.newPage();
  const employeeContext = await browser.newContext({ baseURL });
  const employee = await employeeContext.newPage();
  const employeeEmail = `report-spec.${Date.now()}.${Math.random().toString(16).slice(2, 8)}@hk.pwc.com`;
  const assessmentName = `Report spec ${Date.now()}`;
  let assessmentId: number | null = null;
  let undeliveredAssessmentId: number | null = null;

  try {
    await test.step("admin invites an IT employee and resolves a seeded Business-only Assessment", async () => {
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

      // A seeded Business Assessment is not delivered to an IT employee: its
      // report route must be 404 rather than revealing anything.
      await admin.goto("/admin/assessments");
      const seeded = admin.getByRole("link", { name: UNDELIVERED_ASSESSMENT_NAME, exact: true });
      await expect(seeded).toBeVisible();
      await seeded.click();
      await expect(admin).toHaveURL(/\/admin\/assessments\/\d+/);
      undeliveredAssessmentId = Number(admin.url().match(/\/admin\/assessments\/(\d+)/)?.[1] ?? Number.NaN);
      expect(Number.isInteger(undeliveredAssessmentId) && undeliveredAssessmentId > 0).toBe(true);
    });

    await test.step("admin creates, saves and publishes an MCQ-only Assessment with 2 Attempts", async () => {
      await admin.goto("/admin/assessments");
      await admin.getByRole("link", { name: "New assessment" }).click();
      await expect(admin.getByRole("heading", { name: "New assessment", exact: true })).toBeVisible();
      await admin.getByLabel("Name").fill(assessmentName);
      await admin.getByRole("button", { name: "Create assessment" }).click();
      await expect(admin).toHaveURL(/\/admin\/assessments\/\d+\?section=details/);
      assessmentId = Number(admin.url().match(/\/admin\/assessments\/(\d+)/)?.[1] ?? Number.NaN);
      expect(Number.isInteger(assessmentId) && assessmentId > 0).toBe(true);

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
      await admin.getByRole("button", { name: "Publish assessment" }).click();
      await expect(admin.getByText(/Published as version/)).toBeVisible();
    });

    await test.step("in progress: the bare report route renders incomplete with Continue and no figures", async () => {
      // Start the Attempt through the contract API (the Attempt entry/journey
      // start button is covered by the journey spec).
      const started = await employee.evaluate(
        async (url) => {
          const response = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: "{}",
          });
          return { status: response.status, body: (await response.json()) as Record<string, unknown> };
        },
        `/api/employee/assessments/${assessmentId}/attempts`,
      );
      expect(started.status).toBe(200);
      expect(started.body.ok).toBe(true);

      // The bare route opens the latest Attempt — here the in-progress Attempt 1.
      await employee.goto(`/employee/assessments/${assessmentId}/result`);
      await expect(employee.getByRole("heading", { name: "Assessment report" })).toBeVisible();
      await expect(employee.getByText("Assessment not finished")).toBeVisible();
      await expect(employee.getByText("This result isn't ready yet")).toBeVisible();
      await expect(
        employee.getByText("Attempt 1 of 2 · in progress · highest counts · Final Score not yet available"),
      ).toBeVisible();
      // No fabricated completed figures.
      await expect(employee.getByText("This Attempt's result")).toHaveCount(0);
      await expect(employee.getByRole("img", { name: /overall score/i })).toHaveCount(0);
      await expect(employee.getByText("Your learner label")).toHaveCount(0);
      // Back to home, View Attempts and Return to Assessments are still available.
      await expect(employee.getByRole("link", { name: "Back to home" })).toBeVisible();
      await expect(employee.getByRole("link", { name: "Return to Assessments" })).toBeVisible();
      await expect(employee.getByRole("link", { name: "View Attempts" })).toBeVisible();
      await expect(employee.getByRole("link", { name: /Retake/i })).toHaveCount(0);
      await expect(employee.getByText("Continue assessment")).toBeVisible();
      const continueLink = employee.getByRole("link", { name: "Continue assessment" });
      await expect(continueLink).toHaveAttribute("href", `/employee/assessments/${assessmentId}`);
      await expect(employee.locator("body")).not.toContainText("Assessment result");

      // Continue returns to the Attempt entry route; re-open Question 1 in the
      // in-progress Attempt (the entry's Resume action calls the same API path).
      await continueLink.click();
      await expect(employee).toHaveURL(new RegExp(`/employee/assessments/${assessmentId}$`));
      await employee.goto(
        `/employee/questions/${MCQ_KEY}?assessmentId=${assessmentId}&attempt=1`,
      );
    });

    await test.step("Attempt 1 (wrong answer): completed report, no label/dimensions, honest feedback, MCQ course anchor", async () => {
      // Option A is wrong for the seeded answer key: the Attempt's result is 0.
      await employee.getByRole("button", { name: /^A\b/ }).click();
      await employee.getByRole("button", { name: "Submit & evaluate" }).click();
      await waitForLastQuestionComplete(employee);
      await employee.getByRole("button", { name: "Submit assessment" }).click();
      await expect(employee).toHaveURL(
        new RegExp(`/employee/assessments/${assessmentId}/result\\?attempt=1$`),
      );
      await expect(employee.getByRole("heading", { name: "Assessment report" })).toBeVisible();

      await expect(
        employee.getByText("Attempt 1 of 2 · highest counts · Final Score 0"),
      ).toBeVisible();
      await expect(employee.getByText(new RegExp(`^${assessmentName} · Attempt 1 of 2 · Completed `))).toBeVisible();
      await expect(
        employee.getByRole("img", { name: "This Attempt's overall score 0.0 out of 100" }),
      ).toBeVisible();

      // MCQ-only: no learner label, no dimension rows, no invented behaviour feedback.
      await expect(employee.getByText("No learner label for this Assessment")).toBeVisible();
      await expect(
        employee.getByText("A learner label is shown only when the Assessment has at least one weighted Question."),
      ).toBeVisible();
      await expect(
        employee.getByText("Multiple choice-only Assessment", { exact: true }),
      ).toBeVisible();
      await expect(employee.getByText(/There are no weighted dimension rows/)).toBeVisible();
      await expect(
        employee.getByText(/Multiple choice Questions are scored against the answer key/).first(),
      ).toBeVisible();
      await expect(employee.getByText("Refine your prompting structures")).toHaveCount(0);
      // A genuinely scored 0 is not described as an unscorable Question.
      await expect(employee.getByText(/counted as 0/)).toHaveCount(0);

      // A below-full MCQ maps to the catalogue's MCQ course, linked to its library anchor.
      const courseLink = employee.getByRole("link", {
        name: "Choosing the Right Prompt: Evidence over Folklore",
      });
      await expect(courseLink).toHaveAttribute(
        "href",
        "/employee/course-library#choosing-the-right-prompt",
      );
      await courseLink.click();
      await expect(employee).toHaveURL(/\/employee\/course-library#choosing-the-right-prompt$/);
      await expect(employee.locator("#choosing-the-right-prompt")).toBeVisible();
      await employee.goto(`/employee/assessments/${assessmentId}/result?attempt=1`);

      // Client-facing copy: "Assessment report", no "Assessment result", no demo wording, no Retake.
      const bodyText = await employee.locator("body").innerText();
      expect(bodyText).not.toContain("Assessment result");
      expect(bodyText).not.toMatch(/\bdemo\b/i);
      await expect(employee.getByRole("link", { name: /Retake/i })).toHaveCount(0);
      await expect(employee.getByRole("button", { name: /Retake/i })).toHaveCount(0);

      // View Attempts opens the Assessments list expanded to this row.
      await employee.getByRole("link", { name: "View Attempts" }).click();
      await expect(employee).toHaveURL(
        new RegExp(`/employee/assessments\\?expanded=${assessmentId}#assessment-${assessmentId}$`),
      );
      const row = employee.getByRole("article", { name: assessmentName });
      await expect(row).toBeVisible();
      await expect(employee.locator(`#assessment-${assessmentId}-attempts`)).toBeVisible();
    });

    await test.step("Retake → Attempt 2 (correct answer): 100 and the Final Score source Attempt", async () => {
      // The list's Retake action and the start API are the same lifecycle call
      // (#342/#343 own the list button); start Attempt 2 through the API.
      const second = await employee.evaluate(
        async (url) => {
          const response = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: "{}",
          });
          return { status: response.status, body: (await response.json()) as Record<string, unknown> };
        },
        `/api/employee/assessments/${assessmentId}/attempts`,
      );
      expect(second.status).toBe(200);
      expect((second.body.attempt as { attemptNumber?: number } | undefined)?.attemptNumber).toBe(2);
      await employee.goto(`/employee/questions/${MCQ_KEY}?assessmentId=${assessmentId}&attempt=2`);
      await employee.getByRole("button", { name: /^B\b/ }).click();
      await employee.getByRole("button", { name: "Submit & evaluate" }).click();
      await waitForLastQuestionComplete(employee);
      await employee.getByRole("button", { name: "Submit assessment" }).click();
      await expect(employee).toHaveURL(
        new RegExp(`/employee/assessments/${assessmentId}/result\\?attempt=2$`),
      );
      await expect(employee.getByRole("heading", { name: "Assessment report" })).toBeVisible();
      await expect(
        employee.getByText("Attempt 2 of 2 · highest counts · Final Score 100"),
      ).toBeVisible();
      await expect(
        employee.getByRole("img", { name: "This Attempt's overall score 100.0 out of 100" }),
      ).toBeVisible();
      await expect(employee.getByText("No recommended courses for this Attempt.")).toBeVisible();
      await expect(employee.getByText("No learner label for this Assessment")).toBeVisible();

      // The earlier Attempt's report states the Final Score and where it came from.
      await employee.goto(`/employee/assessments/${assessmentId}/result?attempt=1`);
      await expect(
        employee.getByText("Attempt 1 of 2 · highest counts · Final Score 100 (from Attempt 2)"),
      ).toBeVisible();
      await expect(
        employee.getByRole("img", { name: "This Attempt's overall score 0.0 out of 100" }),
      ).toBeVisible();

      // The bare route still opens the latest Attempt (Attempt 2).
      await employee.goto(`/employee/assessments/${assessmentId}/result`);
      await expect(
        employee.getByText("Attempt 2 of 2 · highest counts · Final Score 100"),
      ).toBeVisible();
      await expect(
        employee.getByRole("img", { name: "This Attempt's overall score 100.0 out of 100" }),
      ).toBeVisible();
    });

    await test.step("the employee's own /sessions/[sessionId] redirects; the admin Session report still renders", async () => {
      const state = await employee.evaluate(
        async (url) => {
          const response = await fetch(url);
          return (await response.json()) as {
            ok?: boolean;
            state?: {
              questions?: { sessionId?: number | null; finishedSessionId?: number | null }[];
            };
          };
        },
        `/api/employee/assessments/${assessmentId}/attempts/1`,
      );
      const sessionId =
        state.state?.questions?.[0]?.finishedSessionId ?? state.state?.questions?.[0]?.sessionId ?? null;
      expect(sessionId).toBeTruthy();

      await employee.goto(`/sessions/${sessionId}`);
      await expect(employee).toHaveURL(
        new RegExp(`/employee/assessments/${assessmentId}/result\\?attempt=1$`),
      );
      await expect(employee.getByRole("heading", { name: "Assessment report" })).toBeVisible();
      // No per-Question report surface for an employee.
      await expect(employee.getByRole("tab", { name: "Session details" })).toHaveCount(0);

      await admin.goto(`/sessions/${sessionId}`);
      await expect(admin).toHaveURL(new RegExp(`/sessions/${sessionId}$`));
      await expect(admin.getByRole("heading", { name: MCQ_TITLE })).toBeVisible();
      await expect(admin.getByRole("tab", { name: "Session details" })).toBeVisible();
    });

    await test.step("undelivered, unknown and invalid report targets are 404", async () => {
      const unknownAttempt = await employee.goto(
        `/employee/assessments/${assessmentId}/result?attempt=99`,
      );
      expect(unknownAttempt?.status()).toBe(404);

      const invalidAttempt = await employee.goto(
        `/employee/assessments/${assessmentId}/result?attempt=not-a-number`,
      );
      expect(invalidAttempt?.status()).toBe(404);

      const unknownAssessment = await employee.goto("/employee/assessments/999999/result");
      expect(unknownAssessment?.status()).toBe(404);

      if (undeliveredAssessmentId !== null) {
        const undelivered = await employee.goto(
          `/employee/assessments/${undeliveredAssessmentId}/result`,
        );
        expect(undelivered?.status()).toBe(404);
      }
    });
  } finally {
    await adminContext.close();
    await employeeContext.close();
  }
});
