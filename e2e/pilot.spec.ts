import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import {
  acceptanceEmployeeEmail,
  ADMIN_EMAIL,
  ADMIN_PASSWORD,
  ADMIN_PREVIEW_TURNS,
  CONVERSATION_KEY,
  CONVERSATION_TITLE,
  CREATED_QUESTION,
  EMPLOYEE_FUNCTION,
  EMPLOYEE_NAME,
  EMPLOYEE_PASSWORD,
  EMPLOYEE_TURNS,
  FIXTURE_REPLY_MARKER,
  SUBMISSION_ATTACHMENT,
  SUBMISSION_TEXT,
} from "./acceptance-inputs";

/**
 * G5 — the pilot acceptance run (issue #26).
 *
 * One journey over the real compose stack in fixture mode:
 *
 *   admin login → admin Preview Run of the Conversation
 *   → admin configuration edit drops Ready
 *   → employee account created by invite, signs in
 *   → the not-Ready Conversation is absent from the Ready list and unavailable by direct link
 *   → admin replays the Golden Script validation and Ready returns
 *   → employee takes the Conversation: streamed replies, branching by editing an
 *     earlier Turn, an attachment upload and a text-plus-files Submission, then finishes
 *   → the Attempt is stored unscored and shown as "Not assessed" with its evidence
 *   → admin opens the stored Attempt's evidence.
 *
 * No provider key, public network or token spend: the Standard harness replays the
 * committed `data/provider-fixtures/acceptance.json` bundle.
 */

