import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

/**
 * Browser coverage for the Forwardable Material permission (#399).
 *
 * The journey authors its own Conversation Question so it never depends on a
 * seeded Assessment's mutable state:
 *   - the Materials editor exposes **Attachable to prompt** beside **Allow download**
 *     for a Conversation Question, both default off, each with an info tooltip
 *     explaining what the permission means;
 *   - one uploaded Material is authored forwardable-only (Attach to prompt on,
 *     Allow download off) and one download-only (Allow download on, Attachable to
 *     prompt off);
 *   - in the Admin Preview Examinee View the forwardable-only Material offers
 *     **Attach to prompt** and no Download action (and the composer chip records
 *     the attachment), while the download-only Material offers **Download** and no
 *     Attach to prompt;
 *   - the seeded Meeting notes Material is Forwardable on with Allow download off.
 */

const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL?.trim() || "admin@hk.pwc.com";
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD || "admin";

test.use({ viewport: { width: 1440, height: 950 } });

async function signIn(page: Page): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(ADMIN_EMAIL);
  await page.getByLabel("Password").fill(ADMIN_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/admin\/dashboard/, { timeout: 120_000 });
}

async function save(page: Page, key: string): Promise<void> {
  await Promise.all([
    page.waitForResponse(
      (response) =>
        response.url().includes(`/questions/${key}/configuration`) &&
        response.request().method() === "PUT",
      { timeout: 120_000 },
    ),
    page.getByRole("button", { name: "Save", exact: true }).first().click(),
  ]);
}

/** Creates a structurally valid Conversation Question and returns its key. */
async function createConversation(page: Page): Promise<string> {
  await page.goto("/admin/assessments");
  await page.getByRole("link", { name: "Q3 customer insight", exact: true }).click();
  await page.getByRole("tab", { name: /^Questions/ }).click();
  await page.getByLabel("New question type").selectOption("conversation");
  await page.getByRole("button", { name: "New question", exact: true }).click();
  await page.waitForURL(/\/admin\/questions\/([^/]+)\/config/, { timeout: 120_000 });
  const key = page.url().match(/\/admin\/questions\/([^/]+)\/config/)?.[1] ?? "";
  expect(key).not.toBe("");

  await page.getByRole("textbox", { name: "Problem statement", exact: true }).fill(
    "Attach the supporting briefs to the prompt and draft the team update.",
  );
  await page.getByRole("tab", { name: "Guardrails", exact: true }).click();
  await page
    .locator("#guardrails")
    .getByLabel(/task-relevant/i)
    .fill("Attach the supporting briefs to the prompt and draft the team update.");
  await page.getByRole("tab", { name: "Reference conversation" }).click();
  await page.getByRole("button", { name: "Add turn" }).click();
  await page.getByLabel("Turn 1 input").fill("Draft the team update from the attached brief.");
  await save(page, key);
  await page.goto(`/admin/questions/${key}/config?settled=${Date.now()}`);
  await expect(page.locator("#validation")).toBeVisible({ timeout: 120_000 });

  await page.getByRole("tab", { name: "Rubric fields", exact: true }).click();
  const rubric = page.locator("#rubric");
  await rubric.getByRole("tab", { name: /^Deliverable \(0\)$/ }).click();
  await rubric.getByRole("button", { name: "Add field" }).click();
  await page
    .getByRole("textbox", { name: /assessment criteria$/ })
    .fill("The submission delivers the requested prioritised list, in the requested form.");
  await page.getByRole("textbox", { name: / title$/ }).fill("Team update");
  await save(page, key);
  await page.goto(`/admin/questions/${key}/config?settled=${Date.now()}`);
  await expect(page.locator("#validation")).toBeVisible({ timeout: 120_000 });
  return key;
}


