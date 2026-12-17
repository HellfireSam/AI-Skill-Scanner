import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { createReadyWeightedCopy, rebaselineReadyCopy } from "./support/owned-questions";

/**
 * Browser coverage for the Question content controls (#389): the three Allow
 * copying settings and the per-Material Allow download permission, enforced in
 * the shared Examinee View for both an employee Attempt and an Admin Preview Run.
 *
 * The journey authors its own Ready weighted Single prompt copy inside its own
 * Assessment and invites its own employee, so no seeded Assessment is mutated
 * (#421: answer-key Questions carry no Materials, so the Materials channel lives
 * on a weighted Question):
 *   admin configures copy off for Problem statement, Expected output and
 *     Materials; uploads two file Materials (default download off) and enables
 *     download on the second only; the admin config view still offers Download
 *     for both files for authoring (#389)
 *   → admin previews the Question: selection/copy/cut/context menu are prevented
 *     for all three regions, only the allowed Material has a Download action
 *   → a fresh employee starts the delivered Assessment: the same copy and
 *     per-Material download rules hold in the employee Examinee View.
 */

const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL?.trim() || "admin@hk.pwc.com";
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD || "admin";

const EMPLOYEE_PASSWORD = "content-controls-employee-password";
const EMPLOYEE_JOB_TITLE = "Senior Consultant";
const EMPLOYEE_FUNCTION = "Business";
const EMPLOYEE_DEPARTMENT = "Finance";

test.use({ viewport: { width: 1440, height: 950 } });

async function signIn(page: Page, email: string, password: string, landing: RegExp): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(landing, { timeout: 120_000 });
}

function copyGuard(scope: Page | Locator, label: string) {
  return scope.locator(`[data-copy-allowed="false"][aria-label="${label}"]`);
}

async function expectCopyBlocked(scope: Page | Locator, label: string): Promise<void> {
  const guard = copyGuard(scope, label);
  await expect(guard).toBeVisible();
  const state = await guard.evaluate((element) => {
    const copy = new Event("copy", { bubbles: true, cancelable: true });
    const cut = new Event("cut", { bubbles: true, cancelable: true });
    const menu = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    return {
      userSelect: getComputedStyle(element).userSelect,
      copyPrevented: !element.dispatchEvent(copy),
      cutPrevented: !element.dispatchEvent(cut),
      menuPrevented: !element.dispatchEvent(menu),
    };
  });
  expect(state, `${label} blocks selection, copy, cut and the context menu`).toEqual({
    userSelect: "none",
    copyPrevented: true,
    cutPrevented: true,
    menuPrevented: true,
  });
}

/** The shared Examinee View assertions for both Admin Preview and employee take. */
async function expectExamineeContentControls(page: Page): Promise<void> {
  await expectCopyBlocked(page, "Problem statement text");
  await page.locator("summary").filter({ hasText: "Expected output" }).click();
  await expectCopyBlocked(page, "Expected output text");
  await expectCopyBlocked(page, "Materials");
  await expectMaterialDownloads(page, page.locator(".chat-shell"));
}

/** The two uploaded files: the first keeps download off, the second is enabled. */
async function expectMaterialDownloads(scope: Page | Locator, root: Locator): Promise<void> {
  await expect(root.locator(".file-row")).toHaveCount(2);
  await expect(
    root.locator(".file-row").filter({ hasText: "off-brief.md" }).getByRole("link", { name: /^Download / }),
  ).toHaveCount(0);
  await expect(
    root.locator(".file-row").filter({ hasText: "on-notes.md" }).getByRole("link", { name: /^Download / }),
  ).toHaveCount(1);

  // Opening the download-off file shows no Download action in the viewer; the
  // allowed file keeps its Download action.
  await root.locator(".file-row-open").filter({ hasText: "off-brief.md" }).click();
  const viewer = scope.locator('section[aria-label="Material viewer"]');
  await expect(viewer).toBeVisible();
  await expect(viewer.getByRole("link", { name: "Download", exact: true })).toHaveCount(0);
  await expect(copyGuard(scope, "Material text")).toBeVisible();
  await root.locator(".file-row-open").filter({ hasText: "on-notes.md" }).click();
  await expect(viewer.getByRole("link", { name: "Download", exact: true })).toHaveCount(1);
}

