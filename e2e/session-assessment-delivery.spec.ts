import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

/**
 * Employee Assessment delivery (#336) on the Assessment-level Attempt model.
 *
 * The pilot stack seeds the published Assessment **Incident response
 * essentials** (IT Function, the deterministic Multiple choice Question)
 * through the normal publish seam. This journey:
 *
 * 1. invites an IT employee and republishes that Assessment so its frozen
 *    Examinee snapshot includes the new account (delivery is frozen at publish);
 * 2. checks the employee home's live **Outstanding work**: the delivered
 *    Assessment, its start action and the settled nav (Continue learning opens
 *    the Course Library, not a per-Question take route);
 * 3. starts the Attempt from the home/overview, proving the Attempt shell shows
 *    the Assessment context and the Session start body carries `assessmentId`
 *    and `attempt`;
 * 4. answers the Question and submits the Assessment (Submit assessment on the
 *    last Question), landing on the per-Attempt Assessment report, and reads the
 *    Final Score back on the home/Assessments list — the 1-Attempt policy is
 *    exhausted and the start API refuses another Attempt;
 * 5. the admin's Session register still finds the employee's Session and its
 *    Session details carry the employee's Department and Job title.
 *
 * It runs against the shared pilot stack; every account it creates is fresh,
 * and the republished seeded Assessment is the one the seed already delivers to
 * the IT Function.
 */

const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL?.trim() || "admin@hk.pwc.com";
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD || "admin";

const ASSESSMENT_NAME = "Incident response essentials";
const MCQ_KEY = "it-json-incident-extraction";
const MCQ_TITLE = "JSON incident extraction prompt";
const EMPLOYEE_PASSWORD = "assessment-employee-password";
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

