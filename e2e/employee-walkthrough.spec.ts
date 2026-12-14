import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";

/**
 * The employee walkthrough on a fresh **pilot** seed (#348; issued 8-step
 * journey, settled decisions, spec §1–§5):
 *
 *   log in → Employee home → see the outstanding Assessment → enter it from
 *   the outstanding card (and from the Assessments tab) → work the Questions in
 *   order → Submit assessment on the last Question → the per-Attempt Assessment
 *   report → return home and see the updated dashboard.
 *
 * The seed re-creates the review accounts (`REVIEW_EMPLOYEE_*`). Amara is
 * delivered **Prompt foundations** (two Questions, not started) and has
 * **Vendor spend audit** completed, so the seeded outstanding entry path is
 * proved against real seeded state. The seeded Prompt foundations holds the
 * Single prompt and the Conversation, whose live agent exchange is not in the
 * committed acceptance provider bundle, so the admin also creates a dedicated
 * deterministic Multiple-choice Assessment delivered to Amara by name (overdue
 * display-only due date, 2 Attempts) for the completed pass. It proves:
 *
 * 1. the seeded outstanding Assessment opens from the home outstanding card and
 *    from the Assessments tab (Start → Question 1 in the Attempt shell);
 * 2. a deterministic Attempt completes: Question in the Attempt shell with the
 *    Assessment context, Expected output throughout, Submit assessment on the
 *    last Question, the per-Attempt Assessment report (score, Attempt/Final
 *    Score context, actions, no Retake) and the updated home;
 * 3. the Assessments tab shows the muted overdue date and the Final Score row,
 *    and Retake starts Attempt 2 (a new Attempt); the completed Attempts then
 *    exhaust the 2-Attempt policy (no Retake, ATTEMPT_LIMIT_REACHED).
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
const PROMPT_QUESTION_KEY = "finance-vendor-invoice-audit";
const PROMPT_QUESTION_TITLE = "Vendor invoice discrepancy audit";

const MCQ_KEY = "it-json-incident-extraction";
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

function assessmentRow(page: Page, name: string): Locator {
  return page
    .locator("[data-assessment-row]")
    .filter({ has: page.getByRole("heading", { name, exact: true }) });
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

  // Questions: the seeded deterministic Multiple-choice Question.
  await sections.getByRole("tab", { name: "Questions", exact: true }).click();
  await admin
    .getByLabel("Add a Question")
    .selectOption({ label: `${MCQ_TITLE} · Multiple choice` });
  await admin.getByRole("button", { name: "Add question" }).click();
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
  await expect(admin.getByRole("list", { name: "Named Examinees" }).getByRole("listitem")).toHaveCount(1);
  await admin.getByRole("button", { name: "Save draft" }).first().click();
  await expect(admin.getByText("Saved just now")).toBeVisible();

  // Attempt policy: 2 Attempts, highest counts (default aggregation).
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

test("employee walkthrough: home → outstanding Assessment → order → Submit → report → updated home", async ({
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

      // The settled nav: Dashboard, Assessments and Course Library; no Insights.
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
      await expect(employee.getByRole("link", { name: "Continue learning", exact: true })).toHaveAttribute(
        "href",
        "/employee/course-library",
      );

      const card = employee.getByRole("region", { name: "Outstanding work" });
      await expect(card).toBeVisible();

      // Seeded Amara: Prompt foundations (two Questions, not started) is outstanding.
      const promptRow = card.locator("[data-home-row]").filter({ hasText: PROMPT_FOUNDATIONS });
      await expect(promptRow).toHaveCount(1);
      await expect(promptRow).toHaveAttribute("data-home-state", "not_started");
      await expect(promptRow).toContainText("2 Questions");
      await expect(promptRow).toContainText("0 of 2 done");
      await expect(promptRow).toContainText("Attempts 0 of 2 used");
      const promptIdAttribute = await promptRow.getAttribute("data-home-row");
      expect(promptIdAttribute).toBeTruthy();
      seededPromptId = Number(promptIdAttribute!);
      expect(Number.isInteger(seededPromptId) && seededPromptId > 0).toBe(true);

      // Seeded Amara: Vendor spend audit is completed with its Final Score.
      const vendorRow = card.locator("[data-home-row]").filter({ hasText: VENDOR_SPEND_AUDIT });
      await expect(vendorRow).toHaveCount(1);
      await expect(vendorRow).toHaveAttribute("data-home-state", "completed");
      await expect(vendorRow).toContainText("Final Score 100");
      await expect(vendorRow.getByRole("link", { name: /^View report/ })).toBeVisible();

      // The dedicated Assessment is outstanding with the muted overdue due date.
      const dedicatedRow = card.locator("[data-home-row]").filter({ hasText: assessmentName });
      await expect(dedicatedRow).toHaveCount(1);
      await expect(dedicatedRow).toHaveAttribute("data-home-state", "not_started");
      await expect(dedicatedRow).toContainText("1 Question");
      await expect(dedicatedRow).toContainText("0 of 1 done");
      await expect(dedicatedRow).toContainText("Attempts 0 of 2 used");
      await expect(dedicatedRow.locator("[data-due-date]")).toHaveText("Due 3 days ago");
      await expect(dedicatedRow.locator("[data-due-date]")).toHaveAttribute("data-overdue", "true");
      await expect(dedicatedRow.getByRole("link", { name: `Start ${assessmentName}` })).toHaveAttribute(
        "href",
        `/employee/assessments/${assessmentId}`,
      );

      // The four approved analytics cards stay; no Retake and no per-Question
      // Session-report link appears on the home.
      for (const heading of [
        "Your AI fluency",
        "Learning progress",
        "Score breakdown",
        "Outstanding work",
        "Key takeaways and next steps",
      ]) {
        await expect(employee.getByRole("heading", { name: heading, level: 2 })).toBeVisible();
      }
      expect(await card.innerText()).not.toMatch(/\bRetake\b/);
      await expect(employee.locator('a[href^="/sessions/"]')).toHaveCount(0);
      const homeText = await employee.locator("body").innerText();
      expect(homeText).not.toMatch(/\bdemo\b/i);
      expect(homeText).not.toContain("Assessment result");
    });

    await test.step("enter the seeded outstanding Assessment from the home outstanding card", async () => {
      const card = employee.getByRole("region", { name: "Outstanding work" });
      const promptRow = card.locator("[data-home-row]").filter({ hasText: PROMPT_FOUNDATIONS });
      await promptRow.getByRole("link", { name: `Start ${PROMPT_FOUNDATIONS}` }).click();
      await expect(employee).toHaveURL(new RegExp(`/employee/assessments/${seededPromptId}$`));
      await expect(
        employee.getByRole("heading", { name: PROMPT_FOUNDATIONS, level: 1 }),
      ).toBeVisible();
      const overview = employee.getByRole("region", { name: "Attempt overview" });
      await expect(overview).toContainText("Not started");
      await expect(overview).toContainText("0 of 2 complete");
      await expect(overview).toContainText("0 of 2 used");
      await expect(overview).toContainText("30 minutes");
      await expect(employee.getByRole("button", { name: "Start assessment" })).toBeVisible();

      // Return home without starting it; it stays outstanding for later.
      await employee.getByRole("link", { name: "Employee home", exact: true }).first().click();
      await expect(employee).toHaveURL(/\/employee$/);
    });

    await test.step("enter the dedicated Assessment from the home outstanding card and start Attempt 1", async () => {
      const card = employee.getByRole("region", { name: "Outstanding work" });
      const dedicatedRow = card.locator("[data-home-row]").filter({ hasText: assessmentName });
      await dedicatedRow.getByRole("link", { name: `Start ${assessmentName}` }).click();
      await expect(employee).toHaveURL(new RegExp(`/employee/assessments/${assessmentId}$`));

      await expect(employee.getByRole("heading", { name: assessmentName, level: 1 })).toBeVisible();
      const overview = employee.getByRole("region", { name: "Attempt overview" });
      await expect(overview).toContainText("Not started");
      await expect(overview).toContainText("0 of 1 complete");
      await expect(overview).toContainText("0 of 2 used");
      await expect(overview).toContainText("2 attempts · Highest score");
      await expect(overview).toContainText("30 minutes");
      await expect(overview).toContainText("Due 3 days ago");

      await employee.getByRole("button", { name: "Start assessment" }).click();
      await expect(employee).toHaveURL(
        new RegExp(`/employee/questions/${MCQ_KEY}\\?assessmentId=${assessmentId}&attempt=1$`),
      );
    });

    await test.step("work the Question in the Attempt shell and Submit assessment on the last Question", async () => {
      const shell = employee.locator("[data-attempt-shell]");
      await expect(shell).toBeVisible();
      await expect(shell).toContainText(assessmentName);
      await expect(shell).toContainText("Question 1 of 1");
      await expect(shell).toContainText("Attempt 1 of 2");
      await expect(shell).toContainText("Due 3 days ago");
      await expect(shell.locator("[data-attempt-clock]")).toHaveText(/^\d+:\d{2}$/);
      // Single-turn Expected output shows in the rail throughout.
      await expect(employee.getByText("Expected output", { exact: true })).toBeVisible();

      await expect(employee.getByRole("heading", { name: MCQ_TITLE })).toBeVisible();
      // Option B is the seeded correct answer key (deterministic 100).
      await employee.getByRole("button", { name: /^B\b/ }).click();
      await employee.getByRole("button", { name: "Submit & evaluate" }).click();

      // The last Question offers Submit assessment and never a per-Question report link.
      await expect(employee.getByText("Last Question complete")).toBeVisible({ timeout: 120_000 });
      await expect(employee.getByRole("button", { name: "Submit assessment" })).toBeVisible();
      await expect(employee.locator('a[href^="/sessions/"]')).toHaveCount(0);
      await employee.getByRole("button", { name: "Submit assessment" }).click();
      await expect(employee).toHaveURL(
        new RegExp(`/employee/assessments/${assessmentId}/result\\?attempt=1$`),
      );
    });

    await test.step("the per-Attempt Assessment report shows this Attempt's result and actions (no Retake)", async () => {
      await expect(employee.getByRole("heading", { name: "Assessment report", level: 1 })).toBeVisible();
      await expect(
        employee.getByText("Attempt 1 of 2 · highest counts · Final Score 100"),
      ).toBeVisible();
      await expect(
        employee.getByText(new RegExp(`^${escapeRegExp(assessmentName)} · Attempt 1 of 2 · Completed `)),
      ).toBeVisible();
      await expect(
        employee.getByRole("img", { name: "This Attempt's overall score 100.0 out of 100" }),
      ).toBeVisible();
      await expect(employee.getByText("No learner label for this Assessment")).toBeVisible();
      await expect(employee.getByText("Multiple choice-only Assessment", { exact: true })).toBeVisible();

      // The report's actions; Retake lives only on the Assessments list.
      await expect(employee.getByRole("link", { name: "Back to home" })).toBeVisible();
      await expect(employee.getByRole("link", { name: "View Attempts" })).toBeVisible();
      await expect(employee.getByRole("link", { name: "Return to Assessments" })).toBeVisible();
      await expect(employee.getByRole("link", { name: /Retake/i })).toHaveCount(0);
      await expect(employee.getByRole("button", { name: /Retake/i })).toHaveCount(0);

      const reportText = await employee.locator("body").innerText();
      expect(reportText).not.toMatch(/\bdemo\b/i);
      expect(reportText).not.toContain("Assessment result");
      await expect(employee.locator('a[href^="/sessions/"]')).toHaveCount(0);
    });

    await test.step("return home and see the updated dashboard", async () => {
      await employee.getByRole("link", { name: "Back to home" }).click();
      await expect(employee).toHaveURL(/\/employee$/);

      const card = employee.getByRole("region", { name: "Outstanding work" });
      const dedicatedRow = card.locator("[data-home-row]").filter({ hasText: assessmentName });
      await expect(dedicatedRow).toHaveCount(1);
      await expect(dedicatedRow).toHaveAttribute("data-home-state", "completed");
      await expect(dedicatedRow).toContainText("Completed");
      await expect(dedicatedRow).toContainText("Final Score 100");
      await expect(dedicatedRow).toContainText("Attempts 1 of 2 used");
      await expect(dedicatedRow).toContainText("Final Score from Attempt 1 · Highest score");
      await expect(dedicatedRow.getByRole("link", { name: /^Start|^Resume/ })).toHaveCount(0);
      await expect(
        dedicatedRow.getByRole("link", { name: `View report for ${assessmentName}` }),
      ).toHaveAttribute("href", `/employee/assessments/${assessmentId}/result?attempt=1`);

      // The seeded Prompt foundations is still outstanding; the completed Vendor
      // spend audit is still listed; the live head status counts the outstanding one.
      const promptRow = card.locator("[data-home-row]").filter({ hasText: PROMPT_FOUNDATIONS });
      await expect(promptRow).toHaveAttribute("data-home-state", "not_started");
      const vendorRow = card.locator("[data-home-row]").filter({ hasText: VENDOR_SPEND_AUDIT });
      await expect(vendorRow).toHaveAttribute("data-home-state", "completed");
      const status = employee.locator("[data-home-status]");
      await expect(status).toContainText("1 Assessment outstanding");
      await expect(status).not.toContainText("in progress");
      expect(await card.innerText()).not.toMatch(/\bRetake\b/);
      await expect(employee.locator('a[href^="/sessions/"]')).toHaveCount(0);
    });

    await test.step("via the Assessments tab: list rows, due date, Retake as Attempt 2 and attempts exhausted", async () => {
      await employee
        .getByRole("navigation", { name: "Primary" })
        .getByRole("link", { name: "Assessments", exact: true })
        .click();
      await expect(employee).toHaveURL(/\/employee\/assessments$/);
      await expect(employee.getByRole("heading", { name: "Assessments", level: 1 })).toBeVisible();

      // Seeded outstanding and completed rows are present with their state.
      const promptRow = assessmentRow(employee, PROMPT_FOUNDATIONS);
      await expect(promptRow).toHaveAttribute("data-assessment-id", String(seededPromptId));
      await expect(promptRow).toHaveAttribute("data-state", "not_started");
      await expect(promptRow.getByRole("link", { name: /^Start/ })).toHaveAttribute(
        "href",
        `/employee/assessments/${seededPromptId}?action=start`,
      );
      const vendorRow = assessmentRow(employee, VENDOR_SPEND_AUDIT);
      await expect(vendorRow).toHaveAttribute("data-state", "completed");
      await expect(vendorRow.locator("[data-final-score]")).toContainText("Final Score 100");

      const dedicatedRow = assessmentRow(employee, assessmentName);
      await expect(dedicatedRow).toHaveAttribute("data-state", "completed");
      await expect(dedicatedRow.locator("[data-questions-done]")).toHaveText("1 of 1");
      await expect(dedicatedRow.locator("[data-attempts-used]")).toHaveText("1 of 2");
      const dueDate = dedicatedRow.locator("[data-due-date]");
      await expect(dueDate).toHaveText("Due 3 days ago");
      await expect(dueDate).toHaveAttribute("data-due-status", "overdue");
      await expect(dedicatedRow.locator("[data-final-score]")).toContainText(
        /Final Score 100 · Attempt 1 of 1 · highest/,
      );
      await expect(dedicatedRow.getByRole("link", { name: /^View report/ })).toHaveAttribute(
        "href",
        `/employee/assessments/${assessmentId}/result?attempt=1`,
      );
      await expect(dedicatedRow.getByRole("link", { name: /^Retake/ })).toHaveAttribute(
        "href",
        `/employee/assessments/${assessmentId}?action=retake`,
      );

      // Expanding the completed row shows Attempt 1 and its score/report link.
      await dedicatedRow.getByRole("button", { name: /View 1 Attempt/ }).click();
      const attemptsRegion = employee.locator(`#assessment-${assessmentId}-attempts`);
      await expect(attemptsRegion).toBeVisible();
      const attemptItem = attemptsRegion.locator('[data-attempt-number="1"]');
      await expect(attemptItem).toContainText("Attempt 1");
      await expect(attemptItem.locator("[data-attempt-score]")).toContainText(/Score 100/);
      await expect(attemptItem.getByRole("link", { name: /^View report for Attempt 1/ })).toHaveAttribute(
        "href",
        `/employee/assessments/${assessmentId}/result?attempt=1`,
      );

      // The Assessments tab's Retake starts a new Attempt (Attempt 2).
      await dedicatedRow.getByRole("link", { name: /^Retake/ }).click();
      await expect(employee).toHaveURL(
        new RegExp(`/employee/questions/${MCQ_KEY}\\?assessmentId=${assessmentId}&attempt=2$`),
        { timeout: 30_000 },
      );
      const shell = employee.locator("[data-attempt-shell]");
      await expect(shell).toContainText("Attempt 2 of 2");
      await expect(shell).toContainText("Question 1 of 1");
      await expect(shell).toContainText("Due 3 days ago");

      // Submit Attempt 2 with the wrong answer: its own report shows 0 and the
      // Final Score comes from Attempt 1 (highest counts).
      await employee.getByRole("button", { name: /^A\b/ }).click();
      await employee.getByRole("button", { name: "Submit & evaluate" }).click();
      await expect(employee.getByText("Last Question complete")).toBeVisible({ timeout: 120_000 });
      await employee.getByRole("button", { name: "Submit assessment" }).click();
      await expect(employee).toHaveURL(
        new RegExp(`/employee/assessments/${assessmentId}/result\\?attempt=2$`),
      );
      await expect(employee.getByRole("heading", { name: "Assessment report", level: 1 })).toBeVisible();
      await expect(
        employee.getByText("Attempt 2 of 2 · highest counts · Final Score 100 (from Attempt 1)"),
      ).toBeVisible();
      await expect(
        employee.getByRole("img", { name: "This Attempt's overall score 0.0 out of 100" }),
      ).toBeVisible();

      // Attempts exhausted: no Retake, the row expands to both Attempts, and the
      // start API refuses with ATTEMPT_LIMIT_REACHED.
      await employee.getByRole("link", { name: "Return to Assessments" }).click();
      await expect(employee).toHaveURL(/\/employee\/assessments$/);
      const exhaustedRow = assessmentRow(employee, assessmentName);
      await expect(exhaustedRow.locator("[data-attempts-used]")).toHaveText("2 of 2");
      await expect(exhaustedRow.getByRole("link", { name: /^Retake/ })).toHaveCount(0);
      await expect(exhaustedRow.getByRole("link", { name: /^View report/ })).toBeVisible();
      await exhaustedRow.getByRole("button", { name: /View 2 Attempts/ }).click();
      const exhaustedRegion = employee.locator(`#assessment-${assessmentId}-attempts`);
      await expect(exhaustedRegion.getByText(/No Attempts remain/i)).toBeVisible();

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

      // The Assessments tab also proves the seeded outstanding Assessment's entry:
      // Start auto-starts its Attempt and opens Question 1 of 2 in the shell.
      await assessmentRow(employee, PROMPT_FOUNDATIONS)
        .getByRole("link", { name: /^Start/ })
        .click();
      await expect(employee).toHaveURL(
        new RegExp(
          `/employee/questions/${PROMPT_QUESTION_KEY}\\?assessmentId=${seededPromptId}&attempt=1$`,
        ),
        { timeout: 30_000 },
      );
      const promptShell = employee.locator("[data-attempt-shell]");
      await expect(promptShell).toContainText(PROMPT_FOUNDATIONS);
      await expect(promptShell).toContainText("Question 1 of 2");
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
