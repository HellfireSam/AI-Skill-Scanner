import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { createOwnedMcqQuestion } from "./support/owned-questions";

/**
 * Browser coverage for the employee **Assessments list** (#342, #417; two tabs,
 * Status/type/completion columns, separate action columns and shared toolbar).
 *
 * Against the seeded pilot stack:
 * 1. an admin creates a fresh Business employee, adds them by name to the two
 *    seeded Business Assessments (`Prompt foundations`, one Question, max 2
 *    Attempts; `Vendor spend audit`, one Question, max 1 Attempt — #393 named
 *    Examinees) and republishes so the new account is in their frozen snapshots;
 * 2. the admin creates a dedicated one-Question Assessment delivered to that
 *    employee by name, with a display-only past due date and max 2 Attempts;
 * 3. the list opens on Outstanding with its two tabs, never shows question
 *    counts or inline Attempts expansion, and renders each row's Assessment
 *    type, Attempts (`N of N`), Time limit, due date, Status, completion date,
 *    Score column absence and Start action — with no description or state line;
 * 4. the shared toolbar filters by keyword/type/status and sorts by Due date,
 *    Completion date most recent, Score high-to-low and Name A–Z, keeps state in
 *    the URL, updates the live count and empty state, and restores on Back;
 * 5. clicking tabs syncs `?tab=`, deep links open the requested tab, legacy
 *    `?tab=scoring` resolves to Completed and arrow keys move between tabs;
 * 6. starting the dedicated Attempt flips it to In progress in Outstanding with
 *    Resume — and no expansion toggle;
 * 7. answering and submitting its Multiple-choice Question and submitting the
 *    Attempt moves it to Completed with Status, completion date, a plain Score,
 *    View report and New attempt, and the legacy `?expanded=<id>` opens Completed;
 * 8. publishing a new version with max 1 Attempt does not reset used Attempts
 *    and leaves New attempt present but disabled once Attempts are exhausted;
 * 9. a fresh Business employee sees the per-tab empty state; the employee auth
 *    guard keeps the surface employee-only; the layout holds at 1440 and the
 *    mobile breakpoint without horizontal overflow;
 * 10. the list carries no per-Question scores, no "demo" wording and no
 *    "Assessment result" naming.
 *
 * The spec creates its own Assessment and fresh employees so it never depends on
 * a seeded Assessment's mutable state or a particular seed count.
 */

const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL?.trim() || "admin@hk.pwc.com";
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD || "admin";

const PROMPT_FOUNDATIONS = "Prompt foundations";
const VENDOR_SPEND_AUDIT = "Vendor spend audit";
let MCQ_KEY = "json-incident-extraction-list-pending";
const MCQ_TITLE = "JSON incident extraction prompt";
const EMPLOYEE_PASSWORD = "assessments-list-employee-password";
const EMPLOYEE_JOB_TITLE = "Senior Consultant";

test.use({ viewport: { width: 1440, height: 950 } });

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
  await admin.getByRole("button", { name: "New account", exact: true }).click();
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

/**
 * Add a named Examinee to a seeded Assessment and republish through the admin
 * builder (#393): delivery is by explicit name, so a new employee is not in a
 * seeded snapshot until the admin adds them.
 */
async function republishSeededAssessment(admin: Page, name: string, examineeEmail: string): Promise<void> {
  await admin.goto("/admin/assessments");
  await admin.getByRole("link", { name, exact: true }).click();
  const sections = admin.getByRole("tablist", { name: "Assessment sections" });
  await sections.getByRole("tab", { name: "Examinees", exact: true }).click();
  await admin.getByLabel("Search the directory").fill(examineeEmail);
  const results = admin.getByRole("list", { name: "Search results" });
  await results.getByRole("button", { name: "Add", exact: true }).click();
  await admin.getByRole("button", { name: "Save draft" }).first().click();
  await expect(admin.getByText("Saved just now")).toBeVisible();
  await sections.getByRole("tab", { name: "Publish", exact: true }).click();
  // A saved draft on a previously published Assessment reads "Publish assessment";
  // either label appends the new frozen version.
  const publish = admin.getByRole("button", { name: /^Publish (new version|assessment)$/ });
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

  // Questions: a fresh owned Multiple choice Question (#394), option B correct.
  MCQ_KEY = await createOwnedMcqQuestion(admin, { assessmentId, title: MCQ_TITLE, correct: "B" });
  await admin.reload();
  await admin.getByRole("tablist", { name: "Assessment sections" }).getByRole("tab", { name: "Questions", exact: true }).click();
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
    .filter({ has: page.getByRole("link", { name, exact: true }) });
}