/** Creates a structurally valid Single prompt Question and returns its key. */
async function createSinglePrompt(page: Page): Promise<string> {
  await page.goto("/admin/assessments");
  await page.getByRole("link", { name: "Q3 customer insight", exact: true }).click();
  await page.getByRole("tab", { name: /^Questions/ }).click();
  await page.getByLabel("New question type").selectOption("open_ended");
  await page.getByRole("button", { name: "New question", exact: true }).click();
  await page.waitForURL(/\/admin\/questions\/([^/]+)\/config/, { timeout: 120_000 });
  const key = page.url().match(/\/admin\/questions\/([^/]+)\/config/)?.[1] ?? "";
  expect(key).not.toBe("");

  await page.getByRole("textbox", { name: "Problem statement", exact: true }).fill(
    "Attach the supporting briefs to the prompt and draft the team update.",
  );
  await page.getByRole("tab", { name: "Reference prompt", exact: true }).click();
  await page.locator("#reference-prompt-input").fill("Draft the team update from the attached brief.");
  await save(page, key);
  await page.goto(`/admin/questions/${key}/config?settled=${Date.now()}`);
  await expect(page.locator("#validation")).toBeVisible({ timeout: 120_000 });

  await page.getByRole("tab", { name: "Rubric fields", exact: true }).click();
  const rubric = page.locator("#rubric");
  await rubric.getByRole("tab", { name: /^Deliverable \(0\)$/ }).click();
  await rubric.getByRole("button", { name: "Add field" }).click();
  await page
    .getByRole("textbox", { name: /assessment criteria$/ })
    .fill("The submission delivers the requested team update in the requested form.");
  await page.getByRole("textbox", { name: / title$/ }).fill("Team update");
  await save(page, key);
  await page.goto(`/admin/questions/${key}/config?settled=${Date.now()}`);
  await expect(page.locator("#validation")).toBeVisible({ timeout: 120_000 });
  return key;
}

