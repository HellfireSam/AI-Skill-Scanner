import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { Client } from "pg";

/**
 * Browser coverage for the admin **Assessment preview** (#346, T-20261214-007;
 * settled decision 22, spec §8).
 *
 * The shared pilot stack is used only for the admin login and the seeded
 * open-ended configuration that this spec clones into its own not-ready
 * material-valid Question; every Assessment and Question in the journey is
 * created here:
 *
 *   - two fresh Multiple choice Questions form the journey Assessment A; the
 *     builder bar's Preview opens the Draft preview, and after publish the list
 *     row's Preview walks Question 1 → Question 2 → the Assessment report in
 *     preview mode (score 50.0 from 100 and 0, MCQ-only no label, catalogue MCQ
 *     course, comparison fallback, return paths);
 *   - the persistent word-only `Preview Run — no Attempt recorded` line is
 *     visible across the shell and the report; the Assessment time limit is
 *     shown but not enforced; Expected output shows throughout;
 *   - before/after DB counts prove no assessment_attempts row, no attempts row
 *     for Preview Runs, no monitoring starter and no Assessment-linked Preview
 *     Session; the Preview Runs appear in the Session register's Preview Runs
 *     section and not Employee Sessions;
 *   - the material-valid gate agrees across the Session register, Examinee preview
 *     page, builder, Assessments list and preview page: a material-valid not-ready
 *     Question previews everywhere, while a material-invalid Question is blocked
 *     everywhere with the same reason. The retired Question log redirects to
 *     Assessments (#395).
 */

const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL?.trim() || "admin@hk.pwc.com";
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD || "admin";
const SEEDED_OPEN_ENDED_KEY = "finance-vendor-invoice-audit";
const INVALID_REASON = "No output rubric fields configured.";

test.use({ viewport: { width: 1440, height: 950 } });

async function signIn(page: Page, email: string, password: string, landing: RegExp): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(landing, { timeout: 120_000 });
}

interface ApiResult<T = Record<string, unknown>> {
  status: number;
  body: T;
}

