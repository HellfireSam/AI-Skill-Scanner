import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

/**
 * Browser coverage for the Conversation rubric read/edit model (#288).
 *
 * Three surfaces are exercised against the seeded pilot bank:
 *
 * 1. **Editable Prompting rubrics** — by default (#390) the five Conversation
 *    Prompting rows are editable like Deliverable rows: rule/weight/Behaviour
 *    metadata, remove, reorder and Add field, plus Add default rubrics.
 * 2. **Prompting save** — editing a Prompting row's guidance round-trips and drops
 *    Ready with the configuration-changed reason.
 * 3. **The zero-Deliverable Ready block** — a fresh Conversation created inside an
 *    Assessment has a Reference conversation Turn but no Deliverable field, reads
 *    the gate's exact reason, and adding one Deliverable moves it to "Not validated".
 * 4. **Token Efficiency** — the group shows the authored Target token usage beside
 *    the read-only Session token limit and its rule hint.
 */

const ADMIN_EMAIL = "admin@hk.pwc.com";
const ADMIN_PASSWORD = "admin";
const CONVERSATION_KEY = "operations-fix-prioritisation-evidence";

test.use({ viewport: { width: 1440, height: 950 } });

async function signIn(page: Page): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(ADMIN_EMAIL);
  await page.getByLabel("Password").fill(ADMIN_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/admin\/dashboard/, { timeout: 120_000 });
}

async function openRubricFields(page: Page): Promise<void> {
  await page.getByRole("tab", { name: "Rubric fields", exact: true }).click();
  await expect(page.locator("#rubric")).toBeVisible({ timeout: 60_000 });
}

/**
 * Saves the Question configuration and waits for the `PUT` to be answered.
 *
 * A bare `click()` resolves when the click lands, not when the save round-trips;
 * a following `reload()` can therefore win the race and read the old version.
 */
async function saveConfiguration(page: Page, key: string): Promise<void> {
  await Promise.all([
    page.waitForResponse(
      (response) =>
        response.url().includes(`/questions/${key}/configuration`) && response.request().method() === "PUT",
    ),
    page.getByRole("button", { name: "Save", exact: true }).first().click(),
  ]);
}

