/**
 * Inputs shared by the G5 acceptance journey and the committed provider fixtures.
 *
 * The journey drives the retained legacy-pilot Conversation Question
 * (`operations-fix-prioritisation-evidence`, #168/#170) from the Admin Preview
 * Run through an employee Attempt to its Session report. The e2e stack seeds the
 * test-only legacy-pilot fixture profile; the shipped pilot's Finance April
 * Conversation is covered by the supplied-seed integration suite. Its Turns are the Question's
 * Reference Conversation Turns, and the Agent replies are that Reference
 * Conversation's **already-recorded** replay, so the committed provider fixtures
 * are derived from a real recording rather than a synthetic stub (see
 * `scripts/acceptance-fixtures.ts`).
 *
 * Both the Playwright spec (assertions) and the fixture recorder/contract test
 * import these values, so a Turn can never drift between the two.
 *
 * This module is intentionally application-free: the Playwright runner imports it
 * without pulling in application code — only the Question pack's committed JSON.
 */

import goldenScript from "../questions/operations-fix-prioritisation-evidence/golden-script.json";
import conversationReplays from "../data/fixtures/conversation-replays.json";

/** The retained Conversation Question of the legacy-pilot fixture profile (#168). */
export const CONVERSATION_KEY = "operations-fix-prioritisation-evidence";
/** Its admin-authored title, used to find it in the Ready list and the Session register. */
export const CONVERSATION_TITLE = "Prioritisation of engineering fixes supported by evidence";

/** The Reference Conversation's Turn inputs, in replay order. */
const REFERENCE_TURNS: readonly string[] = goldenScript.turns.map((turn) => turn.input);

/** Admin Preview Run Turns (the preview never becomes an Attempt): the first two Turns. */
export const ADMIN_PREVIEW_TURNS = [REFERENCE_TURNS[0], REFERENCE_TURNS[1]] as const;

/**
 * The employee's Conversation Turns.
 *
 * Turn 1 and Turn 2 are the Reference Conversation's opening Turns; the employee
 * then **edits Turn 1** into the private-account-fact Turn (a new sibling root, so
 * the earlier replies are displaced) and continues from the edited path, so only
 * the active path can be assessed.
 */
export const EMPLOYEE_TURNS = {
  first: REFERENCE_TURNS[0],
  second: REFERENCE_TURNS[1],
  /** An edit of `first`: same slot in the tree, new branch root. */
  editedFirst: REFERENCE_TURNS[2],
  third: REFERENCE_TURNS[3],
  fourth: REFERENCE_TURNS[4],
} as const;

interface RecordedReplayTurn {
  output: string;
}

/** The Question's committed Reference Conversation replay. */
const referenceReplay = conversationReplays.replays.find(
  (replay) => replay.questionKey === CONVERSATION_KEY,
);
if (!referenceReplay) {
  throw new Error(
    `The acceptance Question ${CONVERSATION_KEY} has no recorded Reference Conversation replay.`,
  );
}

/**
 * The recorded (live-model) Agent replies for the Reference Conversation, in
 * order. The acceptance fixtures replay exactly these replies: the journey needs
 * no provider key, public network or token spend.
 */
export const RECORDED_AGENT_REPLIES: readonly string[] = referenceReplay.turns.map((turn) =>
  typeof turn === "string" ? turn : (turn as RecordedReplayTurn).output,
);

/** The last recorded reply, which is the Validation replay's composed deliverable. */
const FINAL_RECORDED_REPLY = RECORDED_AGENT_REPLIES[RECORDED_AGENT_REPLIES.length - 1] ?? "";

/**
 * A plain-text phrase from the recorded Reference Conversation's final reply.
 * `npm run test:acceptance-fixtures` uses it to prove the Validation replay's
 * composed deliverable is the replayed final Agent reply, not a synthetic stub.
 */
export const FIXTURE_REPLY_MARKER =
  FINAL_RECORDED_REPLY.match(/^#{1,6}\s+(.+)$/m)?.[1]?.trim() ?? FINAL_RECORDED_REPLY.slice(0, 48);

/**
 * A short plain-text snippet from a recorded Agent reply, for asserting that the
 * recorded content really rendered in the transcript. Markdown control characters
 * are stripped because the rendered text does not carry them.
 */
export function recordedReplySnippet(turnIndex: number, maxLength = 56): string {
  const reply = RECORDED_AGENT_REPLIES[turnIndex] ?? "";
  const firstLine = reply
    .split("\n")
    .map((line) => line.trim())
    .find((line) => line.length > 0);
  if (!firstLine) return "";
  const plain = firstLine
    .replace(/[#*_`|>]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return plain.slice(0, maxLength).trimEnd();
}

/** Admin credentials for the seeded demo Organization (see `.env.example`). */
export const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL?.trim() || "admin@hk.pwc.com";
export const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD || "admin";

/**
 * The employee created through the admin invite surface. The email is unique per
 * run so a repeated acceptance run against a long-lived database stays valid.
 */
export const EMPLOYEE_NAME = "Acceptance Examiner";
export const EMPLOYEE_PASSWORD = "acceptance-employee-password";
export const EMPLOYEE_JOB_TITLE = "Senior Consultant";
export const EMPLOYEE_FUNCTION = "Business";
export const EMPLOYEE_DEPARTMENT = "Finance";

/** A fresh employee email per journey, so a run against a long-lived database re-invites cleanly. */
export function acceptanceEmployeeEmail(): string {
  return `acceptance.${Date.now()}.${Math.random().toString(16).slice(2, 8)}@hk.pwc.com`;
}
