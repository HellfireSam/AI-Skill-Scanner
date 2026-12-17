import { expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";


/**
 * Creates a direct draft from the Assessments list (#424): New assessment creates
 * `Untitled assessment` immediately and opens the builder on Details, where the
 * name is saved before the journey continues.
 */
export async function createDraftAssessment(page: Page, name: string): Promise<number> {
  await page.goto("/admin/assessments");
  await page.getByRole("button", { name: "New assessment", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/assessments\/\d+\?section=details/, { timeout: 120_000 });
  const assessmentId = Number(page.url().match(/\/admin\/assessments\/(\d+)/)?.[1] ?? Number.NaN);
  expect(Number.isInteger(assessmentId) && assessmentId > 0).toBe(true);
  await page.getByLabel("Name").fill(name);
  await page.getByRole("button", { name: "Save draft" }).first().click();
  await expect(page.getByText("Saved just now")).toBeVisible();
  return assessmentId;
}

/** The selected Examinees table on the builder's Examinees tab (#425). */
export function selectedExamineesRows(page: Page): Locator {
  return page
    .getByRole("table", { name: "Selected examinees", exact: true })
    .locator("tbody tr");
}

/**
 * Adds an Examinee through the Add examinee drawer (#425): open the drawer on
 * the Examinees tab, filter the directory by the employee's email or name,
 * check the matching row and close with Done. An already-selected match stays
 * selected, so callers can use this idempotently.
 */
export async function addExamineeInBuilder(page: Page, query: string): Promise<void> {
  await page.getByRole("button", { name: "Add examinee", exact: true }).click();
  const drawer = page.getByRole("dialog", { name: "Add examinee", exact: true });
  await expect(drawer).toBeVisible();
  await drawer.getByLabel("Keyword", { exact: true }).fill(query);
  const row = drawer
    .getByRole("table", { name: "Employee directory", exact: true })
    .getByRole("row")
    .filter({ hasText: query })
    .first();
  await expect(row).toBeVisible();
  const checkbox = row.getByRole("checkbox");
  if (!(await checkbox.isChecked())) await checkbox.check();
  await drawer.getByRole("button", { name: "Done", exact: true }).click();
  await expect(drawer).toHaveCount(0);
}

/**
 * Adds a placeholder Question from the builder's Questions tab (#424): Add
 * question keeps the builder in place, then the new row's Config icon opens its
 * Config View and the key is returned.
 */
export async function addQuestionInBuilder(
  page: Page,
  type: "open_ended" | "multiple_choice" | "conversation" | "ordering",
): Promise<string> {
  const list = page.getByRole("list", { name: "Ordered Questions" });
  const before = await list.getByRole("listitem").count();
  await page.getByLabel("New question type").selectOption(type);
  await page.getByRole("button", { name: "Add question", exact: true }).click();
  await expect(list.getByRole("listitem")).toHaveCount(before + 1, { timeout: 120_000 });
  const added = list.getByRole("listitem").last();
  await expect(added).toContainText("Not ready");
  await added.getByRole("link", { name: /^Config / }).click();
  await page.waitForURL(/\/admin\/questions\/[^/]+\/config/, { timeout: 120_000 });
  const key = page.url().match(/\/admin\/questions\/([^/]+)\/config/)?.[1] ?? "";
  expect(key).not.toBe("");
  return key;
}

/**
 * Creates a deterministic Multiple choice Question inside its owning Assessment
 * through the admin create seam (#394). Strict ownership means an Assessment can
 * no longer borrow a seeded Question, so browser specs that need a dedicated
 * Assessment author their own Question (option B correct by default, matching
 * the seeded incident-extraction answer key the specs click).
 */
export async function createOwnedMcqQuestion(
  page: Page,
  input: {
    assessmentId: number;
    title?: string;
    correct?: "A" | "B";
    statement?: string;
  },
): Promise<string> {
  const title = input.title ?? "JSON incident extraction prompt";
  const correct = input.correct ?? "B";
  const result = await page.evaluate(
    async ({ assessmentId, title, correct, statement }) => {
      const response = await fetch("/api/questions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          assessmentId,
          functionId: null,
          type: "multiple_choice",
          statement,
          desiredAnswer: `Option ${correct} is the correct choice.`,
          options: [
            { label: "A", text: "The first answer choice.", isCorrect: correct === "A" },
            { label: "B", text: "The second answer choice.", isCorrect: correct === "B" },
          ],
          rationale: `The answer key marks option ${correct} as correct.`,
        }),
      });
      const body = (await response.json().catch(() => ({}))) as { ok?: boolean; key?: string; error?: string };
      return { status: response.status, body };
    },
    {
      assessmentId: input.assessmentId,
      title,
      correct,
      statement:
        input.statement ??
        `You are choosing the prompt for ${title}. Which option is the most likely to return a precise, complete result?`,
    },
  );
  expect(result.status, JSON.stringify(result.body)).toBe(200);
  expect(result.body.ok).toBe(true);
  expect(typeof result.body.key).toBe("string");
  return result.body.key!;
}

