import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { createOwnedMcqQuestion } from "./support/owned-questions";

/**
 * The employee walkthrough on a fresh **pilot** seed (#348; settled decisions,
 * refined T-20261214-006 UI):
 *
 *   log in → Employee home → see the seeded outstanding and completed
 *   Assessments → enter the outstanding Assessment from its home row directly
 *   into Question 1 (there is no Attempt overview) → work the Question → Submit
 *   assessment on the last Question → the per-Attempt Assessment report with its
 *   Final Score context and Attempts selector → return to the Assessments list
 *   tabs → New attempt starts Attempt 2 → Attempts exhausted (no New attempt;
 *   the start API refuses with ATTEMPT_LIMIT_REACHED).
 *
 * The seed re-creates the review accounts (`REVIEW_EMPLOYEE_*`). Amara is
 * delivered **Prompt foundations** (one Conversation Question, not started) and has
 * **Vendor spend audit** completed, so the seeded outstanding/completed entries
 * are proved against real seeded state. The seeded Prompt foundations holds the
 * Single prompt and the Conversation, whose live agent exchange is not in the
 * committed acceptance provider bundle, so the admin also creates a dedicated
 * deterministic Multiple-choice Assessment delivered to Amara by name (overdue
 * display-only due date, 2 Attempts) for the completed pass.
 *
 * The refined UI boundary this spec pins:
 *
 * - the shared 56px employee header: Dashboard / Assessments / Course Library
 *   (no Insights);
 * - home rows simplified to `Assessment · Due …` and `Completed … · Final Score
 *   X · from Attempt N`, the real analytics cards (#397: Fluent at 100, peer
 *   percentiles, Assessment journey; Key takeaways general prompting advice
 *   from scored field outcomes) and no Retake;
 * - no Attempt overview: Start / New attempt / Resume resolve straight into the
 *   current Question (or the report once completed);
 * - the Attempt band (Assessment | name | Question X of Y | Attempt N of M |
 *   Exit assessment), the one Time remaining clock in the session header and the
 *   last-Question Submit confirmation overlay;
 * - the report's Attempts selector, Final Score context wording (`highest
 *   score`) and its Back to home / Return to Assessments actions only;
 * - the Assessments list's three tabs, flat table, Final Score column, View
 *   report and New attempt actions, and the 2-Attempt exhaustion refusal.
 *
 * No client-facing copy says "demo" or "Assessment result", and no employee
 * page links the admin-only per-Question Session report.
 */

const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL?.trim() || "admin@hk.pwc.com";
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD || "admin";

const REVIEW_EMAIL = process.env.REVIEW_EMPLOYEE_EMAIL?.trim() || "amara.okafor@hk.pwc.com";
const REVIEW_PASSWORD = process.env.REVIEW_EMPLOYEE_PASSWORD || "ReviewPassword123!";

const PROMPT_FOUNDATIONS = "Prompt foundations";
const VENDOR_SPEND_AUDIT = "Vendor spend audit";
const PROMPT_QUESTION_KEY = "operations-fix-prioritisation-evidence";
const PROMPT_QUESTION_TITLE = "Prioritisation of engineering fixes supported by evidence";

let MCQ_KEY = "json-incident-extraction-walkthrough-pending";
const MCQ_TITLE = "JSON incident extraction prompt";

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

function listRowById(page: Page, assessmentId: number) {
  return page.locator(`[data-assessment-row][data-assessment-id="${assessmentId}"]`);
}

function assessmentsTab(page: Page, name: string) {
  return page.getByRole("tab", { name, exact: true });
}

function assessmentsPanel(page: Page, name: string) {
  return page.getByRole("tabpanel", { name, exact: true });
}

/** A same-origin POST from the signed-in employee page (cookies + Origin carry). */
async function employeePost(
  page: Page,
  path: string,
  body: unknown,
): Promise<{ status: number; data: Record<string, unknown> }> {
  return page.evaluate(
    async ({ path, body }) => {
      const response = await fetch(path, {
        method: "POST",
        headers: { "content-type": "application/json", origin: window.location.origin },
        body: JSON.stringify(body),
      });
      const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      return { status: response.status, data };
    },
    { path, body },
  );
}

/**
 * Creates a dedicated Multiple-choice Assessment delivered to Amara by name:
 * a past display-only due date, 2 Attempts and the deterministic seeded MCQ.
 */