async function apiFetch<T = Record<string, unknown>>(
  page: Page,
  input: { url: string; method?: string; body?: unknown },
): Promise<ApiResult<T>> {
  return page.evaluate(
    async ({ url, method, body }) => {
      const response = await fetch(url, {
        method: method ?? "GET",
        headers: body === undefined ? { accept: "application/json" } : { "Content-Type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const text = await response.text();
      let parsed: unknown = {};
      try {
        parsed = text ? JSON.parse(text) : {};
      } catch {
        parsed = { raw: text };
      }
      return { status: response.status, body: parsed as Record<string, unknown> };
    },
    input,
  ) as Promise<ApiResult<T>>;
}

async function createMcqQuestion(
  page: Page,
  title: string,
  correctIsA: boolean,
  assessmentId: number,
): Promise<string> {
  const result = await apiFetch<{ ok?: boolean; key?: string; error?: string }>(page, {
    url: "/api/questions",
    method: "POST",
    body: {
      title,
      assessmentId,
      functionId: null,
      type: "multiple_choice",
      statement: `Which option is correct for ${title}? Pick exactly one answer.`,
      desiredAnswer: "Option A is the answer key.",
      options: [
        { label: "A", text: "The correct answer", isCorrect: correctIsA },
        { label: "B", text: "The wrong answer", isCorrect: !correctIsA },
      ],
      rationale: "The answer key marks the correct option.",
    },
  });
  expect(result.status, JSON.stringify(result.body)).toBe(200);
  expect(result.body.ok).toBe(true);
  expect(typeof result.body.key).toBe("string");
  return result.body.key!;
}

async function createInvalidOpenEndedQuestion(
  page: Page,
  title: string,
  assessmentId: number,
): Promise<string> {
  const result = await apiFetch<{ ok?: boolean; key?: string; error?: string }>(page, {
    url: "/api/questions",
    method: "POST",
    body: {
      title,
      assessmentId,
      functionId: null,
      type: "open_ended",
      statement: `Write a prompt for ${title}. This Question has no output rubric yet.`,
      desiredAnswer: "A reference answer.",
    },
  });
  expect(result.status, JSON.stringify(result.body)).toBe(200);
  expect(result.body.ok).toBe(true);
  return result.body.key!;
}

/**
 * Creates a material-valid but Not Ready Question by cloning the seeded
 * open-ended Question's configuration through the public admin APIs. The new
 * Question has no Validation certificate, so employees stay gated while an
 * admin preview runs.
 */
async function createMaterialValidNotReadyQuestion(
  page: Page,
  title: string,
  assessmentId: number,
): Promise<string> {
  const seeded = await apiFetch<{
    ok?: boolean;
    question?: Record<string, unknown> & { configuration?: unknown; fields?: unknown };
  }>(page, { url: `/api/admin/questions/${SEEDED_OPEN_ENDED_KEY}/configuration` });
  expect(seeded.status, JSON.stringify(seeded.body)).toBe(200);
  expect(seeded.body.ok).toBe(true);
  const source = seeded.body.question!;
  expect(source.configuration).toBeTruthy();

  const created = await apiFetch<{ ok?: boolean; key?: string; error?: string }>(page, {
    url: "/api/questions",
    method: "POST",
    body: {
      title,
      assessmentId,
      functionId: null,
      type: "open_ended",
      statement: source.statement,
      desiredAnswer: source.desiredAnswer,
    },
  });
  expect(created.status, JSON.stringify(created.body)).toBe(200);
  expect(created.body.ok).toBe(true);
  const key = created.body.key!;

  const saved = await apiFetch<{ ok?: boolean; error?: string }>(page, {
    url: `/api/admin/questions/${key}/configuration`,
    method: "PUT",
    body: {
      question: {
        title,
        functionId: null,
        type: "open_ended",
        statement: source.statement,
        desiredAnswer: source.desiredAnswer,
        dimensionWeights: source.dimensionWeights,
        capabilities: source.capabilities,
        maxAttempts: source.maxAttempts,
        unlimitedAttempts: source.unlimitedAttempts,
        attemptAggregation: source.attemptAggregation,
        nRuns: source.nRuns,
        fields: source.fields,
        options: source.options,
        rationale: source.rationale,
        archived: source.archived,
      },
      configuration: source.configuration,
    },
  });
  expect(saved.status, JSON.stringify(saved.body)).toBe(200);
  expect(saved.body.ok).toBe(true);
  return key;
}

async function createAssessment(page: Page, name: string): Promise<number> {
  await page.goto("/admin/assessments");
  await page.getByRole("link", { name: "New assessment" }).click();
  await expect(page.getByRole("heading", { name: "New assessment", exact: true })).toBeVisible();
  await page.getByLabel("Name").fill(name);
  await page.getByRole("button", { name: "Create assessment" }).click();
  await expect(page).toHaveURL(/\/admin\/assessments\/\d+\?section=details/);
  const id = Number(page.url().match(/\/admin\/assessments\/(\d+)/)?.[1] ?? Number.NaN);
  expect(Number.isInteger(id) && id > 0).toBe(true);
  return id;
}

async function addQuestionThroughBuilder(
  page: Page,
  question: { title: string; typeLabel: "Multiple choice" | "Single prompt" | "Conversation"; notReady?: boolean },
): Promise<void> {
  // Strict Question ownership (#394): the retired Question-log picker is gone. The
  // fixture Question is created owned by this Assessment through the creation API;
  // the builder shows it once it is an ordered member. The product flow (New
  // question / Import config inside the builder) is covered by rubric-config.spec.ts.
  const assessmentId = Number(page.url().match(/\/admin\/assessments\/(\d+)/)?.[1] ?? Number.NaN);
  expect(Number.isInteger(assessmentId) && assessmentId > 0).toBe(true);
  const client = new Client({ connectionString: databaseUrl() });
  await client.connect();
  let questionId: number;
  try {
    const result = await client.query<{ id: number }>(
      "select id from questions where title = $1 order by id desc limit 1",
      [question.title],
    );
    questionId = Number(result.rows[0]?.id);
  } finally {
    await client.end();
  }
  expect(Number.isInteger(questionId) && questionId > 0, `Question ${question.title} exists`).toBe(true);
  const current = await apiFetch<{ assessment?: { questionIds?: number[]; questions?: { questionId: number }[] } }>(
    page,
    { url: `/api/admin/assessments/${assessmentId}` },
  );
  expect(current.status).toBe(200);
  const existingIds = current.body.assessment?.questionIds ?? current.body.assessment?.questions?.map((q) => q.questionId) ?? [];
  if (!existingIds.includes(questionId)) {
    const patched = await apiFetch(page, {
      url: `/api/admin/assessments/${assessmentId}`,
      method: "PATCH",
      body: { questionIds: [...existingIds, questionId] },
    });
    expect(patched.status, JSON.stringify(patched.body)).toBe(200);
  }
  await page.reload();
  await page.getByRole("tablist", { name: "Assessment sections" }).getByRole("tab", { name: "Questions", exact: true }).click();
  await expect(page.getByRole("list", { name: "Ordered Questions" }).getByRole("listitem").filter({ hasText: question.title })).toHaveCount(1);
}

async function publishThroughBuilder(page: Page): Promise<void> {
  const index = page.getByRole("tablist", { name: "Assessment sections" });
  await index.getByRole("tab", { name: "Publish", exact: true }).click();
  await page.getByRole("button", { name: "Publish assessment" }).click();
  await expect(page.getByText(/Published as version/)).toBeVisible();
}

function databaseUrl(): string {
  if (process.env.DATABASE_URL?.trim()) return process.env.DATABASE_URL.trim();
  try {
    const text = fs.readFileSync(path.join(process.cwd(), ".env.local"), "utf8");
    const match = /^DATABASE_URL=(.+)$/m.exec(text);
    if (match) return match[1].trim();
  } catch {
    // fall back to the local pilot default
  }
  return "postgres://pfe:pfe@127.0.0.1:5432/pfe_dev";
}

interface PreviewCounts {
  assessmentAttempts: number;
  attemptsForAssessment: number;
  previewAttemptRows: number;
  previewSessionsForQuestions: number;
  assessmentLinkedPreviewSessions: number;
  assessmentPreviewSessionsWithAttempt: number;
  starters: number;
}

async function readCounts(assessmentId: number, questionKeys: string[]): Promise<PreviewCounts> {
  const client = new Client({ connectionString: databaseUrl() });
  await client.connect();
  try {
    const byKeys = await client.query<{ id: number }>(
      "select id from questions where key = any($1::text[])",
      [questionKeys],
    );
    const questionIds = byKeys.rows.map((row) => row.id);
    const attempts = await client.query<{ n: number }>(
      "select count(*)::int as n from assessment_attempts where assessment_id = $1",
      [assessmentId],
    );
    const assessmentAttemptsRows = await client.query<{ n: number }>(
      "select count(*)::int as n from attempts where assessment_id = $1",
      [assessmentId],
    );
    const previewAttemptRows = await client.query<{ n: number }>(
      "select count(*)::int as n from attempts a join sessions s on s.id = a.session_id where s.origin = 'preview' and s.question_id = any($1::int[])",
      [questionIds],
    );
    const previewSessions = await client.query<{ n: number }>(
      "select count(*)::int as n from sessions where origin = 'preview' and question_id = any($1::int[])",
      [questionIds],
    );
    const linkedPreview = await client.query<{ n: number }>(
      "select count(*)::int as n from sessions where assessment_id = $1 and origin = 'preview'",
      [assessmentId],
    );
    const linkedPreviewAttempt = await client.query<{ n: number }>(
      "select count(*)::int as n from sessions where assessment_id = $1 and origin = 'preview' and assessment_attempt_id is not null",
      [assessmentId],
    );
    const starters = await client.query<{ n: number }>(
      `select count(distinct employee_id)::int as n from (
         select employee_id from assessment_attempts where assessment_id = $1
         union
         select employee_id from sessions where assessment_id = $1 and origin = 'examinee' and employee_id is not null
       ) t`,
      [assessmentId],
    );
    return {
      assessmentAttempts: attempts.rows[0].n,
      attemptsForAssessment: assessmentAttemptsRows.rows[0].n,
      previewAttemptRows: previewAttemptRows.rows[0].n,
      previewSessionsForQuestions: previewSessions.rows[0].n,
      assessmentLinkedPreviewSessions: linkedPreview.rows[0].n,
      assessmentPreviewSessionsWithAttempt: linkedPreviewAttempt.rows[0].n,
      starters: starters.rows[0].n,
    };
  } finally {
    await client.end();
  }
}

test("admin Assessment preview: gate, journey, preview report, Preview Runs and no writes", async ({ page }) => {
  test.setTimeout(480_000);
  const stamp = Date.now();
  const q1Title = `Preview MCQ one ${stamp}`;
  const q2Title = `Preview MCQ two ${stamp}`;
  const validNotReadyTitle = `Preview valid not-ready ${stamp}`;
  const invalidTitle = `Preview invalid ${stamp}`;
  const journeyName = `Preview journey ${stamp}`;
  const draftValidName = `Preview draft valid ${stamp}`;
  const invalidAssessmentName = `Preview invalid assessment ${stamp}`;
  let q1Key = "";
  let q2Key = "";
  let validNotReadyKey = "";
  let invalidKey = "";
  let journeyId = 0;
  let draftValidId = 0;
  let invalidAssessmentId = 0;

  await signIn(page, ADMIN_EMAIL, ADMIN_PASSWORD, /\/admin\/dashboard$/);

  await test.step("prepare its own Assessments and their owned Questions (two MCQ, one material-valid not-ready, one material-invalid)", async () => {
    // Every Question is created inside its owning Assessment (#394); create the
    // three shells first so each fixture Question has exactly one owner.
    journeyId = await createAssessment(page, journeyName);
    draftValidId = await createAssessment(page, draftValidName);
    invalidAssessmentId = await createAssessment(page, invalidAssessmentName);
    validNotReadyKey = await createMaterialValidNotReadyQuestion(page, validNotReadyTitle, draftValidId);
    invalidKey = await createInvalidOpenEndedQuestion(page, invalidTitle, invalidAssessmentId);
  });

  await test.step("builder bar Preview opens the Draft journey; an empty Assessment blocks with its reason", async () => {
    await page.goto(`/admin/assessments/${journeyId}`);
    const bar = page.locator("#assessment-bar");
    const blockedPreview = bar.getByText("Preview assessment", { exact: true });
    await expect(blockedPreview).toBeVisible();
    await expect(blockedPreview).toHaveAttribute("aria-disabled", "true");
    await expect(blockedPreview).toHaveAttribute("title", "Add at least one Question before previewing this Assessment.");

    // The two MCQ fixtures are created after the empty-Assessment blocker so the
    // journey starts genuinely empty; each is owned by this Assessment on creation.
    q1Key = await createMcqQuestion(page, q1Title, true, journeyId);
    q2Key = await createMcqQuestion(page, q2Title, false, journeyId);
    await page.goto(`/admin/assessments/${journeyId}`);
    await addQuestionThroughBuilder(page, { title: q1Title, typeLabel: "Multiple choice" });
    await addQuestionThroughBuilder(page, { title: q2Title, typeLabel: "Multiple choice" });

    const preview = bar.getByRole("link", { name: "Preview assessment" });
    await expect(preview).toHaveAttribute("href", `/admin/assessments/${journeyId}/preview`);
    await preview.click();
    await expect(page).toHaveURL(new RegExp(`/admin/assessments/${journeyId}/preview$`));
    // Draft preview: the never-published Assessment walks its saved Questions.
    await expect(page.locator("[data-preview-shell]")).toContainText("Draft — not published yet");
    await expect(page.getByRole("heading", { name: q1Title })).toBeVisible();
    await expect(page.locator("[data-preview-shell]")).toContainText("Question 1 of 2");
    await expect(page.locator("[data-preview-disclosure]")).toHaveText("Preview Run — no Attempt recorded");
    await expect(page.getByRole("link", { name: "Exit preview" })).toBeVisible();
    await page.getByRole("link", { name: "Exit preview" }).click();
    await expect(page).toHaveURL(/\/admin\/assessments$/);
  });

  await test.step("publish the journey Assessment, then walk it from the Assessments list row", async () => {
    await page.goto(`/admin/assessments/${journeyId}?section=publish`);
    await publishThroughBuilder(page);
    await page.goto("/admin/assessments");
    const row = page.locator("tr").filter({ hasText: journeyName }).first();
    const previewLink = row.getByRole("link", { name: "Preview", exact: true });
    await expect(previewLink).toHaveAttribute("href", `/admin/assessments/${journeyId}/preview`);
    const countsBefore = await readCounts(journeyId, [q1Key, q2Key]);
    expect(countsBefore.assessmentAttempts).toBe(0);
    expect(countsBefore.attemptsForAssessment).toBe(0);
    expect(countsBefore.previewAttemptRows).toBe(0);
    expect(countsBefore.assessmentLinkedPreviewSessions).toBe(0);
    expect(countsBefore.starters).toBe(0);
    await previewLink.click();
    await expect(page).toHaveURL(new RegExp(`/admin/assessments/${journeyId}/preview$`));
    await expect(page.locator("[data-preview-shell]")).toContainText("Published version 1");
    await expect(page.locator("[data-preview-shell]")).toContainText("Question 1 of 2");
    await expect(page.locator("[data-preview-disclosure]")).toHaveText("Preview Run — no Attempt recorded");

    // Clock shown but not enforced; single-turn Expected output shows throughout.
    const shell = page.locator("[data-preview-shell]");
    await expect(shell).toContainText("Time limit 30 min · shown for reference, not enforced");
    await expect(page.locator("[data-attempt-clock]")).toHaveCount(0);
    await expect(page.getByText("Time remaining", { exact: true })).toHaveCount(0);
    await expect(page.getByText("Expected output", { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: q1Title })).toBeVisible();

    // Question 1: answer correctly (100).
    await page.getByRole("button", { name: /^A\b/ }).click();
    await page.getByRole("button", { name: "Submit & evaluate" }).click();
    await expect(page.getByText("Preview Run stored — the Session report is read-only")).toBeVisible({
      timeout: 60_000,
    });
    await expect(page.locator("[data-preview-disclosure]")).toHaveText("Preview Run — no Attempt recorded");
    await page.getByRole("link", { name: /Next question/ }).click();
    await expect(page).toHaveURL(new RegExp(`/admin/assessments/${journeyId}/preview\\?question=${q2Key}$`));
    await expect(shell).toContainText("Question 2 of 2");
    await expect(page.locator("[data-preview-disclosure]")).toHaveText("Preview Run — no Attempt recorded");
    await expect(page.getByText("Expected output", { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: q2Title })).toBeVisible();
    await expect(page.getByText("Time remaining", { exact: true })).toHaveCount(0);

    // Question 2: answer wrongly (option A is not this Question's key), then
    // the explicit Finish preview action.
    await page.getByRole("button", { name: /^A\b/ }).click();
    await page.getByRole("button", { name: "Submit & evaluate" }).click();
    await expect(page.getByText("Preview Run stored — the Session report is read-only")).toBeVisible({
      timeout: 60_000,
    });
    await expect(page.getByRole("link", { name: "Finish preview" })).toBeVisible();
    await page.getByRole("link", { name: "Finish preview" }).click();
    await expect(page).toHaveURL(new RegExp(`/admin/assessments/${journeyId}/preview\\?view=report$`));

    await expect(page.getByRole("heading", { name: "Assessment report", level: 1 })).toBeVisible();
    await expect(page.locator("[data-preview-disclosure]")).toHaveText("Preview Run — no Attempt recorded");
    await expect(page.getByText(/not an Attempt · Final Score not recorded/)).toBeVisible();
    // v5 Dossier C: the shared body drops the per-Attempt / per-Preview result
    // heading; the preview keeps its own wording in the gauge and state panels.
    await expect(page.getByText("This Preview Run's result")).toHaveCount(0);
    await expect(page.getByText("This Attempt's result", { exact: true })).toHaveCount(0);
    await expect(
      page.getByRole("img", { name: "This Preview Run's overall score 50.0 out of 100" }),
    ).toBeVisible();
    // Real comparison fallback, honest MCQ-only label and result breakdown.
    await expect(page.getByText("No peer attempts yet. The peer average and percentile appear once another employee has submitted this Assessment.")).toBeVisible();
    await expect(page.getByText("No learner label for this Assessment")).toBeVisible();
    await expect(page.getByText("Multiple choice-only Assessment", { exact: true })).toBeVisible();
    await expect(page.getByText("Result breakdown", { exact: true })).toBeVisible();
    await expect(page.getByText("Recommended courses")).toHaveCount(0);
    // Next steps replaces Recommended courses: MCQ below full maps to the
    // catalogue's course, linked to its Course Library row with category + length.
    await expect(page.getByRole("heading", { name: "Next steps" })).toBeVisible();
    const previewCourse = page.getByRole("link", {
      name: "Choosing the Right Prompt: Evidence over Folklore",
    });
    await expect(previewCourse).toHaveAttribute(
      "href",
      "/employee/course-library#choosing-the-right-prompt",
    );
    await expect(previewCourse.locator("xpath=ancestor::li")).toContainText(
      "Building AI Skills · 30 min",
    );
    await expect(page.getByRole("link", { name: "Open Course Library" })).toHaveAttribute(
      "href",
      "/employee/course-library",
    );
    // Return paths to the builder and the list.
    await expect(page.getByRole("link", { name: "Open builder" }).first()).toHaveAttribute(
      "href",
      `/admin/assessments/${journeyId}`,
    );
    await expect(page.getByRole("link", { name: "Back to Assessments" }).first()).toHaveAttribute(
      "href",
      "/admin/assessments",
    );
    await expect(page.getByRole("link", { name: "Preview again" }).first()).toHaveAttribute(
      "href",
      `/admin/assessments/${journeyId}/preview`,
    );
    const reportText = await page.locator("body").innerText();
    expect(reportText).not.toMatch(/\bAttempt 1 of 1\b/);
    expect(reportText).not.toMatch(/\bFinal Score \d/);
    expect(reportText).not.toMatch(/\bdemo\b/i);
    expect(reportText).not.toContain("Assessment result");

    // The Assessments list "Started" count stays empty (monitoring unchanged).
    await page.goto("/admin/assessments");
    const listRow = page.locator("tr").filter({ hasText: journeyName }).first();
    await expect(listRow).toContainText("—");

    // Preview Runs are in the Session register's Preview Runs section, not Employee Sessions.
    await page.goto(`/admin/questions/${q1Key}/sessions`);
    await expect(page.getByRole("heading", { name: "Employee Sessions", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Preview Runs", exact: true })).toBeVisible();
    await expect(page.getByText(/No employee Sessions yet/)).toBeVisible();
    const previewsSection = page.locator('section[aria-label="Preview Runs"]');
    await expect(previewsSection.locator("tbody tr")).toHaveCount(1);
    await expect(previewsSection.locator("tbody tr").first()).toContainText(/Preview \d+/);
    const employeesSection = page.locator('section[aria-label="Employee Sessions"]');
    await expect(employeesSection.locator("tbody tr").first()).toContainText(/No employee Sessions yet/);

    // No Attempt/report/monitoring rows written by the preview.
    const countsAfter = await readCounts(journeyId, [q1Key, q2Key]);
    expect(countsAfter.assessmentAttempts).toBe(0);
    expect(countsAfter.attemptsForAssessment).toBe(0);
    expect(countsAfter.previewAttemptRows).toBe(0);
    expect(countsAfter.previewSessionsForQuestions).toBeGreaterThanOrEqual(2);
    expect(countsAfter.assessmentLinkedPreviewSessions).toBe(0);
    expect(countsAfter.assessmentPreviewSessionsWithAttempt).toBe(0);
    expect(countsAfter.starters).toBe(0);
  });

  await test.step("material-valid not-ready Question previews on every surface and in the Assessment preview", async () => {
    // Builder: material-valid even though the Question is Not Ready and the Assessment is a Draft.
    await page.goto(`/admin/assessments/${draftValidId}`);
    await addQuestionThroughBuilder(page, {
      title: validNotReadyTitle,
      typeLabel: "Single prompt",
      notReady: true,
    });
    const bar = page.locator("#assessment-bar");
    const builderPreview = bar.getByRole("link", { name: "Preview assessment" });
    await expect(builderPreview).toHaveAttribute("href", `/admin/assessments/${draftValidId}/preview`);

    // Builder shows the not-ready status but the preview action is live.
    await expect(page.getByText(/Question not ready|Questions not ready/)).toBeVisible();

    // Assessments list row Preview is live too; opening it walks the Draft Question with its warning.
    await page.goto("/admin/assessments");
    const row = page.locator("tr").filter({ hasText: draftValidName }).first();
    await row.getByRole("link", { name: "Preview", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/admin/assessments/${draftValidId}/preview$`));
    await expect(page.getByRole("heading", { name: validNotReadyTitle })).toBeVisible();
    await expect(page.locator("[data-preview-shell]")).toContainText("Draft — not published yet");
    await expect(page.locator("[data-preview-disclosure]")).toHaveText("Preview Run — no Attempt recorded");
    await expect(
      page.getByText(/The preview still runs because the material is valid; employees cannot start this Question until it is Ready/),
    ).toBeVisible();

    // The retired Question log redirects to Assessments (#395).
    await page.goto("/admin/questions?q=" + encodeURIComponent(validNotReadyTitle));
    await expect(page).toHaveURL(/\/admin\/assessments$/);

    // Session register: the same live Preview action.
    await page.goto(`/admin/questions/${validNotReadyKey}/sessions`);
    await expect(page.getByRole("link", { name: "Preview", exact: true })).toHaveAttribute(
      "href",
      `/admin/questions/${validNotReadyKey}/examinee`,
    );

    // Examinee preview page: a material-valid not-ready Single prompt previews
    // (not the blocked plate) and carries the not-ready warning.
    await page.goto(`/admin/questions/${validNotReadyKey}/examinee`);
    await expect(page.getByRole("heading", { name: validNotReadyTitle })).toBeVisible();
    await expect(page.getByText("This question cannot be previewed yet")).toHaveCount(0);
    await expect(page.getByText(/Not Ready — /)).toBeVisible();
    await expect(page.getByText("Not validated — run validation in the Config View.")).toBeVisible();
    await expect(page.getByText("Expected output", { exact: true })).toBeVisible();
    await expect(page.getByText("Preview Run — no Attempt recorded")).toBeVisible();
  });

  await test.step("material-invalid Question blocks every surface with the same reason", async () => {
    // Builder: the Preview action is disabled with the material reason.
    await page.goto(`/admin/assessments/${invalidAssessmentId}`);
    await addQuestionThroughBuilder(page, {
      title: invalidTitle,
      typeLabel: "Single prompt",
      notReady: true,
    });
    const bar = page.locator("#assessment-bar");
    const blockedBuilderPreview = bar.getByText("Preview assessment", { exact: true });
    await expect(blockedBuilderPreview).toHaveAttribute("aria-disabled", "true");
    await expect(blockedBuilderPreview).toHaveAttribute("title", INVALID_REASON);

    // Assessments list: disabled Preview with the first blocker's reason visible.
    await page.goto("/admin/assessments");
    const listRow = page.locator("tr").filter({ hasText: invalidAssessmentName }).first();
    const blockedListPreview = listRow.getByText("Preview", { exact: true });
    await expect(blockedListPreview).toHaveAttribute("aria-disabled", "true");
    await expect(blockedListPreview).toHaveAttribute("title", INVALID_REASON);
    await expect(listRow.getByText(INVALID_REASON, { exact: true })).toBeVisible();

    // Preview page: the blocked plate shows the reason and still offers the builder/list.
    await page.goto(`/admin/assessments/${invalidAssessmentId}/preview`);
    await expect(page.getByRole("heading", { name: "This Assessment cannot be previewed yet" })).toBeVisible();
    await expect(page.getByText(INVALID_REASON).first()).toBeVisible();
    await expect(page.getByRole("link", { name: "Open builder" }).first()).toHaveAttribute(
      "href",
      `/admin/assessments/${invalidAssessmentId}`,
    );
    await expect(page.getByRole("link", { name: "Back to Assessments" }).first()).toHaveAttribute(
      "href",
      "/admin/assessments",
    );

    // The retired Question log redirects to Assessments (#395).
    await page.goto("/admin/questions?q=" + encodeURIComponent(invalidTitle));
    await expect(page).toHaveURL(/\/admin\/assessments$/);

    // Session register: Preview disabled with the same reason word for word.
    await page.goto(`/admin/questions/${invalidKey}/sessions`);
    const registerPreview = page.getByText("Preview", { exact: true }).first();
    await expect(registerPreview).toHaveAttribute("aria-disabled", "true");
    await expect(registerPreview).toHaveAttribute("title", INVALID_REASON);
    await expect(page.getByText(INVALID_REASON)).toBeVisible();

    // Examinee preview page: the shared blocked plate with the concrete reason.
    await page.goto(`/admin/questions/${invalidKey}/examinee`);
    await expect(page.getByRole("heading", { name: "This question cannot be previewed yet" })).toBeVisible();
    await expect(page.getByText(INVALID_REASON).first()).toBeVisible();
    await expect(page.getByRole("link", { name: "Open config view" })).toBeVisible();
  });
});
