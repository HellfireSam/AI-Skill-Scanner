import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";

/**
 * Browser coverage for the employee **Assessments list** (#342; settled
 * T-20261214-006 decisions 9–10, 12 and 16).
 *
 * Against the seeded pilot stack:
 * 1. an admin creates a fresh Business employee and republishes the two seeded
 *    Business Assessments (`Prompt foundations`, two Questions, max 2 Attempts;
 *    `Vendor spend audit`, one Question, max 1 Attempt) so the new account is in
 *    their frozen Examinee snapshots;
 * 2. the admin creates a dedicated one-Question Assessment delivered to that
 *    employee by name, with a display-only past due date and max 2 Attempts;
 * 3. the list renders every delivered Assessment with name, description, state,
 *    Questions done of N, Attempts used of max, the muted overdue "Due 3 days
 *    ago", Start -> `?action=start`, and no Final Score/Retake yet;
 * 4. starting the dedicated Attempt through the #343 contract API flips it to In
 *    progress with Resume -> the entry route and expands into its in-progress
 *    Attempt (progress + Resume, no fabricated score);
 * 5. answering and submitting its Multiple-choice Question and submitting the
 *    Attempt flips the row to Completed with Final Score + Attempt context, View
 *    report -> the per-Attempt report route and Retake -> `?action=retake`; the
 *    row expands into Attempt 1 (score, completion date, View report); the
 *    contract's `?expanded=<assessmentId>#assessment-<assessmentId>` target opens
 *    the expansion on load; the toggle is a keyboard button with
 *    `aria-expanded`/`aria-controls` and Escape collapses it;
 * 6. publishing a new version with max 1 Attempt does not reset used Attempts
 *    and hides Retake once Attempts are exhausted;
 * 7. a fresh Business employee created after every published snapshot sees the
 *    empty state; the employee auth guard keeps the surface employee-only; the
 *    layout holds at 1440 and the mobile breakpoint without horizontal overflow;
 * 8. the list carries no per-Question scores, no "demo" wording and no
 *    "Assessment result" naming.
 *
 * The spec creates its own Assessment and fresh employees so it never depends on
 * a seeded Assessment's mutable state or a particular seed count.
 */

const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL?.trim() || "admin@hk.pwc.com";
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD || "admin";

const PROMPT_FOUNDATIONS = "Prompt foundations";
const VENDOR_SPEND_AUDIT = "Vendor spend audit";
const MCQ_KEY = "it-json-incident-extraction";
const MCQ_TITLE = "JSON incident extraction prompt";
const EMPLOYEE_PASSWORD = "assessments-list-employee-password";
const EMPLOYEE_JOB_TITLE = "Senior Consultant";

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

/** Creates a fresh employee through the admin invite form and returns the invite URL. */
async function createEmployee(
  admin: Page,
  input: { name: string; email: string; functionName: string; department: string },
): Promise<string> {
  await admin.goto("/admin/people");
  await admin.getByLabel("Name").fill(input.name);
  await admin.getByLabel("Email").fill(input.email);
  await admin.getByLabel("Job title").fill(EMPLOYEE_JOB_TITLE);
  await admin.getByLabel("Function").selectOption({ label: input.functionName });
  await admin.getByLabel("Department").selectOption({ label: input.department });
  await admin.getByRole("button", { name: "Create account & invite" }).click();
  const inviteLink = admin.locator("code").filter({ hasText: "/invite/" }).first();
  await expect(inviteLink).toBeVisible();
  const inviteUrl = (await inviteLink.textContent())?.trim();
  expect(inviteUrl).toBeTruthy();
  return inviteUrl!;
}