test("rubric read/edit model: editable Prompting, guidance save, Ready gate and Token Efficiency", async ({ page }) => {
  test.setTimeout(360_000);
  await signIn(page);

  // -------------------------------------------------------------------------
  await test.step("the five Conversation Prompting rubrics are editable by default", async () => {
    await page.goto(`/admin/questions/${CONVERSATION_KEY}/config`);
    await openRubricFields(page);
    const scoring = page.locator("#rubric");
    await scoring.getByRole("tab", { name: /^Prompting \(5\)$/ }).click();

    for (const label of [
      "Prompt Clarity",
      "Context Sufficiency",
      "Instruction Structure",
      "AI Output Validation",
      "Audience Defined",
    ]) {
      await expect(scoring.getByText(label, { exact: true })).toBeVisible();
    }
    // Prompting rows are editable like Deliverable rows (#390): the pencil edits
    // the full field, remove and reorder are offered, and the rule metadata shows.
    const pencils = scoring.getByRole("button", { name: /^Edit / });
    await expect(pencils).toHaveCount(5);
    await expect(scoring.getByRole("button", { name: "Edit Prompt Clarity" })).toBeVisible();
    await expect(scoring.getByRole("button", { name: "Remove rubric field" })).toHaveCount(5);
    await expect(scoring.getByText("Scoring rule", { exact: true })).toHaveCount(5);
    await expect(scoring.getByText("Weight", { exact: true })).toHaveCount(5);
    await expect(scoring.getByText("Behaviour", { exact: true })).toHaveCount(5);
    // Browse defaults stays retired; the prompt group offers Add field and Add default rubrics.
    await expect(scoring.getByRole("button", { name: /^Browse defaults/ })).toHaveCount(0);
    await expect(scoring.getByRole("button", { name: "Add field" })).toBeVisible();
    await expect(scoring.getByRole("button", { name: "Add default rubrics" })).toBeVisible();
  });

  // -------------------------------------------------------------------------
  await test.step("the pencil opens the full editor and the guidance save round-trips", async () => {
    const scoring = page.locator("#rubric");
    const pencil = scoring.getByRole("button", { name: "Edit Prompt Clarity" });
    await pencil.click();
    await expect(pencil).toHaveAttribute("aria-expanded", "true");
    const editor = scoring.locator(".rubric-editor-card").first();
    // Prompting customisation is on by default: the full editor offers Title,
    // Assessment criteria, rule, target, weight, Behaviour and guidance.
    const guidance = editor.getByRole("textbox", { name: /question-specific guidance/ });
    await expect(guidance).toBeVisible();
    await expect(editor.getByRole("textbox", { name: / assessment criteria$/ })).toBeVisible();
    await expect(editor.getByRole("textbox", { name: / title$/ })).toBeVisible();

    const guidanceText =
      "State what the fix is for and which engineering manager will read the prioritised list.";
    await guidance.fill(guidanceText);
    await Promise.all([
      page.waitForResponse(
        (response) =>
          response.url().includes(`/questions/${CONVERSATION_KEY}/configuration`) &&
          response.request().method() === "PUT",
      ),
      page.getByRole("button", { name: "Save", exact: true }).first().click(),
    ]);
    // The report may re-render from the saved version; a fresh navigation proves it.
    await page.goto(`/admin/questions/${CONVERSATION_KEY}/config`);
    await openRubricFields(page);
    const reread = page.locator("#rubric");
    await reread.getByRole("tab", { name: /^Prompting \(5\)$/ }).click();
    await expect(reread.getByRole("button", { name: "Edit Prompt Clarity" })).toBeVisible();
    await reread.getByRole("button", { name: "Edit Prompt Clarity" }).click();
    await expect(
      page.locator("#rubric .rubric-editor-card").first().getByRole("textbox", { name: /question-specific guidance/ }),
    ).toHaveValue(guidanceText);
    // Saving the Prompting edit is an instrument change, so Ready drops with the
    // configuration-changed reason.
    await expect(reread.getByText("Prompt Clarity", { exact: true })).toBeVisible();
    await expect(page.getByText("Not ready", { exact: true }).first()).toBeVisible();
    await expect(
      page.getByText(/Needs revalidation — the (question configuration|configured material) changed\./).first(),
    ).toBeVisible();
  });

  // -------------------------------------------------------------------------
  await test.step("a Conversation with no Deliverable field is Not Ready for that reason", async () => {
    // Strict Question ownership (#394): a new Question is created inside an
    // Assessment from the builder; the global New question page is retired.
    await page.goto("/admin/assessments");
    await page.getByRole("link", { name: "Q3 customer insight", exact: true }).click();
    await page.getByRole("tab", { name: /^Questions/ }).click();
    await page.getByLabel("New question type").selectOption("conversation");
    await page.getByRole("button", { name: "New question", exact: true }).click();
    await page.waitForURL(/\/admin\/questions\/.+\/config/, { timeout: 120_000 });

    // The Conversation needs its Problem statement and a Reference Turn before the
    // Deliverable gate can be the one reported (task relevance requires a scope).
    await page.getByRole("textbox", { name: "Problem statement", exact: true }).fill(
      "Draft a prioritised engineering fix list for the next planning round.",
    );
    await page.getByRole("tab", { name: "Guardrails", exact: true }).click();
    await page
      .locator("#guardrails")
      .getByLabel(/task-relevant/i)
      .fill("Draft a prioritised engineering fix list for the next planning round.");

    // A Reference conversation Turn is what the structural gate needs first.
    await page.getByRole("tab", { name: "Reference conversation" }).click();
    await page.getByRole("button", { name: "Add turn" }).click();
    await page.getByLabel("Turn 1 input").fill("List the open defects that block the checkout flow.");
    await Promise.all([
      page.waitForResponse(
        (response) =>
          /\/questions\/[^/]+\/configuration$/.test(response.url()) &&
          response.request().method() === "PUT",
      ),
      page.getByRole("button", { name: "Save", exact: true }).first().click(),
    ]);

    const validation = page.locator("#validation");
    await expect(
      validation.getByText("Add at least one Deliverable rubric field before validating.", { exact: true }),
    ).toBeVisible({ timeout: 60_000 });
    await expect(validation.getByText("Not ready", { exact: true })).toBeVisible();

    // Adding one authored Deliverable field moves the reason on to revalidation.
    await openRubricFields(page);
    const deliverableSection = page.locator("#rubric").getByRole("tab", { name: /^Deliverable \(0\)$/ });
    await deliverableSection.click();
    await page.locator("#rubric").getByRole("button", { name: "Add field" }).click();
    await page
      .getByRole("textbox", { name: /assessment criteria$/ })
      .fill("The submission delivers the requested prioritised list.");
    await Promise.all([
      page.waitForResponse(
        (response) =>
          /\/questions\/[^/]+\/configuration$/.test(response.url()) &&
          response.request().method() === "PUT",
      ),
      page.getByRole("button", { name: "Save", exact: true }).first().click(),
    ]);
    await expect(
      page.locator("#validation").getByText("Not validated — run validation in the Config View.", { exact: true }),
    ).toBeVisible({ timeout: 60_000 });
    await expect(
      page.locator("#validation").getByText("Add at least one Deliverable rubric field before validating.", { exact: true }),
    ).toHaveCount(0);
  });

  // -------------------------------------------------------------------------
  await test.step("Token Efficiency shows the target beside the read-only Session limit", async () => {
    await page.goto(`/admin/questions/${CONVERSATION_KEY}/config`);
    await openRubricFields(page);
    await page.locator("#rubric").getByRole("tab", { name: "Token Efficiency" }).click();
    const target = page.getByLabel("Target token usage");
    await expect(target).toBeVisible();
    await expect(target).toHaveValue(/^\d+$/);
    await expect(page.getByText("Session token limit", { exact: true })).toBeVisible();
    await expect(page.getByText("set on the Agent tab", { exact: false })).toBeVisible();
    await expect(page.getByText(/The target must be less than or equal to the session token limit/)).toBeVisible();
    const formulaButton = page.getByRole("button", { name: "How Token Efficiency is scored" });
    await expect(formulaButton).toBeVisible();
    await formulaButton.hover();
    await expect(page.locator("#token-efficiency-formula")).toBeVisible();
    await expect(page.locator("#token-efficiency-formula")).toHaveText(/Full marks at or below the target/);
  });
});