/**
 * Creates a Ready Ordering Question inside its owning Assessment through the
 * admin create seam (#394, #405). The authored top-to-bottom order is the answer
 * key; item labels are positions and every item is `isCorrect: false`. A browser
 * spec that walks the Ordering journey can use this for the second Question (or
 * its deterministic setup) alongside the UI-authored one.
 */
export async function createOwnedOrderingQuestion(
  page: Page,
  input: {
    assessmentId: number;
    title?: string;
    items?: string[];
    statement?: string;
    rationale?: string;
  },
): Promise<string> {
  const title = input.title ?? "Incident response order";
  const items = input.items ?? [
    "Contain the account: disable sign-in and revoke active sessions.",
    "Confirm the scope: review logs for affected accounts and systems.",
    "Eradicate the cause: remove the unauthorised access.",
    "Recover and verify: restore access and confirm no further activity.",
  ];
  const result = await page.evaluate(
    async ({ assessmentId, title, items, statement, rationale }) => {
      const response = await fetch("/api/questions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          assessmentId,
          functionId: null,
          type: "ordering",
          statement,
          desiredAnswer: "",
          rationale,
          options: items.map((text, index) => ({
            label: String(index + 1),
            text,
            isCorrect: false,
          })),
        }),
      });
      const body = (await response.json().catch(() => ({}))) as { ok?: boolean; key?: string; error?: string };
      return { status: response.status, body };
    },
    {
      assessmentId: input.assessmentId,
      title,
      items,
      statement:
        input.statement ??
        `Arrange the steps for ${title} in the correct order, from first to last.`,
      rationale:
        input.rationale ??
        "The steps must happen in sequence: contain first, then confirm scope, eradicate the cause, recover and verify.",
    },
  );
  expect(result.status, JSON.stringify(result.body)).toBe(200);
  expect(result.body.ok).toBe(true);
  expect(typeof result.body.key).toBe("string");
  return result.body.key!;
}

/** The current Ordering arrangement's item texts, top to bottom. */
export async function orderingTexts(scope: Page | Locator): Promise<string[]> {
  const items = scope.locator("[data-reorder-list] [data-reorder-item]");
  const count = await items.count();
  const texts: string[] = [];
  for (let index = 0; index < count; index += 1) {
    texts.push((await items.nth(index).locator("span.body-copy").innerText()).trim());
  }
  return texts;
}

/**
 * Asserts the visible Ordering list is the stable scramble of the key items:
 * the same set in a non-key order. Returns the observed order.
 */
export async function expectOrderingScrambled(
  scope: Page | Locator,
  keyOrder: readonly string[],
): Promise<string[]> {
  const texts = await orderingTexts(scope);
  expect(texts).toHaveLength(keyOrder.length);
  expect([...texts].sort()).toEqual([...keyOrder].sort());
  expect(texts).not.toEqual([...keyOrder]);
  return texts;
}

/** Sorts the visible Ordering arrangement to the target order via Alt+Arrow keys. */
export async function arrangeOrderingByKeyboard(
  scope: Page | Locator,
  target: readonly string[],
): Promise<void> {
  const list = scope.locator("[data-reorder-list]");
  for (let targetIndex = 0; targetIndex < target.length; targetIndex += 1) {
    let attempts = 0;
    for (;;) {
      const texts = await orderingTexts(scope);
      const at = texts.indexOf(target[targetIndex]);
      if (at < 0) throw new Error(`Ordering item "${target[targetIndex]}" is not in the list.`);
      if (at === targetIndex) break;
      attempts += 1;
      if (attempts > target.length * 4) {
        throw new Error("Could not arrange the Ordering list with the keyboard.");
      }
      const grip = list.locator("[data-reorder-item]").nth(at).locator("[data-reorder-grip]");
      await grip.focus();
      await grip.press("Alt+ArrowUp");
    }
  }
  await expect.poll(() => orderingTexts(scope)).toEqual([...target]);
}

/**
 * Drags the first Ordering item to the bottom of the list through its grip
 * (the only drag origin). The caller asserts the resulting arrangement.
 */
