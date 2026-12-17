import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import {
  arrangeOrderingByKeyboard,
  createOwnedOrderingQuestion,
  dragOrderingFirstItemToEnd,
  expectOrderingScrambled,
  orderingTexts,
} from "./support/owned-questions";
import { expectAnswerKeyReport } from "./support/answer-key-report";
import { expectSimpleAnswerKeySurface } from "./support/answer-key-session";

/**
 * Browser coverage for the **Ordering** Question Type and browser journey (#401,
 * #402, #403, #404, #405).
 *
 * The pilot seed now carries one Ordering Question and its demo Attempts, but
 * this spec creates its own two-Question answer-key Assessment so the journey is
 * self-contained and does not mutate the seeded Ordering history:
 *
 *   admin invites a fresh IT employee → creates an Assessment → authors an
 *     Ordering Question inside it through the builder and config workbench
 *     (Question design, the four authored item texts and the Rationale) → saves
 *     and reaches Ready from the answer key (no pipeline validation) → adds a
 *     second Ordering Question via the same create seam and publishes the
 *     two-Question Assessment for the named employee
 *   → admin previews the first Ordering Question: the items are scrambled and
 *     never in answer-key order, the key is not in the page before submission,
 *     keyboard reorder sets the arrangement, and the Preview result shows the
 *     Answer-key plate; the Preview Run's Session report shows the same plate
 *   → the employee enters Question 1 of 2; the items are scrambled; the first
 *     item is dragged to the end (grip drag) and the arrangement is then sorted
 *     to the answer key with the keyboard fallback (Alt + Arrow); Next saves the
 *     answer with no per-Question score; Previous reopens the saved arrangement
 *     in the submitted order, not a fresh scramble; Next returns to Question 2
 *   → an untouched Ordering scramble skips (no Session record, still unanswered);
 *     touching Question 2's arrangement saves it as the wrong order on the next
 *     arrow move; with every Question answered the one Submit assessment proceeds
 *     directly and opens the consolidated Assessment report: score 50 (100 + 0),
 *     composition Ordering: 2, the one-card answer-key report (the Emerging label
 *     with all four definitions, the peer fallback below the wheel and the three
 *     Foundational AI Skills Next steps)
 *   → the admin Session reports for both Ordering Sessions show the Answer-key
 *     plate: the exact-order match for Question 1 and the mismatch for Question 2
 *     (with the optional Rationale).
 *
 * The Item order is the answer key (#401). The employee-facing list presents the
 * authored items in a stable server-side scramble, numbered 1..N and never with
 * key labels; a pure reorder is a changed answer, and a submitted answer is
 * stored as an ordered list of item ids and scored only at Submit assessment.
 */

const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL?.trim() || "admin@hk.pwc.com";
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD || "admin";

const EMPLOYEE_NAME = "Ordering Journey Examiner";
const EMPLOYEE_PASSWORD = "ordering-journey-password";
const EMPLOYEE_JOB_TITLE = "Senior Consultant";
const EMPLOYEE_FUNCTION = "IT";
const EMPLOYEE_DEPARTMENT = "IT Service Desk";

const QUESTION_TITLE = "New Ordering question";
const ITEM_TEXTS = [
  "Contain the account: disable sign-in and revoke active sessions.",
  "Confirm the scope: review sign-in and audit logs for every affected account.",
  "Eradicate the cause: remove the unauthorised access and close the exploited path.",
  "Recover and verify: restore normal access and confirm no further activity.",
];
const RATIONALE =
  "Contain first so the attacker cannot keep acting; then confirm scope, eradicate, recover and report.";
const SECOND_ITEMS = [
  "Triage the ticket and confirm the customer's identity.",
  "Reproduce the fault in the test tenant.",
  "Apply the fix and note the change.",
  "Confirm the customer's issue is resolved.",
];

test.use({ viewport: { width: 1440, height: 950 } });

async function signIn(page: Page, email: string, password: string, landing: RegExp): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(landing, { timeout: 120_000 });
}