test("employee Assessments delivery: home, Attempt take surface, Assessment report and Session evidence (#336)", async ({
  browser,
}) => {
  test.setTimeout(420_000);
  const baseURL = test.info().project.use.baseURL;
  const adminContext = await browser.newContext({ baseURL });
  const admin = await adminContext.newPage();
  const employeeContext = await browser.newContext({ baseURL });
  const employee = await employeeContext.newPage();
  const stamp = `${Date.now()}.${Math.random().toString(16).slice(2, 8)}`;
  const employeeEmail = `assessment.${stamp}@hk.pwc.com`;
  const employeeName = `Assessment Examiner ${stamp}`;

  try {
    await test.step("admin signs in, invites an IT employee and republishes the seeded Assessment", async () => {
      await signIn(admin, ADMIN_EMAIL, ADMIN_PASSWORD, /\/admin\/dashboard$/);

      await admin.goto("/admin/people");
      await admin.getByLabel("Name").fill(employeeName);
      await admin.getByLabel("Email").fill(employeeEmail);
      await admin.getByLabel("Job title").fill(EMPLOYEE_JOB_TITLE);
      await admin.getByLabel("Function").selectOption({ label: EMPLOYEE_FUNCTION });
      await admin.getByLabel("Department").selectOption({ label: EMPLOYEE_DEPARTMENT });
      await admin.getByRole("button", { name: "Create account & invite" }).click();
      const inviteLink = admin.locator("code").filter({ hasText: "/invite/" }).first();
      await expect(inviteLink).toBeVisible();
      const inviteUrl = (await inviteLink.textContent())?.trim();
      expect(inviteUrl).toBeTruthy();

      // Publishing is the freeze point, so the employee must exist before the
      // snapshot that will deliver to them is written.
      await admin.goto("/admin/assessments");
      await admin.getByRole("link", { name: ASSESSMENT_NAME, exact: true }).click();
      await admin
        .getByRole("tablist", { name: "Assessment sections" })
        .getByRole("tab", { name: "Publish" })
        .click();
      // The seeded Assessment is already published under version 1; publishing
      // again appends a new frozen version that includes the new account.
      const publish = admin.getByRole("button", { name: "Publish new version" });
      await expect(publish).toBeEnabled();
      await publish.click();
      await expect(admin.getByText(/Published as version/)).toBeVisible();
      await admin.reload();
      await expect(admin.getByText(/Published · version/)).toBeVisible();

      // Redeem the invite out of band, exactly as an employee would.
      await employee.goto(inviteUrl!);
      await employee.locator('input[name="password"]').fill(EMPLOYEE_PASSWORD);
      await employee.locator('input[name="confirm"]').fill(EMPLOYEE_PASSWORD);
      await employee.getByRole("button", { name: "Set password" }).click();
      await expect(employee).toHaveURL(/\/login\?invited=1/);
      await signIn(employee, employeeEmail, EMPLOYEE_PASSWORD, /\/employee$/);
      await expect(employee).toHaveURL(/\/employee$/);
    });

    let assessmentId = 0;

    await test.step("the employee home shows the delivered Assessment as outstanding work", async () => {
      await expect(employee.getByRole("heading", { name: /^Welcome back, / })).toBeVisible();
      await expect(
        employee.getByText(new RegExp(`PwC Hong Kong · ${EMPLOYEE_DEPARTMENT}, ${EMPLOYEE_FUNCTION}`)),
      ).toBeVisible();

      const card = employee.getByRole("region", { name: "Outstanding work" });
      const row = card.locator("[data-home-row]").filter({ hasText: ASSESSMENT_NAME });
      await expect(row).toHaveCount(1);
      await expect(row).toHaveAttribute("data-home-state", "not_started");
      await expect(row).toContainText("1 Question");
      await expect(row).toContainText("0 of 1 done");
      await expect(row).toContainText("Attempts 0 of 1 used");
      const startLink = row.getByRole("link", { name: `Start ${ASSESSMENT_NAME}` });
      await expect(startLink).toHaveAttribute("href", /^\/employee\/assessments\/\d+$/);
      assessmentId = Number((await startLink.getAttribute("href"))!.split("/").pop());
      expect(Number.isInteger(assessmentId) && assessmentId > 0).toBe(true);

      // The settled home actions: continue learning opens the Course Library, and
      // the head's next-work action starts the same delivered Assessment.
      await expect(
        employee.getByRole("link", { name: "Continue learning", exact: true }),
      ).toHaveAttribute("href", "/employee/course-library");
      await expect(
        employee.getByRole("link", { name: "Start assessment", exact: true }),
      ).toHaveAttribute("href", `/employee/assessments/${assessmentId}`);
      const homeText = await employee.locator("body").innerText();
      expect(homeText).not.toMatch(/\bdemo\b/i);
      expect(homeText).not.toContain("Assessment result");
    });

    await test.step("starting the Attempt shows the Assessment context and posts assessmentId + attempt", async () => {
      await employee
        .getByRole("link", { name: "Start assessment", exact: true })
        .click();
      await expect(employee).toHaveURL(new RegExp(`/employee/assessments/${assessmentId}$`));
      await expect(
        employee.getByRole("heading", { name: ASSESSMENT_NAME, level: 1 }),
      ).toBeVisible();
      const overview = employee.getByRole("region", { name: "Attempt overview" });
      await expect(overview).toContainText("Not started");
      await expect(overview).toContainText("0 of 1 complete");
      await expect(overview).toContainText("0 of 1 used");
      await expect(overview).toContainText("1 attempt · Average score");
      await expect(overview).toContainText("30 minutes");
      await expect(employee.getByRole("button", { name: "Start assessment" })).toBeVisible();

      await employee.getByRole("button", { name: "Start assessment" }).click();
      await expect(employee).toHaveURL(
        new RegExp(`/employee/questions/${MCQ_KEY}\\?assessmentId=${assessmentId}&attempt=1$`),
      );

      // The take surface names the Assessment and its Attempt in the shell.
      await expect(employee.getByRole("heading", { name: MCQ_TITLE })).toBeVisible();
      const shell = employee.locator("[data-attempt-shell]");
      await expect(shell).toBeVisible();
      await expect(shell).toContainText(ASSESSMENT_NAME);
      await expect(shell).toContainText("Question 1 of 1");
      await expect(shell).toContainText("Attempt 1 of 1");
      await expect(employee.getByText("Expected output", { exact: true })).toBeVisible();

      // The first submit starts the Session and the body carries the Assessment
      // and its Attempt number (the same lifecycle call every delivered Question uses).
      const sessionRequest = employee.waitForRequest(
        (request) => request.url().endsWith("/api/sessions") && request.method() === "POST",
      );
      // Option B is the seeded correct prompt: the score below is deterministic.
      await employee.getByRole("button", { name: /^B\b/ }).click();
      await employee.getByRole("button", { name: "Submit & evaluate" }).click();
      const startBody = (await sessionRequest).postDataJSON() as {
        questionKey?: string;
        assessmentId?: unknown;
        attempt?: unknown;
      };
      expect(startBody.questionKey).toBe(MCQ_KEY);
      expect(startBody.assessmentId).toBe(assessmentId);
      expect(startBody.attempt).toBe(1);

      // The last Question offers Submit assessment, never a per-Question report link.
      await expect(employee.getByText("Last Question complete")).toBeVisible({ timeout: 120_000 });
      await expect(employee.getByRole("button", { name: "Submit assessment" })).toBeVisible();
      await expect(employee.locator('a[href^="/sessions/"]')).toHaveCount(0);
    });

    await test.step("Submit assessment opens the per-Attempt report and the Final Score reaches the home", async () => {
      await employee.getByRole("button", { name: "Submit assessment" }).click();
      await expect(employee).toHaveURL(
        new RegExp(`/employee/assessments/${assessmentId}/result\\?attempt=1$`),
      );
      await expect(employee.getByRole("heading", { name: "Assessment report", level: 1 })).toBeVisible();
      await expect(
        employee.getByText("Attempt 1 of 1 · average counts · Final Score 100"),
      ).toBeVisible();
      await expect(
        employee.getByRole("img", { name: "This Attempt's overall score 100.0 out of 100" }),
      ).toBeVisible();
      await expect(employee.getByRole("link", { name: /Retake/i })).toHaveCount(0);

      await employee.getByRole("link", { name: "Back to home" }).click();
      await expect(employee).toHaveURL(/\/employee$/);
      const card = employee.getByRole("region", { name: "Outstanding work" });
      const row = card.locator("[data-home-row]").filter({ hasText: ASSESSMENT_NAME });
      await expect(row).toHaveAttribute("data-home-state", "completed");
      await expect(row).toContainText("Final Score 100");
      await expect(row).toContainText("Attempts 1 of 1 used");
      await expect(
        row.getByRole("link", { name: `View report for ${ASSESSMENT_NAME}` }),
      ).toHaveAttribute("href", `/employee/assessments/${assessmentId}/result?attempt=1`);
      const homeText = await employee.locator("body").innerText();
      expect(homeText).not.toMatch(/\bdemo\b/i);
      expect(homeText).not.toContain("Assessment result");
    });

    await test.step("the 1-Attempt policy is exhausted on the Assessments list and the start API refuses", async () => {
      await employee
        .getByRole("navigation", { name: "Primary" })
        .getByRole("link", { name: "Assessments", exact: true })
        .click();
      await expect(employee).toHaveURL(/\/employee\/assessments$/);
      const row = employee
        .locator("[data-assessment-row]")
        .filter({ has: employee.getByRole("heading", { name: ASSESSMENT_NAME, exact: true }) });
      await expect(row).toHaveAttribute("data-state", "completed");
      await expect(row.locator("[data-attempts-used]")).toHaveText("1 of 1");
      await expect(row.locator("[data-final-score]")).toContainText(
        /Final Score 100 · 1 Attempt used · average/,
      );
      await expect(row.getByRole("link", { name: /^Retake/ })).toHaveCount(0);
      await expect(row.getByRole("link", { name: /^View report/ })).toHaveAttribute(
        "href",
        `/employee/assessments/${assessmentId}/result?attempt=1`,
      );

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
      expect(refusal.body.maxAttempts).toBe(1);
      expect(refusal.body.attemptsUsed).toBe(1);
    });

    await test.step("the admin Session register finds the employee's Session and its Department/Job title facts", async () => {
      await admin.goto(`/admin/questions/${MCQ_KEY}/sessions`);
      await expect(admin.getByRole("heading", { name: "Employee Sessions", exact: true })).toBeVisible();
      await expect(admin.getByRole("heading", { name: "Preview Runs", exact: true })).toBeVisible();
      const sessionRow = admin
        .locator('section[aria-label="Employee Sessions"] tbody tr')
        .filter({ hasText: employeeName })
        .first();
      await expect(sessionRow).toBeVisible();
      await sessionRow.getByRole("link", { name: "Report" }).click();
      await expect(admin).toHaveURL(/\/sessions\/\d+$/);

      // The admin Session report keeps the per-Question evidence, including the
      // employee's authored Job title and their Department under the Function.
      await admin.getByRole("tab", { name: "Session details" }).click();
      const jobTitleRow = admin.locator(".kv-row").filter({ hasText: "Job title" });
      await expect(jobTitleRow.getByText(EMPLOYEE_JOB_TITLE, { exact: true })).toBeVisible();
      const departmentRow = admin.locator(".kv-row").filter({ hasText: "Department" });
      await expect(departmentRow.getByText(EMPLOYEE_DEPARTMENT, { exact: true })).toBeVisible();
    });
  } finally {
    await adminContext.close();
    await employeeContext.close();
  }
});
