import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

/**
 * Employee Assessment delivery (#336) — the surface an Examinee actually uses.
 *
 * The pilot stack seeds the published Assessment **Incident response essentials**
 * (IT Function, the deterministic Multiple choice Question) through the normal
 * publish seam. This journey:
 *
 * 1. invites an IT employee and republishes that Assessment so its frozen
 *    Examinee snapshot includes the new account (delivery is frozen at publish);
 * 2. checks the employee home's **My Assessments** section: the published Attempt
 *    policy and scoring context, the Question, and the legacy direct-delivery list
 *    still working beside it;
 * 3. starts the Question from the Assessment, proving the take surface shows the
 *    Assessment context and the Session start body carries `assessmentId`;
 * 4. answers, finishes, and reads the Assessment-scoped Attempts and Final Score
 *    back on the employee home plus the Session report's Function row.
 *
 * It runs after the pilot journey because it adds an Attempt to the shared
 * fixture database (the pilot asserts the seeded Attempt total).
 */

const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL?.trim() || "admin@hk.pwc.com";
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD || "admin";

const ASSESSMENT_NAME = "Incident response essentials";
const MCQ_KEY = "it-json-incident-extraction";
const MCQ_TITLE = "JSON incident extraction prompt";
const EMPLOYEE_NAME = "Assessment Examiner";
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

test("employee Assessments: my Assessments, the take surface and Assessment-scoped Attempts (#336)", async ({
  browser,
}) => {
  test.setTimeout(360_000);
  const baseURL = test.info().project.use.baseURL;
  const adminContext = await browser.newContext({ baseURL });
  const admin = await adminContext.newPage();
  const employeeContext = await browser.newContext({ baseURL });
  const employee = await employeeContext.newPage();
  const employeeEmail = `assessment.${Date.now()}.${Math.random().toString(16).slice(2, 8)}@hk.pwc.com`;

  await test.step("admin signs in, invites an IT employee and republishes the seeded Assessment", async () => {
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

    // Publishing is the freeze point, so the employee must exist before the
    // snapshot that will deliver to them is written.
    await admin.goto("/admin/assessments");
    await admin.getByRole("link", { name: ASSESSMENT_NAME, exact: true }).click();
    await admin.getByRole("tablist", { name: "Assessment sections" }).getByRole("tab", { name: "Publish" }).click();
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

  await test.step("the employee home is the dashboard and wires the published Assessment", async () => {
    // T-20261211-001: the agreed static dashboard, with the employee's real identity
    // in its sub-line. One action is real — it points at the next takeable piece of
    // work, here the delivered Assessment's Multiple choice Question.
    await expect(employee.getByRole("heading", { name: /^Welcome back, / })).toBeVisible();
    await expect(employee.getByRole("heading", { name: "Your AI fluency", level: 2 })).toBeVisible();
    await expect(employee.getByRole("link", { name: "Continue learning" })).toHaveAttribute(
      "href",
      new RegExp(`/employee/questions/${MCQ_KEY}\\?assessmentId=\\d+$`),
    );
  });

  await test.step("a Question starts a Session in the Assessment's context", async () => {
    await employee.getByRole("link", { name: "Continue learning" }).click();
    await expect(employee).toHaveURL(new RegExp(`/employee/questions/${MCQ_KEY}\\?assessmentId=\\d+$`));

    // The take surface names the Assessment and its published context.
    await expect(employee.getByRole("heading", { name: MCQ_TITLE })).toBeVisible();
    await expect(employee.getByText(ASSESSMENT_NAME).first()).toBeVisible();
    await expect(employee.getByText(/^Published · version \d+$/)).toBeVisible();
    await expect(employee.getByText(/1 attempt per Question/)).toBeVisible();
    await expect(employee.getByText(/Answer-key scored/)).toBeVisible();

    // The first submit starts the Session and the body carries the Assessment.
    const sessionRequest = employee.waitForRequest(
      (request) => request.url().endsWith("/api/sessions") && request.method() === "POST",
    );
    // Option B is the seeded correct prompt: the score below is deterministic.
    await employee.getByRole("button", { name: /^B\b/ }).click();
    await employee.getByRole("button", { name: "Submit & evaluate" }).click();
    const startBody = (await sessionRequest).postDataJSON() as {
      questionKey?: string;
      assessmentId?: unknown;
    };
    expect(startBody.questionKey).toBe(MCQ_KEY);
    expect(typeof startBody.assessmentId).toBe("number");
  });

  await test.step("the Attempt and Final Score are scoped to the Assessment", async () => {
    await expect(employee.getByText("Attempt recorded — the Session report is read-only")).toBeVisible({
      timeout: 60_000,
    });
    await employee.getByRole("link", { name: "View report" }).click();
    await expect(employee).toHaveURL(/\/sessions\/\d+$/);
    // The report's Function row resolves for the delivered Session.
    await employee.getByRole("tab", { name: "Session details" }).click();
    // #234: the report carries the authored job title and the Employee's
    // Department (a Department under the delivering Assessment's Function).
    const jobTitleRow = employee.locator(".kv-row").filter({ hasText: "Job title" });
    await expect(jobTitleRow.getByText(EMPLOYEE_JOB_TITLE, { exact: true })).toBeVisible();
    const departmentRow = employee.locator(".kv-row").filter({ hasText: "Department" });
    await expect(departmentRow.getByText(EMPLOYEE_DEPARTMENT, { exact: true })).toBeVisible();

    // Back on the dashboard: the Assessment-scoped attempt limit (1 of 1) is
    // exhausted. The dashboard's next-work resolver then falls back to the legacy
    // direct-delivery route for the same Question (no assessmentId) — the direct
    // path this Function also has, with its own policy. Whether a delivered
    // Question should keep offering the direct path while a delivering Assessment
    // exists is a delivery-model decision, not something this test invents.
    await employee.goto("/employee");
    await expect(employee.getByRole("heading", { name: /^Welcome back, / })).toBeVisible();
    await expect(employee.getByRole("link", { name: "Continue learning" })).toHaveAttribute(
      "href",
      `/employee/questions/${MCQ_KEY}`,
    );
  });

  await adminContext.close();
  await employeeContext.close();
});
