import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

/**
 * Browser coverage for the Employee home (#345; settled T-20261214-006,
 * decisions 9 and 16–18).
 *
 * Against the seeded pilot stack:
 *
 * 1. an admin creates a fresh **IT** employee and a dedicated one-Question
 *    Multiple-choice Assessment delivered to that employee by name, with a past
 *    display-only due date and one Attempt — so the home has exactly one real
 *    outstanding Assessment regardless of the shared seed's history;
 * 2. the employee signs in to the home: real identity, settled nav (Assessments,
 *    Course Library, no Insights), Course Library and Continue learning both
 *    open the Course Library, the four approved analytics cards stay unlabelled,
 *    and no client-facing word "demo" appears;
 * 3. the Outstanding work row carries the real state, Questions done of N,
 *    Attempts used, the muted overdue "Due 3 days ago", Start -> the Attempt
 *    entry route and the matching next-work action;
 * 4. starting the Attempt through the #343 contract API flips the row to In
 *    progress with Resume (and the head action to Resume assessment);
 * 5. answering and submitting the Multiple-choice Question (then submitting the
 *    Attempt) flips the row to Completed with the Final Score, its Attempt
 *    context and View report; no Retake and no per-Question report link appears
 *    on the home;
 * 6. a fresh **Business** employee (created after every published snapshot) has
 *    nothing delivered and sees the empty state.
 *
 * Seeded history is rebuilt in #347 (Amara's 176/177 with completed and
 * in-progress Attempts); this spec builds its own Attempt state through the
 * #343 contract endpoints so it passes on the current seed and after the
 * rebuild. It links to `/employee/assessments` and the Assessment report
 * routes; the Lead integrates it once #342/#343/#344 are present.
 */

const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL?.trim() || "admin@hk.pwc.com";
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD || "admin";