test("forwardable Materials: config tooltips and independent Attach to prompt / Download actions (#399)", async ({
  page,
}) => {
  test.setTimeout(420_000);
  await signIn(page);
  const key = await createConversation(page);

  // Attach to prompt requires Files In on the Conversation.
  await page.getByRole("tab", { name: "Capabilities", exact: true }).click();
  const capabilities = page.locator("#capabilities");
  const attachDocuments = capabilities.getByRole("checkbox", { name: /Attach documents/ });
  await expect(attachDocuments).toBeVisible();
  if (!(await attachDocuments.isChecked())) await attachDocuments.check();

  await page.getByRole("tab", { name: "Question design", exact: true }).click();
  const materials = page.locator("#materials");
  await expect(materials).toBeVisible();

  // Upload two Materials; both permissions start off.
  for (const file of [
    { name: "attach-only.md", body: "# Attach-only brief\n\nAttachable to the prompt.\n" },
    { name: "download-only.md", body: "# Download-only brief\n\nDownloadable only.\n" },
  ]) {
    const upload = page.waitForResponse(
      (candidate) =>
        candidate.url().includes(`/questions/${key}/materials/assets`) &&
        candidate.request().method() === "POST",
      { timeout: 180_000 },
    );
    await materials.locator('input[type="file"]').setInputFiles({
      name: file.name,
      mimeType: "text/markdown",
      buffer: Buffer.from(file.body, "utf8"),
    });
    expect([200, 201], `upload ${file.name}`).toContain((await upload).status());
    await expect(materials.getByText(file.name)).toBeVisible();
  }

  const forwardToggles = materials.getByRole("checkbox", { name: "Attachable to prompt" });
  const downloadToggles = materials.getByRole("checkbox", { name: "Allow download" });
  await expect(forwardToggles).toHaveCount(2);
  await expect(downloadToggles).toHaveCount(2);
  for (let index = 0; index < 2; index += 1) {
    await expect(forwardToggles.nth(index)).not.toBeChecked();
    await expect(downloadToggles.nth(index)).not.toBeChecked();
  }

  // The tooltips explain the two independent permissions and stay in the
  // accessibility tree through aria-describedby.
  const forwardInfo = materials.getByRole("button", { name: "About Attachable to prompt" }).first();
  await expect(forwardInfo).toBeVisible();
  const describedBy = await forwardToggles.nth(0).getAttribute("aria-describedby");
  expect(describedBy).toBeTruthy();
  await forwardInfo.hover();
  await expect(
    materials
      .getByRole("tooltip")
      .filter({ hasText: "attach this file Material to the prompt" })
      .first(),
  ).toBeVisible();
  await page.mouse.move(0, 0);

  const downloadInfo = materials.getByRole("button", { name: "About Allow download" }).first();
  await expect(downloadInfo).toBeVisible();
  await downloadInfo.hover();
  await expect(
    materials
      .getByRole("tooltip")
      .filter({ hasText: "download this file Material" })
      .first(),
  ).toBeVisible();

  // Author the independent combination: first forwardable-only, second download-only.
  await forwardToggles.nth(0).check();
  await downloadToggles.nth(1).check();
  await save(page, key);

  // The saved configuration reloads with the same independent permissions.
  await page.goto(`/admin/questions/${key}/config?settled=${Date.now()}`);
  await expect(page.locator("#validation")).toBeVisible({ timeout: 120_000 });
  await page.getByRole("tab", { name: "Question design", exact: true }).click();
  const reloadedMaterials = page.locator("#materials");
  await expect(reloadedMaterials.getByRole("checkbox", { name: "Attachable to prompt" }).nth(0)).toBeChecked();
  await expect(reloadedMaterials.getByRole("checkbox", { name: "Allow download" }).nth(0)).not.toBeChecked();
  await expect(reloadedMaterials.getByRole("checkbox", { name: "Attachable to prompt" }).nth(1)).not.toBeChecked();
  await expect(reloadedMaterials.getByRole("checkbox", { name: "Allow download" }).nth(1)).toBeChecked();

  // Each Reference conversation Turn has one Attach material picker listing only
  // Materials eligible under the Reference-attachment gate (#419).
  await page.getByRole("tab", { name: "Reference conversation" }).click();
  const turn = page.locator("#reference-conversation [data-reorder-item]").first();
  const turnPickerTrigger = turn.getByRole("button", { name: "Attach material", exact: true });
  await turnPickerTrigger.click();
  const turnPickerPanel = turn.locator(".insert-picker-panel");
  await expect(turnPickerPanel).toBeVisible();
  await expect(turnPickerPanel.getByRole("checkbox", { name: "attach-only.md", exact: true })).toBeVisible();
  await expect(turnPickerPanel.getByRole("checkbox", { name: "download-only.md", exact: true })).toHaveCount(0);
  await turnPickerPanel.getByRole("checkbox", { name: "attach-only.md", exact: true }).check();
  await turnPickerPanel.getByRole("button", { name: "Attach", exact: true }).click();
  await expect(
    turnPickerPanel.getByRole("checkbox", { name: "attach-only.md (Attached)", exact: true }),
  ).toBeChecked();
  await expect(
    turnPickerPanel.getByRole("checkbox", { name: "attach-only.md (Attached)", exact: true }),
  ).toBeDisabled();
  await turnPickerPanel.getByRole("button", { name: "Done", exact: true }).click();
  await expect(turnPickerPanel).toHaveCount(0);
  await expect(turn.getByText("attach-only.md", { exact: true })).toBeVisible();

  // Admin Preview Examinee View: the two actions work independently.
  await page.goto(`/admin/questions/${key}/examinee`);
  await expect(page.getByText("Session started")).toBeVisible({ timeout: 180_000 });
  await expect(page.locator(".chat-shell")).toBeVisible({ timeout: 60_000 });
  const viewer = page.locator('section[aria-label="Material viewer"]');
  const fileRows = page.locator(".file-row-open");
  await expect(fileRows).toHaveCount(2);

  await fileRows.filter({ hasText: "attach-only.md" }).click();
  await expect(viewer.getByRole("button", { name: "Attach to prompt", exact: true })).toBeVisible();
  await expect(viewer.getByRole("link", { name: "Download", exact: true })).toHaveCount(0);
  await viewer.getByRole("button", { name: "Attach to prompt", exact: true }).click();
  await expect(viewer.getByRole("button", { name: "Attached to prompt", exact: true })).toBeVisible();
  await expect(
    page.locator(".composer-attachments").getByText(/Attached to prompt · attach-only\.md/),
  ).toBeVisible();

  await fileRows.filter({ hasText: "download-only.md" }).click();
  await expect(viewer.getByRole("link", { name: "Download", exact: true })).toBeVisible();
  await expect(viewer.getByRole("button", { name: /Attach to prompt/ })).toHaveCount(0);
});

