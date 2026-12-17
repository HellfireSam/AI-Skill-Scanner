import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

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
