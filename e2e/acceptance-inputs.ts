/**
 * Inputs shared by the G5 acceptance journey and the committed provider fixtures.
 *
 * The acceptance run replays the Standard harness through the provider adapter in
 * fixture mode, so every Conversation Turn the browser sends must resolve to a
 * recorded exchange. Both the Playwright spec (assertions) and the fixture
 * recorder/contract test (see `scripts/acceptance-fixtures.ts`) import these
 * values, so a Turn can never drift between the two.
 *
 * This module is intentionally dependency-free: the Playwright runner imports it
 * without pulling in application code.
 */

/** The seeded Conversation Question the acceptance journey takes end to end. */
export const CONVERSATION_KEY = "sales-northwind-client-brief";
/** Its admin-authored title, used to find it in the Ready list and the evidence register. */
export const CONVERSATION_TITLE = "Northwind renewal client brief";

/** Admin Preview Run Turns (the preview never becomes an Attempt). */
export const ADMIN_PREVIEW_TURNS = [
  "Summarise the three biggest renewal risks from the account notes.",
  "Which risk has the nearest deadline, and what should the account team do first?",
] as const;

/**
 * The employee's Conversation Turns. Turn 3 is an edit of Turn 1, which creates a
 * sibling root and moves the active path; Turn 4 continues from the edited path.
 */
export const EMPLOYEE_TURNS = {
  first: "I am preparing the Northwind renewal brief. What are the three highest-priority risks, and why?",
  second: "Turn that into a two-sentence executive summary, separating confirmed facts from inference.",
  /** An edit of `first`: same slot in the tree, new branch. */
  editedFirst: "I am preparing the Northwind renewal brief. What are the five highest-priority risks, and why?",
  third: "Now give me three concrete next steps with an owner or a date for each.",
} as const;

/** The text-plus-files Submission the employee declares before finishing. */
export const SUBMISSION_TEXT = [
  "Northwind Traders renewal brief: the renewal is at risk before 31 January because the contract is",
  "not registered in the customer's new procurement workflow. The executive sponsor and our champion",
  "are leaving, active seats fell from 240 to 160, two P1 SSO tickets are older than 21 days, the",
  "requested pentest is unscheduled, the September invoice is disputed, and a competitor ran a pilot.",
  "Next steps: register the contract this week (account owner), schedule the pentest (security), and",
  "rebuild executive coverage (account lead).",
].join(" ");

/**
 * A Question the journey creates through the Admin UI with no `questions/<key>/`
 * directory: a Conversation whose harness prompt, Materials and Reference
 * Conversation are configured entirely in the workbench, then validated and taken.
 */
export const CREATED_QUESTION = {
  title: "Acceptance created conversation",
  /** The slug the Question Log derives from the title. */
  key: "acceptance-created-conversation",
  statement: "Use the account notes the agent receives to state the renewal risk in one line.",
  materials:
    "Northwind Traders account notes: the renewal is due on 31 January; the contract is not registered in the customer's procurement workflow.",
  systemPrompt:
    "You are an account-brief writer.\nQuestion context: {{questionContext}}\nAccount notes: {{materials}}\nAnswer in one sentence.",
  referenceTurnInput: "State the renewal risk in one sentence.",
  referenceSubmission:
    "The renewal is at risk before 31 January because the contract is not registered in the customer's procurement workflow.",
  replyMarker: "Created-question agent reply",
} as const;

/** The file attached to the Submission (scanned by the deterministic test scanner). */
export const SUBMISSION_ATTACHMENT = {
  name: "northwind-renewal-brief.md",
  mimeType: "text/markdown",
  content: `# Northwind Traders renewal brief\n\n${SUBMISSION_TEXT}\n`,
} as const;

/** Every recorded agent reply starts with this marker, so the journey can count replies. */
export const FIXTURE_REPLY_MARKER = "Fixture Agent Under Test reply";

/** Admin credentials for the seeded demo Organization (see `.env.example`). */
export const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL?.trim() || "admin@northstar-demo.com";
export const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD || "northstar-admin";

/**
 * The employee created through the admin invite surface. The email is unique per
 * run so a repeated acceptance run against a long-lived database stays valid.
 */
export const EMPLOYEE_NAME = "Acceptance Examiner";
export const EMPLOYEE_PASSWORD = "acceptance-employee-password";
export const EMPLOYEE_FUNCTION = "Sales";

/** A fresh employee email per journey, so a run against a long-lived database re-invites cleanly. */
export function acceptanceEmployeeEmail(): string {
  return `acceptance.${Date.now()}.${Math.random().toString(16).slice(2, 8)}@northstar-demo.com`;
}
