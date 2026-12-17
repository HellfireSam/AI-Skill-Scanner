import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import fs from "node:fs/promises";
import { createDraftAssessment } from "./support/owned-questions";

/**
 * Browser coverage for the T-R1-273 file actions (#319), adapted for #394/#395:
 *
 * 1. Export config lives in the config page head as an icon-only download
 *    (accessible name `Export configuration`) and downloads the saved version.
 * 2. Import config no longer appears on the config page. It lives inside the
 *    owning Assessment's builder (#394): malformed files are refused inline and
 *    a real saved configuration creates a new owned Question and opens its config.
 */

const ADMIN_EMAIL = "admin@hk.pwc.com";
const ADMIN_PASSWORD = "admin";
const SINGLE_PROMPT_KEY = "finance-vendor-invoice-audit";
const DRAFT_ASSESSMENT = "Q3 customer insight";

test.use({ viewport: { width: 1440, height: 950 } });

async function signIn(page: Page): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(ADMIN_EMAIL);
  await page.getByLabel("Password").fill(ADMIN_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/admin\/dashboard/, { timeout: 120_000 });
}

async function openDraftBuilderQuestions(page: Page): Promise<void> {
  await page.goto("/admin/assessments");
  await page.getByRole("link", { name: DRAFT_ASSESSMENT, exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/assessments\/\d+/);
  await page.getByRole("tab", { name: /^Questions/ }).click();
}

test("file actions: Export in the page head and Import inside the Assessment builder", async ({ page }) => {
  test.setTimeout(300_000);
  await signIn(page);
  await page.goto(`/admin/questions/${SINGLE_PROMPT_KEY}/config`);

  await test.step("Export is an icon-only action in the page head", async () => {
    const exportLink = page.getByRole("link", { name: "Export configuration" });
    await expect(exportLink).toBeVisible();
    const downloadPromise = page.waitForEvent("download");
    await exportLink.click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(new RegExp(`${SINGLE_PROMPT_KEY}-config-v\\d+\\.json`));
    const path = await download.path();
    expect(path).toBeTruthy();
    const body = JSON.parse(await fs.readFile(path!, "utf8")) as {
      format: string;
      questionKey: string;
      questionType: string;
      assets: unknown[];
      snapshot: { shell: { type: string; statement: string } };
    };
    expect(body.format).toBe("pfe-question-config/2");
    expect(Array.isArray(body.assets)).toBe(true);
    expect(body.questionKey).toBe(SINGLE_PROMPT_KEY);
    expect(body.questionType).toBe("open_ended");
    expect(body.snapshot.shell.statement.length).toBeGreaterThan(0);

    // Import has left the config page.
    await expect(page.getByText("Import config", { exact: true })).toHaveCount(0);
  });

  await test.step("Import config inside the Assessment builder refuses a malformed file inline", async () => {
    await openDraftBuilderQuestions(page);
    // The Question type is chosen in the builder, not the retired global New question page;
    // Add question adds placeholders in place (#424).
    await expect(page.getByLabel("New question type")).toBeVisible();
    await expect(page.getByRole("button", { name: "Add question", exact: true })).toBeVisible();
    await expect(page.getByLabel("Time limit (minutes)")).toHaveCount(0);
    await page.getByLabel("Configuration file to import").setInputFiles({
      name: "bad-config.json",
      mimeType: "application/json",
      buffer: Buffer.from("{ this is not json"),
    });
    await expect(page.locator("p[role='alert']")).toContainText("This file is not valid JSON.");
    // A refused import creates no Question and leaves the builder in place.
    await expect(page).toHaveURL(/\/admin\/assessments\/\d+/);
  });

  await test.step("a saved configuration creates an owned Question and opens its Config View", async () => {
    await page.goto(`/admin/questions/${SINGLE_PROMPT_KEY}/config`);
    const exportLink = page.getByRole("link", { name: "Export configuration" });
    const downloadPromise = page.waitForEvent("download");
    await exportLink.click();
    const path = await (await downloadPromise).path();
    await openDraftBuilderQuestions(page);
    await page.getByLabel("Configuration file to import").setInputFiles(path!);
    // Import creates the Question inside the Assessment and opens its Config View (#394).
    await page.waitForURL(/\/admin\/questions\/[^/]+\/config/, { timeout: 120_000 });
    await expect(page.getByRole("link", { name: "Export configuration" })).toBeVisible();
    await expect(page.getByText("Finance vendor invoice audit", { exact: false }).first()).toBeVisible();
  });
});


test("assessment config: Export config from the builder and Import config from the Assessments list (#427)", async ({ page }, testInfo) => {
  test.setTimeout(300_000);
  await signIn(page);
  const sourceName = "Assessment config e2e source";
  const assessmentId = await createDraftAssessment(page, sourceName);

  await test.step("add and save one Question, then edit the name without saving", async () => {
    await page.getByRole("tab", { name: /^Questions/ }).click();
    const list = page.getByRole("list", { name: "Ordered Questions" });
    await page.getByLabel("New question type").selectOption("open_ended");
    await page.getByRole("button", { name: "Add question", exact: true }).click();
    await expect(list.getByRole("listitem")).toHaveCount(1, { timeout: 120_000 });
    await page.getByRole("button", { name: "Save draft" }).first().click();
    await expect(page.getByText("Saved just now")).toBeVisible();
    await page.getByRole("tab", { name: /^Details/ }).click();
    await page.getByLabel("Name").fill("Unsaved assessment name");
    await expect(page.getByText("Unsaved changes")).toBeVisible();
  });

  let downloadPath = "";
  await test.step("Export config downloads the saved Assessment, not the unsaved edit", async () => {
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("link", { name: "Export config" }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe(`${sourceName}-assessment-config.json`);
    downloadPath = (await download.path()) ?? "";
    expect(downloadPath).not.toBe("");
    const body = JSON.parse(await fs.readFile(downloadPath, "utf8")) as {
      format: string;
      assessment: { name: string; type: string; timeLimitSeconds: number };
      questions: { title: string; snapshot: { shell: { statement: string } }; assets: unknown[] }[];
    };
    expect(body.format).toBe("pfe-assessment-config/1");
    expect(body.assessment.name).toBe(sourceName);
    expect(body.assessment.type).toBe("Foundational AI Skills");
    expect(body.assessment.timeLimitSeconds).toBeGreaterThan(0);
    expect(body.questions).toHaveLength(1);
    expect(body.questions[0]?.title).toBe("New Single prompt question");
    expect(Array.isArray(body.questions[0]?.assets)).toBe(true);
  });

  await test.step("Import config from the list creates a new draft Assessment and opens its builder", async () => {
    await page.getByRole("textbox", { name: "Name", exact: true }).fill(sourceName);
    await expect(page.getByText("Unsaved changes")).toHaveCount(0);
    const body = JSON.parse(await fs.readFile(downloadPath, "utf8")) as {
      assessment: { name: string };
      questions: unknown[];
    };
    const importedName = "Assessment config e2e imported";
    body.assessment.name = importedName;
    const importPath = testInfo.outputPath("assessment-config-import.json");
    await fs.writeFile(importPath, JSON.stringify(body));
    await page.goto("/admin/assessments");
    await page.getByLabel("Configuration file to import").setInputFiles(importPath);
    await expect(page).toHaveURL(/\/admin\/assessments\/\d+\?section=details/, { timeout: 120_000 });
    const importedId = Number(page.url().match(/\/admin\/assessments\/(\d+)/)?.[1] ?? Number.NaN);
    expect(Number.isInteger(importedId) && importedId > 0).toBe(true);
    expect(importedId).not.toBe(assessmentId);
    await expect(page.getByRole("heading", { name: importedName })).toBeVisible();
    await expect(page.getByText("Draft · not visible to Examinees")).toBeVisible();
    await page.getByRole("tab", { name: /^Questions/ }).click();
    await expect(page.getByRole("list", { name: "Ordered Questions" }).getByRole("listitem")).toHaveCount(1);

    // The source Assessment is never overwritten.
    await page.goto("/admin/assessments");
    await expect(page.getByRole("link", { name: sourceName, exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: importedName, exact: true })).toBeVisible();
  });
});