const MCQ_KEY = "it-json-incident-extraction";
const MCQ_TITLE = "JSON incident extraction prompt";
const EMPLOYEE_PASSWORD = "employee-home-password";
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
async function redeemAndSignIn(
  employee: Page,
  inviteUrl: string,
  email: string,
): Promise<void> {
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
 * Creates a dedicated Assessment delivered to one named employee: one seeded
 * Multiple-choice Question, a past display-only due date and the given Attempt
 * maximum. Returns its id.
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

  // Details: the display-only due date in the past (overdue wording on the home).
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

test("employee home: real Outstanding work, next work, nav and empty state (#345)", async ({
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
  const employeeEmail = `home.${stamp}@hk.pwc.com`;
  const employeeName = "Home Assessment Examiner";
  const assessmentName = `Home outstanding check ${stamp}`;
  const emptyEmail = `home.empty.${stamp}@hk.pwc.com`;
  const emptyName = "Home Empty Examiner";
  const pastDueDate = new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 10);

  try {
    let assessmentId = 0;

    await test.step("an admin creates a fresh IT employee and a dedicated overdue one-Question Assessment for them", async () => {
      await signIn(admin, ADMIN_EMAIL, ADMIN_PASSWORD, /\/admin\/dashboard$/);
      const inviteUrl = await createEmployee(admin, {
        name: employeeName,
        email: employeeEmail,
        functionName: "IT",
        department: "IT Service Desk",
      });
      assessmentId = await createDedicatedAssessment(admin, {
        name: assessmentName,
        dueDate: pastDueDate,
        examineeEmail: employeeEmail,
        maxAttempts: 1,
      });
      await redeemAndSignIn(employee, inviteUrl, employeeEmail);
    });

    await test.step("the home shows the real identity, settled nav, Course Library actions and no demo wording", async () => {
      await expect(
        employee.getByRole("heading", { name: `Welcome back, ${employeeName.split(" ")[0]}` }),
      ).toBeVisible();
      await expect(
        employee.getByText(/PwC Hong Kong · IT Service Desk, IT · Q4 2026 assessment cycle/),
      ).toBeVisible();

      // The four approved analytics cards stay, unlabelled.
      for (const card of [
        "Your AI fluency",
        "Learning progress",
        "Score breakdown",
        "Outstanding work",
        "Key takeaways and next steps",
      ]) {
        await expect(employee.getByRole("heading", { name: card, level: 2 })).toBeVisible();
      }
      await expect(employee.getByText("Practitioner", { exact: true }).first()).toBeVisible();

      // Nav: Dashboard current, Assessments -> list, Course Library -> library,
      // Insights removed (not a dead or disabled label).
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
      await expect(employee.getByText("Insights", { exact: true })).toHaveCount(0);

      // Both Course Library and Continue learning open the Course Library page.
      await expect(
        employee.getByRole("link", { name: "Continue learning", exact: true }),
      ).toHaveAttribute("href", "/employee/course-library");
      for (const link of await employee
        .getByRole("link", { name: "Course Library", exact: true })
        .all()) {
        await expect(link).toHaveAttribute("href", "/employee/course-library");
      }
      await employee.getByRole("link", { name: "Continue learning", exact: true }).click();
      await expect(employee).toHaveURL(/\/employee\/course-library$/);
      await expect(employee.getByRole("heading", { name: "Course Library", level: 1 })).toBeVisible();
      await employee.goto("/employee");

      // No client-facing "demo" wording anywhere on the home.
      const pageText = await employee.locator("body").innerText();
      expect(pageText).not.toMatch(/\bdemo\b/i);
    });

    await test.step("the Outstanding work row carries real progress, Attempts, the muted overdue due date and Start", async () => {
      const card = employee.getByRole("region", { name: "Outstanding work" });
      await expect(card).toBeVisible();
      await expect(card.getByText("Live", { exact: true })).toBeVisible();
      await expect(card.getByRole("link", { name: /All Assessments/ })).toHaveAttribute(
        "href",
        "/employee/assessments",
      );

      const row = card.locator("[data-home-row]").filter({ hasText: assessmentName });
      await expect(row).toHaveCount(1);
      await expect(row).toHaveAttribute("data-home-state", "not_started");
      await expect(row).toContainText("Not started");
      await expect(row).toContainText("1 Question");
      await expect(row).toContainText("0 of 1 done");
      await expect(row).toContainText("Attempts 0 of 1 used");
      await expect(row.locator("[data-due-date]")).toHaveText("Due 3 days ago");
      await expect(row.locator("[data-due-date]")).toHaveAttribute("data-overdue", "true");

      // Head status strip carries the live count and the due date.
      const status = employee.locator("[data-home-status]");
      await expect(status).toHaveAttribute("data-home-status", "outstanding");
      await expect(status).toContainText("1 Assessment outstanding");
      await expect(status).toContainText("Due 3 days ago");

      const startLink = row.getByRole("link", { name: /^Start/ });
      await expect(startLink).toHaveAttribute(
        "href",
        `/employee/assessments/${assessmentId}`,
      );

      // The head next-work action starts the same not-started Assessment.
      await expect(employee.getByRole("link", { name: "Start assessment", exact: true })).toHaveAttribute(
        "href",
        `/employee/assessments/${assessmentId}`,
      );

      // No Retake and no per-Question report links on the home.
      expect(await card.innerText()).not.toMatch(/\bRetake\b/);
      await expect(employee.locator('a[href*="/sessions/"]')).toHaveCount(0);
      await expect(employee.locator('a[href*="/employee/questions/"]')).toHaveCount(0);
      await expect(employee.locator('a[href*="/result"]')).toHaveCount(0);
    });

    let attemptNumber = 1;

    await test.step("starting the Attempt flips the row to In progress with Resume and Resume assessment", async () => {
      const started = await employeePost(
        employee,
        `/api/employee/assessments/${assessmentId}/attempts`,
        {},
      );
      expect(started.status, JSON.stringify(started.data)).toBeLessThan(300);
      expect(started.data.ok).toBe(true);
      const attemptRecord = started.data.attempt as { attemptNumber?: unknown } | undefined;
      if (typeof attemptRecord?.attemptNumber === "number") {
        attemptNumber = attemptRecord.attemptNumber;
      }

      await employee.goto("/employee");
      const card = employee.getByRole("region", { name: "Outstanding work" });
      const row = card.locator("[data-home-row]").filter({ hasText: assessmentName });
      await expect(row).toHaveAttribute("data-home-state", "in_progress");
      await expect(row).toContainText("In progress");
      await expect(row).toContainText("Attempt 1 in progress");
      await expect(row).toContainText("Attempts 0 of 1 used");
      await expect(row).toContainText("Resume at Question 1");

      await expect(row.getByRole("link", { name: /^Resume/ })).toHaveAttribute(
        "href",
        `/employee/assessments/${assessmentId}`,
      );
      await expect(employee.getByRole("link", { name: "Resume assessment", exact: true })).toHaveAttribute(
        "href",
        `/employee/assessments/${assessmentId}`,
      );
      await expect(employee.locator("[data-home-status]")).toContainText("1 in progress");
      // No per-Question report link while the Attempt is in progress.
      await expect(employee.locator('a[href*="/sessions/"]')).toHaveCount(0);
    });

    await test.step("finishing and submitting the Attempt shows Completed with Final Score, Attempt context and View report", async () => {
      await employee.goto(
        `/employee/questions/${MCQ_KEY}?assessmentId=${assessmentId}&attempt=${attemptNumber}`,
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
        `/api/employee/assessments/${assessmentId}/attempts/${attemptNumber}/submit`,
        {},
      );
      expect(submitted.status, JSON.stringify(submitted.data)).toBeLessThan(300);
      expect(submitted.data.ok).toBe(true);

      await employee.goto("/employee");
      const card = employee.getByRole("region", { name: "Outstanding work" });
      const row = card.locator("[data-home-row]").filter({ hasText: assessmentName });
      await expect(row).toHaveCount(1);
      await expect(row).toHaveAttribute("data-home-state", "completed");
      await expect(row).toContainText("Completed");
      await expect(row).toContainText(/Final Score \d/);
      await expect(row).toContainText("Attempts 1 of 1 used");
      await expect(row).toContainText("Final Score from Attempt 1 · Highest score");
      await expect(row.getByRole("link", { name: /^Start|^Resume/ })).toHaveCount(0);

      const reportLink = row.getByRole("link", { name: /^View report/ });
      await expect(reportLink).toHaveAttribute(
        "href",
        `/employee/assessments/${assessmentId}/result?attempt=${attemptNumber}`,
      );

      // No Retake on the home; no per-Question report link.
      expect(await card.innerText()).not.toMatch(/\bRetake\b/);
      await expect(employee.locator('a[href*="/sessions/"]')).toHaveCount(0);
      await expect(employee.locator("[data-home-status]")).toHaveAttribute(
        "data-home-status",
        "completed",
      );
      await expect(employee.locator("[data-home-status]")).toContainText("Final Score");
      await expect(
        employee.getByRole("link", { name: "View Assessments", exact: true }),
      ).toHaveAttribute("href", "/employee/assessments");
    });

    await test.step("an employee with nothing delivered sees the empty state", async () => {
      // A fresh Business employee created after every published snapshot has no
      // delivered Assessment (the dedicated Assessment names one employee only).
      const inviteUrl = await createEmployee(admin, {
        name: emptyName,
        email: emptyEmail,
        functionName: "Business",
        department: "Finance",
      });
      await redeemAndSignIn(emptyEmployee, inviteUrl, emptyEmail);

      await expect(
        emptyEmployee.getByRole("heading", {
          name: `Welcome back, ${emptyName.split(" ")[0]}`,
        }),
      ).toBeVisible();
      await expect(
        emptyEmployee.getByText(/PwC Hong Kong · Finance, Business · Q4 2026 assessment cycle/),
      ).toBeVisible();

      const card = emptyEmployee.getByRole("region", { name: "Outstanding work" });
      await expect(card).toBeVisible();
      await expect(card.locator("[data-home-row]")).toHaveCount(0);
      await expect(card.getByText("No Assessments outstanding", { exact: true })).toBeVisible();
      await expect(card.getByRole("link", { name: "All Assessments →" })).toHaveAttribute(
        "href",
        "/employee/assessments",
      );
      await expect(card.getByRole("link", { name: "View Assessments →" })).toHaveAttribute(
        "href",
        "/employee/assessments",
      );
      await expect(emptyEmployee.locator("[data-home-status]")).toHaveAttribute(
        "data-home-status",
        "empty",
      );
      await expect(emptyEmployee.locator("[data-home-status]")).toContainText(
        "No Assessments outstanding",
      );
      await expect(
        emptyEmployee.getByRole("link", { name: "View Assessments", exact: true }),
      ).toHaveAttribute("href", "/employee/assessments");

      const primary = emptyEmployee.getByRole("navigation", { name: "Primary" });
      await expect(primary.getByRole("link", { name: "Assessments", exact: true })).toHaveAttribute(
        "href",
        "/employee/assessments",
      );
      await expect(
        emptyEmployee.getByRole("link", { name: "Continue learning", exact: true }),
      ).toHaveAttribute("href", "/employee/course-library");
      const emptyText = await emptyEmployee.locator("body").innerText();
      expect(emptyText).not.toMatch(/\bdemo\b/i);
    });
  } finally {
    await employeeContext.close();
    await emptyContext.close();
    await adminContext.close();
  }
});