export async function dragOrderingFirstItemToEnd(page: Page): Promise<void> {
  const list = page.locator("[data-reorder-list]");
  const listBox = await list.boundingBox();
  const grip = list.locator("[data-reorder-item]").first().locator("[data-reorder-grip]");
  const gripBox = await grip.boundingBox();
  if (!listBox || !gripBox) throw new Error("The Ordering list is not measurable.");
  await page.mouse.move(gripBox.x + gripBox.width / 2, gripBox.y + gripBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(gripBox.x + gripBox.width / 2, listBox.y + listBox.height - 4, { steps: 14 });
  await page.mouse.up();
}

/**
 * Creates a Ready owned copy of a seeded weighted Question inside an Assessment
 * (#394): imports the source's exported configuration through the public
 * Assessment import route, then clones the source's settled Validation
 * certificate row because the copied configuration and Material hash are
 * identical. This is e2e setup for journeys that need a Ready weighted Question
 * on a fresh Assessment; product authoring still validates normally.
 */
export async function createReadyWeightedCopy(
  page: Page,
  input: { assessmentId: number; sourceKey: string },
): Promise<string> {
  const result = await page.evaluate(
    async ({ assessmentId, sourceKey }) => {
      const exported = await fetch(
        `/api/admin/questions/${encodeURIComponent(sourceKey)}/configuration/export`,
      );
      if (!exported.ok) {
        return { status: exported.status, body: { error: `export failed (${exported.status})` } };
      }
      const text = await exported.text();
      const response = await fetch(`/api/admin/assessments/${assessmentId}/questions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "import", text, byteLength: text.length }),
      });
      const body = (await response.json().catch(() => ({}))) as { ok?: boolean; key?: string; error?: string };
      return { status: response.status, body };
    },
    input,
  );
  expect(result.status, JSON.stringify(result.body)).toBe(200);
  expect(result.body.ok).toBe(true);
  const newKey = result.body.key!;

  // Read the clone's current version fingerprints (its material hash differs from
  // the source because the per-Question custom judge is keyed by Question key).
  const fingerprints = await page.evaluate(async (key) => {
    const response = await fetch(`/api/admin/questions/${encodeURIComponent(key)}/configuration`);
    const body = (await response.json().catch(() => ({}))) as {
      versions?: { current?: boolean; configHash?: string; materialHash?: string }[];
    };
    const current = body.versions?.find((entry) => entry.current) ?? body.versions?.[0];
    return { configHash: current?.configHash ?? "", materialHash: current?.materialHash ?? "" };
  }, newKey);
  expect(fingerprints.configHash).not.toBe("");
  expect(fingerprints.materialHash).not.toBe("");

  // Clone the source's settled certificate against the new Question row, using
  // the clone's own configuration/material fingerprints so readiness resolves.
  const { Client } = await import("pg");
  const fs = await import("node:fs");
  const path = await import("node:path");
  let connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) {
    const env = fs.readFileSync(path.join(process.cwd(), ".env.local"), "utf8");
    const match = env.match(/^DATABASE_URL=(.+)$/m);
    connectionString = match?.[1]?.trim();
  }
  if (!connectionString) throw new Error("DATABASE_URL is required to clone a fixture Validation.");
  const client = new Client({ connectionString });
  await client.connect();
  try {
    await client.query(
      `insert into validations
        (organization_id, question_id, actor_user_id, actor_name, config_hash, pipeline_hash,
         harness_version, model_id, configuration_version, harness_hash, status, passed,
         results_json, error, expectations_json, created_at, completed_at)
       select organization_id, $1, actor_user_id, actor_name, $3, $4,
              harness_version, model_id, configuration_version, harness_hash, status, passed,
              results_json, error, expectations_json, created_at, completed_at
       from validations
       where question_id = (select id from questions where key = $2)
         and status = 'passed' and passed = true
       order by id desc limit 1`,
      [
        (await client.query<{ id: number }>("select id from questions where key = $1", [newKey])).rows[0]?.id,
        input.sourceKey,
        fingerprints.configHash,
        fingerprints.materialHash,
      ],
    );
  } finally {
    await client.end();
  }
  return newKey;
}

/**
 * Re-points an owned Ready weighted copy's cloned Validation certificate at its
 * current saved configuration version after an e2e authoring edit (for example
 * adding Materials or changing copy controls) changed the fingerprints. This is
 * deterministic e2e setup only, mirroring `rebaselineCertificate` in the test
 * helpers; product authoring still validates normally.
 */
export async function rebaselineReadyCopy(page: Page, key: string): Promise<void> {
  // Wait for the current configuration read so any in-flight save has landed.
  await page.evaluate(async (questionKey) => {
    const response = await fetch(`/api/admin/questions/${encodeURIComponent(questionKey)}/configuration`);
    await response.json().catch(() => ({}));
  }, key);

  const { Client } = await import("pg");
  const fs = await import("node:fs");
  const path = await import("node:path");
  let connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) {
    const env = fs.readFileSync(path.join(process.cwd(), ".env.local"), "utf8");
    const match = env.match(/^DATABASE_URL=(.+)$/m);
    connectionString = match?.[1]?.trim();
  }
  if (!connectionString) throw new Error("DATABASE_URL is required to rebaseline a fixture Validation.");
  const client = new Client({ connectionString });
  await client.connect();
  try {
    await client.query(
      `update validations v
          set config_hash = c.config_hash,
              pipeline_hash = c.material_hash,
              harness_hash = c.harness_hash,
              harness_version = c.version,
              model_id = c.model_id,
              configuration_version = c.version
         from question_configurations c, questions q
        where q.id = c.question_id
          and q.key = $1
          and c.version = (select max(version) from question_configurations c2 where c2.question_id = q.id)
          and v.question_id = q.id
          and v.id = (select max(id) from validations v2 where v2.question_id = q.id and v2.status = 'passed')`,
      [key],
    );
  } finally {
    await client.end();
  }
}