async function signIn(page: Page, email: string, password: string): Promise<void> {
  await page.goto("/login");
  await expect(page.getByLabel("Email")).toBeVisible();
  // The signed-out chrome carries no synthetic-data utility disclosure.
  await expect(page.getByText("Synthetic demo dataset")).toHaveCount(0);
  await expect(page.getByText("Not a live customer deployment")).toHaveCount(0);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

async function sendConversationTurn(
  page: Page,
  input: string,
  repliesAfter: number,
  options: { expectStreamingState?: boolean } = {},
): Promise<void> {
  const composer = page.getByLabel("Your next Turn");
  await expect(composer).toBeEnabled();
  await composer.fill(input);
  await page.getByRole("button", { name: "Send", exact: true }).click();
  if (options.expectStreamingState) {
    // The surface shows the in-progress state while the Turn is being generated;
    // the reply itself arrives over the SSE Event tail (ADR-0020).
    await expect(page.getByText("Working", { exact: true })).toBeVisible();
  }
  await expect(page.getByText(FIXTURE_REPLY_MARKER)).toHaveCount(repliesAfter);
}

test("pilot acceptance: admin preview and Ready replay, employee Conversation and evidence", async ({ browser }) => {
  // Two authenticated identities: the admin keeps working while the employee takes
  // the Conversation, exactly as two real users would.
  const baseURL = test.info().project.use.baseURL;
  const adminContext = await browser.newContext({ baseURL });
  const admin = await adminContext.newPage();
  const employeeContext = await browser.newContext({ baseURL });
  const employee = await employeeContext.newPage();
  const employeeEmail = acceptanceEmployeeEmail();
  // Prove the Conversation renders from the SSE Event tail: record the EventSource
  // request and hold one Turn request briefly so the in-progress state is visible
  // before the reply lands.
  const eventStreamUrls: string[] = [];
  employee.on("request", (request) => {
    if (request.url().includes("/events")) eventStreamUrls.push(request.url());
  });
  let holdNextTurn = false;
  await employee.route("**/api/sessions/*/turns", async (route) => {
    if (!holdNextTurn) {
      await route.continue();
      return;
    }
    holdNextTurn = false;
    await new Promise<void>((resolve) => setTimeout(resolve, 750));
    await route.continue();
  });
  let employeeSessionId: string | null = null;

  try {
    await test.step("admin signs in and previews the Conversation", async () => {
      await signIn(admin, ADMIN_EMAIL, ADMIN_PASSWORD);
      await expect(admin).toHaveURL(/\/admin\/dashboard/);

      // The page is called what the navigation calls it; the method subtitle is gone.
      await expect(admin.getByRole("heading", { name: "Dashboard", level: 1 })).toBeVisible();
      await expect(admin.getByText("Programme measurement")).toHaveCount(0);
      // The signed-in chrome is navigation and identity only: the synthetic-data
      // utility strip and its "Pilot" label are gone.
      await expect(admin.getByText("Synthetic demo dataset")).toHaveCount(0);
      await expect(admin.getByText("Pilot", { exact: true })).toHaveCount(0);
      // The primary navigation and the page's key controls survive the copy sweep.
      const primaryNav = admin.getByRole("navigation", { name: "Primary" });
      await expect(primaryNav.getByRole("link", { name: "Dashboard" })).toBeVisible();
      await expect(primaryNav.getByRole("link", { name: "Question log" })).toBeVisible();
      await expect(primaryNav.getByRole("link", { name: "People" })).toBeVisible();
      // #122: three dimensions only — the retired time dimensions never render.
      await expect(admin.getByText("Time Spent", { exact: true })).toHaveCount(0);
      await expect(admin.getByText("Execution Time", { exact: true })).toHaveCount(0);
      await expect(
        admin.getByText("Token Efficiency", { exact: true }).filter({ visible: true }).first(),
      ).toBeVisible();
      await expect(admin.getByRole("navigation", { name: "Function scope" })).toBeVisible();
      await expect(admin.getByRole("link", { name: "New question" })).toBeVisible();
      // #120: the pilot hides the operator Settings pages; no Settings trigger
      // and the three routes return not-found (the per-Question workbench stays).
      await expect(admin.getByRole("button", { name: "Settings" })).toHaveCount(0);

      await admin.goto(`/admin/questions/${CONVERSATION_KEY}/examinee`);
      // One Preview disclosure, in the session header — never repeated per plate.
      await expect(admin.getByText("Preview session — not recorded as an attempt")).toBeVisible();
      await expect(admin.getByText("Session started")).toBeVisible();
      // #117: the preview page no longer explains how the surface is built, and
      // the composer no longer narrates the fixed harness. The Preview disclosure
      // and the one Standard-harness subline are retained.
      await expect(admin.getByText("This is the real assessment experience")).toHaveCount(0);
      await expect(admin.getByText("The Standard harness is fixed for this Question")).toHaveCount(0);
      await expect(admin.getByText(/Conversation · Standard harness v/)).toBeVisible();
      // #117: Session details keeps the operational facts — Provider Model, the
      // Session token limit, tokens used and the start time — and drops the Harness
      // Profile version, the config hash and the Provenance explanation.
      await admin.getByRole("button", { name: "Session details" }).click();
      const chatSessionDetails = admin.locator(".popover");
      await expect(chatSessionDetails.getByText("Model", { exact: true })).toBeVisible();
      await expect(chatSessionDetails.getByText("Session token limit", { exact: true })).toBeVisible();
      await expect(chatSessionDetails.getByText("Tokens used", { exact: true })).toBeVisible();
      await expect(chatSessionDetails.getByText("Started", { exact: true })).toBeVisible();
      await expect(chatSessionDetails.getByText("deepseek-flash", { exact: true })).toBeVisible();
      await expect(chatSessionDetails.getByText("Harness Profile")).toHaveCount(0);
      await expect(chatSessionDetails.getByText(/config hash/i)).toHaveCount(0);
      await expect(chatSessionDetails.getByText("Provenance")).toHaveCount(0);
      await admin.keyboard.press("Escape");
      // The Preview Run starts a real Session and runs the real Standard harness.
      await sendConversationTurn(admin, ADMIN_PREVIEW_TURNS[0], 1);
      // Agent output renders through the sanitising markdown pipeline.
      await expect(admin.getByRole("heading", { name: FIXTURE_REPLY_MARKER })).toBeVisible();
      await expect(admin.getByRole("cell", { name: "Register the contract" })).toBeVisible();
      await sendConversationTurn(admin, ADMIN_PREVIEW_TURNS[1], 2);
    });

    await test.step("an admin configuration edit drops the Question out of Ready", async () => {
      await admin.goto(`/admin/questions/${CONVERSATION_KEY}/config`);
      // Toggle the time limit so the config hash always changes, even on a re-run
      // against a database that already carries the previous acceptance edit.
      const timeLimit = admin.locator("#time");
      // #120: hidden pilot surfaces are absent from the Config View, while the
      // workbench itself stays reachable.
      await expect(admin.locator("#capabilities").getByText("Skills", { exact: true })).toHaveCount(0);
      await expect(admin.locator("#egress-relevance")).toHaveCount(0);
      // #125: two quiet guardrail cards (a checkbox row and only its controls),
      // sharing one Classification model selector. The old single Screening
      // control and the prose/stamp cards are gone; the on-task statement is now
      // an editable guardrail setting with a reset to the derived default.
      const guardrails = admin.locator("#guardrails");
      await expect(guardrails.getByRole("heading", { name: "Guardrails" })).toBeVisible();
      await expect(guardrails.getByText("Prompt injection", { exact: true })).toBeVisible();
      await expect(guardrails.getByText("Task relevance", { exact: true })).toBeVisible();
      await expect(guardrails.getByText("Prompt-Injection Guardrail")).toHaveCount(0);
      await expect(guardrails.getByText("Task-Relevance Guardrail")).toHaveCount(0);
      await expect(guardrails.getByLabel("What counts as on-task for this Question")).toBeVisible();
      await expect(guardrails.getByRole("button", { name: "Reset to the derived default" })).toBeVisible();
      await expect(guardrails.getByLabel("Classification model")).toBeVisible();
      await expect(admin.locator("#screening")).toHaveCount(0);
      // #128: the Attempt Policy maximum is a typed non-negative number with an
      // explicit Unlimited attempts option (no 1–5 preset list).
      const attemptPolicy = admin.locator("#attempt-policy");
      await expect(attemptPolicy.locator("#max-attempts")).toHaveAttribute("type", "number");
      await expect(attemptPolicy.getByLabel("Unlimited attempts")).toBeVisible();
      await expect(attemptPolicy.locator("#max-attempts")).toBeEnabled();
      // #138: the worked-example field is labelled for what the admin authors, and
      // the section-head stamps that repeated their own controls are gone.
      await expect(admin.getByLabel("Expected output")).toBeVisible();
      await expect(admin.getByText("Desired answer — worked example")).toHaveCount(0);
      await expect(admin.locator("#capabilities").getByText(/^branching (on|off)$/)).toHaveCount(0);
      await expect(attemptPolicy.getByText(/max · /)).toHaveCount(0);
      // #138: the Materials heading is simply Materials; its item count is unchanged.
      const questionMaterials = admin.locator("#materials");
      await expect(questionMaterials.getByText("Materials", { exact: true })).toBeVisible();
      await expect(questionMaterials.getByText(/ordered, disclosed items/)).toHaveCount(0);
      await expect(questionMaterials.getByText(/^\d+ items?$/)).toBeVisible();
      const currentMinutes = (await timeLimit.inputValue()).trim();
      const targetMinutes = currentMinutes === "14" ? "13" : "14";
      await timeLimit.fill(targetMinutes);
      // Saving remains the way out of the editor, and its feedback still lands.
      const saveButton = admin.getByRole("button", { name: "Save", exact: true }).first();
      await expect(saveButton).toBeVisible();
      // Wait for the save response before navigating again: the follow-up
      // router.refresh must not race the assertion.
      await Promise.all([
        admin.waitForResponse(
          (response) =>
            response.url().includes(`/questions/${CONVERSATION_KEY}/configuration`) &&
            response.request().method() === "PUT",
        ),
        saveButton.click(),
      ]);
      // Read the persisted value back on a fresh navigation (cache-busted so a
      // dev-server RSC snapshot cannot mask the stored result).
      await admin.goto(`/admin/questions/${CONVERSATION_KEY}/config?probe=${Date.now()}`);
      await expect(admin.locator("#time")).toHaveValue(targetMinutes);
      await expect(admin.getByText("Not ready", { exact: true }).first()).toBeVisible();
    });

    await test.step("the Not ready state survives a reload and the provenance aside is gone", async () => {
      await admin.goto(`/admin/questions/${CONVERSATION_KEY}/config`);
      // #116: the Configuration provenance aside (key-value rows, Reference Score
      // footer and its embedded History/rollback list) is no longer surfaced. Saves
      // still version in the backend; the Admin sees only the operational state.
      await expect(admin.getByText("Configuration provenance")).toHaveCount(0);
      await expect(admin.getByText("Provenance", { exact: true })).toHaveCount(0);
      await expect(admin.getByRole("button", { name: "Roll back" })).toHaveCount(0);
      // Ready is derived from the saved configuration, so it stays Not ready
      // across a fresh navigation rather than coming back from a cached panel.
      await admin.reload();
      await expect(admin.getByText("Not ready", { exact: true }).first()).toBeVisible();
    });

    await test.step("archive / delete opens in a focused dialog", async () => {
      await admin.goto(`/admin/questions/${CONVERSATION_KEY}/config`);
      // #138: the destructive flow is a quiet save-bar trigger opening the shared
      // Dialog primitive — no in-flow expansion, no page-pushing slab.
      const archiveTrigger = admin.getByRole("button", { name: "Archive / delete" });
      await expect(archiveTrigger).toBeVisible();
      await expect(admin.locator("#lifecycle")).toHaveCount(0);
      await archiveTrigger.click();
      const archiveDialog = admin.getByRole("dialog", { name: "Lifecycle" });
      await expect(archiveDialog).toBeVisible();
      // Focus moves into the dialog; the Lifecycle explanation and both actions
      // (archive/restore and permanent delete) stay in its body.
      await expect(archiveDialog.getByRole("button", { name: "Close" })).toBeFocused();
      await expect(archiveDialog.getByText(/Archiving is reversible and keeps records/)).toBeVisible();
      await expect(archiveDialog.getByRole("button", { name: "Archive question" })).toBeVisible();
      await expect(archiveDialog.getByRole("button", { name: "Delete permanently" })).toBeVisible();
      // Escape closes and focus returns to the trigger.
      await admin.keyboard.press("Escape");
      await expect(admin.getByRole("dialog", { name: "Lifecycle" })).toHaveCount(0);
      await expect(archiveTrigger).toBeFocused();
      // A backdrop click dismisses it the same way.
      await archiveTrigger.click();
      await expect(admin.getByRole("dialog", { name: "Lifecycle" })).toBeVisible();
      await admin.mouse.click(5, 5);
      await expect(admin.getByRole("dialog", { name: "Lifecycle" })).toHaveCount(0);
      await expect(archiveTrigger).toBeFocused();
      // Close dismisses it too.
      await archiveTrigger.click();
      await expect(admin.getByRole("dialog", { name: "Lifecycle" })).toBeVisible();
      await archiveDialog.getByRole("button", { name: "Close" }).click();
      await expect(admin.getByRole("dialog", { name: "Lifecycle" })).toHaveCount(0);
      await expect(archiveTrigger).toBeFocused();
    });

    await test.step("admin creates an employee account and hands over the one-time invite", async () => {
      await admin.goto("/admin/people");
      await admin.getByLabel("Name").fill(EMPLOYEE_NAME);
      await admin.getByLabel("Email").fill(employeeEmail);
      await admin.getByLabel("Function").selectOption({ label: EMPLOYEE_FUNCTION });
      await admin.getByRole("button", { name: "Create account & invite" }).click();
      const inviteLink = admin.locator("code").filter({ hasText: "/invite/" }).first();
      await expect(inviteLink).toBeVisible();
      const inviteUrl = (await inviteLink.textContent())?.trim();
      expect(inviteUrl).toBeTruthy();
      // Redeem the invite out of band, exactly as an employee would.
      await employee.goto(inviteUrl!);
      // The invite form's "Password" label also carries a hint, so target the
      // named fields directly.
      await employee.locator('input[name="password"]').fill(EMPLOYEE_PASSWORD);
      await employee.locator('input[name="confirm"]').fill(EMPLOYEE_PASSWORD);
      await employee.getByRole("button", { name: "Set password" }).click();
      await expect(employee).toHaveURL(/\/login\?invited=1/);
      await signIn(employee, employeeEmail, EMPLOYEE_PASSWORD);
      await expect(employee).toHaveURL(/\/employee$/);
    });

    await test.step("the not-Ready Conversation is unavailable to the employee", async () => {
      await expect(employee.getByRole("heading", { name: "Ready Questions" })).toBeVisible();
      // Ready Questions only: the Conversation dropped out of Ready above.
      await expect(employee.getByText(CONVERSATION_TITLE)).toHaveCount(0);
      // Even a direct link cannot start it — the gate is server-side.
      await employee.goto(`/employee/questions/${CONVERSATION_KEY}`);
      await expect(employee.getByText("This Question is not available yet")).toBeVisible();
    });

    await test.step("admin replays the Golden Script validation and Ready is restored", async () => {
      await admin.goto(`/admin/questions/${CONVERSATION_KEY}/config`);
      // The validation action is offered under its plain name, even with an
      // earlier result already stored.
      await expect(
        admin.locator("#validation").getByRole("button", { name: "Run validation" }),
      ).toBeVisible();
      await admin.getByRole("button", { name: "Save & validate" }).first().click();
      // The stale certificate is still on screen with "Validation passed", so wait
      // for the derivation to flip back to Ready for the *new* config hash. That
      // only happens after the trigger POST resolves and the worker settles; waiting
      // on the old text would reload the page and abort the in-flight trigger.
      const validationSection = admin.locator("#validation");
      await expect(validationSection.getByText("Ready", { exact: true }).first()).toBeVisible({
        timeout: 120_000,
      });
      await admin.reload();
      await expect(admin.getByText("Ready", { exact: true }).first()).toBeVisible();
      // #118: the surface is Validation, the settled record is Result, and the
      // internal provenance/certificate-scope rows are gone.
      const settledPanel = admin.locator("#validation");
      await expect(settledPanel.getByRole("heading", { name: "Validation" })).toBeVisible();
      await expect(settledPanel.getByText("Result", { exact: true })).toBeVisible();
      await expect(admin.getByText("Execution certificate")).toHaveCount(0);
      await expect(admin.getByText("Certificate scope")).toHaveCount(0);
      await expect(settledPanel.getByText("Material", { exact: true })).toHaveCount(0);
      await expect(settledPanel.getByText("Configuration", { exact: true })).toHaveCount(0);
      // #129: the rail keeps a compact summary — Reference score, no drift note and
      // no inline case transcript — and offers one View replay log button.
      await expect(settledPanel.getByText("Reference score", { exact: true })).toBeVisible();
      await expect(settledPanel.getByText(/at the same configuration/)).toHaveCount(0);
      await expect(settledPanel.locator("details")).toHaveCount(0);
      const replayTrigger = settledPanel.getByRole("button", { name: "View replay log" });
      await expect(replayTrigger).toBeVisible();
      await replayTrigger.click();
      const replayDialog = admin.getByRole("dialog", { name: "Replay log" });
      await expect(replayDialog).toBeVisible();
      // The stored replay interleaves each examinee Turn with the Agent reply and
      // ends with the declared Submission.
      await expect(replayDialog.getByText("Examinee · Turn 1")).toBeVisible();
      await expect(replayDialog.getByText("Agent", { exact: true }).first()).toBeVisible();
      await expect(replayDialog.getByText("Examinee · Declared Submission")).toBeVisible();
      // The dimension roll-up and the per-field judge evidence are grouped, with
      // the judge identity in the footer.
      await expect(replayDialog.getByRole("heading", { name: "Dimension scores" })).toBeVisible();
      await expect(replayDialog.getByRole("cell", { name: /Deliverable/ }).first()).toBeVisible();
      await expect(replayDialog.getByRole("heading", { name: "Deliverable field evidence" })).toBeVisible();
      await expect(replayDialog.getByText(/^Judged by /)).toBeVisible();
      // Escape closes and focus returns to the trigger.
      await admin.keyboard.press("Escape");
      await expect(admin.getByRole("dialog", { name: "Replay log" })).toHaveCount(0);
      await expect(replayTrigger).toBeFocused();
    });

    await test.step("an admin creates and configures a Question with no developer directory", async () => {
      // The log ends at the log: the "Reading the log" education panel and the
      // ready-row machinery checklist are gone, while its controls remain.
      await admin.goto("/admin/questions");
      await expect(admin.getByRole("heading", { name: "Question log", level: 1 })).toBeVisible();
      await expect(admin.getByRole("navigation", { name: "Question log filters" })).toBeVisible();
      await expect(admin.getByRole("link", { name: "New question" })).toBeVisible();
      await expect(admin.getByRole("heading", { name: "Reading the log" })).toHaveCount(0);
      await expect(admin.getByText(/Validation stored/)).toHaveCount(0);
      await admin.goto("/admin/questions/new");
      // #138: the New Question form shares the renamed worked-example label.
      await expect(admin.getByLabel("Expected output")).toBeVisible();
      await expect(admin.getByText(/Desired answer — worked example/)).toHaveCount(0);
      await admin.locator("#new-title").fill(CREATED_QUESTION.title);
      await admin.locator("#new-function").selectOption({ label: "Sales" });
      await admin.locator("#new-type").selectOption("conversation");
      // #138: the New Question form's Capabilities and Attempt policy carry no
      // section-head status stamps either.
      await expect(admin.getByText(/^branching (on|off)$/)).toHaveCount(0);
      await expect(admin.getByText(/max · /)).toHaveCount(0);
      await admin.locator("#new-statement").fill(CREATED_QUESTION.statement);
      await admin.getByRole("button", { name: "Create question" }).click();
      await expect(admin).toHaveURL(new RegExp(`/admin/questions/${CREATED_QUESTION.key}/config$`));
      // The Question has no questions/<key>/ directory: its whole instrument is
      // configured here — Materials, the harness system prompt and the Reference
      // Conversation — then executed as a validation replay.
      // Every section opens with exactly one one-line head (spec #63 wave 2c,
      // #107): the retired group-label-plus-rule band no longer duplicates the
      // panel's own title or adds a second rule, and the Scoring tab uses the same
      // head. Each assertion therefore finds the real section title exactly once.
      const workbenchPanel = admin.locator('[role="tabpanel"]');
      const retiredGroupHeads = ["Authoring", "Harness", "Validation content"];
      const tabHeadings: Record<string, string[]> = {
        Question: ["Question design"],
        Scoring: ["Scoring weights", "Rubric fields"],
        Agent: ["Agent configuration", "Limits"],
        Validation: ["Reference Conversation"],
      };
      for (const [tab, headings] of Object.entries(tabHeadings)) {
        await admin.getByRole("tab", { name: tab }).click();
        for (const retired of retiredGroupHeads) {
          await expect(workbenchPanel.getByText(retired, { exact: true })).toHaveCount(0);
        }
        for (const heading of headings) {
          await expect(workbenchPanel.getByRole("heading", { name: heading, exact: true })).toHaveCount(1);
        }
      }
      // #138: the Agent tab has one always-visible Limits section — Session token
      // limit first, then the character and file caps — with no hide/edit
      // disclosure, no separate Session limits section and no stale "Tool steps
      // (reserved)" row.
      await admin.getByRole("tab", { name: "Agent" }).click();
      const limitsSection = admin.locator("#limits");
      await expect(limitsSection.getByRole("heading", { name: "Limits", exact: true })).toBeVisible();
      await expect(admin.locator("#session-limits")).toHaveCount(0);
      await expect(admin.getByText("Tool steps (reserved)")).toHaveCount(0);
      await expect(admin.getByRole("button", { name: /Hide limits|output chars · edit/ })).toHaveCount(0);
      expect(
        await limitsSection
          .getByRole("spinbutton")
          .evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).id)),
      ).toEqual([
        "limit-maxSessionTokens",
        "limit-maxOutputChars",
        "limit-maxTurnInputChars",
        "limit-maxSubmissionChars",
        "limit-maxFileBytes",
        "limit-maxFilesPerSubmission",
      ]);
      await admin.getByRole("tab", { name: "Question" }).click();

      await admin.getByRole("button", { name: "Add text item" }).click();
      await admin.getByLabel("Material item 1 text").fill(CREATED_QUESTION.materials);
      // #127: Disclosure channels read in plain language, and the authored text
      // opens as the examinee's reading plate from a View text toggle.
      const materialsSection = admin.locator("#materials");
      // #138: the Materials heading is simply Materials; its item count stays.
      await expect(materialsSection.getByText("Materials", { exact: true })).toBeVisible();
      await expect(materialsSection.getByText(/ordered, disclosed items/)).toHaveCount(0);
      await expect(materialsSection.getByText(/^\d+ items?$/)).toBeVisible();
      await expect(materialsSection.getByText("Shown on problem screen", { exact: true })).toBeVisible();
      await expect(materialsSection.getByText("Downloadable", { exact: true })).toBeVisible();
      await expect(materialsSection.getByText("Sent to the Agent", { exact: true })).toBeVisible();
      await expect(materialsSection.getByText("Shown on screen", { exact: true })).toHaveCount(0);
      await expect(materialsSection.getByText("In Agent context", { exact: true })).toHaveCount(0);
      await expect(materialsSection.getByRole("button", { name: "View text", exact: true })).toBeVisible();
      await materialsSection.getByRole("button", { name: "View text", exact: true }).click();
      await expect(materialsSection.getByRole("button", { name: "Hide text", exact: true })).toBeVisible();
      await expect(
        materialsSection.locator('[data-material-preview="text"]', { hasText: CREATED_QUESTION.materials }).first(),
      ).toBeVisible();
      await admin.getByRole("tab", { name: "Agent" }).click();
      await admin.locator("#agent-system-prompt").fill(CREATED_QUESTION.systemPrompt);
      // The acceptance stack has no judge credential, so this created Question is
      // the documented no-instrument Conversation: the default catalogue is
      // removed and the certificate is structural-validation-only (a Question with
      // no rubric fields keeps the unscored path). The seeded instrumented
      // Conversation exercises the judge-backed certificate in the offline G11
      // suite instead.
      await admin.getByRole("tab", { name: "Scoring" }).click();
      // The Scoring tab opens with one-line heads and a draggable Dimension weight
      // ruler; its Rubric Field table expands to the full detailed editor, and the
      // documented default library adds a field with its authored defaults.
      await expect(admin.getByRole("heading", { name: "Scoring weights" })).toBeVisible();
      const weightChips = admin.locator(".weight-chip-pct");
      // Three scoring dimensions: Output, Prompt and Token Efficiency (#122).
      await expect(weightChips).toHaveCount(3);
      const beforeWeights = await weightChips.allTextContents();
      const boundary = admin.getByRole("slider", {
        name: /Adjust the boundary between Deliverable and Conversation/,
      });
      await boundary.focus();
      await admin.keyboard.press("ArrowRight");
      await expect(weightChips.first()).not.toHaveText(beforeWeights[0]);
      const weightTotal = await weightChips.evaluateAll((chips) =>
        chips.reduce((sum, chip) => sum + Number.parseFloat(chip.textContent ?? "0"), 0),
      );
      expect(weightTotal).toBe(100);

      await admin.locator(".rubric-field-toggle").first().click();
      const detailedLabel = admin.locator('.rubric-editor-row input[aria-label$="label"]');
      await expect(detailedLabel).toBeVisible();
      await detailedLabel.fill("Clarifies the goal before asking for work");
      // #126: the stored elicitation declaration reads as Applies to in the
      // expanded editor; the internal word is gone.
      await expect(admin.getByRole("columnheader", { name: "Applies to" }).first()).toBeVisible();
      await expect(admin.getByLabel(/applies to$/i).first()).toBeVisible();
      await expect(admin.getByText("Every task", { exact: true }).first()).toBeVisible();
      await expect(admin.getByText("Elicitation", { exact: true })).toHaveCount(0);
      await admin.locator(".rubric-field-toggle").first().click();

      await admin.getByRole("button", { name: /Browse defaults/ }).click();
      const libraryDialog = admin.getByRole("dialog", { name: "Default scoring options" });
      await expect(libraryDialog).toBeVisible();
      // #138: each row is a field name and its instruction — the dimension,
      // Applies-to and source-reference chips and the "In scoring" label are gone,
      // and the footer counts what is selected and what is not added.
      await expect(libraryDialog.getByText("In scoring", { exact: true })).toHaveCount(0);
      await expect(libraryDialog.getByText(/not in scoring/)).toHaveCount(0);
      await expect(libraryDialog.getByText(/not added/)).toBeVisible();
      // An already-added field shows a checked, disabled checkbox; a field that can
      // be added keeps the normal, enabled checkbox.
      const includedBox = libraryDialog.getByRole("checkbox", { checked: true, disabled: true }).first();
      await expect(includedBox).toBeChecked();
      await admin.getByLabel("Filter default scoring options").fill("example");
      const addableBox = libraryDialog.getByRole("checkbox", { disabled: false }).first();
      await expect(addableBox).not.toBeChecked();
      await addableBox.click();
      await admin.getByRole("button", { name: /^Add 1 field/ }).click();
      await expect(admin.getByRole("dialog", { name: "Default scoring options" })).toHaveCount(0);

      // #126: the Rubric Fields plate groups by dimension — Deliverable and
      // Conversation headings with their counts — and the flat-table view toggle
      // is gone, so removing every field means emptying both groups at once.
      await expect(admin.getByRole("group", { name: "Rubric field view" })).toHaveCount(0);
      await expect(admin.getByRole("heading", { name: "Deliverable", exact: true })).toBeVisible();
      await expect(admin.getByRole("heading", { name: "Conversation", exact: true })).toBeVisible();
      const removeField = admin.getByRole("button", { name: "Remove" });
      while ((await removeField.count()) > 0) await removeField.first().click();
      await expect(admin.getByRole("button", { name: "Remove" })).toHaveCount(0);
      await admin.getByRole("tab", { name: "Validation" }).click();
      // #130: the Reference Conversation is fully expanded — no collapse control and
      // no turn-count stamp — and Turns can be added, reordered and removed while
      // the typed text and labels travel with the Turn.
      const referenceConversation = admin.locator("#reference-conversation");
      await expect(referenceConversation.getByText(/^\d+ Turns?$/)).toHaveCount(0);
      await admin.getByRole("button", { name: "Add Turn" }).click();
      await admin.locator("#turn-input-0").fill(CREATED_QUESTION.referenceTurnInput);
      await admin.locator("#turn-label-0").fill("Opening");
      await expect(referenceConversation.getByRole("button", { name: "Move Turn 1 up" })).toBeDisabled();
      await admin.getByRole("button", { name: "Add Turn" }).click();
      await admin.locator("#turn-input-1").fill("A draft Turn to reorder.");
      await admin.locator("#turn-label-1").fill("Draft");
      await expect(referenceConversation.getByRole("button", { name: "Move Turn 2 down" })).toBeDisabled();
      await referenceConversation.getByRole("button", { name: "Move Turn 2 up" }).click();
      await expect(admin.locator("#turn-input-0")).toHaveValue("A draft Turn to reorder.");
      await expect(admin.locator("#turn-label-0")).toHaveValue("Draft");
      await expect(admin.locator("#turn-input-1")).toHaveValue(CREATED_QUESTION.referenceTurnInput);
      // Move it back to the end and remove it, so the saved replay matches the
      // committed acceptance fixtures.
      await referenceConversation.getByRole("button", { name: "Move Turn 1 down" }).click();
      await expect(admin.locator("#turn-input-0")).toHaveValue(CREATED_QUESTION.referenceTurnInput);
      await expect(admin.locator("#turn-input-1")).toHaveValue("A draft Turn to reorder.");
      await referenceConversation.getByRole("button", { name: "Remove" }).nth(1).click();
      await expect(admin.locator("#turn-input-1")).toHaveCount(0);
      // A single Turn is both first and last, so both move actions are disabled.
      await expect(referenceConversation.getByRole("button", { name: "Move Turn 1 up" })).toBeDisabled();
      await expect(referenceConversation.getByRole("button", { name: "Move Turn 1 down" })).toBeDisabled();
      await admin.locator("#reference-submission").fill(CREATED_QUESTION.referenceSubmission);
      await admin.getByRole("button", { name: "Save & validate" }).first().click();
      const createdValidation = admin.locator("#validation");
      await expect(createdValidation.getByText("Ready", { exact: true }).first()).toBeVisible({
        timeout: 120_000,
      });
    });

    await test.step("the employee takes the admin-created Question", async () => {
      await employee.goto("/employee");
      const createdRow = employee.getByRole("row", { name: CREATED_QUESTION.title }).first();
      await expect(createdRow).toBeVisible();
      await createdRow.getByRole("link", { name: "Start" }).click();
      await expect(employee).toHaveURL(new RegExp(`/employee/questions/${CREATED_QUESTION.key}$`));
    });

    await test.step("employee starts the Conversation and branches with streamed replies", async () => {
      await employee.goto("/employee");
      const readyRow = employee.getByRole("row", { name: CONVERSATION_TITLE }).first();
      await expect(readyRow).toBeVisible();
      await readyRow.getByRole("link", { name: "Start" }).click();
      await expect(employee).toHaveURL(new RegExp(`/employee/questions/${CONVERSATION_KEY}$`));
      await expect(employee.getByLabel("Your next Turn")).toBeEnabled();
      expect(eventStreamUrls.some((url) => url.includes("/events?after="))).toBe(true);

      holdNextTurn = true;
      await sendConversationTurn(employee, EMPLOYEE_TURNS.first, 1, { expectStreamingState: true });
      await sendConversationTurn(employee, EMPLOYEE_TURNS.second, 2);

      // Edit the first Turn: a retained sibling is created and the active path
      // moves to the new branch. The edit affordance is an icon button on the
      // examinee's own Turn, and an inline system message explains the branch.
      await employee.getByRole("button", { name: "Edit Turn 1" }).click();
      const composer = employee.getByLabel("Your next Turn");
      await expect(composer).toHaveValue(EMPLOYEE_TURNS.first);
      await composer.fill(EMPLOYEE_TURNS.editedFirst);
      await employee.getByRole("button", { name: "Resend", exact: true }).click();
      await expect(employee.getByText("Active path.", { exact: true })).toBeVisible();
      await expect(employee.getByText(/displaced Turn/)).toBeVisible();
      await expect(employee.getByText(FIXTURE_REPLY_MARKER)).toHaveCount(1);
      await expect(employee.getByText(EMPLOYEE_TURNS.editedFirst).first()).toBeVisible();

      // Continue from the edited path; only the active path is assessed.
      await sendConversationTurn(employee, EMPLOYEE_TURNS.third, 2);
    });

    await test.step("employee uploads an attachment, declares a text-plus-files Submission and finishes", async () => {
      await employee.getByLabel("Submission text").fill(SUBMISSION_TEXT);
      await employee
        .getByLabel("Attach files to the Submission")
        .setInputFiles({
          name: SUBMISSION_ATTACHMENT.name,
          mimeType: SUBMISSION_ATTACHMENT.mimeType,
          buffer: Buffer.from(SUBMISSION_ATTACHMENT.content, "utf8"),
        });
      await expect(employee.getByText(SUBMISSION_ATTACHMENT.name).first()).toBeVisible();

      await employee.getByRole("button", { name: "Finish & submit" }).click();
      // The finish is an inline system message; the Submission card becomes
      // read-only evidence and the composer closes.
      await expect(employee.getByText("Session finished")).toBeVisible();
      await expect(employee.getByText("Finished", { exact: true })).toBeVisible();
      await expect(employee.getByText("This Session is closed.")).toBeVisible();
      await expect(employee.getByText(SUBMISSION_TEXT).first()).toBeVisible();
      await expect(employee.getByText(SUBMISSION_ATTACHMENT.name).first()).toBeVisible();
      // The planned 55-second SSE rotation is never reported as a dropped
      // connection: no reconnect banner may appear during the journey.
      await expect(employee.getByText(/event stream dropped/i)).toHaveCount(0);
    });

    await test.step("the Attempt is stored unscored and shown as Not assessed", async () => {
      await employee.goto("/employee");
      await expect(employee.getByRole("heading", { name: "Your Attempts" })).toBeVisible();
      await expect(employee.getByText("Not assessed").first()).toBeVisible();
      await employee.getByRole("link", { name: "Evidence" }).first().click();
      await expect(employee).toHaveURL(/\/evidence\/\d+$/);
      employeeSessionId = employee.url().match(/\/evidence\/(\d+)/)?.[1] ?? null;
      expect(employeeSessionId).toBeTruthy();
      // The record opens on Overview and offers one section at a time. An
      // unscored Conversation has no Scoring section, only its evidence.
      await expect(employee.getByRole("tab", { name: "Overview" })).toHaveAttribute("aria-selected", "true");
      await expect(employee.getByRole("tab", { name: "Scoring" })).toHaveCount(0);
      await expect(employee.getByRole("tab", { name: "Deliverable" })).toBeVisible();
      await employee.getByRole("tab", { name: "Deliverable" }).click();
      await expect(employee).toHaveURL(/#deliverable$/);
      await expect(employee.getByText(SUBMISSION_TEXT).first()).toBeVisible();
      await expect(employee.getByText(SUBMISSION_ATTACHMENT.name).first()).toBeVisible();
    });

    await test.step("admin opens the stored Attempt's evidence", async () => {
      await admin.goto(`/admin/questions/${CONVERSATION_KEY}/evidence`);
      // #117: the evidence register and the plate speak for themselves — the
      // method subtitles are gone, while the audit provenance rows survive.
      await expect(admin.getByText(/Every stored Attempt is an immutable record/)).toHaveCount(0);
      const attemptRow = admin
        .getByRole("row", { name: new RegExp(`Session #${employeeSessionId}\\b`) })
        .first();
      await expect(attemptRow).toBeVisible();
      await attemptRow.getByRole("link", { name: "Evidence" }).click();
      await expect(admin).toHaveURL(new RegExp(`/evidence/${employeeSessionId}$`));
      // Provenance and frozen configuration live in the Session details section;
      // the page header owns Session state and the Preview disclosure.
      await admin.getByRole("tab", { name: "Session details" }).click();
      await expect(admin.getByText(EMPLOYEE_NAME).first()).toBeVisible();
      // #117: the panel's provenance-policy subtitle is gone; the audit rows stay.
      await expect(
        admin.getByText("The frozen configuration, harness and model identity behind the evidence."),
      ).toHaveCount(0);
      await expect(admin.getByText("Harness Profile", { exact: true })).toBeVisible();
      await admin.getByRole("tab", { name: "Deliverable" }).click();
      await expect(admin.getByText(SUBMISSION_TEXT).first()).toBeVisible();
      await expect(admin.getByText(SUBMISSION_ATTACHMENT.name).first()).toBeVisible();
    });

    await test.step("an admin reads file and image Material text from the workbench", async () => {
      // The depot Question is seeded with document files and a whiteboard photo.
      await admin.goto("/admin/questions/operations-depot-maintenance-schedule/config");
      const materials = admin.locator("#materials");
      // A file Material previews its stored extracted text on demand.
      const previewText = materials.getByRole("button", { name: "Preview text", exact: true }).first();
      await expect(previewText).toBeVisible();
      await previewText.click();
      await expect(materials.getByRole("button", { name: "Hide preview", exact: true }).first()).toBeVisible();
      await expect(materials.locator('[data-material-preview="extracted"]').first()).toBeVisible();
      // An image Material says it has no text rather than showing an empty preview.
      await expect(materials.getByText("This image has no text to preview.")).toBeVisible();
      // A seeded text Material reads as the examinee's plate too.
      const viewText = materials.getByRole("button", { name: "View text", exact: true }).first();
      await expect(viewText).toBeVisible();
      await viewText.click();
      await expect(materials.getByRole("button", { name: "Hide text", exact: true }).first()).toBeVisible();
    });
  } finally {
    await employeeContext.close();
    await adminContext.close();
  }
});
