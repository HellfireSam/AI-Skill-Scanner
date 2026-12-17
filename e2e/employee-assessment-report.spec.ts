import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { createOwnedMcqQuestion } from "./support/owned-questions";
import { LEARNER_LABEL_BANDS } from "../src/lib/learner-labels";

/**
 * Browser coverage for the employee **Assessment report** (#344; T-20261214-006
 * v5 Dossier C, #367; settled decisions 7–15, 21–22; spec §4–§5).
 *
 * The seeded pilot stack is shared by every spec, so the main flow builds its own
 * Assessment and its own employee (the same invite/create/publish seam every
 * employee journey uses) and never depends on a seeded Assessment's mutable
 * state:
 *
 *   admin invites an IT employee and resolves a seeded Business-only Assessment
 *     (undelivered to this employee) → creates, saves and publishes an MCQ-only
 *     Assessment with 2 Attempts
 *   → the employee starts Attempt 1; the bare report route opens the in-progress
 *     Attempt and renders `incomplete` with Continue assessment, Back to home and
 *     Return to Assessments and no fabricated figures
 *   → Continue returns to the Attempt entry; resume, answer wrongly, Submit
 *     assessment → the per-Attempt report (Attempt 1 of 2): the Attempts selector,
 *     score 0, no learner label, no dimension rows, honest feedback, the honest
 *     no-cohort comparison fallback, Next steps (the catalogue's MCQ course link
 *     with category · length and the Course Library footer), only Back to home /
 *     Return to Assessments and no View Attempts or Retake
 *   → Return to Assessments opens the Completed tab; the row's View report link
 *     reopens the report
 *   → start Attempt 2 via the API, answer correctly → report 100 with the Next
 *     steps fallback; the Attempts selector navigates to Attempt 1, which shows
 *     the Final Score with its source Attempt and leaves the Highest score flag
 *     on Attempt 2; the bare route opens the latest Attempt
 *   → a seeded completed report with peers (the review employee's Vendor spend
 *     audit) shows the v5 Dossier C body — the four learner labels with all four
 *     issuer definitions (Fluent active), peer average/percentile/markers/legend,
 *     Result breakdown, two-up feedback, Next steps fallback — and fits one
 *     1440×900 screen (5 cards, no page scroll)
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

const REVIEW_EMPLOYEE_EMAIL =
  process.env.REVIEW_EMPLOYEE_EMAIL?.trim() || "amara.okafor@hk.pwc.com";
const REVIEW_EMPLOYEE_PASSWORD = process.env.REVIEW_EMPLOYEE_PASSWORD || "ReviewPassword123!";
const SEEDED_COMPLETED_ASSESSMENT = "Vendor spend audit";

// Strict ownership (#394): the dedicated Assessment owns a fresh Question, so its
// key is unique per run; the title and option B answer key match the seeded one.
let MCQ_KEY = "json-incident-extraction-report-pending";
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

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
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
      await admin.getByRole("button", { name: "Save draft" }).first().click();
      await expect(admin.getByText("Saved just now")).toBeVisible();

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
        employee.getByText("Attempt 1 of 2 · in progress · highest score · Final Score not yet available"),
      ).toBeVisible();
      // No fabricated completed figures.
      await expect(employee.getByText("This Attempt's result", { exact: true })).toHaveCount(0);
      await expect(employee.getByRole("img", { name: /overall score/i })).toHaveCount(0);
      await expect(employee.getByText("Your learner label")).toHaveCount(0);
      // Back to home and Return to Assessments are the only flow actions; the
      // report has no View Attempts and no Retake.
      await expect(employee.getByRole("link", { name: "Back to home", exact: true })).toHaveAttribute(
        "href",
        "/employee",
      );
      await expect(
        employee.getByRole("link", { name: "Return to Assessments", exact: true }),
      ).toHaveAttribute("href", "/employee/assessments?tab=outstanding");
      await expect(employee.getByRole("link", { name: /View Attempts/i })).toHaveCount(0);
      await expect(employee.getByRole("link", { name: /Retake/i })).toHaveCount(0);
      await expect(employee.getByText("Continue assessment")).toBeVisible();
      const continueLink = employee.getByRole("link", { name: "Continue assessment" });
      await expect(continueLink).toHaveAttribute("href", `/employee/assessments/${assessmentId}`);
      await expect(employee.locator("body")).not.toContainText("Assessment result");

      // Continue resolves through the Attempt entry straight into the in-progress
      // Attempt's current Question (there is no Attempt overview).
      await continueLink.click();
      await expect(employee).toHaveURL(
        new RegExp(`/employee/questions/${MCQ_KEY}\\?assessmentId=${assessmentId}&attempt=1$`),
        { timeout: 30_000 },
      );
      await expect(employee.getByRole("heading", { name: MCQ_TITLE })).toBeVisible();
    });

    await test.step("Attempt 1 (wrong answer): completed report, no label/dimensions, honest feedback, MCQ course anchor", async () => {
      // Option A is wrong for the seeded answer key: the Attempt's result is 0.
      await employee.getByRole("button", { name: /^A\b/ }).click();
      // No per-Question Submit: the only scoring action is the header Submit assessment.
      await expect(employee.getByRole("button", { name: "Submit & evaluate" })).toHaveCount(0);
      const submit = employee.getByRole("button", { name: "Submit assessment", exact: true });
      await expect(submit).toBeEnabled();
      await submit.click();
      await expect(employee).toHaveURL(
        new RegExp(`/employee/assessments/${assessmentId}/result\\?attempt=1$`),
      );
      await expect(employee.getByRole("heading", { name: "Assessment report" })).toBeVisible();

      await expect(
        employee.getByText("Attempt 1 of 2 · highest score · Final Score 0"),
      ).toBeVisible();
      await expect(employee.getByText(new RegExp(`^${assessmentName} · Attempt 1 of 2 · Completed `))).toBeVisible();
      await expect(
        employee.getByRole("img", { name: "This Attempt's overall score 0.0 out of 100" }),
      ).toBeVisible();

      // v5 Dossier C: Next steps (not Recommended courses) carries the course
      // linked to its Course Library row, with the course category and length.
      // The per-Question result heading and the rail's Attempt context are gone.
      await expect(employee.getByText("Next steps", { exact: true })).toBeVisible();
      await expect(
        employee.getByRole("link", { name: "Choosing the Right Prompt: Evidence over Folklore" }),
      ).toHaveAttribute("href", "/employee/course-library#choosing-the-right-prompt");
      const nextStep = employee
        .getByRole("link", { name: "Choosing the Right Prompt: Evidence over Folklore" })
        .locator("xpath=ancestor::li");
      await expect(nextStep).toContainText("Building AI Skills · 30 min");
      expect(await nextStep.getAttribute("data-course-slug")).toBe("choosing-the-right-prompt");
      await expect(
        employee.getByRole("link", { name: "Open Course Library" }),
      ).toHaveAttribute("href", "/employee/course-library");
      await expect(employee.getByText("Recommended courses")).toHaveCount(0);
      await expect(employee.getByText("This Attempt's result", { exact: true })).toHaveCount(0);
      await expect(employee.getByText("Attempt context")).toHaveCount(0);

      // Attempts selector: the viewed Attempt is the only item, selected, and
      // carries the Highest score flag because it is the Final Score source.
      const attempts = employee.getByRole("group", { name: "Attempts" });
      await expect(attempts).toBeVisible();
      const attempt1 = attempts.getByRole("link", { name: /^Attempt 1\b/ });
      await expect(attempts.getByRole("link")).toHaveCount(1);
      await expect(attempt1).toHaveAttribute("aria-pressed", "true");
      await expect(attempt1).toHaveAttribute(
        "href",
        `/employee/assessments/${assessmentId}/result?attempt=1`,
      );
      await expect(attempt1).toContainText("Highest score");

      // With no peer cohort the whole comparison is the honest fallback: no
      // peer average, per-dimension peer values/markers or peer legend.
      await expect(employee.getByText("Assessment comparison", { exact: true })).toBeVisible();
      await expect(
        employee.getByText(
          "No peer attempts yet. The peer average and percentile appear once another employee has submitted this Assessment.",
        ),
      ).toBeVisible();
      await expect(employee.locator("[data-peer-marker]")).toHaveCount(0);
      await expect(employee.locator("[data-peer-value]")).toHaveCount(0);
      await expect(employee.locator("[data-legend-peer]")).toHaveCount(0);

      // MCQ-only: no learner label, no dimension rows, no invented behaviour feedback.
      await expect(employee.getByText("No learner label for this Assessment")).toBeVisible();
      await expect(
        employee.getByText("A learner label is shown only when the Assessment has at least one weighted Question."),
      ).toBeVisible();
      await expect(
        employee.getByText("Answer-key-only Assessment", { exact: true }),
      ).toBeVisible();
      await expect(employee.getByText(/There are no weighted dimension rows/)).toBeVisible();
      await expect(
        employee.getByText(/Answer-key Questions \(Multiple choice and Ordering\) are scored against their answer keys/).first(),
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
      await expect(employee.getByRole("link", { name: /View Attempts/i })).toHaveCount(0);

      // Only Back to home + Return to Assessments; the return link opens the
      // Completed tab, where the row's View report reopens this report.
      await expect(employee.getByRole("link", { name: "Back to home", exact: true })).toHaveAttribute(
        "href",
        "/employee",
      );
      const returnLink = employee.getByRole("link", { name: "Return to Assessments", exact: true });
      await expect(returnLink).toHaveAttribute("href", "/employee/assessments?tab=completed");
      await returnLink.click();
      await expect(employee).toHaveURL(/\/employee\/assessments\?tab=completed$/);
      await expect(employee.getByRole("tab", { name: "Completed", exact: true })).toHaveAttribute(
        "aria-selected",
        "true",
      );
      const row = employee.locator(`[data-assessment-row][data-assessment-id="${assessmentId}"]`);
      await expect(row).toBeVisible();
      await expect(row).toHaveAttribute("data-state", "completed");
      const viewReport = row.getByRole("link", { name: /^View report\b/ });
      await expect(viewReport).toHaveAttribute(
        "href",
        `/employee/assessments/${assessmentId}/result?attempt=1`,
      );
      await viewReport.click();
      await expect(employee).toHaveURL(
        new RegExp(`/employee/assessments/${assessmentId}/result\\?attempt=1$`),
      );
      await expect(employee.getByRole("heading", { name: "Assessment report" })).toBeVisible();
    });

    await test.step("New attempt via API → Attempt 2 (correct answer): 100 and the Final Score source Attempt", async () => {
      // The list's New attempt action and the start API are the same lifecycle
      // call (#342/#343 own the list button); start Attempt 2 through the API.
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
      const submit = employee.getByRole("button", { name: "Submit assessment", exact: true });
      await expect(submit).toBeEnabled();
      await submit.click();
      await expect(employee).toHaveURL(
        new RegExp(`/employee/assessments/${assessmentId}/result\\?attempt=2$`),
      );
      await expect(employee.getByRole("heading", { name: "Assessment report" })).toBeVisible();
      await expect(
        employee.getByText("Attempt 2 of 2 · highest score · Final Score 100"),
      ).toBeVisible();
      await expect(
        employee.getByRole("img", { name: "This Attempt's overall score 100.0 out of 100" }),
      ).toBeVisible();
      // A full-marks MCQ-only Attempt shows the Next steps fallback (with its
      // explanatory note), no course link, no Recommended courses, no learner
      // label and no per-Question result heading.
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
      await expect(
        employee.getByRole("link", { name: "Choosing the Right Prompt: Evidence over Folklore" }),
      ).toHaveCount(0);
      await expect(employee.getByText("Recommended courses")).toHaveCount(0);
      await expect(employee.getByText("This Attempt's result", { exact: true })).toHaveCount(0);
      await expect(employee.getByText("No learner label for this Assessment")).toBeVisible();

      // Both submitted Attempts are in the selector; the viewed Attempt 2 is
      // selected and carries the Highest score flag (the Final Score source).
      const attempts = employee.getByRole("group", { name: "Attempts" });
      const attempt1 = attempts.getByRole("link", { name: /^Attempt 1\b/ });
      const attempt2 = attempts.getByRole("link", { name: /^Attempt 2\b/ });
      await expect(attempts.getByRole("link")).toHaveCount(2);
      await expect(attempt1).toHaveAttribute("aria-pressed", "false");
      await expect(attempt1).toContainText("0.0");
      await expect(attempt1).not.toContainText("Highest score");
      await expect(attempt1).toHaveAttribute(
        "href",
        `/employee/assessments/${assessmentId}/result?attempt=1`,
      );
      await expect(attempt2).toHaveAttribute("aria-pressed", "true");
      await expect(attempt2).toContainText("100.0");
      await expect(attempt2).toContainText("Highest score");
      await expect(attempt2).toHaveAttribute(
        "href",
        `/employee/assessments/${assessmentId}/result?attempt=2`,
      );

      // The selector navigates to the earlier Attempt, which states the Final
      // Score and where it came from.
      await attempt1.click();
      await expect(employee).toHaveURL(
        new RegExp(`/employee/assessments/${assessmentId}/result\\?attempt=1$`),
      );
      await expect(
        employee.getByText("Attempt 1 of 2 · highest score · Final Score 100 (from Attempt 2)"),
      ).toBeVisible();
      await expect(
        employee.getByRole("img", { name: "This Attempt's overall score 0.0 out of 100" }),
      ).toBeVisible();
      const attemptsAtAttempt1 = employee.getByRole("group", { name: "Attempts" });
      await expect(
        attemptsAtAttempt1.getByRole("link", { name: /^Attempt 1\b/ }),
      ).toHaveAttribute("aria-pressed", "true");
      const attempt2FromAttempt1 = attemptsAtAttempt1.getByRole("link", { name: /^Attempt 2\b/ });
      await expect(attempt2FromAttempt1).toHaveAttribute("aria-pressed", "false");
      await expect(attempt2FromAttempt1).toContainText("Highest score");

      // And back to the Final Score source through the selector.
      await attempt2FromAttempt1.click();
      await expect(employee).toHaveURL(
        new RegExp(`/employee/assessments/${assessmentId}/result\\?attempt=2$`),
      );
      await expect(
        employee.getByText("Attempt 2 of 2 · highest score · Final Score 100"),
      ).toBeVisible();
      await expect(
        employee.getByRole("img", { name: "This Attempt's overall score 100.0 out of 100" }),
      ).toBeVisible();

      // The bare route still opens the latest Attempt (Attempt 2).
      await employee.goto(`/employee/assessments/${assessmentId}/result`);
      await expect(
        employee.getByText("Attempt 2 of 2 · highest score · Final Score 100"),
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

test("seeded completed Assessment report: peer values, markers, legend and 1440×900 fit", async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const baseURL = test.info().project.use.baseURL;
  const employeeContext = await browser.newContext({
    baseURL,
    viewport: { width: 1440, height: 900 },
  });
  const employee = await employeeContext.newPage();
  try {
    await signIn(employee, REVIEW_EMPLOYEE_EMAIL, REVIEW_EMPLOYEE_PASSWORD, /\/employee$/);

    // Open the seeded completed report from the Completed tab's View report.
    await employee.goto("/employee/assessments?tab=completed");
    const row = employee
      .locator("[data-assessment-row]")
      .filter({ hasText: SEEDED_COMPLETED_ASSESSMENT });
    await expect(row).toHaveCount(1);
    await expect(row).toHaveAttribute("data-state", "completed");
    const reportLink = row.getByRole("link", { name: /^View report\b/ });
    const reportHref = await reportLink.getAttribute("href");
    expect(reportHref).toMatch(new RegExp(`^/employee/assessments/\\d+/result\\?attempt=\\d+$`));
    await reportLink.click();
    await expect(employee).toHaveURL(new RegExp(`${escapeRegExp(reportHref!)}$`));
    await expect(
      employee.getByRole("heading", { name: "Assessment report", level: 1 }),
    ).toBeVisible();

    // The shared fixed 56px chrome marks Assessments active.
    await expect(
      employee
        .getByRole("navigation", { name: "Primary" })
        .getByRole("link", { name: "Assessments", exact: true }),
    ).toHaveAttribute("aria-current", "page");

    // Attempts selector marks the viewed (and Final Score source) Attempt.
    const attempts = employee.getByRole("group", { name: "Attempts" });
    await expect(attempts).toBeVisible();
    await expect(attempts.locator('[aria-pressed="true"]')).toHaveCount(1);
    await expect(attempts.locator('[aria-pressed="true"]')).toContainText("Highest score");

    // v5 Dossier C rail: score ring + peer comparison, then the four-band learner
    // label with ALL four issuer definitions (the seed's 100 scores Fluent as the
    // active band). The removed "This Attempt's result" heading, rail "Attempt
    // context" footer and "Recommended courses" card must not come back.
    await expect(employee.getByText("Your learner label", { exact: true })).toBeVisible();
    for (const band of LEARNER_LABEL_BANDS) {
      await expect(employee.getByText(band.name, { exact: true }).first()).toBeVisible();
      await expect(employee.getByText(band.range, { exact: true })).toBeVisible();
      await expect(employee.getByText(band.copy, { exact: true })).toBeVisible();
    }
    await expect(employee.getByText("Fluent", { exact: true }).first()).toBeVisible();
    await expect(
      employee.locator('[aria-current="true"]').filter({ hasText: "Fluent" }),
    ).toHaveCount(1);
    await expect(employee.getByText("This Attempt's result", { exact: true })).toHaveCount(0);
    await expect(employee.getByText("Attempt context")).toHaveCount(0);
    await expect(employee.getByText("Recommended courses")).toHaveCount(0);
    const seededBody = await employee.locator("body").innerText();
    expect(seededBody).not.toMatch(/\b(Novice|Explorer|Practitioner|Advanced|Expert)\b/);
    expect(seededBody).not.toContain("Assessment result");
    expect(seededBody).not.toMatch(/\bdemo\b/i);

    // Cohort: peer average + percentile (the pilot seed has ≥20 peer Attempts).
    await expect(employee.getByText("Peer average", { exact: true }).first()).toBeVisible();
    await expect(employee.getByText(/^from \d+ employees$/)).toBeVisible();
    await expect(
      employee.getByText(
        /You scored higher than \d+% of employees who completed this Assessment\./,
      ),
    ).toBeVisible();
    await expect(employee.getByText(/^No peer attempts yet/)).toHaveCount(0);

    // Per-dimension peer values, markers on the bars and the peer legend.
    const peerValues = employee.locator("[data-peer-value]");
    const peerMarkers = employee.locator("[data-peer-marker]");
    expect(await peerValues.count()).toBeGreaterThan(0);
    expect(await peerMarkers.count()).toBe(await peerValues.count());
    await expect(peerValues.first()).toContainText(/^Peer \d+\.\d+$/);
    await expect(employee.locator("[data-legend-score]")).toContainText("Your score");
    await expect(employee.locator("[data-legend-peer]")).toContainText("Peer average");
    await expect(employee.getByText("Result breakdown", { exact: true })).toBeVisible();

    // Two-up feedback: the seeded 100-scoring Attempt met every scored field,
    // so "What you did well" shows its three highest-priority general advice
    // sentences and "What to work on" shows the honest no-gap note (no em-dash
    // in either). No field names, keys, Question wording, stored commentary,
    // Prompting tip line or met / not-met status appears.
    const wellCard = employee.locator('section[aria-labelledby="result-well-title"]');
    const workCard = employee.locator('section[aria-labelledby="result-work-title"]');
    await expect(wellCard.getByRole("heading", { name: "What you did well" })).toBeVisible();
    await expect(workCard.getByRole("heading", { name: "What to work on" })).toBeVisible();
    await expect(wellCard.locator("li")).toHaveCount(3);
    for (const advice of [
      "You assigned the AI a role in your prompts.",
      "You included the context in your prompts.",
      "You specified the output format in your prompts.",
    ]) {
      await expect(wellCard.getByText(advice, { exact: true })).toBeVisible();
    }
    for (const label of ["Context", "Format violations", "Output Format", "Role", "Discrepancies found"]) {
      await expect(wellCard.getByText(label, { exact: true })).toHaveCount(0);
    }
    await expect(workCard.locator("li")).toHaveCount(0);
    await expect(
      employee.getByText("No gap was recorded in this Attempt.", { exact: true }),
    ).toBeVisible();
    await expect(employee.getByText(/Rubric Field/)).toHaveCount(0);
    await expect(employee.getByText(/no stored explanation/)).toHaveCount(0);
    await expect(employee.getByText("Prompting tip:")).toHaveCount(0);
    await expect(employee.getByText("Refine your prompting structures")).toHaveCount(0);

    // Next steps (not Recommended courses): at 100 with no gaps, the honest
    // fallback copy and no course link.
    await expect(employee.getByRole("heading", { name: "Next steps" })).toBeVisible();
    await expect(
      employee.getByText("No recommended next steps for this Attempt.", { exact: true }),
    ).toBeVisible();
    await expect(
      employee.getByText(
        "Recommendations appear here when an Attempt identifies a gap that a course can help close.",
        { exact: true },
      ),
    ).toBeVisible();
    await expect(employee.locator('a[href^="/employee/course-library#"]')).toHaveCount(0);

    // Actions only: Back to home + Return to Assessments; no View Attempts / Retake.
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

    // 1440×900: the Dossier C report fits one screen with no card overflow (no
    // page scroll): 5 cards (rail, Next steps, breakdown, well, work).
    await expect(employee.locator('[data-fit="card"]')).toHaveCount(5);
    const fit = await employee.evaluate(() => {
      const wrap = document.querySelector<HTMLElement>('[data-fit="wrap"]');
      return {
        scrollHeight: document.documentElement.scrollHeight,
        innerHeight: window.innerHeight,
        overflowingCards: [...document.querySelectorAll<HTMLElement>('[data-fit="card"]')].filter(
          (card) => card.scrollHeight > card.clientHeight + 1,
        ).length,
        wrapOverflow: wrap ? wrap.scrollHeight > wrap.clientHeight + 1 : false,
      };
    });
    expect(fit.scrollHeight).toBeLessThanOrEqual(fit.innerHeight + 1);
    expect(fit.overflowingCards).toBe(0);
    expect(fit.wrapOverflow).toBe(false);
  } finally {
    await employeeContext.close();
  }
});
