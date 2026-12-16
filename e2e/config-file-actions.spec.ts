import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import fs from "node:fs/promises";

/**
 * Browser coverage for the T-R1-273 file actions (#319).
 *
 * 1. Export config lives in the config page head as an icon-only download
 *    (accessible name `Export configuration`) and downloads the saved version.
 * 2. Import config no longer appears on the config page.
 * 3. The New question page offers Import config: a malformed file is refused
 *    inline, a real saved configuration prefills the new Question while keeping
 *    Create as the only writer.
 */

const ADMIN_EMAIL = "admin@hk.pwc.com";
const ADMIN_PASSWORD = "admin";
const SINGLE_PROMPT_KEY = "finance-vendor-invoice-audit";

test.use({ viewport: { width: 1440, height: 950 } });

async function signIn(page: Page): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(ADMIN_EMAIL);
  await page.getByLabel("Password").fill(ADMIN_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/admin\/dashboard/, { timeout: 120_000 });
}

test("file actions: Export in the page head and Import on New question", async ({ page }) => {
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
      snapshot: { shell: { type: string; statement: string } };
    };
    expect(body.format).toBe("pfe-question-config/1");
    expect(body.questionKey).toBe(SINGLE_PROMPT_KEY);
    expect(body.questionType).toBe("open_ended");
    expect(body.snapshot.shell.statement.length).toBeGreaterThan(0);

    // Import has left the config page.
    await expect(page.getByText("Import config", { exact: true })).toHaveCount(0);
  });

  await test.step("New question refuses a malformed configuration file inline", async () => {
    await page.goto("/admin/questions/new");
    // Question-level time-limit authoring is retired (#341): the Assessment owns it.
    await expect(page.getByLabel("Time limit (minutes)")).toHaveCount(0);
    await expect(page.locator("#new-time")).toHaveCount(0);
    await page.getByLabel("Configuration file to import").setInputFiles({
      name: "bad-config.json",
      mimeType: "application/json",
      buffer: Buffer.from("{ this is not json"),
    });
    await expect(page.getByText("Import failed")).toBeVisible();
    await expect(page.getByText("This file is not valid JSON.")).toBeVisible();
  });

  await test.step("a saved configuration prefills the new Question", async () => {
    const exportLink = page.getByRole("link", { name: "Export configuration" });
    await page.goto(`/admin/questions/${SINGLE_PROMPT_KEY}/config`);
    const downloadPromise = page.waitForEvent("download");
    await exportLink.click();
    const path = await (await downloadPromise).path();
    await page.goto("/admin/questions/new");
    await page.getByLabel("Configuration file to import").setInputFiles(path!);
    // The clone derives a readable title from the source key and carries the shell.
    await expect(page.getByRole("textbox", { name: "Title", exact: true })).toHaveValue("Finance vendor invoice audit");
    await expect(page.getByLabel("Question type")).toHaveValue("open_ended");
    await expect(page.getByLabel("Problem statement (shown to examinee)")).not.toHaveValue("");
    await expect(page.getByText("Import failed")).toHaveCount(0);
  });
});