test("Ordering: admin authoring, Ready/publish, preview answer key, employee scramble/reorder/save/resume/Submit and report", async ({
  browser,
}) => {
  test.setTimeout(900_000);
  const baseURL = test.info().project.use.baseURL;
  const adminContext = await browser.newContext({ baseURL });
  const admin = await adminContext.newPage();
  const employeeContext = await browser.newContext({ baseURL });
  const employee = await employeeContext.newPage();
  const stamp = `${Date.now()}.${Math.random().toString(16).slice(2, 8)}`;
  const employeeEmail = `ordering-journey.${stamp}@hk.pwc.com`;
  const assessmentName = `Ordering journey ${stamp}`;
  const secondTitle = `Ordering second ${stamp}`;
  let assessmentId = 0;
  let orderingKey = "";
  let secondKey = "";

  try {
    await test.step("admin invites a fresh IT employee", async () => {
      await signIn(admin, ADMIN_EMAIL, ADMIN_PASSWORD, /\/admin\/dashboard$/);
      await admin.goto("/admin/people");
      await admin.getByRole("button", { name: "New account", exact: true }).click();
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
      await employee.goto(inviteUrl!);
      await employee.locator('input[name="password"]').fill(EMPLOYEE_PASSWORD);
      await employee.locator('input[name="confirm"]').fill(EMPLOYEE_PASSWORD);
      await employee.getByRole("button", { name: "Set password" }).click();
      await expect(employee).toHaveURL(/\/login\?invited=1/);
      await signIn(employee, employeeEmail, EMPLOYEE_PASSWORD, /\/employee$/);
    });

    await test.step("admin authors an Ordering Question inside a new Assessment and reaches Ready", async () => {
      await admin.goto("/admin/assessments/new");
      await expect(admin.getByRole("heading", { name: "New assessment", exact: true })).toBeVisible();
      await admin.getByLabel("Name").fill(assessmentName);
      await admin.getByRole("button", { name: "Create assessment" }).click();
      await expect(admin).toHaveURL(/\/admin\/assessments\/\d+\?section=details/);
      assessmentId = Number(new URL(admin.url()).pathname.split("/").pop());
      expect(Number.isInteger(assessmentId) && assessmentId > 0).toBe(true);

      const sections = admin.getByRole("tablist", { name: "Assessment sections" });
      await sections.getByRole("tab", { name: "Questions", exact: true }).click();
      await admin.getByLabel("New question type").selectOption("ordering");
      await admin.getByRole("button", { name: "New question", exact: true }).click();
      await admin.waitForURL(/\/admin\/questions\/[^/]+\/config/, { timeout: 120_000 });
      orderingKey = admin.url().match(/\/admin\/questions\/([^/]+)\/config/)?.[1] ?? "";
      expect(orderingKey).not.toBe("");

      // The initial Ordering Question has default empty items and says exactly
      // what is missing; no Validation run is available or needed.
      await expect(admin.getByRole("heading", { name: QUESTION_TITLE, exact: true })).toBeVisible();
      await expect(admin.getByRole("list", { name: "Ordering items in answer-key order" })).toBeVisible();
      await expect(
        admin.locator("#ordering-items").getByText(/Ordering item 1 is empty — add its text or remove the item\./),
      ).toBeVisible();
      await expect(admin.locator("#validation").getByText("Not ready", { exact: true })).toBeVisible();
      await expect(admin.getByText("No pipeline validation applies to answer-key scoring.")).toBeVisible();
      await expect(admin.getByRole("button", { name: "Save & validate" })).toHaveCount(0);

      // Question design: the problem statement (Expected output stays empty; the
      // answer-key surface shows no Expected output either way, #422).
      await admin.getByRole("tab", { name: "Question design", exact: true }).click();
      await admin
        .getByRole("textbox", { name: "Problem statement", exact: true })
        .fill(
          "A suspicious sign-in has been reported on a colleague's account. Arrange the four incident response steps in the correct order, from first to last.",
        );

      // Ordering items: `A suspicious sign-in...`'s four authored items top to bottom
      // are the answer key; Rationale is optional and shown after answering.
      await admin.getByRole("tab", { name: "Ordering items", exact: true }).click();
      for (const [index, text] of ITEM_TEXTS.entries()) {
        await admin.getByLabel(`Item ${index + 1} text`, { exact: true }).fill(text);
      }
      await admin.getByRole("textbox", { name: "Rationale", exact: true }).fill(RATIONALE);
      await expect(admin.locator("#ordering-items").getByText(/Ordering item 1 is empty/)).toHaveCount(0);
      await Promise.all([
        admin.waitForResponse(
          (response) =>
            response.url().includes(`/questions/${orderingKey}/configuration`) &&
            response.request().method() === "PUT",
        ),
        admin.getByRole("button", { name: "Save", exact: true }).first().click(),
      ]);
      await expect(admin.locator("#validation").getByText("Ready", { exact: true })).toBeVisible({
        timeout: 30_000,
      });
      await expect(admin.getByRole("link", { name: "Open examinee view" })).toBeVisible();

      // The authored item texts round-trip in their answer-key order and the
      // Rationale is saved beside them.
      await admin.goto(`/admin/questions/${orderingKey}/config`);
      await admin.getByRole("tab", { name: "Ordering items", exact: true }).click();
      for (const [index, text] of ITEM_TEXTS.entries()) {
        await expect(admin.getByLabel(`Item ${index + 1} text`, { exact: true })).toHaveValue(text);
      }
      await expect(admin.getByRole("textbox", { name: "Rationale", exact: true })).toHaveValue(RATIONALE);
    });

    await test.step("admin adds the second Ordering Question and publishes the two-Question Assessment for the employee", async () => {
      await admin.goto(`/admin/assessments/${assessmentId}`);
      const sections = admin.getByRole("tablist", { name: "Assessment sections" });
      await sections.getByRole("tab", { name: "Questions", exact: true }).click();
      secondKey = await createOwnedOrderingQuestion(admin, {
        assessmentId,
        title: secondTitle,
        items: SECOND_ITEMS,
      });
      expect(secondKey).not.toBe(orderingKey);
      await admin.reload();
      await admin
        .getByRole("tablist", { name: "Assessment sections" })
        .getByRole("tab", { name: "Questions", exact: true })
        .click();
      const ordered = admin.getByRole("list", { name: "Ordered Questions" }).getByRole("listitem");
      await expect(ordered).toHaveCount(2);
      await expect(ordered.nth(0)).toContainText(QUESTION_TITLE);
      await expect(ordered.nth(1)).toContainText(secondTitle);
      await admin.getByRole("button", { name: "Save draft" }).first().click();
      await expect(admin.getByText("Saved just now")).toBeVisible();

      await sections.getByRole("tab", { name: "Examinees", exact: true }).click();
      await admin.getByLabel("Search the directory").fill(employeeEmail);
      const searchResult = admin
        .getByRole("list", { name: "Search results" })
        .getByRole("listitem")
        .filter({ hasText: employeeEmail })
        .first();
      await expect(searchResult).toBeVisible();
      await searchResult.getByRole("button", { name: "Add", exact: true }).click();
      await expect(
        admin.getByRole("list", { name: "Named Examinees" }).getByRole("listitem"),
      ).toHaveCount(1);
      await admin.getByRole("button", { name: "Save draft" }).first().click();
      await expect(admin.getByText("Saved just now")).toBeVisible();

      await sections.getByRole("tab", { name: "Publish", exact: true }).click();
      await admin.getByRole("button", { name: "Publish assessment" }).click();
      await expect(admin.getByText(/Published as version/)).toBeVisible({ timeout: 30_000 });
    });

    await test.step("admin Preview of the Ordering Question shows the scrambled items and the Answer-key plate", async () => {
      await admin.goto(`/admin/questions/${orderingKey}/examinee`);
      await expect(admin.getByRole("heading", { name: QUESTION_TITLE, exact: true })).toBeVisible();
      await expectSimpleAnswerKeySurface(admin);
      await expectOrderingScrambled(admin, ITEM_TEXTS);
      // The key is not shown or implied before submission: no Answer-key plate and
      // no key order in the response list.
      await expect(admin.getByRole("heading", { name: "Answer key", exact: true })).toHaveCount(0);
      await expect(admin.getByText("Rationale", { exact: true })).toHaveCount(0);
      await arrangeOrderingByKeyboard(admin, ITEM_TEXTS);
      await admin.getByRole("button", { name: "Submit & evaluate" }).click();
      await expect(admin.getByRole("heading", { name: "Answer key", exact: true })).toBeVisible({
        timeout: 60_000,
      });
      await expect(admin.getByText("Exact order match", { exact: true })).toBeVisible();
      await expect(
        admin.getByRole("region", { name: "Ordering answer key" }).getByText("Submitted order", { exact: true }),
      ).toBeVisible();
      await expect(admin.getByText("Correct position", { exact: true })).toHaveCount(ITEM_TEXTS.length);
      await expect(
        admin.getByRole("region", { name: "Ordering answer key" }).getByText(RATIONALE, { exact: true }),
      ).toBeVisible();

      // The Preview Run's admin Session report renders the same Answer-key plate.
      await admin.goto(`/admin/questions/${orderingKey}/sessions`);
      const previews = admin.locator('section[aria-label="Preview Runs"]');
      await expect(previews.locator("tbody tr")).toHaveCount(1);
      await previews.getByRole("link", { name: /^Open report for / }).click();
      await expect(admin).toHaveURL(/\/sessions\/\d+$/);
      await expect(admin.getByRole("heading", { name: "Answer key", exact: true })).toBeVisible();
      await expect(admin.getByText("Exact order match", { exact: true })).toBeVisible();
      await expect(
        admin.getByRole("region", { name: "Ordering answer key" }).getByText("Submitted order", { exact: true }),
      ).toBeVisible();
      await expect(
        admin.getByRole("region", { name: "Ordering answer key" }).getByText(RATIONALE, { exact: true }),
      ).toBeVisible();
    });

    await test.step("employee sees scrambled items, drags and keyboard-reorders, saves on Next and resumes the submitted order", async () => {
      await employee.goto("/employee");
      const row = employee
        .getByRole("region", { name: "Upcoming Assessments" })
        .locator("[data-home-row]")
        .filter({ hasText: assessmentName });
      await expect(row).toHaveCount(1);
      await row.getByRole("link", { name: `Start ${assessmentName}` }).click();
      await expect(employee).toHaveURL(
        new RegExp(`/employee/questions/${orderingKey}\\?assessmentId=${assessmentId}&attempt=1$`),
        { timeout: 30_000 },
      );
      await expect(employee.getByRole("heading", { name: QUESTION_TITLE, exact: true })).toBeVisible();
      await expect(employee.locator("[data-attempt-shell]")).toContainText("Question 1 of 2");
      await expectSimpleAnswerKeySurface(employee);

      // The initial presentation is the stable scramble, never the answer-key order.
      const initial = await expectOrderingScrambled(employee, ITEM_TEXTS);
      await expect(employee.getByText("Answer key", { exact: true })).toHaveCount(0);
      await expect(employee.getByText("Rationale", { exact: true })).toHaveCount(0);

      // Drag the first item to the end through the grip only.
      await dragOrderingFirstItemToEnd(employee);
      await expect
        .poll(() => orderingTexts(employee))
        .toEqual([initial[1], initial[2], initial[3], initial[0]]);

      // Sort the arrangement to the authored answer key with the keyboard fallback.
      await arrangeOrderingByKeyboard(employee, ITEM_TEXTS);
      await expect(employee.locator("[data-reorder-list] [data-reorder-item]")).toHaveCount(4);

      // Next saves the arrangement and opens Question 2; no per-Question result or
      // score appears on either side of the move.
      await employee.locator("[data-attempt-shell]").getByRole("button", { name: "Next question" }).click();
      await expect(employee).toHaveURL(
        new RegExp(`/employee/questions/${secondKey}\\?assessmentId=${assessmentId}&attempt=1$`),
        { timeout: 30_000 },
      );
      await expect(employee.getByRole("heading", { name: secondTitle, exact: true })).toBeVisible();
      await expectSimpleAnswerKeySurface(employee);
      await expect(employee.getByText("Answer key", { exact: true })).toHaveCount(0);
      await expect(employee.getByText("Final Score", { exact: true })).toHaveCount(0);
      await expectOrderingScrambled(employee, SECOND_ITEMS);

      // Previous reopens Question 1 in the submitted order, not a fresh scramble.
      await employee.locator("[data-attempt-shell]").getByRole("button", { name: "Previous question" }).click();
      await expect(employee).toHaveURL(
        new RegExp(`/employee/questions/${orderingKey}\\?assessmentId=${assessmentId}&attempt=1$`),
        { timeout: 30_000 },
      );
      await expect(employee.getByRole("heading", { name: QUESTION_TITLE, exact: true })).toBeVisible();
      await expect.poll(() => orderingTexts(employee)).toEqual(ITEM_TEXTS);

      // Return to Question 2: an untouched scramble skips on navigation, leaving
      // Question 2 unanswered with no Session record.
      await employee.locator("[data-attempt-shell]").getByRole("button", { name: "Next question" }).click();
      await expect(employee).toHaveURL(
        new RegExp(`/employee/questions/${secondKey}\\?assessmentId=${assessmentId}&attempt=1$`),
        { timeout: 30_000 },
      );
      const secondScrambled = await expectOrderingScrambled(employee, SECOND_ITEMS);
      await employee.locator("[data-attempt-shell]").getByRole("button", { name: "Previous question" }).click();
      await expect(employee).toHaveURL(
        new RegExp(`/employee/questions/${orderingKey}\\?assessmentId=${assessmentId}&attempt=1$`),
        { timeout: 30_000 },
      );
      const afterUntouchedQ2 = await employee.evaluate(async (url) => {
        const response = await fetch(url);
        const body = (await response.json()) as { state?: { questionsDone?: number } };
        return body.state;
      }, `/api/employee/assessments/${assessmentId}/attempts/1`);
      expect(afterUntouchedQ2?.questionsDone).toBe(1);

      // Touch Question 2 by dragging its first item to the end: a touched
      // arrangement is saved (as a wrong order) when navigating away.
      await employee.locator("[data-attempt-shell]").getByRole("button", { name: "Next question" }).click();
      await expect(employee).toHaveURL(
        new RegExp(`/employee/questions/${secondKey}\\?assessmentId=${assessmentId}&attempt=1$`),
        { timeout: 30_000 },
      );
      await expectOrderingScrambled(employee, SECOND_ITEMS);
      await dragOrderingFirstItemToEnd(employee);
      const secondTouched = [secondScrambled[1], secondScrambled[2], secondScrambled[3], secondScrambled[0]];
      await expect.poll(() => orderingTexts(employee)).toEqual(secondTouched);
      await employee.locator("[data-attempt-shell]").getByRole("button", { name: "Previous question" }).click();
      await expect(employee).toHaveURL(
        new RegExp(`/employee/questions/${orderingKey}\\?assessmentId=${assessmentId}&attempt=1$`),
        { timeout: 30_000 },
      );
      const afterTouchedQ2 = await employee.evaluate(async (url) => {
        const response = await fetch(url);
        const body = (await response.json()) as { state?: { questionsDone?: number } };
        return body.state;
      }, `/api/employee/assessments/${assessmentId}/attempts/1`);
      expect(afterTouchedQ2?.questionsDone).toBe(2);

      // Reopen Question 2 in its submitted order; with both Questions answered
      // Submit proceeds directly with no confirmation dialog.
      await employee.locator("[data-attempt-shell]").getByRole("button", { name: "Next question" }).click();
      await expect(employee).toHaveURL(
        new RegExp(`/employee/questions/${secondKey}\\?assessmentId=${assessmentId}&attempt=1$`),
        { timeout: 30_000 },
      );
      await expect.poll(() => orderingTexts(employee)).toEqual(secondTouched);
      const submit = employee.getByRole("button", { name: "Submit assessment", exact: true });
      await expect(submit).toBeEnabled();
      await expect(employee.getByRole("dialog")).toHaveCount(0);
      await submit.click();
      await expect(employee).toHaveURL(
        new RegExp(`/employee/assessments/${assessmentId}/result\\?attempt=1$`),
        { timeout: 60_000 },
      );
    });

    await test.step("the consolidated Assessment report shows the Ordering result and answer-key-only treatment", async () => {
      await expect(employee.getByRole("heading", { name: "Assessment report", level: 1 })).toBeVisible();
      // Question 1 (exact order) is 100; Question 2 (wrong order) is 0 → equal-question@1 = 50.
      await expect(
        employee.getByRole("img", { name: "This Attempt's overall score 50.0 out of 100" }),
      ).toBeVisible();
      await expect(
        employee.getByText("Attempt 1 of 1 · highest score · Final Score 50"),
      ).toBeVisible();
      await expect(employee.getByText("Ordering: 2", { exact: true })).toBeVisible();
      await expect(employee.getByText("Multiple choice: 0", { exact: true })).toBeVisible();
      // Ordering is treated like Multiple choice in the Assessment report format:
      // the one-card answer-key report with the Emerging label (50), the peer
      // fallback below the wheel and the three Foundational AI Skills Next steps.
      await expectAnswerKeyReport(employee, "Emerging");
      await expect(employee.getByText("Assessment comparison", { exact: true })).toBeVisible();
      await expect(
        employee.getByText(
          "No peer attempts yet. The peer average and percentile appear once another employee has submitted this Assessment.",
        ),
      ).toBeVisible();
      await expect(employee.getByText("Multiple choice-only Assessment", { exact: true })).toHaveCount(0);
      // No per-Question report link leaks into the employee report.
      await expect(employee.locator('a[href^="/sessions/"]')).toHaveCount(0);

      const state = await employee.evaluate(async (url) => {
        const response = await fetch(url);
        const body = (await response.json()) as { state?: { status?: string; resultState?: string; score?: number | null } };
        return body.state;
      }, `/api/employee/assessments/${assessmentId}/attempts/1`);
      expect(state?.status).toBe("submitted");
      expect(state?.resultState).toBe("completed");
      expect(state?.score).toBe(50);
    });

    await test.step("admin Session reports for both Ordering Sessions show the Answer-key plate", async () => {
      // Question 1: the employee's exact-order arrangement matches the key.
      await admin.goto(`/admin/questions/${orderingKey}/sessions`);
      const employeeSessions = admin.locator('section[aria-label="Employee Sessions"]');
      await expect(employeeSessions.locator("tbody tr")).toHaveCount(1);
      await employeeSessions.getByRole("link", { name: /^Open report for / }).click();
      await expect(admin).toHaveURL(/\/sessions\/\d+$/);
      await expect(admin.getByRole("heading", { name: "Answer key", exact: true })).toBeVisible();
      await expect(admin.getByText("Exact order match", { exact: true })).toBeVisible();
      await expect(
        admin.getByRole("region", { name: "Ordering answer key" }).getByText("Submitted order", { exact: true }),
      ).toBeVisible();
      await expect(
        admin.getByRole("region", { name: "Ordering answer key" }).getByText(RATIONALE, { exact: true }),
      ).toBeVisible();
      for (const text of ITEM_TEXTS) {
        await expect(admin.getByText(text, { exact: true }).first()).toBeVisible();
      }

      // Question 2: the stable scrambled arrangement is an honest mismatch (0).
      await admin.goto(`/admin/questions/${secondKey}/sessions`);
      const secondSessions = admin.locator('section[aria-label="Employee Sessions"]');
      await expect(secondSessions.locator("tbody tr")).toHaveCount(1);
      await secondSessions.getByRole("link", { name: /^Open report for / }).click();
      await expect(admin).toHaveURL(/\/sessions\/\d+$/);
      await expect(admin.getByRole("heading", { name: "Answer key", exact: true })).toBeVisible();
      await expect(admin.getByText("Order does not match", { exact: true })).toBeVisible();
      await expect(admin.getByText("Not in this position", { exact: true }).first()).toBeVisible();
      await expect(admin.getByText("Exact order match", { exact: true })).toHaveCount(0);
    });
  } finally {
    await adminContext.close();
    await employeeContext.close();
  }
});
