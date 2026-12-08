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
} from "./acceptance-inputs";

/**
 * G5 — the pilot acceptance run (issue #26).
 *
 * One journey over the real compose stack in fixture mode:
 *
 *   admin login → admin Preview Run of the Conversation, confirmed and submitted
 *     through the same Submit conversation dialog, never becoming an Attempt
 *   → admin configuration edit drops Ready
 *   → employee account created by invite, signs in
 *   → the not-Ready Conversation is absent from the Ready list and unavailable by direct link
 *   → admin replays the Golden Script validation and Ready returns
 *   → employee takes the Conversation: streamed replies, branching by editing an
 *     earlier Turn, then confirms and submits the conversation (no typed Submission)
 *   → the Attempt is stored from the final Active-Path reply with its record
 *   → admin opens the stored Attempt's Session report.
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
  // #140: the composer's accessible name is the plain word Message.
  const composer = page.getByLabel("Message", { exact: true });
  await expect(composer).toBeEnabled();
  await composer.fill(input);
  await page.getByRole("button", { name: "Send", exact: true }).click();
  if (options.expectStreamingState) {
    // The surface shows the in-progress state while the Turn is being generated;
    // the reply itself arrives over the SSE Event tail (ADR-0020).
    await expect(page.getByText("Working", { exact: true })).toBeVisible();
    // #140: the composer stays editable and says that sending resumes.
    await expect(composer).toHaveAttribute(
      "placeholder",
      "You can keep typing — sending resumes when this reply finishes…",
    );
  }
  await expect(page.getByText(FIXTURE_REPLY_MARKER)).toHaveCount(repliesAfter);
}

test("pilot acceptance: admin preview and Ready replay, employee Conversation and Session report", async ({ browser }) => {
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
      // #162: the brief rail names the authored reference answer Expected output,
      // matching the Config View and New Question form.
      await expect(admin.getByText("Expected output", { exact: true })).toHaveCount(1);
      await expect(admin.getByText(/Desired answer/)).toHaveCount(0);
      // #140: the composer speaks the examinee's language. The seeded Conversation
      // has no Turn-file capability, so the file-less placeholder renders, and the
      // composer's accessible name is the plain word Message.
      const previewComposer = admin.getByLabel("Message", { exact: true });
      await expect(previewComposer).toBeEnabled();
      await expect(previewComposer).toHaveAttribute("placeholder", "Message the agent…");
      // #140: Session tokens read as a measure, not a string. The ring's accessible
      // name carries the numbers, and its tooltip — revealed on hover and on
      // keyboard focus — carries the exact used, limit and remaining figures.
      const tokenRing = admin.getByRole("img", { name: /^Session tokens:/ });
      await expect(tokenRing).toBeVisible();
      await expect(tokenRing).toHaveAccessibleName(/^Session tokens: 0 of [\d,]+ used \(0%\)\. /);
      const tokenTooltip = admin.getByRole("tooltip");
      await expect(tokenTooltip).toBeHidden();
      await tokenRing.hover();
      await expect(tokenTooltip).toBeVisible();
      await expect(tokenTooltip.getByText("Used", { exact: true })).toBeVisible();
      await expect(tokenTooltip.getByText("Session token limit", { exact: true })).toBeVisible();
      await expect(tokenTooltip.getByText("Remaining", { exact: true })).toBeVisible();
      await expect(tokenTooltip.getByText(/caps every Turn and every model call/)).toBeVisible();
      await admin.mouse.move(0, 0);
      await expect(tokenTooltip).toBeHidden();
      await tokenRing.focus();
      await expect(tokenTooltip).toBeVisible();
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

      // #143: the Preview Run uses the same confirm-and-submit flow as the
      // employee. The confirmation names what will be assessed; confirming closes
      // the Session without ever creating an Attempt.
      await admin.getByRole("button", { name: "Submit conversation" }).click();
      const previewDialog = admin.getByRole("dialog", { name: "Submit conversation" });
      await expect(previewDialog).toBeVisible();
      await expect(previewDialog.getByText(FIXTURE_REPLY_MARKER).first()).toBeVisible();
      await expect(previewDialog.getByText("No files were generated on the active path.")).toBeVisible();
      await expect(
        previewDialog.getByText(/The last reply and every Turn on the active path will be assessed/),
      ).toBeVisible();
      const [previewFinish] = await Promise.all([
        admin.waitForResponse(
          (response) => /\/api\/sessions\/\d+\/finish$/.test(response.url()) && response.request().method() === "POST",
        ),
        previewDialog.getByRole("button", { name: "Submit for evaluation" }).click(),
      ]);
      const previewSessionId = ((await previewFinish.json()) as { session: { id: number } }).session.id;
      await expect(admin.getByText("Session finished")).toBeVisible();
      await expect(admin.getByText("Conversation submitted")).toBeVisible();
      // The same Session's evidence proves it stayed a Preview with no Attempt.
      await admin.goto(`/sessions/${previewSessionId}`);
      await expect(admin.getByText("Preview, not an Attempt")).toBeVisible();
      await admin.getByRole("tab", { name: "Session details" }).click();
      await expect(admin.getByText("None — Preview Sessions never become Attempts")).toBeVisible();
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
      // #158: sampling values are engine-stored, not authored here, so an ordinary
      // Save must carry the stored values through unchanged (the seeded Question
      // stores reasoning effort "low").
      const workbenchResponse = await admin.request.get(
        `/api/admin/questions/${CONVERSATION_KEY}/configuration`,
      );
      expect(workbenchResponse.ok()).toBe(true);
      const workbench = (await workbenchResponse.json()) as {
        question?: { configuration?: { harness?: { model?: { reasoningEffort?: string } } } };
      };
      expect(workbench.question?.configuration?.harness?.model?.reasoningEffort).toBe("low");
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
      // #158: the Validation rail opens the right-hand column, so it carries no
      // rule above it (the modifier is applied to this panel only).
      await expect(admin.locator("#validation")).toHaveCSS("border-top-width", "0px");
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
      // #139: switching the dialog's sections must never write the URL hash.
      const urlBeforeReplay = admin.url();
      await replayTrigger.click();
      const replayDialog = admin.getByRole("dialog", { name: "Replay log" });
      await expect(replayDialog).toBeVisible();
      // The dialog is sectioned like the Session report — Overview, Transcript and
      // Scoring — and opens on Overview, which carries the dimension roll-up and
      // the judge identity.
      const overviewTab = replayDialog.getByRole("tab", { name: "Overview" });
      const transcriptTab = replayDialog.getByRole("tab", { name: "Transcript" });
      const scoringTab = replayDialog.getByRole("tab", { name: "Scoring" });
      await expect(overviewTab).toHaveAttribute("aria-selected", "true");
      await expect(replayDialog.getByRole("heading", { name: "Dimension scores" })).toBeVisible();
      await expect(replayDialog.getByRole("cell", { name: /Deliverable/ }).first()).toBeVisible();
      await expect(replayDialog.getByText(/^Judged by /)).toBeVisible();
      // #162: the reader does not need the judge protocol version.
      await expect(replayDialog.getByText(/protocol v/)).toHaveCount(0);
      // The stored replay interleaves each examinee Turn with the Agent reply; the
      // final Agent reply is the judged deliverable (#145), so there is no declared
      // submission entry. Read in the Transcript section only.
      await transcriptTab.click();
      await expect(transcriptTab).toHaveAttribute("aria-selected", "true");
      await expect(replayDialog.getByText("Examinee · Turn 1")).toBeVisible();
      await expect(replayDialog.getByText("Agent", { exact: true }).first()).toBeVisible();
      await expect(replayDialog.getByText("Examinee · Declared Submission")).toHaveCount(0);
      // Exactly one section is mounted and the URL hash never changes inside the dialog.
      await expect(replayDialog.getByRole("heading", { name: "Dimension scores" })).toHaveCount(0);
      expect(admin.url()).toBe(urlBeforeReplay);
      // Keyboard: End/Home and Left/Right move the tab set.
      await transcriptTab.focus();
      await admin.keyboard.press("End");
      await expect(scoringTab).toHaveAttribute("aria-selected", "true");
      await expect(replayDialog.getByRole("heading", { name: "Deliverable field evidence" })).toBeVisible();
      await admin.keyboard.press("Home");
      await expect(overviewTab).toHaveAttribute("aria-selected", "true");
      await admin.keyboard.press("ArrowRight");
      await expect(transcriptTab).toHaveAttribute("aria-selected", "true");
      // The section change is announced politely to assistive technology.
      await expect(replayDialog.locator('[aria-live="polite"]')).toHaveText(/Section 2 of 3: Transcript/);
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
      // #158: sampling values are engine-stored, not authored here any more.
      await expect(admin.getByText("Advanced sampling")).toHaveCount(0);
      await expect(admin.locator("#agent-top-p")).toHaveCount(0);
      await expect(admin.locator("#agent-reasoning")).toHaveCount(0);
      // #159: an identifier chip previews, on hover and on keyboard focus, the
      // exact content it would insert — and clicking still inserts it.
      const systemPrompt = admin.locator("#agent-system-prompt");
      const contextChip = admin.getByRole("button", { name: "{{questionContext}}", exact: true });
      await contextChip.hover();
      const chipPreview = admin.getByRole("group", { name: "Preview of {{questionContext}}" });
      await expect(chipPreview).toBeVisible();
      // It previews the actual inserted content, not just the identifier name.
      await expect(chipPreview).toContainText("Use the account notes the agent receives");
      const previewBody = chipPreview.getByLabel("Content inserted by {{questionContext}}");
      await expect(previewBody).toHaveCSS("overflow-y", "auto");
      await admin.keyboard.press("Escape");
      await expect(chipPreview).toBeHidden();
      // A keyboard reader can move focus into the scrollable body and back out.
      await contextChip.focus();
      await expect(chipPreview).toBeVisible();
      await previewBody.focus();
      await expect(previewBody).toBeFocused();
      await admin.keyboard.press("Escape");
      await expect(chipPreview).toBeHidden();
      await expect(contextChip).toBeFocused();
      await contextChip.click();
      await expect(systemPrompt).toHaveValue(/\{\{questionContext\}\}$/);
      const limitsSection = admin.locator("#limits");
      await expect(limitsSection.getByRole("heading", { name: "Limits", exact: true })).toBeVisible();
      await expect(admin.locator("#session-limits")).toHaveCount(0);
      await expect(admin.getByText("Tool steps (reserved)")).toHaveCount(0);
      await expect(admin.getByRole("button", { name: /Hide limits|output chars · edit/ })).toHaveCount(0);
      // #144: both authored token numbers lead the section, side by side — the
      // Session token limit (the hard cap) then the Goal token usage (the scoring
      // target) — each with the one line that keeps a cap and a target apart.
      const sessionTokenLimit = limitsSection.getByLabel("Session token limit", { exact: true });
      const goalTokenUsage = limitsSection.getByLabel("Goal token usage", { exact: true });
      await expect(sessionTokenLimit).toBeVisible();
      await expect(goalTokenUsage).toBeVisible();
      await expect(
        limitsSection.getByText("Caps the whole Session, hidden reasoning included", { exact: true }),
      ).toBeVisible();
      await expect(
        limitsSection.getByText("Token Efficiency is scored against this target; it never blocks the Session", {
          exact: true,
        }),
      ).toBeVisible();
      expect(
        await limitsSection
          .getByRole("spinbutton")
          .evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).id)),
      ).toEqual([
        "limit-maxSessionTokens",
        "limit-goalSessionTokens",
        "limit-maxOutputChars",
        "limit-maxTurnInputChars",
        "limit-maxSubmissionChars",
        "limit-maxFileBytes",
        "limit-maxFilesPerSubmission",
      ]);
      // A Question with no recorded goal shows the resolved goal — its Session
      // token limit — rather than a blank field.
      await expect(sessionTokenLimit).toHaveValue("100000");
      await expect(goalTokenUsage).toHaveValue("100000");

      // #144: a goal above the Session token limit is refused beside the save
      // actions, with both numbers, and nothing is sent. Reopening proves the
      // refused save stored nothing and both values restore.
      await goalTokenUsage.fill("150000");
      await admin.getByRole("button", { name: "Save", exact: true }).click();
      const goalRefusal = admin.getByRole("alert").filter({ hasText: /must not exceed/ });
      await expect(goalRefusal).toBeVisible();
      // The reason names both numbers; the group separators follow the browser
      // locale, so pin the copy rather than one locale's formatting.
      await expect(goalRefusal).toContainText(
        /Goal token usage \(150[,.\s]?000\) must not exceed the Session token limit \(100[,.\s]?000\)\./,
      );
      await admin.reload();
      await admin.getByRole("tab", { name: "Agent" }).click();
      await expect(limitsSection.getByLabel("Session token limit", { exact: true })).toHaveValue("100000");
      await expect(limitsSection.getByLabel("Goal token usage", { exact: true })).toHaveValue("100000");

      // Both numbers restore from the saved configuration when the workbench is
      // reopened, and Reset to defaults returns the authorable numbers to the
      // defaults and leaves the Question with no explicit goal at the limit.
      await limitsSection.getByLabel("Goal token usage", { exact: true }).fill("90000");
      await admin.getByRole("button", { name: "Save", exact: true }).click();
      await expect(admin.getByRole("status").filter({ hasText: /Saved/ })).toBeVisible();
      await admin.reload();
      await admin.getByRole("tab", { name: "Agent" }).click();
      await expect(limitsSection.getByLabel("Session token limit", { exact: true })).toHaveValue("100000");
      await expect(limitsSection.getByLabel("Goal token usage", { exact: true })).toHaveValue("90000");
      await limitsSection.getByRole("button", { name: "Reset to defaults" }).click();
      await expect(limitsSection.getByLabel("Session token limit", { exact: true })).toHaveValue("100000");
      await expect(limitsSection.getByLabel("Goal token usage", { exact: true })).toHaveValue("100000");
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

      // #139: the rubric groups are read one at a time through the shared section
      // switcher — Deliverable and Conversation with their field counts, the first
      // group default. The weights ruler above is unaffected by a switch.
      const deliverableGroup = admin.getByRole("tab", { name: /^Deliverable \d+$/ });
      const conversationGroup = admin.getByRole("tab", { name: /^Conversation \d+$/ });
      await expect(deliverableGroup).toHaveAttribute("aria-selected", "true");
      await expect(conversationGroup).toHaveAttribute("aria-selected", "false");
      // Only the active group's fields, empty state and "Add blank field" action render.
      await expect(admin.getByText("States the required facts and figures")).toBeVisible();
      await expect(admin.getByText("Clarifies the goal before asking for work")).toHaveCount(0);
      await expect(admin.getByRole("button", { name: "Add blank deliverable field" })).toBeVisible();
      await expect(admin.getByRole("button", { name: "Add blank conversation field" })).toHaveCount(0);
      const weightsAtSwitch = await weightChips.allTextContents();
      await conversationGroup.click();
      await expect(conversationGroup).toHaveAttribute("aria-selected", "true");
      await expect(admin.getByText("Clarifies the goal before asking for work")).toBeVisible();
      await expect(admin.getByText("States the required facts and figures")).toHaveCount(0);
      await expect(admin.getByRole("button", { name: "Add blank conversation field" })).toBeVisible();
      await expect(admin.getByRole("button", { name: "Add blank deliverable field" })).toHaveCount(0);
      // The bounded weight ruler is untouched by the section switch.
      await expect(weightChips).toHaveText(weightsAtSwitch);
      await deliverableGroup.click();
      await expect(deliverableGroup).toHaveAttribute("aria-selected", "true");

      await admin.locator(".rubric-field-toggle").first().click();
      const detailedLabel = admin.locator('.rubric-editor-row input[aria-label$="label"]');
      await expect(detailedLabel).toBeVisible();
      await detailedLabel.fill("Clarifies the goal before asking for work");
      // #139: an unsaved field edit survives switching groups and coming back.
      await conversationGroup.click();
      await expect(detailedLabel).toHaveCount(0);
      await deliverableGroup.click();
      await expect(admin.locator('.rubric-editor-row input[aria-label$="label"]')).toHaveValue(
        "Clarifies the goal before asking for work",
      );
      // #164: the retired Applies-to declaration is gone from both the summary
      // columns and the expanded editor; every configured field is required.
      await expect(admin.getByRole("columnheader", { name: "Applies to" })).toHaveCount(0);
      await expect(admin.getByLabel(/applies to$/i)).toHaveCount(0);
      await expect(admin.getByText("Every task", { exact: true })).toHaveCount(0);
      await expect(admin.getByText("When the task calls for it", { exact: true })).toHaveCount(0);
      await admin.locator(".rubric-field-toggle").first().click();

      await admin.getByRole("button", { name: /Browse defaults/ }).click();
      const libraryDialog = admin.getByRole("dialog", { name: "Default scoring options" });
      await expect(libraryDialog).toBeVisible();
      // #138: each row is a field name and its instruction — the dimension and
      // source-reference chips and the "In scoring" label are gone, and the footer
      // counts what is selected and what is not added.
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

      // #139: each rubric section is read — and emptied — on its own; the tabs
      // carry their field counts, and the flat-table view toggle stays gone.
      await expect(admin.getByRole("group", { name: "Rubric field view" })).toHaveCount(0);
      for (const group of [deliverableGroup, conversationGroup]) {
        await group.click();
        const removeField = admin.getByRole("button", { name: "Remove" });
        while ((await removeField.count()) > 0) await removeField.first().click();
        await expect(admin.getByRole("button", { name: "Remove" })).toHaveCount(0);
      }
      // The counts update live as the groups empty.
      await expect(admin.getByRole("tab", { name: "Deliverable 0" })).toBeVisible();
      await expect(admin.getByRole("tab", { name: "Conversation 0" })).toBeVisible();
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
      // #145: no declared Submission field on the Validation surface.
      await expect(admin.locator("#reference-submission")).toHaveCount(0);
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
      await expect(employee.getByLabel("Message", { exact: true })).toBeEnabled();
      expect(eventStreamUrls.some((url) => url.includes("/events?after="))).toBe(true);

      holdNextTurn = true;
      await sendConversationTurn(employee, EMPLOYEE_TURNS.first, 1, { expectStreamingState: true });
      await sendConversationTurn(employee, EMPLOYEE_TURNS.second, 2);

      // Edit the first Turn: a retained sibling is created and the active path
      // moves to the new branch. The edit affordance is an icon button on the
      // examinee's own Turn, and an inline system message explains the branch.
      await employee.getByRole("button", { name: "Edit Turn 1" }).click();
      const composer = employee.getByLabel("Message", { exact: true });
      // #140: editing an earlier message states what sending will do.
      await expect(composer).toHaveAttribute("placeholder", "Edit your message and resend…");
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

    await test.step("employee confirms and submits the conversation", async () => {
      // #143: there is no Submission editor. The rail offers one Submit
      // conversation card; its action opens the shared confirmation Dialog.
      const submitTrigger = employee.getByRole("button", { name: "Submit conversation" });
      await expect(submitTrigger).toBeVisible();
      await submitTrigger.click();
      const submitDialog = employee.getByRole("dialog", { name: "Submit conversation" });
      await expect(submitDialog).toBeVisible();
      // The dialog shows the final Active-Path reply, the generated files that
      // will be attached (none for this Question) and what will be assessed.
      await expect(submitDialog.getByText(FIXTURE_REPLY_MARKER).first()).toBeVisible();
      await expect(submitDialog.getByText("No files were generated on the active path.")).toBeVisible();
      await expect(
        submitDialog.getByText(/The last reply and every Turn on the active path will be assessed/),
      ).toBeVisible();
      // Cancelling is reversible and returns focus to the trigger.
      await submitDialog.getByRole("button", { name: "Cancel" }).click();
      await expect(submitDialog).toHaveCount(0);
      await expect(submitTrigger).toBeFocused();
      // Reopen and confirm: finishing needs at least one Turn and nothing else.
      await submitTrigger.click();
      await expect(submitDialog).toBeVisible();
      await submitDialog.getByRole("button", { name: "Submit for evaluation" }).click();
      // The conversation is read-only: inline finish message, the card renders the
      // stored record, and the composer closes.
      await expect(employee.getByText("Session finished")).toBeVisible();
      await expect(employee.getByText("Finished", { exact: true })).toBeVisible();
      await expect(employee.getByText("This Session is closed.")).toBeVisible();
      const submittedCard = employee.getByRole("region", { name: "Conversation submitted" });
      await expect(submittedCard).toBeVisible();
      await expect(submittedCard.getByText(/the final reply and the Active-Path Turns/i)).toBeVisible();
      await expect(submitDialog).toHaveCount(0);
      // The planned 55-second SSE rotation is never reported as a dropped
      // connection: no reconnect banner may appear during the journey.
      await expect(employee.getByText(/event stream dropped/i)).toHaveCount(0);
    });

    await test.step("the Attempt is stored unscored and shown as Not assessed", async () => {
      await employee.goto("/employee");
      await expect(employee.getByRole("heading", { name: "Your Attempts" })).toBeVisible();
      await expect(employee.getByText("Not assessed").first()).toBeVisible();
      await employee.getByRole("link", { name: "Report" }).first().click();
      await expect(employee).toHaveURL(/\/sessions\/\d+$/);
      employeeSessionId = employee.url().match(/\/sessions\/(\d+)/)?.[1] ?? null;
      expect(employeeSessionId).toBeTruthy();
      // The record opens on Overview and offers one section at a time. An
      // unscored Conversation has no Scoring section, only its evidence.
      await expect(employee.getByRole("tab", { name: "Overview" })).toHaveAttribute("aria-selected", "true");
      await expect(employee.getByRole("tab", { name: "Scoring" })).toHaveCount(0);
      await expect(employee.getByRole("tab", { name: "Deliverable" })).toBeVisible();
      await employee.getByRole("tab", { name: "Deliverable" }).click();
      await expect(employee).toHaveURL(/#deliverable$/);
      // #143: the Deliverable section shows the confirmed final response and the
      // files the Agent generated on the Active Path; there is no typed Submission.
      await expect(employee.getByText("Confirmed final response")).toBeVisible();
      await expect(employee.getByText(FIXTURE_REPLY_MARKER).first()).toBeVisible();
      await expect(employee.getByText("No files were generated on the Active Path.")).toBeVisible();
    });

    await test.step("admin opens the stored Attempt's Session report", async () => {
      await admin.goto(`/admin/questions/${CONVERSATION_KEY}/sessions`);
      // #117: the Session register and the report speak for themselves — the
      // method subtitles are gone, while the operational facts survive.
      await expect(admin.getByText(/Every stored Attempt is an immutable record/)).toHaveCount(0);
      // #160: the register prints no internal ids and no explainer footer; the
      // just-finished Attempt is the newest employee row.
      await expect(admin.getByRole("columnheader", { name: "Attempt", exact: true })).toHaveCount(0);
      await expect(admin.getByText(/Session #\d+/)).toHaveCount(0);
      await expect(admin.getByText(/An instrumented Conversation Attempt is scored/)).toHaveCount(0);
      const attemptRow = admin
        .getByRole("row", { name: new RegExp(EMPLOYEE_NAME) })
        .first();
      await expect(attemptRow).toBeVisible();
      await attemptRow.getByRole("link", { name: "Report" }).click();
      await expect(admin).toHaveURL(new RegExp(`/sessions/${employeeSessionId}$`));
      // #141: the report stops reading like debug output — no Overview guardrail
      // count, no Session-tokens hint, no separate Checks/Refused attempts sections,
      // no closing read-only restatement and no footer that repeats it.
      await expect(admin.getByText("Guardrail verdicts")).toHaveCount(0);
      await expect(admin.getByText("every Turn, including displaced branches")).toHaveCount(0);
      await expect(admin.getByRole("tab", { name: "Checks" })).toHaveCount(0);
      await expect(admin.getByRole("tab", { name: "Refused attempts" })).toHaveCount(0);
      await expect(admin.getByText("Read-only report")).toHaveCount(0);
      await expect(admin.getByText("Preview Sessions are never Attempts and never enter analytics")).toHaveCount(0);
      // The Transcript hides the Tool-call and Skill-invocation debug rows (the data
      // stays recorded) and never renders the routine Allowed verdicts. Turn
      // Artifacts remain.
      await admin.getByRole("tab", { name: "Transcript" }).click();
      await expect(admin.getByText("Tool calls")).toHaveCount(0);
      await expect(admin.getByText("Skill invocations")).toHaveCount(0);
      await expect(admin.getByText("Allowed", { exact: true })).toHaveCount(0);
      // The Deliverable subtitle is retired; the section title carries the meaning.
      await admin.getByRole("tab", { name: "Deliverable" }).click();
      await expect(admin.getByText("The Submission stored at finish")).toHaveCount(0);
      // #161: Session details holds only the operational facts — the page header
      // owns Session state and the Preview disclosure.
      await admin.getByRole("tab", { name: "Session details" }).click();
      await expect(admin.getByText(EMPLOYEE_NAME).first()).toBeVisible();
      await expect(admin.getByText("Provider model", { exact: true })).toBeVisible();
      for (const removed of [
        "Configuration",
        "Harness Profile",
        "Live Test Case",
        "Effective prompt",
        "Config hash",
        "Material hash",
        "Materials seen",
      ]) {
        await expect(admin.getByText(removed, { exact: true })).toHaveCount(0);
      }
      await expect(admin.getByText(/Session #\d+/)).toHaveCount(0);
      await admin.getByRole("tab", { name: "Deliverable" }).click();
      await expect(admin.getByText("Confirmed final response")).toBeVisible();
      await expect(admin.getByText(FIXTURE_REPLY_MARKER).first()).toBeVisible();
      await expect(admin.getByText("No files were generated on the Active Path.")).toBeVisible();
    });

    await test.step("the retired Evidence addresses redirect and keep their deep links", async () => {
      // #148/#149: the old addresses permanently redirect to the Session report and
      // the Session register, and a namespaced section hash written before the rename
      // still opens the section it named.
      await admin.goto(`/evidence/${employeeSessionId}`);
      await expect(admin).toHaveURL(new RegExp(`/sessions/${employeeSessionId}$`));
      await admin.goto(`/admin/questions/${CONVERSATION_KEY}/evidence`);
      await expect(admin).toHaveURL(new RegExp(`/admin/questions/${CONVERSATION_KEY}/sessions$`));
      await admin.goto(`/sessions/${employeeSessionId}#evidence-transcript`);
      await expect(admin.getByRole("tab", { name: "Transcript" })).toHaveAttribute("aria-selected", "true");
    });

    await test.step("a seeded Attempt reads its guardrail warning inline in the Transcript", async () => {
      // #141: the seeded pre-instrument Attempts carry a recorded duplicate-Submission
      // advisory warning. The oldest row is a seeded Attempt; the warning reads inline
      // in the Transcript where the record put it, not in a separate Checks table, and
      // its human-readable rule copy replaces the raw rule token.
      await admin.goto(`/admin/questions/${CONVERSATION_KEY}/sessions`);
      const attemptRows = admin.locator('section[aria-label="Employee Attempts"] tbody tr');
      await attemptRows.last().getByRole("link", { name: "Report" }).click();
      await expect(admin).toHaveURL(/\/sessions\/\d+$/);
      await expect(admin.getByRole("tab", { name: "Checks" })).toHaveCount(0);
      await expect(admin.getByRole("tab", { name: "Refused attempts" })).toHaveCount(0);
      await admin.getByRole("tab", { name: "Transcript" }).click();
      await expect(admin.getByText("Warned", { exact: true }).first()).toBeVisible();
      await expect(admin.getByText("Duplicate submission", { exact: true }).first()).toBeVisible();
      await expect(admin.getByText("Allowed", { exact: true })).toHaveCount(0);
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