async function createDedicatedAssessment(
  admin: Page,
  input: { name: string; dueDate: string; examineeEmail: string; maxAttempts: number },
): Promise<number> {
  await admin.goto("/admin/assessments");
  await admin.getByRole("link", { name: "New assessment" }).click();
  await expect(admin.getByRole("heading", { name: "New assessment", exact: true })).toBeVisible();
  await admin.getByLabel("Name").fill(input.name);
  await admin.getByRole("button", { name: "Create assessment" }).click();
  await expect(admin).toHaveURL(/\/admin\/assessments\/\d+\?section=details/);
  const assessmentId = Number(new URL(admin.url()).pathname.split("/").pop());
  expect(Number.isInteger(assessmentId) && assessmentId > 0).toBe(true);

  const sections = admin.getByRole("tablist", { name: "Assessment sections" });

  // Details: the display-only due date in the past (overdue wording).
  await admin.getByLabel("Due date").fill(input.dueDate);
  await admin.getByRole("button", { name: "Save draft" }).first().click();
  await expect(admin.getByText("Saved just now")).toBeVisible();

  // Questions: a fresh owned deterministic Multiple choice Question (#394), option B correct.
  MCQ_KEY = await createOwnedMcqQuestion(admin, { assessmentId, title: MCQ_TITLE, correct: "B" });
  await admin.reload();
  await admin.getByRole("tablist", { name: "Assessment sections" }).getByRole("tab", { name: "Questions", exact: true }).click();
  await expect(
    admin.getByRole("list", { name: "Ordered Questions" }).getByRole("listitem"),
  ).toHaveCount(1);
  await admin.getByRole("button", { name: "Save draft" }).first().click();
  await expect(admin.getByText("Saved just now")).toBeVisible();

  // Examinees: deliver by name only, so the Assessment reaches Amara alone.
  await sections.getByRole("tab", { name: "Examinees", exact: true }).click();
  await admin.getByLabel("Search the directory").fill(input.examineeEmail);
  const results = admin.getByRole("list", { name: "Search results" });
  const target = results.getByRole("listitem").filter({ hasText: input.examineeEmail }).first();
  await expect(target).toBeVisible();
  await target.getByRole("button", { name: "Add", exact: true }).click();
  await expect(
    admin.getByRole("list", { name: "Named Examinees" }).getByRole("listitem"),
  ).toHaveCount(1);
  await admin.getByRole("button", { name: "Save draft" }).first().click();
  await expect(admin.getByText("Saved just now")).toBeVisible();

  // Attempt policy: 2 Attempts, Highest score (the default aggregation).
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

test("employee walkthrough: home → outstanding Assessment → Question → Submit → report → list → Attempt 2 → exhausted", async ({
  browser,
}) => {
  test.setTimeout(600_000);
  const baseURL = test.info().project.use.baseURL;
  const adminContext = await browser.newContext({ baseURL });
  const admin = await adminContext.newPage();
  const employeeContext = await browser.newContext({ baseURL });
  const employee = await employeeContext.newPage();

  const stamp = `${Date.now()}.${Math.random().toString(16).slice(2, 8)}`;
  const assessmentName = `Walkthrough check ${stamp}`;
  const pastDueDate = new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 10);
  let assessmentId = 0;
  let seededPromptId = 0;
  let seededVendorId = 0;

  try {
    await test.step("admin creates a dedicated deterministic overdue Assessment for the seeded employee (Amara)", async () => {
      await signIn(admin, ADMIN_EMAIL, ADMIN_PASSWORD, /\/admin\/dashboard$/);
      assessmentId = await createDedicatedAssessment(admin, {
        name: assessmentName,
        dueDate: pastDueDate,
        examineeEmail: REVIEW_EMAIL,
        maxAttempts: 2,
      });
    });

    await test.step("employee logs in and the home shows the seeded outstanding and completed Assessments", async () => {
      await signIn(employee, REVIEW_EMAIL, REVIEW_PASSWORD, /\/employee$/);
      await expect(employee.getByRole("heading", { name: /^Welcome back, Amara$/ })).toBeVisible();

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
      const card = employee.getByRole("region", { name: "Outstanding work" });
      await expect(card).toBeVisible();

      // Seeded Prompt foundations and Meeting notes to action list (not started)
      // plus the dedicated Assessment are the three outstanding rows; the live
      // status strip counts them.
      const status = employee.locator("[data-home-status]");
      await expect(status).toContainText("3 Assessments outstanding");
      const meetingRow = card.locator("[data-home-row]").filter({ hasText: "Meeting notes to action list" });
      await expect(meetingRow).toHaveCount(1);
      await expect(meetingRow).toHaveAttribute("data-home-state", "not_started");

      const promptRow = card.locator("[data-home-row]").filter({ hasText: PROMPT_FOUNDATIONS });
      await expect(promptRow).toHaveCount(1);
      await expect(promptRow).toHaveAttribute("data-home-state", "not_started");
      await expect(promptRow).toContainText("Not started");
      await expect(promptRow).toContainText("Assessment");
      // Simplified outstanding meta: no Question or Attempt counts.
      await expect(promptRow).not.toContainText("Questions");
      await expect(promptRow).not.toContainText("Attempts");
      await expect(promptRow.locator("[data-questions-done]")).toHaveCount(0);
      await expect(promptRow.locator("[data-attempts-used]")).toHaveCount(0);
      const promptIdAttribute = await promptRow.getAttribute("data-home-row");
      expect(promptIdAttribute).toBeTruthy();
      seededPromptId = Number(promptIdAttribute!);
      expect(Number.isInteger(seededPromptId) && seededPromptId > 0).toBe(true);
      await expect(promptRow.getByRole("link", { name: /^Start\b/ })).toBeVisible();

      // Seeded Vendor spend audit is completed with its Final Score, the
      // completion date and the source Attempt.
      const vendorRow = card.locator("[data-home-row]").filter({ hasText: VENDOR_SPEND_AUDIT });
      await expect(vendorRow).toHaveCount(1);
      await expect(vendorRow).toHaveAttribute("data-home-state", "completed");
      const vendorIdAttribute = await vendorRow.getAttribute("data-home-row");
      expect(vendorIdAttribute).toBeTruthy();
      seededVendorId = Number(vendorIdAttribute!);
      expect(Number.isInteger(seededVendorId) && seededVendorId > 0).toBe(true);
      await expect(vendorRow).toContainText(
        /Assessment · Completed \d{1,2} [A-Z][a-z]{2} \d{4} · Final Score 100 · from Attempt 1/,
      );
      await expect(vendorRow.getByRole("link", { name: /^View report\b/ })).toHaveAttribute(
        "href",
        `/employee/assessments/${seededVendorId}/result?attempt=1`,
      );

      // The dedicated Assessment is outstanding with the muted overdue date.
      const dedicatedRow = card.locator("[data-home-row]").filter({ hasText: assessmentName });
      await expect(dedicatedRow).toHaveCount(1);
      await expect(dedicatedRow).toHaveAttribute("data-home-state", "not_started");
      await expect(dedicatedRow).toContainText("Not started");
      await expect(dedicatedRow).toContainText("Assessment");
      await expect(dedicatedRow).not.toContainText("Questions");
      await expect(dedicatedRow).not.toContainText("Attempts");
      await expect(dedicatedRow.locator("[data-due-date]")).toHaveText("Due 3 days ago");
      await expect(dedicatedRow.locator("[data-due-date]")).toHaveAttribute("data-overdue", "true");
      await expect(dedicatedRow.getByRole("link", { name: /^Start\b/ })).toBeVisible();

      // The four analytics cards keep their headings and now show real derived
      // data (#397): Amara's one completed Assessment (Vendor spend audit) is 100,
      // Fluent, with real peer percentiles and a Using AI Skills breakdown. The
      // open-ended fixture stores no commentary but its scored field outcomes now
      // produce general Key takeaways (#412).
      for (const heading of [
        "Your AI fluency",
        "Learning progress",
        "Score breakdown",
        "Outstanding work",
      ]) {
        await expect(employee.getByRole("heading", { name: heading, level: 2 })).toBeVisible();
      }
      await expect(
        employee.getByRole("heading", { name: "Key takeaways and next steps" }),
      ).toHaveCount(0);
      const takeaways = employee.getByRole("region", { name: "Key takeaways" });
      await expect(takeaways).toBeVisible();
      await expect(takeaways.getByText("No feedback yet")).toHaveCount(0);
      await expect(
        takeaways.getByText("You asked the AI to find the real issues.", { exact: true }),
      ).toBeVisible();
      await expect(
        takeaways.getByText("You told the AI to avoid false positives.", { exact: true }),
      ).toBeVisible();
      await expect(takeaways.getByText("Discrepancies found", { exact: true })).toHaveCount(0);
      await expect(takeaways.getByText("No improvements were recorded on this Attempt.")).toBeVisible();
      const fluency = employee.getByRole("region", { name: "Your AI fluency" });
      await expect(fluency.getByText("Fluent", { exact: true }).first()).toBeVisible();
      await expect(
        fluency.getByRole("img", { name: "AI fluency 100 out of 100, Fluent level." }),
      ).toBeVisible();
      await expect(
        employee.getByRole("img", {
          name: "Role level ladder. You are at Fluent, level 4 of 4: Foundational, Emerging, Practicing, Fluent.",
        }),
      ).toBeVisible();
      await expect(fluency.getByText("First completed Assessment")).toBeVisible();
      await expect(fluency.getByText(/percentile/).first()).toBeVisible();
      await expect(fluency.getByText(/peers?$/).first()).toBeVisible();
      const breakdown = employee.getByRole("region", { name: "Score breakdown" });
      await expect(breakdown.getByText("Using AI Skills", { exact: true }).first()).toBeVisible();
      await expect(breakdown.getByText(/above target/).first()).toBeVisible();
      // Learning progress: real Assessment journey (Foundational 0/1, Using 1/2,
      // Building 0/0); the Courses completed counter stays 2 of 10 and Your
      // course journey is removed.
      const learning = employee.getByRole("region", { name: "Learning progress" });
      await expect(learning.getByText("Your assessment journey", { exact: true })).toBeVisible();
      for (const [category, count] of [
        ["Foundational AI Skills", "0 of 2"],
        ["Using AI Skills", "1 of 2"],
        ["Building AI Skills", "0 of 0"],
      ] as const) {
        await expect(learning.getByText(category, { exact: true }).first()).toBeVisible();
        await expect(
          learning.getByRole("img", { name: `${category}: ${count} completed` }),
        ).toBeVisible();
      }
      await expect(learning.getByText("Your course journey", { exact: true })).toHaveCount(0);
      const coursesCompleted = learning
        .getByText("Courses completed", { exact: true })
        .locator("..");
      await expect(coursesCompleted.getByText("2", { exact: true })).toBeVisible();
      await expect(
        coursesCompleted.getByText("(of 10 in the library)", { exact: true }),
      ).toBeVisible();
      expect(await card.innerText()).not.toMatch(/\bRetake\b/);
      await expect(employee.locator('a[href^="/sessions/"]')).toHaveCount(0);
      const homeText = await employee.locator("body").innerText();
      expect(homeText).not.toMatch(/\bdemo\b/i);
      expect(homeText).not.toContain("Assessment result");
      expect(homeText).not.toMatch(/highest counts/i);
      expect(homeText).not.toMatch(/\b(Novice|Explorer|Practitioner|Advanced|Expert)\b/);
    });

    await test.step("start the dedicated Assessment from the home row — no overview, straight into Question 1 of Attempt 1", async () => {
      const card = employee.getByRole("region", { name: "Outstanding work" });
      const dedicatedRow = card.locator("[data-home-row]").filter({ hasText: assessmentName });
      await dedicatedRow.getByRole("link", { name: /^Start\b/ }).click();
      await expect(employee).toHaveURL(
        new RegExp(`/employee/questions/${MCQ_KEY}\\?assessmentId=${assessmentId}&attempt=1$`),
        { timeout: 30_000 },
      );

      // No Attempt overview page or Start assessment button exists.
      await expect(employee.getByText("Attempt overview")).toHaveCount(0);
      await expect(employee.getByRole("button", { name: "Start assessment" })).toHaveCount(0);
      await expect(employee.getByRole("heading", { name: MCQ_TITLE })).toBeVisible();

      // The session header owns Employee home and the one Time remaining clock.
      await expect(
        employee.getByRole("link", { name: "Employee home", exact: true }),
      ).toHaveAttribute("href", "/employee");
      await expect(employee.getByText("Time remaining", { exact: true })).toHaveCount(1);
      await expect(employee.locator("[data-attempt-clock]")).toHaveText(/^\d+:\d{2}$/);

      // The Attempt band: Assessment | name | Question X of Y | Attempt N of M |
      // Exit assessment (button, not an Exit link; no clock; no Previous question).
      const shell = employee.locator("[data-attempt-shell]");
      await expect(shell).toBeVisible();
      await expect(shell).toContainText("Assessment");
      await expect(shell).toContainText(assessmentName);
      await expect(shell).toContainText("Question 1 of 1");
      await expect(shell).toContainText("Attempt 1 of 2");
      await expect(shell.getByRole("button", { name: "Exit assessment", exact: true })).toBeVisible();
      await expect(shell.getByRole("link", { name: "Exit", exact: true })).toHaveCount(0);
      await expect(shell.locator("[data-attempt-clock]")).toHaveCount(0);
      await expect(shell.getByText("Time remaining", { exact: true })).toHaveCount(0);
      // The MCQ quiz band carries Previous/Next arrows, both inert on this single-Question Assessment.
      await expect(shell.getByRole("button", { name: "Previous question" })).toBeDisabled();
      await expect(shell.getByRole("button", { name: "Next question" })).toBeDisabled();

      // Materials viewer closed by default; Expected output stays in the rail.
      await expect(
        employee.locator(
          '.chat-shell [role="tablist"][aria-label="Open materials"] [role="tab"]',
        ),
      ).toHaveCount(0);
      await expect(employee.locator(".chat-shell")).toHaveClass(/is-two-col/);
      await expect(employee.getByText("Expected output", { exact: true })).toBeVisible();
    });

    await test.step("answer the Question and use the one Submit assessment (no per-Question submit)", async () => {
      // Option B is the seeded correct answer key (deterministic 100).
      await employee.getByRole("button", { name: /^B\b/ }).click();
      // No per-Question Submit, no handoff overlay and no per-Question report link.
      await expect(employee.getByRole("button", { name: "Submit & evaluate" })).toHaveCount(0);
      await expect(employee.getByRole("dialog", { name: `Submit ${assessmentName}?` })).toHaveCount(0);
      await expect(employee.locator('a[href^="/sessions/"]')).toHaveCount(0);
      await expect(employee.locator('a[href*="/result"]')).toHaveCount(0);
      // Deferred scoring (#366): nothing is scored before Submit assessment.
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
      await expect(employee).toHaveURL(
        new RegExp(`/employee/assessments/${assessmentId}/result\\?attempt=1$`),
        { timeout: 60_000 },
      );
    });

    await test.step("the per-Attempt Assessment report shows this Attempt, the Final Score context, the Attempts selector and only its two actions", async () => {
      await expect(employee.getByRole("heading", { name: "Assessment report", level: 1 })).toBeVisible();
      await expect(
        employee.getByText("Attempt 1 of 2 · highest score · Final Score 100"),
      ).toBeVisible();
      await expect(
        employee.getByText(new RegExp(`^${escapeRegExp(assessmentName)} · Attempt 1 of 2 · Completed `)),
      ).toBeVisible();
      await expect(
        employee.getByRole("img", { name: "This Attempt's overall score 100.0 out of 100" }),
      ).toBeVisible();
      await expect(employee.getByText("No learner label for this Assessment")).toBeVisible();
      await expect(employee.getByText("Answer-key-only Assessment", { exact: true })).toBeVisible();
      // v5 Dossier C: Next steps replaces Recommended courses; a full-marks
      // MCQ-only Attempt shows the honest fallback and no learner label.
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

      // The Attempts selector lives inside the report and marks the viewed Attempt.
      const attempts = employee.getByRole("group", { name: "Attempts" });
      await expect(attempts).toBeVisible();
      const attempt1 = attempts.getByRole("link", { name: /^Attempt 1\b/ });
      await expect(attempt1).toHaveAttribute("aria-pressed", "true");
      await expect(attempt1).toHaveAttribute(
        "href",
        `/employee/assessments/${assessmentId}/result?attempt=1`,
      );
      await expect(attempt1).toContainText("Highest score");

      // Actions: Back to home + Return to Assessments (its tab follows the state);
      // no View Attempts and no Retake / New attempt on the report.
      await expect(employee.getByRole("link", { name: "Back to home", exact: true })).toHaveAttribute(
        "href",
        "/employee",
      );
      const returnLink = employee.getByRole("link", { name: "Return to Assessments", exact: true });
      await expect(returnLink).toHaveAttribute("href", "/employee/assessments?tab=completed");
      await expect(employee.getByRole("link", { name: /View Attempts/i })).toHaveCount(0);
      await expect(employee.getByRole("link", { name: /Retake|New attempt/i })).toHaveCount(0);
      await expect(employee.getByRole("button", { name: /Retake|New attempt/i })).toHaveCount(0);

      const reportText = await employee.locator("body").innerText();
      expect(reportText).not.toMatch(/\bdemo\b/i);
      expect(reportText).not.toContain("Assessment result");
      expect(reportText).not.toMatch(/highest counts/i);
      await expect(employee.locator('a[href^="/sessions/"]')).toHaveCount(0);
    });

    await test.step("Back to home shows the updated completed row and the live status strip", async () => {
      await employee.getByRole("link", { name: "Back to home", exact: true }).click();
      await expect(employee).toHaveURL(/\/employee$/);

      const card = employee.getByRole("region", { name: "Outstanding work" });
      const dedicatedRow = card.locator(`[data-home-row="${assessmentId}"]`);
      await expect(dedicatedRow).toHaveAttribute("data-home-state", "completed");
      await expect(dedicatedRow).toContainText(
        /Assessment · Completed \d{1,2} [A-Z][a-z]{2} \d{4} · Final Score 100 · from Attempt 1/,
      );
      await expect(dedicatedRow.getByRole("link", { name: /^(Start|Resume)\b/ })).toHaveCount(0);
      await expect(dedicatedRow.getByRole("link", { name: /^View report\b/ })).toHaveAttribute(
        "href",
        `/employee/assessments/${assessmentId}/result?attempt=1`,
      );

      // Seeded Prompt foundations and Meeting notes to action list are still
      // outstanding; the live status strip counts the two outstanding Assessments.
      const promptRow = card.locator(`[data-home-row="${seededPromptId}"]`);
      await expect(promptRow).toHaveAttribute("data-home-state", "not_started");
      const status = employee.locator("[data-home-status]");
      await expect(status).toContainText("2 Assessments outstanding");
      await expect(status).not.toContainText("in progress");
      expect(await card.innerText()).not.toMatch(/\bRetake\b/);
      await expect(employee.locator('a[href^="/sessions/"]')).toHaveCount(0);
      const homeText = await employee.locator("body").innerText();
      expect(homeText).not.toMatch(/\bdemo\b/i);
      expect(homeText).not.toContain("Assessment result");
      expect(homeText).not.toMatch(/highest counts/i);

      // The completed row's View report opens the same per-Attempt report.
      await dedicatedRow.getByRole("link", { name: /^View report\b/ }).click();
      await expect(employee).toHaveURL(
        new RegExp(`/employee/assessments/${assessmentId}/result\\?attempt=1$`),
      );
      await expect(employee.getByRole("heading", { name: "Assessment report", level: 1 })).toBeVisible();
    });

    await test.step("Return to Assessments opens the list tabs, the flat table and the Completed row with New attempt", async () => {
      await employee.getByRole("link", { name: "Return to Assessments", exact: true }).click();
      await expect(employee).toHaveURL(/\/employee\/assessments\?tab=completed$/);
      await expect(employee.getByRole("heading", { name: "Assessments", level: 1 })).toBeVisible();
      await expect(
        employee
          .getByRole("navigation", { name: "Primary" })
          .getByRole("link", { name: "Assessments", exact: true }),
      ).toHaveAttribute("aria-current", "page");
      const tablist = employee.getByRole("tablist", { name: "Assessment status" });
      await expect(tablist).toBeVisible();
      await expect(assessmentsTab(employee, "Outstanding")).toBeVisible();
      await expect(assessmentsTab(employee, "Scoring in Progress")).toBeVisible();
      await expect(assessmentsTab(employee, "Completed")).toHaveAttribute("aria-selected", "true");

      const completedPanel = assessmentsPanel(employee, "Completed");
      await expect(completedPanel).toBeVisible();
      await expect(completedPanel.getByRole("table", { name: "Completed Assessments" })).toBeVisible();

      const dedicatedRow = listRowById(employee, assessmentId);
      await expect(dedicatedRow).toBeVisible();
      await expect(dedicatedRow).toHaveAttribute("data-state", "completed");
      await expect(dedicatedRow.locator("[data-attempts-used]")).toHaveText("1 of 2 used");
      await expect(dedicatedRow.locator("[data-due-date]")).toHaveText("Due 3 days ago");
      await expect(dedicatedRow.locator("[data-due-date]")).toHaveAttribute("data-due-status", "overdue");
      const finalScore = dedicatedRow.locator("[data-final-score]");
      await expect(finalScore).toContainText("Final Score");
      await expect(finalScore).toContainText("100");
      await expect(finalScore).toContainText("from Attempt 1 · highest score");
      await expect(dedicatedRow.getByRole("link", { name: /^View report\b/ })).toHaveAttribute(
        "href",
        `/employee/assessments/${assessmentId}/result?attempt=1`,
      );
      const newAttempt = dedicatedRow.getByRole("link", { name: /^New attempt\b/ });
      await expect(newAttempt).toBeVisible();
      await expect(dedicatedRow.getByRole("link", { name: /^Retake\b/ })).toHaveCount(0);
      await expect(dedicatedRow.getByRole("button")).toHaveCount(0);
      await expect(dedicatedRow.locator("[data-questions-done]")).toHaveCount(0);
      await expect(completedPanel.locator("[data-questions-done]")).toHaveCount(0);
      await expect(completedPanel.locator("[data-attempts-region]")).toHaveCount(0);

      // The seeded Vendor spend audit is a Completed row with its Final Score and
      // no New attempt (its policy is 1 Attempt); Prompt foundations is not here.
      const vendorRow = listRowById(employee, seededVendorId);
      await expect(vendorRow).toHaveAttribute("data-state", "completed");
      await expect(vendorRow.locator("[data-attempts-used]")).toHaveText("1 of 1 used");
      await expect(vendorRow.locator("[data-final-score]")).toContainText(
        "from Attempt 1 · highest score",
      );
      await expect(vendorRow.getByRole("link", { name: /^New attempt\b/ })).toHaveCount(0);
      await expect(vendorRow.getByRole("link", { name: /^Retake\b/ })).toHaveCount(0);
      await expect(
        completedPanel.locator(`[data-assessment-row][data-assessment-id="${seededPromptId}"]`),
      ).toHaveCount(0);

      // Outstanding holds the seeded Prompt foundations, still not started.
      await assessmentsTab(employee, "Outstanding").click();
      await expect(employee).toHaveURL(/\/employee\/assessments\?tab=outstanding$/);
      const outstandingPanel = assessmentsPanel(employee, "Outstanding");
      await expect(outstandingPanel).toBeVisible();
      await expect(
        outstandingPanel.locator(
          `[data-assessment-row][data-assessment-id="${assessmentId}"]`,
        ),
      ).toHaveCount(0);
      const promptRow = listRowById(employee, seededPromptId);
      await expect(promptRow).toBeVisible();
      await expect(promptRow).toHaveAttribute("data-state", "not_started");
      await expect(promptRow.locator("[data-attempts-used]")).toHaveText("0 of 2 used");
      await expect(promptRow.locator("[data-due-date]")).toHaveText("No due date");
      await expect(promptRow.locator("[data-due-date]")).toHaveAttribute("data-due-status", "none");
      await expect(promptRow.getByRole("link", { name: /^Start\b/ })).toBeVisible();
      await expect(promptRow.getByRole("link", { name: /^View report\b/ })).toHaveCount(0);
      await expect(promptRow.getByRole("link", { name: /^New attempt\b/ })).toHaveCount(0);

      // Scoring in Progress is honest and empty.
      await assessmentsTab(employee, "Scoring in Progress").click();
      const scoringPanel = assessmentsPanel(employee, "Scoring in Progress");
      await expect(
        scoringPanel.getByRole("heading", { name: "No Assessments in this view" }),
      ).toBeVisible();

      const listText = await employee.locator("body").innerText();
      expect(listText).not.toMatch(/\bdemo\b/i);
      expect(listText).not.toContain("Assessment result");
      expect(listText).not.toMatch(/highest counts/i);
      await expect(employee.getByRole("link", { name: /^Retake\b/ })).toHaveCount(0);
      await expect(employee.locator('a[href^="/sessions/"]')).toHaveCount(0);

      // Back to Completed: the New attempt link starts Attempt 2.
      await assessmentsTab(employee, "Completed").click();
      await expect(employee).toHaveURL(/\/employee\/assessments\?tab=completed$/);
      const completedAgain = assessmentsPanel(employee, "Completed");
      const rowAgain = completedAgain.locator(
        `[data-assessment-row][data-assessment-id="${assessmentId}"]`,
      );
      const visibleNewAttempt = rowAgain.getByRole("link", { name: /^New attempt\b/ });
      await expect(visibleNewAttempt).toBeVisible();
    });

    await test.step("New attempt starts Attempt 2 directly into Question 1 and its report shows both Attempts in order", async () => {
      await listRowById(employee, assessmentId)
        .getByRole("link", { name: /^New attempt\b/ })
        .click();
      await expect(employee).toHaveURL(
        new RegExp(`/employee/questions/${MCQ_KEY}\\?assessmentId=${assessmentId}&attempt=2$`),
        { timeout: 30_000 },
      );
      await expect(employee.getByText("Attempt overview")).toHaveCount(0);
      const shell = employee.locator("[data-attempt-shell]");
      await expect(shell).toContainText(assessmentName);
      await expect(shell).toContainText("Question 1 of 1");
      await expect(shell).toContainText("Attempt 2 of 2");
      await expect(shell.getByRole("button", { name: "Exit assessment", exact: true })).toBeVisible();
      // Retake / New attempt is never offered inside the journey.
      await expect(employee.getByRole("link", { name: /Retake|New attempt/i })).toHaveCount(0);
      await expect(employee.getByRole("button", { name: /Retake|New attempt/i })).toHaveCount(0);

      // Option A is wrong for the seeded answer key.
      await employee.getByRole("button", { name: /^A\b/ }).click();
      await expect(employee.getByRole("button", { name: "Submit & evaluate" })).toHaveCount(0);
      await expect(employee.locator('a[href^="/sessions/"]')).toHaveCount(0);
      // Deferred scoring: still no per-Question score or result before Submit.
      await expect(employee.getByText("Final Score")).toHaveCount(0);
      await expect(employee.getByText("Result breakdown")).toHaveCount(0);
      await expect(employee.getByText("This Attempt's overall score")).toHaveCount(0);
      const submit = employee.getByRole("button", { name: "Submit assessment", exact: true });
      await expect(submit).toBeEnabled();
      await submit.click();
      await expect(employee).toHaveURL(
        new RegExp(`/employee/assessments/${assessmentId}/result\\?attempt=2$`),
        { timeout: 60_000 },
      );

      await expect(employee.getByRole("heading", { name: "Assessment report", level: 1 })).toBeVisible();
      await expect(
        employee.getByText("Attempt 2 of 2 · highest score · Final Score 100 (from Attempt 1)"),
      ).toBeVisible();
      await expect(
        employee.getByRole("img", { name: "This Attempt's overall score 0.0 out of 100" }),
      ).toBeVisible();

      // A below-full MCQ-only Attempt maps to the catalogue's MCQ course in Next
      // steps, linked to its Course Library row with its category and length.
      await expect(employee.getByText("Next steps", { exact: true })).toBeVisible();
      const nextStepLink = employee.getByRole("link", {
        name: "Choosing the Right Prompt: Evidence over Folklore",
      });
      await expect(nextStepLink).toHaveAttribute(
        "href",
        "/employee/course-library#choosing-the-right-prompt",
      );
      const nextStep = nextStepLink.locator("xpath=ancestor::li");
      await expect(nextStep).toContainText("Building AI Skills · 30 min");
      expect(await nextStep.getAttribute("data-course-slug")).toBe("choosing-the-right-prompt");
      await expect(employee.getByText("Recommended courses")).toHaveCount(0);
      await expect(employee.getByText("This Attempt's result", { exact: true })).toHaveCount(0);

      // The Attempts selector lists Attempt 1 then Attempt 2; Attempt 2 is viewed
      // and Attempt 1 carries the Final Score source flag and report link.
      const attempts = employee.getByRole("group", { name: "Attempts" });
      const links = attempts.getByRole("link");
      await expect(links).toHaveCount(2);
      await expect(links.nth(0)).toContainText("Attempt 1");
      await expect(links.nth(0)).toContainText("Highest score");
      await expect(links.nth(0)).toHaveAttribute(
        "href",
        `/employee/assessments/${assessmentId}/result?attempt=1`,
      );
      await expect(links.nth(0)).toHaveAttribute("aria-pressed", "false");
      await expect(links.nth(1)).toContainText("Attempt 2");
      await expect(links.nth(1)).toHaveAttribute(
        "href",
        `/employee/assessments/${assessmentId}/result?attempt=2`,
      );
      await expect(links.nth(1)).toHaveAttribute("aria-pressed", "true");

      // The selector navigates to Attempt 1's report and back.
      await links.nth(0).click();
      await expect(employee).toHaveURL(
        new RegExp(`/employee/assessments/${assessmentId}/result\\?attempt=1$`),
      );
      await expect(
        employee.getByText("Attempt 1 of 2 · highest score · Final Score 100"),
      ).toBeVisible();
      await expect(
        employee.getByRole("img", { name: "This Attempt's overall score 100.0 out of 100" }),
      ).toBeVisible();
      const attempt1Links = employee.getByRole("group", { name: "Attempts" }).getByRole("link");
      await expect(attempt1Links.nth(0)).toHaveAttribute("aria-pressed", "true");
      await expect(attempt1Links.nth(1)).toHaveAttribute("aria-pressed", "false");
      await attempt1Links.nth(1).click();
      await expect(employee).toHaveURL(
        new RegExp(`/employee/assessments/${assessmentId}/result\\?attempt=2$`),
      );
      await expect(
        employee.getByText("Attempt 2 of 2 · highest score · Final Score 100 (from Attempt 1)"),
      ).toBeVisible();
    });

    await test.step("Attempts exhausted: no New attempt, View report points at the Final Score source and the start API refuses", async () => {
      await employee.getByRole("link", { name: "Return to Assessments", exact: true }).click();
      await expect(employee).toHaveURL(/\/employee\/assessments\?tab=completed$/);
      const completedPanel = assessmentsPanel(employee, "Completed");
      const exhaustedRow = completedPanel.locator(
        `[data-assessment-row][data-assessment-id="${assessmentId}"]`,
      );
      await expect(exhaustedRow).toHaveAttribute("data-state", "completed");
      await expect(exhaustedRow.locator("[data-attempts-used]")).toHaveText("2 of 2 used");
      await expect(exhaustedRow.locator("[data-final-score]")).toContainText(
        "from Attempt 1 · highest score",
      );
      await expect(exhaustedRow.getByRole("link", { name: /^New attempt\b/ })).toHaveCount(0);
      await expect(exhaustedRow.getByRole("link", { name: /^Retake\b/ })).toHaveCount(0);
      await expect(exhaustedRow.getByRole("link", { name: /^View report\b/ })).toHaveAttribute(
        "href",
        `/employee/assessments/${assessmentId}/result?attempt=1`,
      );

      const refusal = await employeePost(
        employee,
        `/api/employee/assessments/${assessmentId}/attempts`,
        {},
      );
      expect(refusal.status).toBe(409);
      expect(refusal.data.code).toBe("ATTEMPT_LIMIT_REACHED");
      expect(refusal.data.maxAttempts).toBe(2);
      expect(refusal.data.attemptsUsed).toBe(2);

      // The seeded outstanding Assessment's list Start also resolves straight
      // into Question 1 of 2 (no overview) in Attempt 1.
      await assessmentsTab(employee, "Outstanding").click();
      await expect(employee).toHaveURL(/\/employee\/assessments\?tab=outstanding$/);
      await listRowById(employee, seededPromptId)
        .getByRole("link", { name: /^Start\b/ })
        .click();
      await expect(employee).toHaveURL(
        new RegExp(
          `/employee/questions/${PROMPT_QUESTION_KEY}\\?assessmentId=${seededPromptId}&attempt=1$`,
        ),
        { timeout: 30_000 },
      );
      await expect(employee.getByText("Attempt overview")).toHaveCount(0);
      const promptShell = employee.locator("[data-attempt-shell]");
      await expect(promptShell).toContainText(PROMPT_FOUNDATIONS);
      await expect(promptShell).toContainText("Question 1 of 1");
      await expect(promptShell).toContainText("Attempt 1 of 2");
      await expect(
        employee.getByRole("heading", { name: PROMPT_QUESTION_TITLE }),
      ).toBeVisible();
      await expect(employee.getByText("Expected output", { exact: true })).toBeVisible();
      await expect(employee.locator('a[href^="/sessions/"]')).toHaveCount(0);
    });
  } finally {
    await adminContext.close();
    await employeeContext.close();
  }
});