test("optional system prompt and Materials on the weighted Question types (#321/#323)", async ({ page }) => {
  test.setTimeout(300_000);
  await signIn(page);

  await test.step("a Single prompt authors an optional system prompt", async () => {
    await page.goto("/admin/questions/finance-vendor-invoice-audit/config");
    await page.getByRole("tab", { name: "Agent configuration", exact: true }).click();
    const prompt = page.locator("#agent-system-prompt");
    await expect(prompt).toBeVisible();
    await expect(page.getByText("(optional)", { exact: false }).first()).toBeVisible();
    await expect(prompt).toHaveAttribute("placeholder", /empty field sends no system prompt/);
    await prompt.fill("You are a vendor-audit assistant for {{problemStatement}}.");
    await saveConfiguration(page, "finance-vendor-invoice-audit");
    await page.reload();
    await page.getByRole("tab", { name: "Agent configuration", exact: true }).click();
    await expect(page.locator("#agent-system-prompt")).toHaveValue(
      "You are a vendor-audit assistant for {{problemStatement}}.",
    );
    // Clearing it stores none and the save still succeeds: the prompt is optional.
    await page.locator("#agent-system-prompt").fill("");
    await saveConfiguration(page, "finance-vendor-invoice-audit");
  });

  await test.step("a Single prompt has the Materials plate; Multiple choice keeps the examinee channel only", async () => {
    await page.goto("/admin/questions/finance-vendor-invoice-audit/config");
    await expect(page.getByRole("heading", { name: "Materials", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Add file", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Upload file", exact: true })).toBeVisible();

    // A Multiple choice Question has no agent, so it authors the examinee channel
    // only (#265): the Materials plate is present, the agent toggle is absent.
    const mcqKey = "it-json-incident-extraction";
    await page.goto(`/admin/questions/${mcqKey}/config`);
    await page.getByRole("tab", { name: "Answer options", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Answer options", exact: true })).toBeVisible();
    await page.getByRole("tab", { name: "Question design", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Materials", exact: true })).toBeVisible();
    await expect(page.getByText(/materials are shown to the examinee only/)).toBeVisible();
    await expect(page.getByRole("checkbox", { name: "Shared with the agent" })).toHaveCount(0);

    // Authoring an examinee-only text material round-trips through the version and
    // reaches the examinee take surface.
    await page.getByRole("button", { name: "Add file", exact: true }).click();
    const textForm = page.locator("#text-material-form");
    await textForm.getByLabel("File name", { exact: true }).fill("incident-field-list.md");
    await textForm.getByLabel("Title", { exact: true }).fill("Incident field list");
    await textForm
      .getByLabel("Content", { exact: true })
      .fill("The incident report must keep four fields: incident_id, severity, summary, owner.");
    await textForm.getByRole("button", { name: "Save material" }).click();
    await expect(
      page.locator("#materials").getByRole("textbox", { name: "Material item 1 title" }),
    ).toHaveValue("Incident field list");
    await saveConfiguration(page, mcqKey);
    await page.reload();
    await page.getByRole("tab", { name: "Question design", exact: true }).click();
    await expect(
      page.locator("#materials").getByRole("textbox", { name: "Material item 1 title" }),
    ).toHaveValue("Incident field list");
    await page.goto(`/admin/questions/${mcqKey}/examinee`);
    // The rail lists the Material by filename and the viewer opens its authored
    // content (#286 file-row rail; the authored title stays in the config).
    await expect(
      page.getByRole("button", { name: /incident-field-list\.md/ }).first(),
    ).toBeVisible();
    await expect(
      page.getByText("The incident report must keep four fields: incident_id, severity, summary, owner."),
    ).toBeVisible();
  });
});

test("Multiple choice answer options and Rationale (#326)", async ({ page }) => {
  test.setTimeout(300_000);
  await signIn(page);
  const mcqKey = "it-json-incident-extraction";
  const rationale = "Proration explains why the invoice total differs from the contract.";
  await page.goto(`/admin/questions/${mcqKey}/config`);
  await page.getByRole("tab", { name: "Answer options", exact: true }).click();
  await expect(page.locator("#answer-options")).toBeVisible();

  // Auto-lettered hairline list: letter squares, Correct checks, remove icons and
  // no separate Label input.
  await expect(page.getByRole("button", { name: "Mark option A correct" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Mark option B correct" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Mark option A correct" })).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByLabel("Option A label")).toHaveCount(0);
  const checkboxes = page.locator("#answer-options").getByRole("checkbox", { name: "Correct" });
  await expect(checkboxes).toHaveCount(4);

  // Add re-letters the list; remove is an icon action and is disabled at two.
  await expect(page.getByRole("button", { name: "Remove option A" })).toBeEnabled();
  await page.getByRole("button", { name: "Add option", exact: true }).click();
  await expect(page.getByRole("button", { name: "Mark option E correct" })).toBeVisible();
  await page.getByRole("button", { name: "Remove option E" }).click();
  await expect(page.getByRole("button", { name: "Mark option E correct" })).toHaveCount(0);

  // The Rationale is authored under the list and is not shown before submission.
  await page.getByRole("textbox", { name: "Rationale" }).fill(rationale);
  await Promise.all([
    page.waitForResponse(
      (response) =>
        response.url().includes(`/questions/${mcqKey}/configuration`) && response.request().method() === "PUT",
    ),
    page.getByRole("button", { name: "Save", exact: true }).first().click(),
  ]);
  await page.reload();
  await page.getByRole("tab", { name: "Answer options", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Rationale" })).toHaveValue(rationale);

  // The examinee sees it only after answering.
  await page.goto(`/admin/questions/${mcqKey}/examinee`);
  await expect(page.getByText(rationale)).toHaveCount(0);
  await page.locator("button[aria-pressed]").first().click();
  await page.getByRole("button", { name: "Submit & evaluate" }).click();
  await expect(page.getByText("Rationale", { exact: true })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(rationale)).toBeVisible();
});

test("Insert picker: one shared picker, caret insertion and hover preview (#274)", async ({ page }) => {
  test.setTimeout(300_000);
  await signIn(page);

  await test.step("the system-prompt field opens the shared picker and inserts at the caret", async () => {
    await page.goto("/admin/questions/finance-vendor-invoice-audit/config");
    await page.getByRole("tab", { name: "Agent configuration", exact: true }).click();
    const trigger = page.getByRole("button", { name: "Insert a template identifier into the system prompt" });
    await trigger.click();
    const panel = page.locator(".insert-picker-panel");
    await expect(panel).toBeVisible();
    await expect(panel.getByText("Question variables", { exact: true })).toBeVisible();
    // The Single prompt has no shared Material, so the picker says so.
    await expect(panel.getByText(/No Material is shared with the agent/)).toBeVisible();

    // Hovering a row previews exactly what it would insert.
    await panel.getByRole("button", { name: /Problem statement/ }).hover();
    await expect(panel.getByText("{{problemStatement}}", { exact: true })).toBeVisible();

    // Escape closes and returns focus to the trigger.
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
    await expect(trigger).toBeFocused();

    // Selecting a row inserts the snippet into the system prompt.
    const prompt = page.locator("#agent-system-prompt");
    await prompt.fill("You are a vendor-audit assistant.");
    await prompt.focus();
    await page.keyboard.press("End");
    await trigger.click();
    await panel.getByRole("button", { name: /Problem statement/ }).click();
    await expect(prompt).toHaveValue(/You are a vendor-audit assistant\.\{\{problemStatement\}\}/);
  });

  await test.step("the Assessment-criteria editor reuses the same picker", async () => {
    await page.goto("/admin/questions/operations-fix-prioritisation-evidence/config");
    await page.getByRole("tab", { name: "Rubric fields", exact: true }).click();
    await page.locator("#rubric").getByRole("tab", { name: /^Deliverable/ }).click();
    await page.getByRole("button", { name: /^Edit / }).first().click();
    const criteriaTrigger = page.getByRole("button", {
      name: /Insert a template identifier into .* assessment criteria/,
    });
    await criteriaTrigger.click();
    const panel = page.locator(".insert-picker-panel").last();
    await expect(panel).toBeVisible();
    await expect(panel.locator(".insert-picker-group", { hasText: /^Materials$/ })).toBeVisible();
    await panel.getByRole("button", { name: /customer feedback export/i }).click();
    await expect(page.getByRole("textbox", { name: /assessment criteria$/ }).first()).toHaveValue(
      /\{\{Q2 2027 customer feedback export\}\}/,
    );
  });
});

test("Files in the deliverable capability (#324)", async ({ page }) => {
  test.setTimeout(300_000);
  await signIn(page);
  const key = "finance-vendor-invoice-audit";
  await page.goto(`/admin/questions/${key}/config`);
  await page.getByRole("tab", { name: "Agent configuration", exact: true }).click();
  const section = page.locator("#files-capability");
  await expect(section).toBeVisible();
  await expect(section.getByText("Files in the deliverable", { exact: true })).toBeVisible();

  // Enabling preselects the four formats; unchecking them all warns.
  await section.getByRole("checkbox", { name: "Allow the agent to create files" }).check();
  for (const format of ["CSV", "TXT", "MD", "XLSX"]) {
    await expect(section.getByRole("checkbox", { name: format, exact: true })).toBeChecked();
  }
  for (const format of ["CSV", "TXT", "MD", "XLSX"]) {
    await section.getByRole("checkbox", { name: format, exact: true }).uncheck();
  }
  await expect(section.getByRole("alert")).toContainText("Choose at least one format");

  // A subset round-trips through the configuration version.
  await section.getByRole("checkbox", { name: "CSV", exact: true }).check();
  await section.getByRole("checkbox", { name: "MD", exact: true }).check();
  await Promise.all([
    page.waitForResponse(
      (response) =>
        response.url().includes(`/questions/${key}/configuration`) && response.request().method() === "PUT",
    ),
    page.getByRole("button", { name: "Save", exact: true }).first().click(),
  ]);
  await page.reload();
  await page.getByRole("tab", { name: "Agent configuration", exact: true }).click();
  await expect(page.locator("#files-capability").getByRole("checkbox", { name: "Allow the agent to create files" })).toBeChecked();
  await expect(page.locator("#files-capability").getByRole("checkbox", { name: "CSV", exact: true })).toBeChecked();
  await expect(page.locator("#files-capability").getByRole("checkbox", { name: "MD", exact: true })).toBeChecked();
  await expect(page.locator("#files-capability").getByRole("checkbox", { name: "TXT", exact: true })).not.toBeChecked();

  // Multiple choice has no agent, so no capability.
  await page.goto("/admin/questions/it-json-incident-extraction/config");
  await expect(page.locator("#files-capability")).toHaveCount(0);
});

test("Single prompt guardrails: always-enforced cards and the save round-trip (#270)", async ({ page }) => {
  test.setTimeout(300_000);
  await signIn(page);
  const key = "finance-vendor-invoice-audit";
  await page.goto(`/admin/questions/${key}/config`);
  const guardrailsTab = page.getByRole("tab", { name: "Guardrails", exact: true });
  await expect(guardrailsTab).toBeVisible();
  await guardrailsTab.click();
  const section = page.locator("#guardrails");
  await expect(section).toBeVisible();
  await expect(section.getByText("Prompt injection", { exact: false }).first()).toBeVisible();
  await expect(section.getByText("Relevance check", { exact: false }).first()).toBeVisible();
  // No enable checkbox: both cards are always enforced.
  await expect(section.getByRole("checkbox")).toHaveCount(0);

  const scope = section.getByLabel(/task-relevant/i);
  await scope.fill("Keep the answer about {{problemStatement}}.");
  await Promise.all([
    page.waitForResponse(
      (response) =>
        response.url().includes(`/questions/${key}/configuration`) && response.request().method() === "PUT",
    ),
    page.getByRole("button", { name: "Save", exact: true }).first().click(),
  ]);
  await page.reload();
  await page.getByRole("tab", { name: "Guardrails", exact: true }).click();
  await expect(page.locator("#guardrails").getByLabel(/task-relevant/i)).toHaveValue(
    "Keep the answer about {{problemStatement}}.",
  );

  // Multiple choice has no agent and no guardrail surface.
  await page.goto("/admin/questions/it-json-incident-extraction/config");
  await expect(page.getByRole("tab", { name: "Guardrails", exact: true })).toHaveCount(0);
});