/** Redeems the one-time invite out of band and signs in. */
async function redeemAndSignIn(employee: Page, inviteUrl: string, email: string): Promise<void> {
  await employee.goto(inviteUrl);
  await employee.locator('input[name="password"]').fill(EMPLOYEE_PASSWORD);
  await employee.locator('input[name="confirm"]').fill(EMPLOYEE_PASSWORD);
  await employee.getByRole("button", { name: "Set password" }).click();
  await expect(employee).toHaveURL(/\/login\?invited=1/);
  await signIn(employee, email, EMPLOYEE_PASSWORD, /\/employee$/);
  await expect(employee).toHaveURL(/\/employee$/);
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

/** Republish a seeded Assessment through the admin builder so it snapshots a new Examinee. */
async function republishSeededAssessment(admin: Page, name: string): Promise<void> {
  await admin.goto("/admin/assessments");
  await admin.getByRole("link", { name, exact: true }).click();
  await admin
    .getByRole("tablist", { name: "Assessment sections" })
    .getByRole("tab", { name: "Publish", exact: true })
    .click();
  const publish = admin.getByRole("button", { name: "Publish new version" });
  await expect(publish).toBeEnabled();
  await publish.click();
  await expect(admin.getByText(/Published as version/)).toBeVisible();
}

/**
 * Creates a dedicated Assessment delivered to one named employee by email with a
 * past display-only due date, one Multiple-choice Question and the given Attempt
 * policy maximum. Returns its id.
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

  // Details: the display-only due date in the past (overdue wording in the list).
  await admin.getByLabel("Due date").fill(input.dueDate);
  await admin.getByRole("button", { name: "Save draft" }).first().click();
  await expect(admin.getByText("Saved just now")).toBeVisible();

  // Questions: add the seeded Multiple-choice Question by its visible title.
  await sections.getByRole("tab", { name: "Questions", exact: true }).click();
  const questionSelect = admin.getByLabel("Add a Question");
  const mcqOption = questionSelect.locator("option").filter({ hasText: MCQ_TITLE });
  expect(await mcqOption.count()).toBeGreaterThan(0);
  const questionValue = await mcqOption.first().getAttribute("value");
  expect(questionValue).toBeTruthy();
  await questionSelect.selectOption(questionValue!);
  await admin.getByRole("button", { name: "Add question" }).click();
  await expect(
    admin.getByRole("list", { name: "Ordered Questions" }).getByRole("listitem"),
  ).toHaveCount(1);
  await admin.getByRole("button", { name: "Save draft" }).first().click();
  await expect(admin.getByText("Saved just now")).toBeVisible();

  // Examinees: deliver by name only, so the Assessment reaches this employee alone.
  await sections.getByRole("tab", { name: "Examinees", exact: true }).click();
  await admin.getByLabel("Search the directory").fill(input.examineeEmail);
  const results = admin.getByRole("list", { name: "Search results" });
  await results.getByRole("button", { name: "Add", exact: true }).click();
  await expect(admin.getByRole("list", { name: "Named Examinees" }).getByRole("listitem")).toHaveCount(1);
  await admin.getByRole("button", { name: "Save draft" }).first().click();
  await expect(admin.getByText("Saved just now")).toBeVisible();

  // Attempt policy: the typed maximum (default aggregation Highest).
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

/** Publishes a new version of an Assessment with a changed Attempt-policy maximum. */
async function publishNewPolicy(admin: Page, name: string, maxAttempts: number): Promise<void> {
  await admin.goto("/admin/assessments");
  await admin.getByRole("link", { name, exact: true }).click();
  const sections = admin.getByRole("tablist", { name: "Assessment sections" });
  await sections.getByRole("tab", { name: "Attempt policy", exact: true }).click();
  await admin.getByLabel("Maximum attempts").fill(String(maxAttempts));
  await admin.getByRole("button", { name: "Save draft" }).first().click();
  await expect(admin.getByText("Saved just now")).toBeVisible();
  await sections.getByRole("tab", { name: "Publish", exact: true }).click();
  // Editing a published Assessment and saving its draft flips the builder status
  // to Draft, whose Publish action reads "Publish assessment"; either label
  // appends a new frozen version when the draft differs from the last published.
  const publish = admin.getByRole("button", { name: /^Publish (new version|assessment)$/ });
  await expect(publish).toBeEnabled();
  await publish.click();
  await expect(admin.getByText(/Published as version/)).toBeVisible();
}

function assessmentRow(page: Page, name: string): Locator {
  return page
    .locator("[data-assessment-row]")
    .filter({ has: page.getByRole("heading", { name, exact: true }) });
}

/** The expansion button stays stable in the DOM while its accessible name toggles. */
function attemptsToggle(row: Locator, assessmentId: number): Locator {
  return row.locator(`button[aria-controls="assessment-${assessmentId}-attempts"]`);
}

async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, "the page must not scroll horizontally").toBeLessThanOrEqual(1);
}

