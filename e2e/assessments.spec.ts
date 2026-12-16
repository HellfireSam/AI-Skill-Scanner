import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { createOwnedMcqQuestion, createReadyWeightedCopy } from "./support/owned-questions";

/**
 * Browser coverage for the T-R1-242 Assessments feature.
 *
 * Against the seeded pilot bank (four demo Assessments):
 * 1. the list renders the confirmed layout, search, status tabs and edit action;
 * 2. a **newly created** Assessment exercises the builder: one section at a time,
 *    Details save, assessment-wide Scoring validation, Examinees, Attempt policy,
 *    the absent Report granularity surface, and the publish freeze. The spec creates its own
 *    Assessment so it never depends on a seeded Assessment's mutable state (a
 *    rerun on the same seed still passes);
 * 3. a seeded Multiple-choice-only Assessment has no Scoring surface (read-only).
 */

const ADMIN_EMAIL = "admin@hk.pwc.com";
const ADMIN_PASSWORD = "admin";

test.use({ viewport: { width: 1440, height: 950 } });

async function signIn(page: Page): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(ADMIN_EMAIL);
  await page.getByLabel("Password").fill(ADMIN_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/admin\/dashboard/, { timeout: 120_000 });
}

test("assessments: list, a new assessment's builder save, scoring, examinees and publish", async ({ page }) => {
  test.setTimeout(360_000);
  await signIn(page);

  await test.step("the list renders the seeded Assessments, search and status tabs", async () => {
    await page.goto("/admin/assessments");
    await expect(page.getByRole("heading", { name: "Assessments", exact: true })).toBeVisible();
    await expect(
      page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Assessments" }),
    ).toHaveAttribute("aria-current", "page");
    await expect(page.getByText(/\d+ assessments/).first()).toBeVisible();
    await expect(page.getByRole("link", { name: "Prompt foundations", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Q3 customer insight", exact: true })).toBeVisible();

    await page.getByLabel("Search assessments").fill("vendor");
    await page.getByRole("button", { name: "Search" }).click();
    await expect(page.getByText("1 assessment matching")).toBeVisible();
    await expect(page.getByRole("link", { name: "Vendor spend audit", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Prompt foundations", exact: true })).toHaveCount(0);

    await page.goto("/admin/assessments?status=draft");
    await expect(page.getByRole("link", { name: "Q3 customer insight", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Prompt foundations", exact: true })).toHaveCount(0);
  });

  const assessmentName = `E2E assessment ${Date.now()}`;
  let newAssessmentId = 0;

  await test.step("a new Assessment is created through the New assessment form", async () => {
    await page.goto("/admin/assessments");
    await page.getByRole("link", { name: "New assessment" }).click();
    await expect(page.getByRole("heading", { name: "New assessment", exact: true })).toBeVisible();
    await page.getByLabel("Name").fill(assessmentName);
    await page.getByRole("button", { name: "Create assessment" }).click();
    await expect(page).toHaveURL(/\/admin\/assessments\/\d+\?section=details/);
    newAssessmentId = Number(page.url().match(/\/admin\/assessments\/(\d+)/)?.[1] ?? Number.NaN);
    expect(Number.isInteger(newAssessmentId) && newAssessmentId > 0).toBe(true);
    await expect(page.locator("#assessment-bar-title")).toHaveText(assessmentName);
    const index = page.getByRole("tablist", { name: "Assessment sections" });
    for (const label of ["Publish", "Details", "Questions", "Examinees", "Attempt policy"]) {
      await expect(index.getByRole("tab", { name: label, exact: true })).toBeVisible();
    }
    await expect(index.getByRole("tab", { name: "Report granularity", exact: true })).toHaveCount(0);
    // An empty Assessment has no weighted Question yet, so the Scoring surface is absent.
    await expect(index.getByRole("tab", { name: "Scoring", exact: true })).toHaveCount(0);
  });

  await test.step("the builder validates and saves the required time limit and display-only due date", async () => {
    const index = page.getByRole("tablist", { name: "Assessment sections" });

    // The new draft opens on Details; the due date is optional and display-only.
    await expect(page.getByLabel("Due date")).toHaveValue("");
    await expect(page.getByText(/can\s+still start and submit after it/)).toBeVisible();
    await page.getByLabel("Due date").fill("2027-01-15");
    await expect(page.getByText("Unsaved changes")).toBeVisible();

    await index.getByRole("tab", { name: "Attempt policy", exact: true }).click();
    const timeLimit = page.getByLabel("Time limit (minutes)");
    await expect(timeLimit).toHaveValue("30");
    // There is no "No limit" option.
    await expect(page.getByText(/No limit/i)).toHaveCount(0);

    // A missing time limit blocks Save with clear, accessible copy.
    await timeLimit.fill("");
    await expect(page.locator("#assessment-time-limit-error")).toHaveText(
      "Add a time limit between 5 and 180 minutes.",
    );
    await expect(timeLimit).toHaveAttribute("aria-invalid", "true");
    await page.getByRole("button", { name: "Save draft" }).first().click();
    await expect(page.locator("#assessment-bar").getByRole("status")).toHaveText(
      "Add a time limit between 5 and 180 minutes.",
    );
    await expect(page.getByText("Saved just now")).toHaveCount(0);

    // An out-of-range time limit blocks Save too.
    await timeLimit.fill("181");
    await expect(page.locator("#assessment-time-limit-error")).toHaveText(
      "The time limit must be between 5 and 180 minutes.",
    );
    await page.getByRole("button", { name: "Save draft" }).first().click();
    await expect(page.locator("#assessment-bar").getByRole("status")).toHaveText(
      "The time limit must be between 5 and 180 minutes.",
    );

    await timeLimit.fill("45");
    await expect(page.locator("#assessment-time-limit-error")).toHaveCount(0);
    await expect(timeLimit).toHaveAttribute("aria-invalid", "false");
    await page.getByRole("button", { name: "Save draft" }).first().click();
    await expect(page.getByText("Saved just now")).toBeVisible();

    // Both values round-trip through a reload.
    await page.reload();
    await page.getByRole("tab", { name: "Attempt policy", exact: true }).click();
    await expect(timeLimit).toHaveValue("45");
    await page.getByRole("tab", { name: "Details", exact: true }).click();
    await expect(page.getByLabel("Due date")).toHaveValue("2027-01-15");
    await expect(page.getByText("Unsaved changes")).toHaveCount(0);
    // A no-op save of the loaded values succeeds.
    await page.getByRole("button", { name: "Save draft" }).first().click();
    await expect(page.getByText("Saved just now")).toBeVisible();
  });

  await test.step("Questions, Scoring, Examinees and Attempt policy save", async () => {
    const index = page.getByRole("tablist", { name: "Assessment sections" });

    await index.getByRole("tab", { name: "Questions", exact: true }).click();
    await expect(page.getByText("No Questions yet")).toBeVisible();
    // Strict Question ownership (#394): the Assessment owns a fresh Multiple
    // choice Question and a Ready copy of the seeded Single prompt configuration.
    await createOwnedMcqQuestion(page, {
      assessmentId: newAssessmentId,
      title: "JSON incident extraction prompt",
      correct: "B",
    });
    await createReadyWeightedCopy(page, {
      assessmentId: newAssessmentId,
      sourceKey: "finance-vendor-invoice-audit",
    });
    await page.reload();
    await page.getByRole("tablist", { name: "Assessment sections" }).getByRole("tab", { name: "Questions", exact: true }).click();
    await expect(page.getByRole("list", { name: "Ordered Questions" }).getByRole("listitem")).toHaveCount(2);
    await expect(index.getByRole("tab", { name: "Scoring", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Save draft" }).first().click();
    await expect(page.getByText("Saved just now")).toBeVisible();

    await index.getByRole("tab", { name: "Scoring", exact: true }).click();
    await expect(page.getByLabel("Deliverable")).toHaveValue("45");
    await page.getByLabel("Deliverable").fill("50");
    await page.getByLabel("Prompting").fill("40");
    await expect(page.getByText("The weights total 100.")).toBeVisible();
    await page.getByLabel("Prompting").fill("30");
    await expect(page.getByText(/must total 100/)).toBeVisible();
    // An incomplete split still saves as a draft (only publishing requires 100).
    await page.getByRole("button", { name: "Save draft" }).first().click();
    await expect(page.getByText("Saved just now")).toBeVisible();
    await page.getByRole("button", { name: "Reset to defaults" }).click();
    await page.getByRole("button", { name: "Save draft" }).first().click();
    await expect(page.getByText("Saved just now")).toBeVisible();

    await index.getByRole("tab", { name: "Examinees", exact: true }).click();
    // #393: delivery is to explicit named Examinees; the Function/Department
    // controls are convenience filters only, not a stored audience.
    await expect(page.getByText("0 Examinees selected")).toBeVisible();
    await expect(page.getByLabel("Filter by Function (convenience)")).toBeVisible();
    await page.getByLabel("Search the directory").fill("Maya");
    await page.getByRole("button", { name: "Add", exact: true }).first().click();
    await expect(page.getByRole("list", { name: "Named Examinees" }).getByRole("listitem")).toHaveCount(1);
    await page.getByRole("button", { name: "Save draft" }).first().click();
    await expect(page.getByText("Saved just now")).toBeVisible();

    await index.getByRole("tab", { name: "Attempt policy", exact: true }).click();
    await page.getByLabel("Maximum attempts").fill("2");
    await page.getByLabel("Final score").selectOption({ label: "Average score" });
    await page.getByRole("button", { name: "Save draft" }).first().click();
    await expect(page.getByText("Saved just now")).toBeVisible();
  });

  await test.step("Publish freezes a version and the Assessment reads Published", async () => {
    const index = page.getByRole("tablist", { name: "Assessment sections" });
    await index.getByRole("tab", { name: "Publish", exact: true }).click();
    await expect(page.getByText(/frozen into an immutable version/)).toBeVisible();
    // The Publish summary shows the frozen time limit and display-only due date.
    await expect(page.getByText("Time limit", { exact: true })).toBeVisible();
    await expect(page.getByText("45 minutes", { exact: true })).toBeVisible();
    await expect(page.getByText("Due date", { exact: true })).toBeVisible();
    await expect(page.getByText("2027-01-15", { exact: true })).toBeVisible();
    const publish = page.getByRole("button", { name: "Publish assessment" });
    await expect(publish).toBeEnabled();
    await publish.click();
    await expect(page.getByText(/Published as version/)).toBeVisible();
    await expect(page.getByText("Draft · not visible to Examinees")).toHaveCount(0);
    await page.reload();
    await expect(page.getByText(/Published · version/)).toBeVisible();
  });
});

test("a seeded Multiple-choice-only Assessment has no Scoring surface", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page);
  await page.goto("/admin/assessments");
  await page.getByRole("link", { name: "Incident response essentials", exact: true }).click();
  const index = page.getByRole("tablist", { name: "Assessment sections" });
  await expect(index.getByRole("tab", { name: "Publish", exact: true })).toBeVisible();
  await expect(index.getByRole("tab", { name: "Scoring", exact: true })).toHaveCount(0);
  await index.getByRole("tab", { name: "Publish", exact: true }).click();
  await expect(page.getByText("No weighted Questions — Multiple choice only")).toBeVisible();
});