test("seeded Meeting notes Material is Forwardable on with Allow download off (#399)", async ({ page }) => {
  test.setTimeout(240_000);
  await signIn(page);

  await page.goto("/admin/questions/meeting-notes-to-action-list/config");
  await expect(page.locator("#validation")).toBeVisible({ timeout: 120_000 });
  await page.getByRole("tab", { name: "Question design", exact: true }).click();
  const materials = page.locator("#materials");
  await expect(materials.getByRole("checkbox", { name: "Attachable to prompt" })).toBeChecked();
  await expect(materials.getByRole("checkbox", { name: "Allow download" })).not.toBeChecked();

  await page.goto("/admin/questions/meeting-notes-to-action-list/examinee");
  await expect(page.getByText("Session started")).toBeVisible({ timeout: 180_000 });
  await expect(page.locator(".chat-shell")).toBeVisible({ timeout: 60_000 });
  const viewer = page.locator('section[aria-label="Material viewer"]');
  await page.locator(".file-row-open").filter({ hasText: /m1-meeting-notes\.md/ }).click();
  await expect(viewer.getByRole("button", { name: "Attach to prompt", exact: true })).toBeVisible();
  await expect(viewer.getByRole("link", { name: "Download", exact: true })).toHaveCount(0);
});

test("Single prompt Materials: Forwardable authoring, Reference prompt attachments and Attach to prompt (#408/#409/#410)", async ({
  page,
}) => {
  test.setTimeout(480_000);
  await signIn(page);
  const key = await createSinglePrompt(page);

  // A Single prompt Material exposes the same Attachable to prompt permission.
  await page.getByRole("tab", { name: "Question design", exact: true }).click();
  const materials = page.locator("#materials");
  await expect(materials).toBeVisible();
  for (const file of [
    { name: "single-attach.md", body: "# Single attach brief\n\nAttachable to the prompt.\n" },
  ]) {
    const upload = page.waitForResponse(
      (candidate) =>
        candidate.url().includes(`/questions/${key}/materials/assets`) &&
        candidate.request().method() === "POST",
      { timeout: 180_000 },
    );
    await materials.locator('input[type="file"]').setInputFiles({
      name: file.name,
      mimeType: "text/markdown",
      buffer: Buffer.from(file.body, "utf8"),
    });
    expect([200, 201], `upload ${file.name}`).toContain((await upload).status());
    await expect(materials.getByText(file.name)).toBeVisible();
  }
  // The upload titles the Material from its file name; give it the readable
  // title the Reference prompt and attached-file chip use.
  await materials.getByLabel("Material item 1 title").fill("Single attach brief");
  const singleForward = materials.getByRole("checkbox", { name: "Attachable to prompt" });
  await expect(singleForward).toHaveCount(1);
  await expect(singleForward).not.toBeChecked();
  // No Files In capability is authored on a Single prompt; Forwardable alone
  // offers Attach to prompt (#409).
  await expect(page.getByRole("tab", { name: "Capabilities", exact: true })).toHaveCount(0);
  await singleForward.check();
  await save(page, key);
  await page.goto(`/admin/questions/${key}/config?settled=${Date.now()}`);
  await expect(page.locator("#validation")).toBeVisible({ timeout: 120_000 });
  await page.getByRole("tab", { name: "Question design", exact: true }).click();
  await expect(
    page.locator("#materials").getByRole("checkbox", { name: "Attachable to prompt" }),
  ).toBeChecked();

  // The Single prompt Reference prompt accepts a local reference-only upload and
  // an Attach to prompt Material, both removable and persisted (#410).
  await page.getByRole("tab", { name: "Reference prompt", exact: true }).click();
  const referencePrompt = page.locator("#reference-prompt");
  const referenceUpload = page.waitForResponse(
    (candidate) =>
      candidate.url().includes(`/questions/${key}/materials/assets`) &&
      candidate.request().method() === "POST",
    { timeout: 180_000 },
  );
  await referencePrompt.getByLabel("Attach file to the Reference prompt").setInputFiles({
    name: "single-reference-only.md",
    mimeType: "text/markdown",
    buffer: Buffer.from("# Reference only\n", "utf8"),
  });
  expect([200, 201], "upload reference prompt file").toContain((await referenceUpload).status());
  await expect(referencePrompt.getByText("single-reference-only.md")).toBeVisible();
  // One Attach material picker replaces the per-Material Attach to prompt
  // buttons (#419). It follows the config Insert disclosure contract: Escape
  // closes and returns focus, an outside click closes.
  const materialPickerTrigger = referencePrompt.getByRole("button", {
    name: "Attach material",
    exact: true,
  });
  await materialPickerTrigger.click();
  const pickerPanel = referencePrompt.locator(".insert-picker-panel");
  await expect(pickerPanel).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(pickerPanel).toHaveCount(0);
  await expect(materialPickerTrigger).toBeFocused();
  await materialPickerTrigger.click();
  await expect(pickerPanel).toBeVisible();
  await page.locator("#reference-prompt-input").click();
  await expect(pickerPanel).toHaveCount(0);

  await materialPickerTrigger.click();
  await expect(pickerPanel.getByRole("checkbox", { name: "Single attach brief", exact: true })).toBeVisible();
  const materialRow = pickerPanel.locator(".material-picker-row", { hasText: "Single attach brief" });
  await materialRow.hover();
  await expect(pickerPanel.locator(".insert-picker-preview-title")).toHaveText("Single attach brief");
  await expect(pickerPanel.locator(".insert-picker-preview-meta")).toContainText("single-attach.md");
  await expect(pickerPanel.locator(".insert-picker-preview-meta")).toContainText("text/markdown");
  await expect(pickerPanel.locator(".insert-picker-preview-body")).toContainText("Single attach brief");
  await pickerPanel.getByRole("checkbox", { name: "Single attach brief", exact: true }).check();
  await pickerPanel.getByRole("button", { name: "Attach", exact: true }).click();
  const attachedMaterial = pickerPanel.getByRole("checkbox", {
    name: "Single attach brief (Attached)",
    exact: true,
  });
  await expect(attachedMaterial).toBeChecked();
  await expect(attachedMaterial).toBeDisabled();
  await pickerPanel.getByRole("button", { name: "Done", exact: true }).click();
  await expect(pickerPanel).toHaveCount(0);
  await expect(materialPickerTrigger).toBeFocused();
  await save(page, key);
  await page.goto(`/admin/questions/${key}/config?settled=${Date.now()}`);
  await expect(page.locator("#validation")).toBeVisible({ timeout: 120_000 });
  await page.getByRole("tab", { name: "Reference prompt", exact: true }).click();
  await expect(page.locator("#reference-prompt").getByText("single-reference-only.md")).toBeVisible();
  await expect(page.locator("#reference-prompt").getByText("Single attach brief")).toBeVisible();

  // Admin Preview: the viewer offers Attach to prompt and the answer shows the
  // attached-file chip without any Files In capability (#409).
  await page.goto(`/admin/questions/${key}/examinee`);
  await expect(page.locator(".chat-shell")).toBeVisible({ timeout: 180_000 });
  const viewer = page.locator('section[aria-label="Material viewer"]');
  await page.locator(".file-row-open").filter({ hasText: "single-attach.md" }).click();
  await expect(viewer.getByRole("button", { name: "Attach to prompt", exact: true })).toBeVisible();
  await viewer.getByRole("button", { name: "Attach to prompt", exact: true }).click();
  await expect(viewer.getByRole("button", { name: "Attached to prompt", exact: true })).toBeVisible();
  await expect(
    page.locator(".composer-attachments").getByText(/Attached to prompt · Single attach brief/),
  ).toBeVisible();
  // Removing the chip restores the viewer's Attach action.
  await page.locator(".composer-attachments").getByRole("button", { name: /Remove Single attach brief/ }).click();
  await expect(page.locator(".composer-attachments")).toHaveCount(0);
  await expect(viewer.getByRole("button", { name: "Attach to prompt", exact: true })).toBeVisible();
});