test("employee Assessments list: rows, expansion, actions per state and empty state (#342)", async ({
  browser,
}) => {
  test.setTimeout(420_000);
  const baseURL = test.info().project.use.baseURL;
  const adminContext = await browser.newContext({ baseURL });
  const admin = await adminContext.newPage();
  const employeeContext = await browser.newContext({ baseURL });
  const employee = await employeeContext.newPage();
  const emptyContext = await browser.newContext({ baseURL });
  const emptyEmployee = await emptyContext.newPage();

  const stamp = `${Date.now()}.${Math.random().toString(16).slice(2, 8)}`;
  const employeeEmail = `assessments-list.${stamp}@hk.pwc.com`;
  const employeeName = "Assessments List Examiner";
  const emptyEmail = `assessments-list.empty.${stamp}@hk.pwc.com`;
  const emptyName = "Assessments Empty Examiner";
  const dedicatedName = `Employee list check ${stamp}`;
  const pastDueDate = new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 10);

  try {
    let dedicatedId = 0;

    await test.step("an admin creates a fresh Business employee, republishes the seeded Assessments and builds a dedicated overdue Assessment", async () => {
      await signIn(admin, ADMIN_EMAIL, ADMIN_PASSWORD, /\/admin\/dashboard$/);
      const inviteUrl = await createEmployee(admin, {
        name: employeeName,
        email: employeeEmail,
        functionName: "Business",
        department: "Finance",
      });

      // Publishing is the delivery freeze point: the new employee is included by
      // republishing both seeded Business Assessments before the snapshot closes.
      await republishSeededAssessment(admin, PROMPT_FOUNDATIONS);
      await republishSeededAssessment(admin, VENDOR_SPEND_AUDIT);

      dedicatedId = await createDedicatedAssessment(admin, {
        name: dedicatedName,
        dueDate: pastDueDate,
        examineeEmail: employeeEmail,
        maxAttempts: 2,
      });

      await redeemAndSignIn(employee, inviteUrl, employeeEmail);
    });

    await test.step("the list renders the seeded and dedicated rows with progress, Attempts, the muted overdue date and Start", async () => {
      await employee.goto("/employee/assessments");
      await expect(employee.getByRole("heading", { name: "Assessments", level: 1 })).toBeVisible();

      // Nav: Assessments current, Dashboard/Assessments/Course Library links, no Insights.
      const primary = employee.getByRole("navigation", { name: "Primary" });
      await expect(primary.getByRole("link", { name: "Dashboard", exact: true })).toHaveAttribute(
        "href",
        "/employee",
      );
      await expect(primary.getByRole("link", { name: "Assessments", exact: true })).toHaveAttribute(
        "aria-current",
        "page",
      );
      await expect(
        primary.getByRole("link", { name: "Course Library", exact: true }),
      ).toHaveAttribute("href", "/employee/course-library");
      await expect(primary.getByText("Insights", { exact: true })).toHaveCount(0);

      // Seeded Prompt foundations: two Questions, max 2 Attempts, not started.
      const promptRow = assessmentRow(employee, PROMPT_FOUNDATIONS);
      await expect(promptRow).toBeVisible();
      await expect(promptRow).toHaveAttribute("data-state", "not_started");
      await expect(promptRow).toContainText("A short check of prompt foundations");
      await expect(promptRow).toContainText("Not started");
      await expect(promptRow.locator("[data-questions-done]")).toHaveText("0 of 2");
      await expect(promptRow.locator("[data-attempts-used]")).toHaveText("0 of 2");
      await expect(promptRow.locator("[data-due-date]")).toHaveText("No due date");
      const promptId = await promptRow.getAttribute("data-assessment-id");
      expect(promptId).toBeTruthy();
      const promptStart = promptRow.getByRole("link", { name: /^Start/ });
      await expect(promptStart).toHaveAttribute(
        "href",
        `/employee/assessments/${promptId}?action=start`,
      );
      await expect(promptRow.getByRole("link", { name: /^Retake/ })).toHaveCount(0);
      await expect(promptRow.getByRole("link", { name: /^View report/ })).toHaveCount(0);
      await expect(promptRow.getByRole("button")).toHaveCount(0);

      // Seeded Vendor spend audit: one Question, max 1 Attempt, not started.
      const vendorRow = assessmentRow(employee, VENDOR_SPEND_AUDIT);
      await expect(vendorRow).toBeVisible();
      await expect(vendorRow).toHaveAttribute("data-state", "not_started");
      await expect(vendorRow.locator("[data-questions-done]")).toHaveText("0 of 1");
      await expect(vendorRow.locator("[data-attempts-used]")).toHaveText("0 of 1");
      await expect(vendorRow.getByRole("link", { name: /^Start/ })).toHaveAttribute(
        "href",
        /\/employee\/assessments\/\d+\?action=start$/,
      );

      // Dedicated Assessment: one Question, max 2 Attempts, overdue but startable.
      const dedicatedRow = assessmentRow(employee, dedicatedName);
      await expect(dedicatedRow).toBeVisible();
      await expect(dedicatedRow).toHaveAttribute("data-assessment-id", String(dedicatedId));
      await expect(dedicatedRow).toHaveAttribute("data-state", "not_started");
      await expect(dedicatedRow).toContainText("Not started");
      await expect(dedicatedRow.locator("[data-questions-done]")).toHaveText("0 of 1");
      await expect(dedicatedRow.locator("[data-attempts-used]")).toHaveText("0 of 2");
      const dueDate = dedicatedRow.locator("[data-due-date]");
      await expect(dueDate).toHaveText("Due 3 days ago");
      await expect(dueDate).toHaveAttribute("data-due-status", "overdue");
      await expect(dedicatedRow.locator("[data-final-score]")).toHaveCount(0);
      const dedicatedStart = dedicatedRow.getByRole("link", { name: /^Start/ });
      await expect(dedicatedStart).toHaveAttribute(
        "href",
        `/employee/assessments/${dedicatedId}?action=start`,
      );
      await expect(dedicatedStart).toHaveAttribute(
        "aria-label",
        `Start ${dedicatedName}`,
      );

      // The contract's stable row anchors are present for every listed row.
      await expect(employee.locator(`#assessment-${dedicatedId}`)).toHaveCount(1);
      expect(await employee.locator("[data-assessment-row]").evaluateAll(
        (rows) => rows.every((row) => row.id.startsWith("assessment-")),
      )).toBe(true);

      const pageText = await employee.locator("body").innerText();
      expect(pageText).not.toMatch(/\bdemo\b/i);
      expect(pageText).not.toContain("Assessment result");
      expect(pageText).not.toContain(MCQ_TITLE);
      await expect(employee.locator("a[href='']")).toHaveCount(0);
      await expect(employee.locator("a[href='#']")).toHaveCount(0);
    });

    let attemptNumber = 1;

    await test.step("starting the dedicated Attempt flips the row to In progress with Resume and expands into the live Attempt", async () => {
      const started = await employeePost(
        employee,
        `/api/employee/assessments/${dedicatedId}/attempts`,
        {},
      );
      expect(started.status, JSON.stringify(started.data)).toBeLessThan(300);
      expect(started.data.ok).toBe(true);
      const attemptRecord = started.data.attempt as { attemptNumber?: unknown } | undefined;
      if (typeof attemptRecord?.attemptNumber === "number") {
        attemptNumber = attemptRecord.attemptNumber;
      }

      await employee.goto("/employee/assessments");
      const row = assessmentRow(employee, dedicatedName);
      await expect(row).toHaveAttribute("data-state", "in_progress");
      await expect(row).toContainText("In progress");
      await expect(row.locator("[data-questions-done]")).toHaveText("0 of 1");
      await expect(row.locator("[data-attempts-used]")).toHaveText("0 of 2");
      await expect(row.getByRole("link", { name: /^Resume/ })).toHaveAttribute(
        "href",
        `/employee/assessments/${dedicatedId}`,
      );
      await expect(row.getByRole("link", { name: /^Start/ })).toHaveCount(0);
      await expect(row.getByRole("link", { name: /^Retake/ })).toHaveCount(0);

      const toggle = attemptsToggle(row, dedicatedId);
      await expect(toggle).toHaveAttribute(
        "aria-label",
        `View 1 Attempt of ${dedicatedName}`,
      );
      await expect(toggle).toHaveAttribute("aria-expanded", "false");
      await expect(toggle).toHaveAttribute("aria-controls", `assessment-${dedicatedId}-attempts`);
      await toggle.focus();
      await employee.keyboard.press("Enter");
      await expect(toggle).toHaveAttribute("aria-expanded", "true");
      await expect(toggle).toHaveAttribute(
        "aria-label",
        `Hide Attempts of ${dedicatedName}`,
      );

      const region = employee.locator(`#assessment-${dedicatedId}-attempts`);
      await expect(region).toBeVisible();
      await expect(region.getByRole("heading", { name: `Attempts of ${dedicatedName}` })).toBeVisible();
      const attemptItem = region.locator('[data-attempt-number="1"]');
      await expect(attemptItem).toHaveAttribute("data-attempt-kind", "in_progress");
      await expect(attemptItem).toContainText("Attempt 1");
      await expect(attemptItem).toContainText("In progress");
      await expect(attemptItem).toContainText("Questions done 0 of 1");
      await expect(attemptItem.locator("[data-attempt-score]")).toHaveCount(0);
      await expect(attemptItem.getByRole("link", { name: /^View report/ })).toHaveCount(0);
      await expect(attemptItem.getByRole("link", { name: /^Resume/ })).toHaveAttribute(
        "href",
        `/employee/assessments/${dedicatedId}`,
      );

      // Escape collapses the expansion and returns focus to its toggle button.
      await attemptItem.getByRole("link", { name: /^Resume/ }).focus();
      await employee.keyboard.press("Escape");
      await expect(toggle).toHaveAttribute("aria-expanded", "false");
      await expect(region).toBeHidden();
      await expect(toggle).toBeFocused();
    });

    await test.step("finishing and submitting the Attempt shows Completed, Final Score + Attempt context, View report and Retake", async () => {
      await employee.goto(
        `/employee/questions/${MCQ_KEY}?assessmentId=${dedicatedId}&attempt=${attemptNumber}`,
      );
      await expect(employee.getByRole("heading", { name: MCQ_TITLE })).toBeVisible();
      // The seeded Multiple-choice Question's correct answer is option B; either
      // option scores deterministically through the engine.
      await employee.getByRole("button", { name: /^B\b/ }).click();
      const finishResponse = employee.waitForResponse(
        (response) =>
          /\/api\/sessions\/\d+\/finish$/.test(new URL(response.url()).pathname) &&
          response.request().method() === "POST",
      );
      await employee.getByRole("button", { name: "Submit & evaluate" }).click();
      expect((await finishResponse).status()).toBe(200);

      const submitted = await employeePost(
        employee,
        `/api/employee/assessments/${dedicatedId}/attempts/${attemptNumber}/submit`,
        {},
      );
      expect(submitted.status, JSON.stringify(submitted.data)).toBeLessThan(300);
      expect(submitted.data.ok).toBe(true);

      await employee.goto("/employee/assessments");
      const row = assessmentRow(employee, dedicatedName);
      await expect(row).toHaveAttribute("data-state", "completed");
      await expect(row).toContainText("Completed");
      await expect(row.locator("[data-questions-done]")).toHaveText("1 of 1");
      await expect(row.locator("[data-attempts-used]")).toHaveText("1 of 2");
      await expect(row.locator("[data-due-date]")).toHaveText("Due 3 days ago");
      await expect(row.locator("[data-final-score]")).toContainText(
        /Final Score (\d+(?:\.\d)?) · Attempt 1 of 1 · highest/,
      );
      await expect(row.locator("[data-final-score]")).toContainText("Final Score");

      const reportLink = row.getByRole("link", { name: /^View report/ });
      await expect(reportLink).toHaveAttribute(
        "href",
        `/employee/assessments/${dedicatedId}/result?attempt=${attemptNumber}`,
      );
      const retakeLink = row.getByRole("link", { name: /^Retake/ });
      await expect(retakeLink).toHaveAttribute(
        "href",
        `/employee/assessments/${dedicatedId}?action=retake`,
      );
      await expect(row.getByRole("link", { name: /^Start|^Resume/ })).toHaveCount(0);

      // Expand the Completed row: Attempt 1 — score, completion date, View report.
      const toggle = attemptsToggle(row, dedicatedId);
      await expect(toggle).toHaveAttribute("aria-label", `View 1 Attempt of ${dedicatedName}`);
      await toggle.click();
      await expect(toggle).toHaveAttribute("aria-expanded", "true");
      await expect(toggle).toHaveAttribute("aria-label", `Hide Attempts of ${dedicatedName}`);
      const region = employee.locator(`#assessment-${dedicatedId}-attempts`);
      await expect(region).toBeVisible();
      const attemptItem = region.locator('[data-attempt-number="1"]');
      await expect(attemptItem).toHaveAttribute("data-attempt-kind", "completed");
      await expect(attemptItem).toContainText("Attempt 1");
      await expect(attemptItem.locator("[data-attempt-score]")).toContainText(/Score \d/);
      await expect(attemptItem.locator("[data-attempt-date]")).toContainText(/Completed \d/);
      await expect(attemptItem.locator("[data-final-score-source]")).toHaveText("Final Score source");
      await expect(attemptItem.getByRole("link", { name: /^View report for Attempt 1/ })).toHaveAttribute(
        "href",
        `/employee/assessments/${dedicatedId}/result?attempt=${attemptNumber}`,
      );
      await expect(attemptItem.getByRole("link", { name: /^Resume/ })).toHaveCount(0);
      await expect(region.locator("[data-attempts-remaining]")).toHaveText("1 Attempt remains");

      // The contract's View Attempts target opens the row expanded on load.
      await employee.goto(
        `/employee/assessments?expanded=${dedicatedId}#assessment-${dedicatedId}`,
      );
      await expect(employee).toHaveURL(
        new RegExp(`/employee/assessments\\?expanded=${dedicatedId}#assessment-${dedicatedId}$`),
      );
      await expect(
        employee.locator(`#assessment-${dedicatedId}`),
      ).toBeVisible();
      const loadedToggle = assessmentRow(employee, dedicatedName).getByRole("button", {
        name: new RegExp(`Hide Attempts of ${escapeRegExp(dedicatedName)}$`),
      });
      await expect(loadedToggle).toHaveAttribute("aria-expanded", "true");
      await expect(employee.locator(`#assessment-${dedicatedId}-attempts`)).toBeVisible();
    });

    await test.step("publishing a new version with max 1 Attempt does not reset used Attempts and hides Retake", async () => {
      await publishNewPolicy(admin, dedicatedName, 1);
      await employee.goto("/employee/assessments");
      const row = assessmentRow(employee, dedicatedName);
      await expect(row).toHaveAttribute("data-state", "completed");
      await expect(row.locator("[data-questions-done]")).toHaveText("1 of 1");
      await expect(row.locator("[data-attempts-used]")).toHaveText("1 of 1");
      await expect(row.locator("[data-final-score]")).toContainText(
        /Final Score (\d+(?:\.\d)?) · Attempt 1 of 1 · highest/,
      );
      await expect(row.getByRole("link", { name: /^View report/ })).toHaveAttribute(
        "href",
        `/employee/assessments/${dedicatedId}/result?attempt=${attemptNumber}`,
      );
      await expect(row.getByRole("link", { name: /^Retake/ })).toHaveCount(0);
      await expect(row.getByRole("link", { name: /^Start|^Resume/ })).toHaveCount(0);
    });

    await test.step("a fresh employee with nothing delivered sees the empty state", async () => {
      // Created after every published snapshot: nothing is delivered to them.
      const inviteUrl = await createEmployee(admin, {
        name: emptyName,
        email: emptyEmail,
        functionName: "Business",
        department: "Finance",
      });
      await redeemAndSignIn(emptyEmployee, inviteUrl, emptyEmail);

      await emptyEmployee.goto("/employee/assessments");
      await expect(
        emptyEmployee.getByRole("heading", { name: "Assessments", level: 1 }),
      ).toBeVisible();
      await expect(emptyEmployee.locator("[data-assessment-row]")).toHaveCount(0);
      await expect(emptyEmployee.getByText("No Assessments assigned", { exact: true })).toBeVisible();
      const emptyRegion = emptyEmployee.getByRole("region", { name: "Your Assessments" });
      await expect(emptyRegion.getByRole("link", { name: "Employee home" })).toHaveAttribute(
        "href",
        "/employee",
      );
      await expect(emptyRegion.getByRole("link", { name: "Course Library" })).toHaveAttribute(
        "href",
        "/employee/course-library",
      );
      await expect(emptyEmployee.getByRole("link", { name: "Back to home" })).toHaveAttribute(
        "href",
        "/employee",
      );
      await expect(emptyEmployee.getByRole("link", { name: /^Start|^Resume|^Retake/ })).toHaveCount(0);
      await expect(emptyEmployee.locator("main").getByRole("button")).toHaveCount(0);
      const emptyText = await emptyEmployee.locator("body").innerText();
      expect(emptyText).not.toMatch(/\bdemo\b/i);
      expect(emptyText).not.toContain("Assessment result");

      await emptyRegion.getByRole("link", { name: "Employee home" }).click();
      await expect(emptyEmployee).toHaveURL(/\/employee$/);
    });

    await test.step("the layout is usable at 1440 and the mobile breakpoint without overflow", async () => {
      await employee.goto("/employee/assessments");
      await expectNoHorizontalOverflow(employee);

      await employee.setViewportSize({ width: 390, height: 844 });
      await employee.goto("/employee/assessments");
      await expect(employee.getByRole("heading", { name: "Assessments", level: 1 })).toBeVisible();
      await expect(assessmentRow(employee, PROMPT_FOUNDATIONS)).toBeVisible();
      await expect(assessmentRow(employee, VENDOR_SPEND_AUDIT)).toBeVisible();
      await expect(assessmentRow(employee, dedicatedName)).toBeVisible();
      await expect(employee.locator(`#assessment-${dedicatedId}`)).toBeVisible();
      await expectNoHorizontalOverflow(employee);
      await employee.setViewportSize({ width: 1440, height: 950 });
    });

    await test.step("the employee auth guard keeps the surface employee-only", async () => {
      const anonymousContext = await browser.newContext({ baseURL });
      const anonymous = await anonymousContext.newPage();
      await anonymous.goto("/employee/assessments");
      await expect(anonymous).toHaveURL(/\/login$/);
      await anonymousContext.close();

      await admin.goto("/employee/assessments");
      await expect(admin).toHaveURL(/\/admin\/dashboard$/);
    });
  } finally {
    await employeeContext.close();
    await emptyContext.close();
    await adminContext.close();
  }
});