test("question content controls: copy protection and per-Material download enforcement (#389)", async ({
  browser,
}) => {
  test.setTimeout(360_000);
  const baseURL = test.info().project.use.baseURL;
  const adminContext = await browser.newContext({ baseURL });
  const admin = await adminContext.newPage();
  const employeeContext = await browser.newContext({ baseURL });
  const employee = await employeeContext.newPage();
  const stamp = `${Date.now()}.${Math.random().toString(16).slice(2, 8)}`;
  const employeeName = `Content Controls Employee ${stamp}`;
  const employeeEmail = `content-controls.${stamp}@hk.pwc.com`;
  const assessmentName = `Content controls assessment ${stamp}`;
  // The owned copy imports the seeded weighted Single prompt's configuration
  // (whose exported title is "Finance Vendor Invoice Audit"), so the examinee
  // surfaces are labelled with that title.
  const questionTitle = "Finance Vendor Invoice Audit";
  let assessmentId = 0;
  let questionKey = "";
  let inviteUrl = "";

  try {
    await test.step("admin invites an employee, creates an Assessment and its owned Question", async () => {
      await signIn(admin, ADMIN_EMAIL, ADMIN_PASSWORD, /\/admin\/dashboard$/);
      await admin.goto("/admin/people");
      await admin.getByRole("button", { name: "New account", exact: true }).click();
      await admin.getByLabel("Name").fill(employeeName);
      await admin.getByLabel("Email").fill(employeeEmail);
      await admin.getByLabel("Job title").fill(EMPLOYEE_JOB_TITLE);
      await admin.getByLabel("Function").selectOption({ label: EMPLOYEE_FUNCTION });
      await admin.getByLabel("Department").selectOption({ label: EMPLOYEE_DEPARTMENT });
      await admin.getByRole("button", { name: "Create account & invite" }).click();
      inviteUrl = (await admin.locator("code").filter({ hasText: "/invite/" }).first().textContent())?.trim() ?? "";
      expect(inviteUrl).toBeTruthy();

      await admin.goto("/admin/assessments");
      await admin.getByRole("link", { name: "New assessment" }).click();
      await admin.getByLabel("Name").fill(assessmentName);
      await admin.getByRole("button", { name: "Create assessment" }).click();
      await expect(admin).toHaveURL(/\/admin\/assessments\/\d+\?section=details/);
      assessmentId = Number(admin.url().match(/\/admin\/assessments\/(\d+)/)?.[1] ?? Number.NaN);
      expect(Number.isInteger(assessmentId) && assessmentId > 0).toBe(true);

      questionKey = await createReadyWeightedCopy(admin, {
        assessmentId,
        sourceKey: "finance-vendor-invoice-audit",
      });
    });

    await test.step("admin turns copy off for all three regions and authors two Materials with different download permissions", async () => {
      await admin.goto(`/admin/questions/${questionKey}/config`);
      await admin.getByRole("tab", { name: "Question design", exact: true }).click();
      // The config file carries no Expected output, so the owned copy authors one
      // here for the copy-protection check below (#389).
      await admin
        .getByRole("textbox", { name: "Expected output (optional)", exact: true })
        .fill("A concise brief naming every discrepancy between the summary and the invoice line items.");
      const design = admin.locator("#design");
      const problemCopy = design.getByRole("checkbox", { name: "Problem statement", exact: true });
      const expectedCopy = design.getByRole("checkbox", { name: "Expected output", exact: true });
      const materialsCopy = design.getByRole("checkbox", { name: "Materials", exact: true });
      await problemCopy.uncheck();
      await expectedCopy.uncheck();
      await materialsCopy.uncheck();
      await expect(problemCopy).not.toBeChecked();
      await expect(expectedCopy).not.toBeChecked();
      await expect(materialsCopy).not.toBeChecked();

      const materials = admin.locator("#materials");
      await expect(materials).toBeVisible();
      for (const file of [
        { name: "off-brief.md", mimeType: "text/markdown", body: "# Off brief\n\nDownload stays off.\n" },
        { name: "on-notes.md", mimeType: "text/markdown", body: "# On notes\n\nDownload is allowed.\n" },
      ]) {
        const upload = admin.waitForResponse(
          (candidate) =>
            candidate.url().includes(`/questions/${questionKey}/materials/assets`) &&
            candidate.request().method() === "POST",
          { timeout: 180_000 },
        );
        await materials.locator('input[type="file"]').setInputFiles({
          name: file.name,
          mimeType: file.mimeType,
          buffer: Buffer.from(file.body, "utf8"),
        });
        expect([200, 201], `upload ${file.name}`).toContain((await upload).status());
        await expect(materials.getByText(file.name)).toBeVisible();
      }
      // Allow download defaults off (#389): keep the first off, enable the second.
      const downloadToggles = materials.getByRole("checkbox", { name: "Allow download" });
      await expect(downloadToggles).toHaveCount(2);
      await expect(downloadToggles.nth(0)).not.toBeChecked();
      await downloadToggles.nth(1).check();

      const [savedConfiguration] = await Promise.all([
        admin.waitForResponse(
          (response) =>
            response.url().includes(`/questions/${questionKey}/configuration`) &&
            response.request().method() === "PUT",
        ),
        admin.getByRole("button", { name: "Save", exact: true }).first().click(),
      ]);
      expect(savedConfiguration.status(), "the configuration save succeeds").toBe(200);
      // Adding Materials changed the configuration/material fingerprints, so
      // re-point the e2e-cloned certificate at the saved version to keep the
      // owned Question Ready for employee delivery (product authoring validates
      // normally; #421 only moved Materials off answer-key Questions).
      await rebaselineReadyCopy(admin, questionKey);

      // The admin config view can always download for authoring, even when
      // examinee download is off.
      await expect(materials.getByRole("link", { name: /^Download / })).toHaveCount(2);
      await admin.goto(`/admin/questions/${questionKey}/config`);
      await admin.getByRole("tab", { name: "Question design", exact: true }).click();
      const rereadDesign = admin.locator("#design");
      await expect(rereadDesign.getByRole("checkbox", { name: "Problem statement", exact: true })).not.toBeChecked();
      await expect(rereadDesign.getByRole("checkbox", { name: "Expected output", exact: true })).not.toBeChecked();
      await expect(rereadDesign.getByRole("checkbox", { name: "Materials", exact: true })).not.toBeChecked();
    });

    await test.step("admin delivers the Assessment by name and publishes it", async () => {
      await admin.goto(`/admin/assessments/${assessmentId}`);
      const sections = admin.getByRole("tablist", { name: "Assessment sections" });
      await sections.getByRole("tab", { name: "Examinees", exact: true }).click();
      await admin.getByLabel("Search the directory").fill(employeeEmail);
      const result = admin
        .getByRole("list", { name: "Search results" })
        .getByRole("listitem")
        .filter({ hasText: employeeEmail })
        .first();
      await expect(result).toBeVisible();
      await result.getByRole("button", { name: "Add", exact: true }).click();
      await expect(admin.getByRole("list", { name: "Named Examinees" }).getByRole("listitem")).toHaveCount(1);
      await admin.getByRole("button", { name: "Save draft" }).first().click();
      await expect(admin.getByText("Saved just now")).toBeVisible();
      await sections.getByRole("tab", { name: "Publish", exact: true }).click();
      const publish = admin.getByRole("button", { name: /^Publish (new version|assessment)$/ });
      await expect(publish).toBeEnabled();
      await publish.click();
      await expect(admin.getByText(/Published as version/)).toBeVisible();

      await employee.goto(inviteUrl);
      await employee.locator('input[name="password"]').fill(EMPLOYEE_PASSWORD);
      await employee.locator('input[name="confirm"]').fill(EMPLOYEE_PASSWORD);
      await employee.getByRole("button", { name: "Set password" }).click();
      await expect(employee).toHaveURL(/\/login\?invited=1/);
      await signIn(employee, employeeEmail, EMPLOYEE_PASSWORD, /\/employee$/);
    });

    await test.step("Admin Preview Run blocks copying and honours per-Material download", async () => {
      await admin.goto(`/admin/questions/${questionKey}/examinee`);
      await expect(admin.getByRole("heading", { name: questionTitle })).toBeVisible({ timeout: 180_000 });
      await expect(admin.locator(".chat-shell")).toBeVisible({ timeout: 60_000 });
      await expectExamineeContentControls(admin);
    });

    await test.step("the employee Examinee View applies the same copy and download controls", async () => {
      await employee
        .getByRole("region", { name: "Upcoming Assessments" })
        .locator("[data-home-row]")
        .filter({ hasText: assessmentName })
        .getByRole("link", { name: /^Start\b/ })
        .click();
      await expect(employee).toHaveURL(
        new RegExp(`/employee/questions/${questionKey}\\?assessmentId=${assessmentId}&attempt=1$`),
        { timeout: 30_000 },
      );
      await expect(employee.locator(".chat-shell")).toBeVisible({ timeout: 60_000 });
      await expectExamineeContentControls(employee);
    });
  } finally {
    await adminContext.close();
    await employeeContext.close();
  }
});