function assessmentsTab(page: Page, name: string): Locator {
  return page.getByRole("tab", { name, exact: true });
}

function assessmentsPanel(page: Page, name: string): Locator {
  return page.getByRole("tabpanel", { name, exact: true });
}

async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, "the page must not scroll horizontally").toBeLessThanOrEqual(1);
}

test("employee Assessments list: tabs, flat table, actions per state and empty state (#342)", async ({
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
      await republishSeededAssessment(admin, PROMPT_FOUNDATIONS, employeeEmail);
      await republishSeededAssessment(admin, VENDOR_SPEND_AUDIT, employeeEmail);

      dedicatedId = await createDedicatedAssessment(admin, {
        name: dedicatedName,
        dueDate: pastDueDate,
        examineeEmail: employeeEmail,
        maxAttempts: 2,
      });

      await redeemAndSignIn(employee, inviteUrl, employeeEmail);
    });

    await test.step("the Outstanding tab renders the seeded and dedicated rows with the flat table and Start", async () => {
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

      // The two tabs are always present; Outstanding is the default.
      const tablist = employee.getByRole("tablist", { name: "Assessment status" });
      await expect(tablist).toBeVisible();
      await expect(tablist.getByRole("tab")).toHaveCount(2);
      await expect(assessmentsTab(employee, "Outstanding")).toHaveAttribute("aria-selected", "true");
      await expect(assessmentsTab(employee, "Completed")).toHaveAttribute("aria-selected", "false");
      await expect(assessmentsTab(employee, "Scoring in Progress")).toHaveCount(0);
      await expect(employee.locator('[data-tab-panel="completed"]')).toBeHidden();

      const outstanding = assessmentsPanel(employee, "Outstanding");
      await expect(outstanding).toBeVisible();
      await expect(
        outstanding.getByRole("table", { name: "Outstanding Assessments" }),
      ).toBeVisible();

      // Seeded Prompt foundations: one Question, max 2 Attempts, not started.
      const promptRow = assessmentRow(employee, PROMPT_FOUNDATIONS);
      await expect(promptRow).toBeVisible();
      await expect(promptRow).toHaveAttribute("data-state", "not_started");
      // The description and under-title state line are gone; type is its own column.
      await expect(promptRow).not.toContainText("A short check of prompt foundations");
      await expect(promptRow.locator("[data-state-line]")).toHaveCount(0);
      await expect(promptRow.locator("[data-type-cell]")).toHaveText(/\S/);
      await expect(promptRow.locator("[data-status-cell]")).toHaveText("Not started");
      await expect(promptRow.locator("[data-completion-date]")).toHaveText("—");
      await expect(promptRow.locator("[data-attempts-used]")).toHaveText("0 of 2");
      await expect(promptRow.locator("[data-time-limit]")).toHaveText("30 min");
      await expect(promptRow.locator("[data-due-date]")).toHaveText("No due date");
      await expect(promptRow.locator("[data-due-date]")).toHaveAttribute("data-due-status", "none");
      await expect(promptRow.locator("[data-score]")).toHaveCount(0);
      const promptId = await promptRow.getAttribute("data-assessment-id");
      expect(promptId).toBeTruthy();
      await expect(
        promptRow.getByRole("link", { name: `Start ${PROMPT_FOUNDATIONS}` }),
      ).toHaveAttribute("href", `/employee/assessments/${promptId}?action=start`);
      await expect(promptRow.getByRole("link", { name: /^Retake/ })).toHaveCount(0);
      // View report and New attempt columns stay present but disabled on Outstanding rows.
      await expect(promptRow.locator('[data-action="view_report"]')).toHaveAttribute(
        "aria-disabled",
        "true",
      );
      await expect(promptRow.locator('[data-action="new_attempt"]')).toHaveAttribute(
        "aria-disabled",
        "true",
      );
      await expect(promptRow.locator('[data-action-column="action"] [data-action="start"]')).toHaveAttribute(
        "href",
        `/employee/assessments/${promptId}?action=start`,
      );
      await expect(promptRow.getByRole("button")).toHaveCount(0);

      // Seeded Vendor spend audit: one Question, max 1 Attempt, not started.
      const vendorRow = assessmentRow(employee, VENDOR_SPEND_AUDIT);
      await expect(vendorRow).toBeVisible();
      await expect(vendorRow).toHaveAttribute("data-state", "not_started");
      await expect(vendorRow.locator("[data-status-cell]")).toHaveText("Not started");
      await expect(vendorRow.locator("[data-completion-date]")).toHaveText("—");
      await expect(vendorRow.locator("[data-attempts-used]")).toHaveText("0 of 1");
      await expect(vendorRow.locator("[data-time-limit]")).toHaveText("30 min");
      await expect(vendorRow.getByRole("link", { name: `Start ${VENDOR_SPEND_AUDIT}` })).toHaveAttribute(
        "href",
        /\/employee\/assessments\/\d+\?action=start$/,
      );

      // Dedicated Assessment: one Question, max 2 Attempts, overdue but startable.
      const dedicatedRow = assessmentRow(employee, dedicatedName);
      await expect(dedicatedRow).toBeVisible();
      await expect(dedicatedRow).toHaveAttribute("data-assessment-id", String(dedicatedId));
      await expect(dedicatedRow).toHaveAttribute("data-state", "not_started");
      await expect(dedicatedRow.locator("[data-status-cell]")).toHaveText("Not started");
      await expect(dedicatedRow.locator("[data-completion-date]")).toHaveText("—");
      await expect(dedicatedRow.locator("[data-attempts-used]")).toHaveText("0 of 2");
      await expect(dedicatedRow.locator("[data-time-limit]")).toHaveText("30 min");
      const dueDate = dedicatedRow.locator("[data-due-date]");
      await expect(dueDate).toHaveText("Due 3 days ago");
      await expect(dueDate).toHaveAttribute("data-due-status", "overdue");
      const dedicatedStart = dedicatedRow.getByRole("link", {
        name: `Start ${dedicatedName}`,
      });
      await expect(dedicatedStart).toHaveAttribute(
        "href",
        `/employee/assessments/${dedicatedId}?action=start`,
      );
      await expect(dedicatedStart).toHaveAttribute("aria-label", `Start ${dedicatedName}`);
      await expect(dedicatedRow.getByRole("link", { name: /^Retake/ })).toHaveCount(0);

      // The contract's stable row anchors are present for every listed row.
      await expect(employee.locator(`#assessment-${dedicatedId}`)).toHaveCount(1);
      expect(
        await employee.locator("[data-assessment-row]").evaluateAll((rows) =>
          rows.every((row) => row.id.startsWith("assessment-")),
        ),
      ).toBe(true);

      // No question counts and no inline Attempts expansion on the new list.
      await expect(employee.locator("[data-questions-done]")).toHaveCount(0);
      await expect(employee.locator("[data-attempts-region]")).toHaveCount(0);

      const pageText = await employee.locator("body").innerText();
      expect(pageText).not.toMatch(/\bdemo\b/i);
      expect(pageText).not.toContain("Assessment result");
      expect(pageText).not.toContain("Questions done");
      expect(pageText).not.toContain(MCQ_TITLE);
      await expect(employee.locator("a[href='']")).toHaveCount(0);
      await expect(employee.locator("a[href='#']")).toHaveCount(0);
    });

    await test.step("the tabs switch their own rows and empty states, sync the URL and support deep links and arrow keys", async () => {
      await assessmentsTab(employee, "Completed").click();
      await expect(employee).toHaveURL(/\/employee\/assessments\?tab=completed$/);
      await expect(assessmentsTab(employee, "Completed")).toHaveAttribute("aria-selected", "true");
      await expect(assessmentsTab(employee, "Outstanding")).toHaveAttribute("aria-selected", "false");
      const completedPanel = assessmentsPanel(employee, "Completed");
      await expect(completedPanel).toBeVisible();
      await expect(
        completedPanel.getByRole("heading", { name: "No Assessments in this view" }),
      ).toBeVisible();
      await expect(completedPanel).toContainText("Nothing is waiting in this tab right now.");
      await expect(completedPanel.locator("[data-assessment-row]")).toHaveCount(0);
      await expect(employee.getByRole("tablist", { name: "Assessment status" })).toBeVisible();

      await assessmentsTab(employee, "Outstanding").click();
      await expect(employee).toHaveURL(/\/employee\/assessments\?tab=outstanding$/);
      const outstandingPanel = assessmentsPanel(employee, "Outstanding");
      await expect(outstandingPanel).toBeVisible();
      await expect(outstandingPanel.locator("[data-assessment-row]")).toHaveCount(3);

      // A tab deep link opens that tab on load.
      await employee.goto("/employee/assessments?tab=completed");
      await expect(assessmentsTab(employee, "Completed")).toHaveAttribute("aria-selected", "true");
      await expect(assessmentsPanel(employee, "Completed")).toBeVisible();

      // The legacy scoring tab deep link lands on Completed.
      await employee.goto("/employee/assessments?tab=scoring");
      await expect(assessmentsTab(employee, "Completed")).toHaveAttribute("aria-selected", "true");
      await expect(assessmentsPanel(employee, "Completed")).toBeVisible();

      // Arrow keys move focus and selection across the two tabs.
      await employee.goto("/employee/assessments?tab=outstanding");
      await assessmentsTab(employee, "Outstanding").focus();
      await employee.keyboard.press("ArrowRight");
      await expect(assessmentsTab(employee, "Completed")).toBeFocused();
      await expect(assessmentsTab(employee, "Completed")).toHaveAttribute("aria-selected", "true");
      await expect(employee).toHaveURL(/tab=completed/);
      await employee.keyboard.press("ArrowLeft");
      await expect(assessmentsTab(employee, "Outstanding")).toBeFocused();
      await expect(assessmentsTab(employee, "Outstanding")).toHaveAttribute("aria-selected", "true");
    });

    await test.step("the shared toolbar filters and sorts the loaded views, updates the live count/empty state and restores from the URL and Back", async () => {
      await employee.goto("/employee/assessments?tab=outstanding");
      const controls = employee.getByRole("search", { name: "Assessments list controls" });
      await expect(controls).toBeVisible();
      const keyword = controls.getByLabel("Keyword");
      const typeFacet = controls.getByLabel("Assessment type");
      const statusFacet = controls.getByLabel("Status");
      const sortBy = controls.getByLabel("Sort by");
      await expect(controls.getByRole("status")).toHaveText("3 assessments");
      await expect(assessmentsPanel(employee, "Outstanding").locator("[data-assessment-row]")).toHaveCount(3);

      // Keyword filter: live count, filtered table, URL-held keyword.
      await keyword.fill("Prompt");
      await expect(employee).toHaveURL(/q=Prompt/);
      await expect(controls.getByRole("status")).toHaveText("Showing 1 of 3 assessments");
      await expect(assessmentRow(employee, PROMPT_FOUNDATIONS)).toBeVisible();
      await expect(assessmentRow(employee, VENDOR_SPEND_AUDIT)).toHaveCount(0);
      await expect(assessmentRow(employee, dedicatedName)).toHaveCount(0);

      // No match: honest filtered empty state.
      await keyword.fill("no assessment matches this");
      await expect(controls.getByRole("status")).toHaveText("0 assessments");
      const filteredEmpty = assessmentsPanel(employee, "Outstanding");
      await expect(
        filteredEmpty.getByRole("heading", { name: "No Assessments match" }),
      ).toBeVisible();
      await expect(filteredEmpty.locator("[data-empty-reason='filtered']")).toBeVisible();
      await expect(filteredEmpty.locator("[data-assessment-row]")).toHaveCount(0);

      // A copied URL restores the keyword view.
      const copiedFilterUrl = employee.url();
      await employee.goto(copiedFilterUrl);
      await expect(employee.getByRole("search", { name: "Assessments list controls" }).getByLabel("Keyword")).toHaveValue(
        "no assessment matches this",
      );
      await expect(
        assessmentsPanel(employee, "Outstanding").getByRole("heading", {
          name: "No Assessments match",
        }),
      ).toBeVisible();

      // Type facet narrows to the dedicated Assessment's own type.
      await keyword.fill("");
      const dedicatedRow = assessmentRow(employee, dedicatedName);
      const dedicatedType = await dedicatedRow.locator("[data-type-cell]").getAttribute("data-type-cell");
      expect(dedicatedType).toBeTruthy();
      await typeFacet.selectOption({ label: dedicatedType! });
      await expect(employee).toHaveURL(/type=/);
      await expect(assessmentRow(employee, dedicatedName)).toBeVisible();
      await expect(assessmentRow(employee, PROMPT_FOUNDATIONS)).toHaveCount(0);
      await expect(assessmentRow(employee, VENDOR_SPEND_AUDIT)).toHaveCount(0);
      await typeFacet.selectOption({ label: "All types" });

      // Status facet: In progress matches no outstanding row here.
      await statusFacet.selectOption({ label: "In progress" });
      await expect(employee).toHaveURL(/status=in_progress/);
      await expect(
        assessmentsPanel(employee, "Outstanding").getByRole("heading", {
          name: "No Assessments match",
        }),
      ).toBeVisible();
      await statusFacet.selectOption({ label: "Not started" });
      await expect(employee).toHaveURL(/status=not_started/);
      await expect(assessmentsPanel(employee, "Outstanding").locator("[data-assessment-row]")).toHaveCount(3);

      // Browser Back restores the previous Status view.
      await statusFacet.selectOption({ label: "In progress" });
      await expect(
        assessmentsPanel(employee, "Outstanding").getByRole("heading", {
          name: "No Assessments match",
        }),
      ).toBeVisible();
      await employee.goBack();
      await expect(employee).toHaveURL(/status=not_started/);
      await expect(
        employee.getByRole("search", { name: "Assessments list controls" }).getByLabel("Status"),
      ).toHaveValue("not_started");
      await expect(assessmentsPanel(employee, "Outstanding").locator("[data-assessment-row]")).toHaveCount(3);
      await statusFacet.selectOption({ label: "All statuses" });

      // Sort by: URL-held and reorders the rows Name A–Z.
      await sortBy.selectOption({ label: "Name A–Z" });
      await expect(employee).toHaveURL(/sort=name/);
      const visibleNames = await assessmentsPanel(employee, "Outstanding")
        .locator("[data-assessment-row] td:first-child a")
        .allTextContents();
      const expectedNames = [...visibleNames].sort((left, right) =>
        left.localeCompare(right, "en", { numeric: true, sensitivity: "base" }),
      );
      expect(visibleNames).toEqual(expectedNames);
      await sortBy.selectOption({ label: "Due date" });
      await expect(employee).not.toHaveURL(/sort=/);
      await expect(employee).toHaveURL(/\/employee\/assessments\?tab=outstanding$/);
    });

    let attemptNumber = 1;

    await test.step("starting the dedicated Attempt flips the Outstanding row to In progress with Resume", async () => {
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

      await employee.goto("/employee/assessments?tab=outstanding");
      const row = assessmentRow(employee, dedicatedName);
      await expect(row).toBeVisible();
      await expect(row).toHaveAttribute("data-state", "in_progress");
      await expect(row.locator("[data-status-cell]")).toHaveText("In progress");
      await expect(row.locator("[data-completion-date]")).toHaveText("—");
      await expect(row.locator("[data-attempts-used]")).toHaveText("0 of 2");
      await expect(row.getByRole("link", { name: `Resume ${dedicatedName}` })).toHaveAttribute(
        "href",
        `/employee/assessments/${dedicatedId}`,
      );
      await expect(row.getByRole("link", { name: `Start ${dedicatedName}` })).toHaveCount(0);
      await expect(row.getByRole("link", { name: /^Retake/ })).toHaveCount(0);
      await expect(row.locator('[data-action="view_report"]')).toHaveAttribute(
        "aria-disabled",
        "true",
      );
      await expect(row.locator('[data-action="new_attempt"]')).toHaveAttribute(
        "aria-disabled",
        "true",
      );
      await expect(row.getByRole("button")).toHaveCount(0);
      await expect(employee.locator(`#assessment-${dedicatedId}-attempts`)).toHaveCount(0);
    });

    await test.step("finishing and submitting the Attempt shows Completed, plain Score, View report and New attempt", async () => {
      await employee.goto(
        `/employee/questions/${MCQ_KEY}?assessmentId=${dedicatedId}&attempt=${attemptNumber}`,
      );
      await expect(employee.getByRole("heading", { name: MCQ_TITLE })).toBeVisible();
      // The seeded Multiple-choice Question's correct answer is option B; either
      // option scores deterministically through the engine.
      await employee.getByRole("button", { name: /^B\b/ }).click();
      // No per-Question Submit: the only scoring action is the header Submit assessment.
      await expect(employee.getByRole("button", { name: "Submit & evaluate" })).toHaveCount(0);
      const finishResponse = employee.waitForResponse(
        (response) =>
          /\/api\/sessions\/\d+\/finish$/.test(new URL(response.url()).pathname) &&
          response.request().method() === "POST",
      );
      await employee.getByRole("button", { name: "Submit assessment", exact: true }).click();
      expect((await finishResponse).status()).toBe(200);
      await expect(employee).toHaveURL(
        new RegExp(`/employee/assessments/${dedicatedId}/result\\?attempt=${attemptNumber}$`),
        { timeout: 60_000 },
      );
      await expect(employee.locator('a[href^="/sessions/"]')).toHaveCount(0);

      await employee.goto("/employee/assessments?tab=completed");
      await expect(assessmentsTab(employee, "Completed")).toHaveAttribute("aria-selected", "true");
      const row = assessmentRow(employee, dedicatedName);
      await expect(row).toBeVisible();
      await expect(row).toHaveAttribute("data-state", "completed");
      await expect(row.locator("[data-status-cell]")).toHaveText("Completed");
      await expect(row.locator("[data-completion-date]")).toHaveText(
        /^\d{1,2} [A-Z][a-z]+ \d{4}$/,
      );
      await expect(row.locator("[data-attempts-used]")).toHaveText("1 of 2");
      await expect(row.locator("[data-time-limit]")).toHaveText("30 min");
      await expect(row.locator("[data-due-date]")).toHaveText("Due 3 days ago");
      await expect(row.locator("[data-due-date]")).toHaveAttribute("data-due-status", "overdue");
      const finalScore = row.locator("[data-score]");
      await expect(finalScore.locator("[data-score-value]")).toHaveText(/^\d+(?:\.\d)?$/);
      await expect(finalScore).not.toContainText("from Attempt");
      await expect(finalScore).not.toContainText("Final Score");
      await expect(row.locator('[data-action-column="view_report"]')).toBeVisible();
      await expect(row.locator('[data-action-column="new_attempt"]')).toBeVisible();

      const reportLink = row.getByRole("link", { name: `View report for ${dedicatedName}` });
      await expect(reportLink).toHaveAttribute(
        "href",
        `/employee/assessments/${dedicatedId}/result?attempt=${attemptNumber}`,
      );
      const newAttempt = row.getByRole("link", { name: `New attempt ${dedicatedName}` });
      await expect(newAttempt).toHaveAttribute(
        "href",
        `/employee/assessments/${dedicatedId}?action=retake`,
      );
      await expect(row.getByRole("link", { name: /^Retake/ })).toHaveCount(0);
      await expect(row.getByRole("link", { name: `Start ${dedicatedName}` })).toHaveCount(0);
      await expect(row.getByRole("link", { name: `Resume ${dedicatedName}` })).toHaveCount(0);
      await expect(row.getByRole("button")).toHaveCount(0);

      // The completed row lives in Completed, not Outstanding.
      await expect(
        assessmentsPanel(employee, "Outstanding").locator(
          `[data-assessment-id="${dedicatedId}"]`,
        ),
      ).toHaveCount(0);

      // The legacy View Attempts target (`?expanded=`) opens Completed gracefully,
      // with no inline Attempts expansion anymore.
      await employee.goto(
        `/employee/assessments?expanded=${dedicatedId}#assessment-${dedicatedId}`,
      );
      await expect(assessmentsTab(employee, "Completed")).toHaveAttribute("aria-selected", "true");
      await expect(assessmentRow(employee, dedicatedName)).toBeVisible();
      await expect(employee.locator(`#assessment-${dedicatedId}`)).toBeVisible();
      await expect(employee.locator(`#assessment-${dedicatedId}-attempts`)).toHaveCount(0);
      await expect(assessmentRow(employee, dedicatedName).getByRole("button")).toHaveCount(0);

      // An unknown legacy id still degrades to Completed without crashing.
      await employee.goto("/employee/assessments?expanded=999999");
      await expect(assessmentsTab(employee, "Completed")).toHaveAttribute("aria-selected", "true");
      await expect(employee.getByRole("heading", { name: "Assessments", level: 1 })).toBeVisible();
    });

    await test.step("publishing a new version with max 1 Attempt does not reset used Attempts and hides New attempt", async () => {
      await publishNewPolicy(admin, dedicatedName, 1);
      await employee.goto("/employee/assessments?tab=completed");
      const row = assessmentRow(employee, dedicatedName);
      await expect(row).toBeVisible();
      await expect(row).toHaveAttribute("data-state", "completed");
      await expect(row.locator("[data-attempts-used]")).toHaveText("1 of 1");
      await expect(row.locator("[data-score]")).toHaveText(/^\d+(?:\.\d)?$/);
      await expect(row.getByRole("link", { name: `View report for ${dedicatedName}` })).toHaveAttribute(
        "href",
        `/employee/assessments/${dedicatedId}/result?attempt=${attemptNumber}`,
      );
      await expect(row.locator('[data-action="new_attempt"]')).toHaveAttribute(
        "aria-disabled",
        "true",
      );
      await expect(row.locator('[data-action="new_attempt"]')).toHaveAttribute(
        "aria-label",
        `New attempt ${dedicatedName}`,
      );
      await expect(row.getByRole("link", { name: /^Retake/ })).toHaveCount(0);
      await expect(row.getByRole("link", { name: `Start ${dedicatedName}` })).toHaveCount(0);
      await expect(row.getByRole("link", { name: `Resume ${dedicatedName}` })).toHaveCount(0);
    });

    await test.step("a fresh employee with nothing delivered sees the honest per-tab empty state", async () => {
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
      await expect(assessmentsTab(emptyEmployee, "Outstanding")).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await expect(emptyEmployee.getByRole("tablist", { name: "Assessment status" })).toBeVisible();
      await expect(assessmentsTab(emptyEmployee, "Scoring in Progress")).toHaveCount(0);
      const emptyOutstanding = assessmentsPanel(emptyEmployee, "Outstanding");
      await expect(emptyOutstanding).toBeVisible();
      await expect(
        emptyOutstanding.getByRole("heading", { name: "No Assessments in this view" }),
      ).toBeVisible();
      await expect(emptyOutstanding).toContainText(
        "Nothing is waiting in this tab right now. When an Assessment is delivered to you by name, it appears here.",
      );
      await expect(emptyEmployee.locator("[data-assessment-row]")).toHaveCount(0);
      await expect(emptyEmployee.getByRole("link", { name: "Back to home" })).toHaveAttribute(
        "href",
        "/employee",
      );
      await expect(
        emptyEmployee.getByRole("link", { name: /^(Start|Resume|Retake|New attempt)/ }),
      ).toHaveCount(0);

      await assessmentsTab(emptyEmployee, "Completed").click();
      const emptyCompleted = assessmentsPanel(emptyEmployee, "Completed");
      await expect(emptyCompleted).toBeVisible();
      await expect(
        emptyCompleted.getByRole("heading", { name: "No Assessments in this view" }),
      ).toBeVisible();
      await expect(emptyEmployee.getByRole("tablist", { name: "Assessment status" })).toBeVisible();

      const emptyText = await emptyEmployee.locator("body").innerText();
      expect(emptyText).not.toMatch(/\bdemo\b/i);
      expect(emptyText).not.toContain("Assessment result");

      await emptyEmployee.getByRole("link", { name: "Back to home" }).click();
      await expect(emptyEmployee).toHaveURL(/\/employee$/);
    });

    await test.step("the layout is usable at 1440 and the mobile breakpoint without overflow", async () => {
      await employee.goto("/employee/assessments?tab=outstanding");
      await expectNoHorizontalOverflow(employee);
      await expect(assessmentRow(employee, PROMPT_FOUNDATIONS)).toBeVisible();
      await expect(assessmentRow(employee, VENDOR_SPEND_AUDIT)).toBeVisible();

      await employee.setViewportSize({ width: 390, height: 844 });
      await employee.goto("/employee/assessments?tab=outstanding");
      await expect(employee.getByRole("heading", { name: "Assessments", level: 1 })).toBeVisible();
      await expect(employee.getByRole("tablist", { name: "Assessment status" })).toBeVisible();
      await expect(assessmentRow(employee, PROMPT_FOUNDATIONS)).toBeVisible();
      await expect(assessmentRow(employee, VENDOR_SPEND_AUDIT)).toBeVisible();
      await expectNoHorizontalOverflow(employee);
      await assessmentsTab(employee, "Completed").click();
      await expect(assessmentRow(employee, dedicatedName)).toBeVisible();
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
