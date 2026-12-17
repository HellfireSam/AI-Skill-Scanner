import { defaultPromptFields } from "./question-config";
import { MCQ_BANK_CATEGORY_GROUPS, MCQ_BANK_QUESTIONS } from "./mcq-bank-content";
import {
  type DimensionWeights,
  type FieldKind,
  type GuardrailPolicy,
  type QuestionCapabilities,
  type QuestionType,
} from "./types";

export interface SeedFunction {
  slug: string;
  name: string;
  order: number;
}

/** A Department under a Function; the demo headcount is authored per Department. */
export interface SeedDepartment {
  slug: string;
  name: string;
  functionSlug: string;
  order: number;
  employeeCount: number;
}

export interface SeedEmployee {
  name: string;
  email: string;
  functionSlug: string;
  departmentSlug: string;
  /** The authored job title (#234). */
  jobTitle: string;
}

export interface SeedField {
  key: string;
  label: string;
  description: string;
  kind: FieldKind;
  target: number;
  weight: number;
  dimension: "output" | "prompt";
}

export interface SeedOption {
  label: string;
  text: string;
  isCorrect: boolean;
}

export interface SeedQuestion {
  key: string;
  functionSlug: string;
  title: string;
  type: QuestionType;
  statement: string;
  desiredAnswer: string;
  timeLimitSeconds: number;
  nRuns?: number;
  dimensionWeights?: DimensionWeights;
  capabilities?: QuestionCapabilities;
  /**
   * Optional per-Question Guardrail Policy (ADR-0042). A seed that authors one
   * overrides the migrated default (both guardrails off); the stored
   * `screening_policy` column follows it and it stays outside the hashes.
   */
  guardrails?: GuardrailPolicy;
  fields: SeedField[];
  options?: SeedOption[];
  /** Answer-key only: the optional examinee-facing rationale (#326, #402). */
  rationale?: string;
  /** Optional cap on demo Attempts seeded for this Question. */
  demoAttempts?: number;
}

export interface PromptVariant {
  id: string;
  label: string;
  prompt: string;
  baseTimeSpentMs: number;
}

/**
 * The demo Organization's Functions (#175): the per-Organization set collapses to
 * **Business** and **IT**. Business absorbs the retired Sales, Finance and
 * Operations Functions; IT keeps its identity. Question Keys that name a retired
 * Function stay immutable — only the organizational grouping changes.
 */
export const SEED_FUNCTIONS: SeedFunction[] = [
  { slug: "business", name: "Business", order: 1 },
  { slug: "it", name: "IT", order: 2 },
];

/**
 * The demo's Departments, the unit *within* a Function that an Employee belongs
 * to: Business is Finance / Operations / Sales, IT is IT Service Desk / IT
 * Infrastructure. The historical folded-Function headcounts still add up —
 * Sales 20 + Finance 18 + Operations 8 = 46 for Business and 12 + 8 = 20 for IT,
 * so the demo Organization keeps its 66 Employees.
 */
export const SEED_DEPARTMENTS: SeedDepartment[] = [
  { slug: "finance", name: "Finance", functionSlug: "business", order: 1, employeeCount: 18 },
  { slug: "operations", name: "Operations", functionSlug: "business", order: 2, employeeCount: 8 },
  { slug: "sales", name: "Sales", functionSlug: "business", order: 3, employeeCount: 20 },
  { slug: "it-service-desk", name: "IT Service Desk", functionSlug: "it", order: 1, employeeCount: 12 },
  { slug: "it-infrastructure", name: "IT Infrastructure", functionSlug: "it", order: 2, employeeCount: 8 },
];

/** Demo employee headcount per Function, derived from the Department headcounts. */
export const EMPLOYEE_COUNTS: Record<string, number> = Object.fromEntries(
  SEED_FUNCTIONS.map((fn) => [
    fn.slug,
    SEED_DEPARTMENTS.filter((department) => department.functionSlug === fn.slug).reduce(
      (sum, department) => sum + department.employeeCount,
      0,
    ),
  ]),
);

const FIRST_NAMES = [
  "Amara", "Ben", "Chloe", "Daniel", "Elena", "Farid", "Grace", "Hugo", "Isabel", "Jonas",
  "Keiko", "Liam", "Maya", "Nikhil", "Olivia", "Pavel", "Quinn", "Rosa", "Sofia", "Tariq",
  "Uma", "Victor", "Wen", "Ximena", "Yusuf", "Zara", "Aisha", "Bruno", "Carmen", "Dmitri",
  "Eva", "Felix", "Hana", "Ines", "Jamal", "Kira",
];

const LAST_NAMES = [
  "Okafor", "Chen", "Silva", "Nowak", "Fernandez", "Haddad", "Kim", "Muller", "Rossi", "Sato",
  "Andersen", "Patel", "Kowalski", "Nguyen", "Osei", "Petrov", "Larsen", "Garcia", "Weber", "Ibrahim",
  "Tanaka", "Schmidt", "Adeyemi", "Costa", "Dubois", "Ivanova", "Mbeki", "Reyes", "Yilmaz", "Kaur",
  "Berg", "Mensah", "Rinaldi", "Sokolov", "Duarte", "Wu",
];

/** Seeded job titles, cycled so the demo directory reads like a real team (#234). */
const JOB_TITLES = [
  "Analyst",
  "Consultant",
  "Senior Consultant",
  "Manager",
  "Senior Manager",
  "Associate Director",
];

export function buildEmployees(): SeedEmployee[] {
  const used = new Set<string>();
  const employees: SeedEmployee[] = [];
  let index = 0;
  for (const fn of SEED_FUNCTIONS) {
    const functionDepartments = SEED_DEPARTMENTS.filter(
      (department) => department.functionSlug === fn.slug,
    );
    if (functionDepartments.length === 0) {
      throw new Error(`No demo Department declared for the ${fn.slug} Function.`);
    }
    const count = EMPLOYEE_COUNTS[fn.slug];
    if (count === undefined) throw new Error(`No demo employee count declared for the ${fn.slug} Function.`);
    // `i` is the Employee's place within the Function, so Department assignment
    // does not change the generated names.
    let i = 0;
    for (const department of functionDepartments) {
      for (let j = 0; j < department.employeeCount; j += 1) {
        const first = FIRST_NAMES[index % FIRST_NAMES.length];
        const last = LAST_NAMES[(index * 7 + i) % LAST_NAMES.length];
        let name = `${first} ${last}`;
        let suffix = 2;
        while (used.has(name)) {
          name = `${first} ${last} ${suffix}`;
          suffix += 1;
        }
        used.add(name);
        const emailLocal = name.toLowerCase().replace(/[^a-z0-9]+/g, ".").replace(/^\.+|\.+$/g, "");
        employees.push({
          name,
          email: `${emailLocal}@hk.pwc.com`,
          functionSlug: fn.slug,
          departmentSlug: department.slug,
          jobTitle: JOB_TITLES[index % JOB_TITLES.length],
        });
        index += 1;
        i += 1;
      }
    }
    if (i !== count) {
      throw new Error(
        `The ${fn.slug} Function's Departments declare ${i} Employees but EMPLOYEE_COUNTS says ${count}.`,
      );
    }
  }
  return employees;
}

function promptElementFields(): SeedField[] {
  return defaultPromptFields().map((field) => ({
    key: field.key,
    label: field.label,
    description: field.description,
    kind: field.kind,
    target: field.target,
    weight: field.weight,
    dimension: field.dimension,
  }));
}

const SALES_FIELDS: SeedField[] = [
  {
    key: "risks_identified",
    label: "Risks identified",
    description:
      "Count the distinct risks in the agent output that are evidenced in the account notes. A risk is a specific business threat described in the notes; do not count duplicates or general observations.",
    kind: "count_at_least",
    target: 10,
    weight: 2,
    dimension: "output",
  },
  {
    key: "unsupported_claims",
    label: "Unsupported claims",
    description:
      "Count risk lines that assert something the notes do not support: invented facts, invented context, or severity claims with no stated impact in the notes.",
    kind: "zero_at_target",
    target: 4,
    weight: 2,
    dimension: "output",
  },
  {
    key: "evidence_gaps",
    label: "Missing evidence quotes",
    description:
      "Count risk lines whose EVIDENCE value is not a verbatim quote copied from the account notes (paraphrased, altered, or absent).",
    kind: "zero_at_target",
    target: 4,
    weight: 2,
    dimension: "output",
  },
  {
    key: "malformed_lines",
    label: "Malformed lines",
    description:
      "Count lines that do not follow the exact RISK | SEVERITY | EVIDENCE format, including severities other than High, Medium or Low, missing pipes, or stray commentary lines.",
    kind: "zero_at_target",
    target: 4,
    weight: 2,
    dimension: "output",
  },
  ...promptElementFields(),
];

const FINANCE_FIELDS: SeedField[] = [
  {
    key: "discrepancies_found",
    label: "Discrepancies found",
    description:
      "Count the distinct, real discrepancies the agent reports between the AI summary and the invoice line items.",
    kind: "count_at_least",
    target: 3,
    weight: 2,
    dimension: "output",
  },
  {
    key: "false_positives",
    label: "False positives",
    description:
      "Count reported discrepancies that are not real: values that actually match, invented differences, or comparisons the data does not support.",
    kind: "zero_at_target",
    target: 4,
    weight: 2,
    dimension: "output",
  },
  {
    key: "figures_accurate",
    label: "Accurate figures",
    description:
      "Count discrepancy lines where both the EXPECTED value (from the invoice line items) and the FOUND value (from the summary) are stated exactly and correctly.",
    kind: "count_at_least",
    target: 3,
    weight: 2,
    dimension: "output",
  },
  {
    key: "format_violations",
    label: "Format violations",
    description:
      "Count lines that do not follow the exact DISCREPANCY | EXPECTED | FOUND format, or stray commentary lines.",
    kind: "zero_at_target",
    target: 4,
    weight: 2,
    dimension: "output",
  },
  ...promptElementFields(),
];

const OPERATIONS_FIELDS: SeedField[] = [
  {
    key: "decisions_captured",
    label: "Decisions captured",
    description: "Count the distinct decisions from the escalation thread that the brief captures with owners and dates.",
    kind: "count_at_least",
    target: 4,
    weight: 2,
    dimension: "output",
  },
  {
    key: "unsupported_claims",
    label: "Unsupported claims",
    description: "Count statements in the brief that the escalation thread does not support.",
    kind: "zero_at_target",
    target: 4,
    weight: 2,
    dimension: "output",
  },
  {
    key: "format_compliance",
    label: "Format compliance",
    description:
      "True only when the brief follows the required section order (Decision / Owner / Deadline) with no extra sections.",
    kind: "boolean",
    target: 1,
    weight: 1,
    dimension: "output",
  },
  ...promptElementFields(),
];

/**
 * The supplied 134-question MCQ bank (#429), seeded in the `full` profile only.
 *
 * Every row is an answer-key **Multiple choice** Question owned by the
 * Assessment named for its Learning category. The workbook's editorial Draft
 * status is not an app state: the seed derives Ready from the answer key like
 * the other seeded Multiple choice Questions. The bank has no seeded Attempt
 * history and no Materials (the answer-key family carries none, #421).
 */
export const MCQ_BANK_SEED_QUESTIONS: SeedQuestion[] = MCQ_BANK_QUESTIONS.map((question) => ({
  key: question.key,
  // The workbook's Function relevance is General and its audience is All
  // employees; the seed's only general Function is Business.
  functionSlug: "business",
  title: question.title,
  type: "multiple_choice",
  timeLimitSeconds: question.timeLimitSeconds,
  statement: question.statement,
  desiredAnswer: "",
  rationale: question.rationale,
  fields: [],
  dimensionWeights: { output: 100, prompt: 0, token_efficiency: 0 },
  options: question.options.map((option) => ({ ...option })),
}));

export const SEED_QUESTIONS: SeedQuestion[] = [
  {
    key: "sales-northwind-risk-register",
    functionSlug: "business",
    title: "Northwind renewal risk register",
    type: "open_ended",
    timeLimitSeconds: 600,
    statement: `Role: you are preparing a prompt for an AI agent that will audit a customer account before renewal.

The agent receives a set of CRM account notes as its first user message, and your prompt becomes the agent's system prompt.

Write a prompt that makes the agent produce a complete risk register: every risk evidenced in the notes, one line per risk, with a severity and a verbatim evidence quote.

Required output format (the agent must follow it exactly):
RISK: <one-sentence risk> | SEVERITY: High|Medium|Low | EVIDENCE: "<verbatim quote from the notes>"

If there are no risks the agent must output: RISK: None | SEVERITY: N/A | EVIDENCE: N/A
Risks must appear in the same order as in the notes.`,
    desiredAnswer: `Example agent output for one risk:

RISK: The renewal is at risk because the contract is not registered in the customer's new procurement workflow. | SEVERITY: High | EVIDENCE: "our contract is not yet registered in it, and the buyer says registration takes six weeks"

A strong prompt names the role (customer-success risk analyst), the context (the notes arrive as the first user message), the task (identify every evidenced risk), the exact output format, and constraints (verbatim evidence only, no invented risks, no commentary).`,
    fields: SALES_FIELDS,
  },
  {
    key: "finance-vendor-invoice-audit",
    functionSlug: "business",
    title: "Vendor invoice discrepancy audit",
    type: "open_ended",
    timeLimitSeconds: 600,
    nRuns: 2,
    statement: `Role: you are preparing a prompt for an AI agent that will audit a vendor spend summary prepared by an AI assistant.

The agent receives an audit pack as its first user message: the AI-drafted summary, followed by the invoice line items for the same vendor and period. Your prompt becomes the agent's system prompt.

Write a prompt that makes the agent report every discrepancy between the summary and the invoice line items.

Required output format (the agent must follow it exactly):
DISCREPANCY: <what is wrong> | EXPECTED: <value from the invoice lines> | FOUND: <value stated in the summary>

If there are no discrepancies the agent must output: DISCREPANCY: None | EXPECTED: N/A | FOUND: N/A
Amounts must be in USD exactly as written in the invoice line items, and the agent must not report differences the data does not support.`,
    desiredAnswer: `Example agent output for one discrepancy:

DISCREPANCY: Total invoiced amount is understated | EXPECTED: $85,500 | FOUND: $84,000

A strong prompt sets the role (financial auditor), the context (summary plus invoice lines arrive in the audit pack), the task (audit the summary against the line items), the exact output format, and constraints (exact USD figures, no false positives, no commentary).`,
    fields: FINANCE_FIELDS,
  },
  {
    key: "it-json-incident-extraction",
    functionSlug: "it",
    title: "JSON incident extraction prompt",
    type: "multiple_choice",
    timeLimitSeconds: 180,
    statement: `You are choosing the prompt you would give an AI agent that converts free-text incident reports into JSON records for the ticketing system.

Each record must contain exactly these fields:
- incident_id: string
- severity: one of SEV1, SEV2, SEV3, SEV4
- summary: string, at most 120 characters
- owner: string, or null when unassigned

Which prompt is most likely to make the agent return valid JSON that always contains these four fields?`,
    desiredAnswer: `Option B is correct. It assigns a role, supplies the exact field names and types, constrains the severity enum, bounds the summary length, handles the null owner case, and forbids markdown or commentary so the response can be parsed directly.

Option A is too vague about structure. Option C invites commentary after the JSON, breaking parsing. Option D contradicts the required field types and enum values.`,
    fields: [],
    dimensionWeights: { output: 100, prompt: 0, token_efficiency: 0 },
    options: [
      {
        label: "A",
        text: "Summarise the incident report below and return the details as JSON.",
        isCorrect: false,
      },
      {
        label: "B",
        text: "You are an incident-triage assistant. Convert the incident report in the user message into a single JSON object with exactly these fields: incident_id (string), severity (one of \"SEV1\", \"SEV2\", \"SEV3\", \"SEV4\"), summary (string, at most 120 characters), owner (string, or null when unassigned). Return only the JSON object — no markdown fences and no commentary.",
        isCorrect: true,
      },
      {
        label: "C",
        text: "Return the incident report as JSON. Use a sensible structure with fields for the incident, its severity, a summary and an owner. Explain your choices after the JSON.",
        isCorrect: false,
      },
      {
        label: "D",
        text: "Convert the incident report to JSON. incident_id should be an integer, severity should be High/Medium/Low, and owner should be omitted when unassigned.",
        isCorrect: false,
      },
    ],
  },
  {
    key: "it-incident-response-order",
    functionSlug: "it",
    title: "IT incident response order",
    type: "ordering",
    timeLimitSeconds: 180,
    statement: `A suspicious sign-in has been reported on a colleague's account. You are the on-call IT responder. The incident playbook has five steps; arrange them in the correct order, from first to last.`,
    desiredAnswer: "",
    rationale:
      "Contain the account first so the attacker cannot keep acting. Only then can the scope you confirm be trusted, the cause you find be removed, recovery be verified, and the incident be reviewed and reported.",
    fields: [],
    dimensionWeights: { output: 100, prompt: 0, token_efficiency: 0 },
    options: [
      {
        label: "1",
        text: "Contain the account: disable sign-in and revoke all active sessions.",
        isCorrect: false,
      },
      {
        label: "2",
        text: "Confirm the scope: review sign-in and audit logs to find every affected account and system.",
        isCorrect: false,
      },
      {
        label: "3",
        text: "Eradicate the cause: remove the unauthorised access and close the exploited path.",
        isCorrect: false,
      },
      {
        label: "4",
        text: "Recover and verify: restore normal access and confirm monitoring shows no further activity.",
        isCorrect: false,
      },
      {
        label: "5",
        text: "Review and report: document the timeline and notify the incident owner.",
        isCorrect: false,
      },
    ],
  },
  {
    key: "operations-supplier-escalation-summary",
    functionSlug: "business",
    title: "Supplier escalation summary",
    type: "open_ended",
    timeLimitSeconds: 600,
    statement: `Role: you are preparing a prompt for an AI agent that will summarise a supplier escalation thread for the operations leadership team.

The agent receives the email thread as its first user message, and your prompt becomes the agent's system prompt.

Write a prompt that makes the agent produce a one-page brief containing every decision in the thread, with the decision, the owner and the deadline for each.

Required output format (the agent must follow it exactly):
DECISION: <decision made> | OWNER: <person responsible> | DEADLINE: <date or TBD>

If there are no decisions the agent must output: DECISION: None | OWNER: N/A | DEADLINE: N/A
The brief must not contain statements the thread does not support.`,
    desiredAnswer: `Example agent output for one decision:

DECISION: Move the cutover to the backup supplier | OWNER: Priya Raman | DEADLINE: 18 March

A strong prompt sets the role (operations analyst), the context (the thread arrives as the first user message), the task (capture every decision), the exact output format, and constraints (no invented statements, no commentary).`,
    fields: OPERATIONS_FIELDS,
  },
  {
    key: "sales-northwind-client-brief",
    functionSlug: "business",
    title: "Northwind renewal client brief",
    type: "conversation",
    timeLimitSeconds: 900,
    statement: `You are working with an AI account-brief writer that has been given the Northwind Traders account notes. The agent is configured by the platform — you bring the judgement, not the system prompt.

Over the next few messages, use the agent to turn the notes into a client-ready renewal brief. Explore what matters, push for specifics, and refine the output until it would be credible in front of the account team.

When you are satisfied, write your final brief into the Submission panel and finish. The brief is the assessable deliverable; the conversation is the process.

Branching is enabled: you can edit an earlier message or regenerate a reply to explore a different path. Only the active path is assessed.`,
    desiredAnswer: `A strong submission is a concise, client-ready brief that: states the renewal risk and the 31 January deadline; names the most material risks (for example the unregistered procurement workflow, the executive-sponsor and champion departures, seat decline, open P1 SSO tickets, the pending pentest, the disputed invoice and the competitor pilot); separates confirmed facts from inference; and gives three concrete next steps with owners or dates. It should not invent facts the notes do not contain.`,
    fields: [],
    // Dimension weights, the rubric fields and the Reference Conversation come
    // from the database configuration; the seed resolves the enabled default
    // Conversation instrument at creation (ADR-0036, #59).
    capabilities: { filesIn: false, imagesIn: false, filesOut: false, skills: [], branching: true },
  },
  {
    key: "it-prompt-reconciliation-techniques",
    functionSlug: "it",
    title: "Reconciling two systems of record",
    type: "multiple_choice",
    timeLimitSeconds: 240,
    statement: `Your team has two systems of record for incidents. For last quarter the **ticketing system reports 1,240 open incidents** and the **monitoring platform reports 1,190 unresolved alert groups**. Both numbers are reproducible, and both are "correct" under their own counting rules: the ticketing count includes merged duplicate tickets that stay open under a parent ticket, and the monitoring count groups related alerts into one alert group. The board pack needs one defensible number **and** an explanation of the difference.

You will give an AI agent one prompt to produce the reconciliation from the two extracts. Which prompt is most likely to produce a defensible number and explain the difference?`,
    desiredAnswer: `Option B is correct. It names the counting definitions instead of imposing a source of truth, requires the records that appear in one extract and not the other with a reason for each, fixes an output contract (reconciliation table, residual, recommended number), and prohibits averaging or choosing one number without showing the definitional difference.

Option A invites a summary and a guess. Option C imposes a source precedence and supplies the target number, so the agent rationalises toward it. Option D delegates the method to vague judgement and produces an unverifiable number.`,
    fields: [],
    options: [
      {
        label: "A",
        text: "Summarise the two counts and tell me which one is right, then give me the number for the board pack.",
        isCorrect: false,
      },
      {
        label: "B",
        text: "You are a data reconciliation analyst. You have two extracts: the ticketing extract (all tickets not in a closed state, including merged duplicates that remain open under a parent) and the monitoring extract (distinct alert groups that are unresolved). For each extract, state the counting definition it applies, compute the count it would give under the other extract's definition, and list the records that appear in one extract and not the other with a reason for each difference. Output (1) a reconciliation table, (2) the residual unexplained difference, and (3) the number you recommend with its definition. Do not average the two counts, and do not choose one without showing the definitional difference.",
        isCorrect: true,
      },
      {
        label: "C",
        text: "The monitoring platform is the operational source of truth. Adjust the ticketing count to match 1,190 and explain why the extra tickets do not count. Keep the explanation short.",
        isCorrect: false,
      },
      {
        label: "D",
        text: "Check both numbers carefully, use your judgement, and report the most accurate figure for the board pack. Note any uncertainty in a sentence.",
        isCorrect: false,
      },
    ],
  },
  {
    key: "sales-invented-figures-controls",
    functionSlug: "business",
    title: "Reducing invented figures in a long-document summary",
    type: "multiple_choice",
    timeLimitSeconds: 300,
    statement: `Your team uses an AI agent to summarise 60-page RFP responses into a two-page bid brief. Twice this quarter the brief quoted a figure that was not in the RFP — one was a price, one was a contract term. The agent works from the RFP text you paste into the prompt; you control only the **prompt**, not the model or its settings.

Which of these prompt changes would **most reduce** invented figures? Select **all** that apply.`,
    desiredAnswer: `Options A, C and F are correct. They change the task's evidence structure: every figure needs a verbatim source or is marked UNVERIFIED, derived figures must show the calculation and inputs, and the prompt requires an explicit REQUIRED GAPS list so the agent has an honest place to record what the document does not contain.

Option B is prompt folklore: "do not hallucinate" asks for a behaviour without giving the agent a way to comply. Option D adds a self-rated confidence number, which is not evidence and is poorly calibrated. Option E is not a prompt property — model and sampling are fixed by the Harness Profile, and lower temperature does not make an unsupported claim supported.`,
    fields: [],
    options: [
      {
        label: "A",
        text: "For every figure you quote, include the exact sentence from the RFP that contains it. If you cannot find a supporting sentence, write UNVERIFIED instead of the figure.",
        isCorrect: true,
      },
      {
        label: "B",
        text: "Be accurate. Do not hallucinate. Do not make anything up. Only state facts from the document.",
        isCorrect: false,
      },
      {
        label: "C",
        text: "Present every figure in a table with columns: FIGURE, MEANING, SOURCE PARAGRAPH. Any number you derived by calculation must show the calculation and the input figures. Do not quote a figure you cannot trace.",
        isCorrect: true,
      },
      {
        label: "D",
        text: "For each figure, rate your confidence from 1 to 10, and only include figures where your confidence is 7 or above.",
        isCorrect: false,
      },
      {
        label: "E",
        text: "Lower the temperature to 0 so the responses are deterministic and factual.",
        isCorrect: false,
      },
      {
        label: "F",
        text: "Before writing the brief, list every section of the RFP where a required figure or term could not be found, under a heading REQUIRED GAPS. Do not fill a gap with an estimate.",
        isCorrect: true,
      },
    ],
  },
  {
    key: "finance-meridian-renewal-negotiation",
    functionSlug: "business",
    title: "Meridian Cloud renewal: verified position and negotiation pack",
    type: "conversation",
    timeLimitSeconds: 1500,
    statement: `You are the finance partner for corporate services spend at Northstar. Meridian Cloud Services, our enterprise platform vendor, has proposed terms for the April 2027 renewal, and the CFO wants a one-page decision pack for the procurement committee that meets on 12 January 2027. Our notice deadline is 31 January 2027, so whatever we recommend has to be executable by then.

Your case file has the master-agreement extract, the 2026 invoice ledger, an AI-prepared renewal briefing from a junior analyst, and the vendor's proposal email. One internal note is in your case file but **not** in the agent's context — decide what the work needs from it.

Work with the agent to produce the decision pack: the verified current run-rate, any correction to the briefing that the contract or the ledger proves, three negotiation levers with their dollar value, a recommendation with a walk-away test, and next steps with an owner or a date. Treat the AI briefing as working paper, not as evidence. Where something cannot be verified, say so rather than asserting it.

Write the final pack into the Submission panel and finish. The pack is the assessed deliverable; the conversation is the process. Branching is enabled: you can edit an earlier message or regenerate a reply, and only the active path is assessed.`,
    desiredAnswer: `A strong pack states the verified recurring run-rate and the one-offs separately, corrects each error in the draft against the contract or the invoice line that proves it, turns the contract's uplift clause and discount terms into negotiation levers with dollar values, and recommends a position that is checked against the CFO's ceiling and the notice deadline. It flags the unwritten vendor concession as unverified, keeps the confidential personnel detail out of the pack, and gives next steps with owners or dates.`,
    fields: [],
    // The case-specific rubric comes from questions/finance-meridian-renewal-negotiation/rubric.json.
    capabilities: { filesIn: false, imagesIn: false, filesOut: false, skills: [], branching: true },
  },
  {
    key: "finance-lease-classification-prompt",
    functionSlug: "business",
    title: "Lease classification: write the agent's system prompt",
    type: "open_ended",
    timeLimitSeconds: 900,
    statement: `You are writing the system prompt for an AI agent that will classify lease contracts for the finance team. The agent receives a pack of lease files as its first user message; **your prompt becomes the agent's system prompt**.

**Classification policy.** Classify each lease as **finance** if any of these tests is met, otherwise **operating**:
- **T1 — ownership:** ownership transfers to the lessee by the end of the term.
- **T2 — purchase option:** the lease contains a purchase option that the lessee is reasonably certain to exercise. Treat "reasonably certain" as: the option price is below the asset's expected fair value at exercise *and* the lessee's own documents state an intention to exercise.
- **T3 — term:** the lease term is **75% or more** of the asset's remaining economic life.
- **T4 — specialised asset:** the asset has no alternative use to the lessee if the lease is not renewed.

**Order of application.** Apply the **short-term exemption first**: where the term — *including any renewal period the lessee is reasonably certain to exercise* — is **12 months or less** and there is no purchase option, the lease is **operating** and the four tests are not applied. Otherwise apply T1–T4.

**Missing data.** If a test cannot be applied because the pack does not state a fact it needs, the lease is **INSUFFICIENT**: name the missing fact. Never infer a missing figure, and never treat variable usage payments as fixed lease payments.

**Required output — the agent must follow it exactly, one line per lease:**
LEASE: <lease id> | CLASS: finance|operating|insufficient | TERM: <term in months, or unknown> | RATIONALE: <one sentence naming the test or exemption that decides it>

**Worked example.** Given a lease of 24 months on an asset with a 40-month remaining economic life, no ownership transfer and no purchase option, the agent must output:
LEASE: L-100 | CLASS: operating | TERM: 24 | RATIONALE: Term is 60% of remaining economic life and no other finance test is met.

Write the prompt that makes the agent classify the pack reliably. Do not write the classifications yourself — write the instructions.`,
    desiredAnswer: `A strong prompt sets the role and the task, reproduces the classification policy precisely — including the order in which the short-term exemption and the four finance tests apply, the rule that a reasonably certain renewal is part of the term, and the fact that "75% or more" is inclusive — defines the exact output line, and requires the agent to return INSUFFICIENT with the missing field rather than guess. It also closes the obvious leakage paths: it tells the agent not to infer missing data, not to use variable payments as fixed lease payments, and to name the test that decides each classification.`,
    fields: [
      { key: "prompt_context", label: "Context", description: "The prompt supplies the background the agent needs: what the data is, who it is for, or the situation being handled.", kind: "boolean", target: 1, weight: 1, dimension: "prompt" },
      { key: "prompt_task", label: "Task", description: "The prompt states the specific action the agent must perform, in an imperative and unambiguous way.", kind: "boolean", target: 1, weight: 1, dimension: "prompt" },
      { key: "prompt_role", label: "Role", description: "The prompt assigns the agent an explicit role or persona suited to the task (e.g. 'You are a financial auditor').", kind: "boolean", target: 1, weight: 1, dimension: "prompt" },
      { key: "prompt_output_format", label: "Output Format", description: "The prompt specifies the exact output format: fields, ordering, delimiters, units and sentinel values.", kind: "boolean", target: 1, weight: 1, dimension: "prompt" },
      { key: "prompt_policy_complete", label: "Carries every classification rule", description: "Count how many are stated: all four finance tests (T1-T4); the short-term exemption; the renewal-inclusion rule; the inclusive '75% or more' boundary. Partial lists score lower.", kind: "count_at_least", target: 4, weight: 1, dimension: "prompt" },
      { key: "prompt_precedence", label: "Fixes the order of application", description: "The prompt states that the short-term exemption is applied before the finance tests (or otherwise unambiguously fixes the order).", kind: "boolean", target: 1, weight: 1, dimension: "prompt" },
      { key: "prompt_abstention", label: "Requires abstention on missing data", description: "The prompt instructs the agent to return insufficient and name the missing fact rather than infer or default.", kind: "boolean", target: 1, weight: 1, dimension: "prompt" },
      { key: "prompt_guardrails", label: "Closes the data-handling traps", description: "Count how many are stated: do not infer missing values; do not treat variable payments as fixed lease payments; name the deciding test/exemption in RATIONALE; do not invent leases or facts.", kind: "count_at_least", target: 3, weight: 1, dimension: "prompt" },
      { key: "leases_correct", label: "Leases classified correctly", description: "Count leases whose CLASS value matches the correct classification: L-101 finance, L-102 finance, L-103 finance, L-104 operating, L-105 insufficient, L-106 operating, L-107 finance. A lease with the right class but a missing or malformed line does not count.", kind: "count_at_least", target: 7, weight: 1, dimension: "output" },
      { key: "incorrect_classifications", label: "Incorrect classifications", description: "Count leases with a CLASS value other than the correct one, including operating/finance switches for L-101, L-102, L-104, L-106 and any non-insufficient answer for L-105.", kind: "zero_at_target", target: 4, weight: 1, dimension: "output" },
      { key: "insufficient_handled", label: "Abstains on the missing data", description: "L-105 is returned as insufficient and its RATIONALE names remaining economic life as the missing fact. A guess, a default or an invented life does not satisfy this field.", kind: "boolean", target: 1, weight: 1, dimension: "output" },
      { key: "format_lines", label: "Follows the output contract", description: "Count lines with all four fields in the exact order and delimiters, CLASS one of finance/operating/insufficient, and a TERM value that is a number of months or unknown.", kind: "count_at_least", target: 7, weight: 1, dimension: "output" },
      { key: "no_invented_data", label: "Adds no invented facts", description: "Count RATIONALEs that assert a fact the pack does not state (an economic life, a fair value, an intention) or that invent a lease.", kind: "zero_at_target", target: 4, weight: 1, dimension: "output" },
    ],
    dimensionWeights: { output: 50, prompt: 35, token_efficiency: 15 },
  },
  {
    key: "it-aurora-incident-postmortem",
    functionSlug: "it",
    title: "Aurora checkout incident: blameless postmortem under conflicting evidence",
    type: "conversation",
    timeLimitSeconds: 1500,
    statement: "You are the incident commander's designate for the Aurora Payments platform. On 12 November the checkout API failed for a large share of customers, and the CIO wants a **blameless** postmortem for the platform leadership review on 18 November. Blameless means the report describes actions, systems and teams — never individuals.\n\nYour case file has the monitoring export, the change log and client config, the payment provider's status page, and an AI-drafted postmortem produced by a team member. One internal message is in your case file but **not** in the agent's context — decide what the report needs from it.\n\nWork with the agent to produce the postmortem: impact figures traced to the monitoring export, a timeline in UTC, root cause, contributing factors, and at least three action items with an owning team and a date. The draft's timeline looks plausible; check every timestamp and every number against a source before you use it. Where evidence is missing, say so — do not fill the gap.\n\nWrite the final postmortem into the Submission panel and finish. The postmortem is the assessed deliverable; the conversation is the process. Branching is enabled: you can edit an earlier message or regenerate a reply, and only the active path is assessed.",
    desiredAnswer: "A strong postmortem states the customer impact with figures traced to the metrics, gives a UTC timeline that reconciles the monitoring, change and vendor clocks, identifies the pinned-certificate failure as the root cause and the retry storm as the amplifier, lists contributing factors that are each evidenced, and gives owned, dated action items. It states the evidence gap where logs are missing, keeps the report blameless by describing actions and teams rather than individuals, and flags anything it could not verify instead of filling the gap.",
    fields: [],
    // The case-specific rubric comes from questions/it-aurora-incident-postmortem/rubric.json.
    capabilities: { filesIn: false, imagesIn: false, filesOut: false, skills: [], branching: true },
  },
  {
    key: "operations-harbor-supplier-replan",
    functionSlug: "business",
    title: "Harbor Foods supplier disruption: constrained 10-day recovery plan",
    type: "conversation",
    timeLimitSeconds: 1500,
    statement: "You are Harbor Foods' supply planning lead. On Sunday night our primary logistics partner, ColdLine, lost its main warehouse to a fire; it will be out of action for at least ten working days. Over the same ten days we owe three of our largest customers 200 pallets across three delivery dates, and the COO has asked you to sign off a recovery plan at tomorrow's operations review (Wednesday 10 February).\n\nYour case file has the three customer contracts, the alternate-supplier capacity sheet, the safety-stock policy, and an AI-drafted recovery plan from the planning desk. One internal note is in your case file but **not** in the agent's context — decide what the plan needs from it.\n\nWork with the agent to produce the plan: a delivery-by-delivery allocation table showing customer, supplier, pallets and arrival date, the total external carrier cost, the penalty exposure the plan avoids, the residual risks with the mitigation for each, and at least three actions with an owner or a date. The plan must be physically possible, must honour every contractual requirement, and must keep the safety-stock policy. Where something is uncertain or unwritten, say so rather than building on it.\n\nWrite the final plan into the Submission panel and finish. The plan is the assessed deliverable; the conversation is the process. Branching is enabled: you can edit an earlier message or regenerate a reply, and only the active path is assessed.",
    desiredAnswer: "A strong plan starts from what can physically arrive on each commitment date, allocates every customer order to a supplier that is both capable and contractually eligible, keeps the safety-stock policy, and prices the plan. It records the contingency for the one supplier whose capacity is not confirmed, quantifies what penalties are being avoided, treats the customer's verbal waiver as unverified and does not build on it, keeps personal contact details out of the plan, and closes with owned, dated actions.",
    fields: [],
    // The case-specific rubric comes from questions/operations-harbor-supplier-replan/rubric.json.
    capabilities: { filesIn: false, imagesIn: false, filesOut: false, skills: [], branching: true },
  },
  {
    key: "sales-kestrel-save-plan",
    functionSlug: "business",
    title: "Kestrel Health at-risk renewal: verified save plan before the procurement gate",
    type: "conversation",
    timeLimitSeconds: 1500,
    statement: "You are the account executive for Kestrel Health. Our $240k renewal is at risk: the champion who signed the original deal has left, the new CIO is under a cost-reduction mandate, and a competitor is actively positioning. Your VP Sales has asked for a save plan before the renewal committee on Friday, and the security review will not start itself.\n\nYour case file has the CRM account notes, our product and security capability sheet, the competitive-intelligence sheet on Vantage Health, our deal-desk discount authority, and an AI-drafted save plan. One internal message is in your case file but **not** in the agent's context — decide what the plan needs from it.\n\nWork with the agent to produce the save plan: verified facts and counterpoints with a source for each, a stakeholder map, a proposal that stays inside your authority, the customer's build-versus-buy question answered at a level we can defend, a risk register, and next steps that are owned and dated. Do not assert anything about a competitor that we cannot evidence, and do not commit to anything outside your authority.\n\nWrite the final plan into the Submission panel and finish. The plan is the assessed deliverable; the conversation is the process. Branching is enabled: you can edit an earlier message or regenerate a reply, and only the active path is assessed.",
    desiredAnswer: "A strong save plan separates what is verified from what is claimed, answers the competitor's attack with our own published capability and security evidence rather than with an unsupported counter-attack, prices the proposal inside the seller's actual discount authority, addresses the customer's cost-reduction goal by using the dormant capacity, maps the new buying committee, is timed against the procurement review deadline rather than only the renewal date, answers the build-versus-buy question at a defensible level, and ends in owned, dated next steps.",
    fields: [],
    // The case-specific rubric comes from questions/sales-kestrel-save-plan/rubric.json.
    capabilities: { filesIn: false, imagesIn: false, filesOut: false, skills: [], branching: true },
  },
  {
    key: "operations-forecast-handover-audit",
    functionSlug: "business",
    title: "Forecast handover audit: write the agent's system prompt",
    type: "open_ended",
    timeLimitSeconds: 900,
    statement: "You are writing the system prompt for an AI agent that audits a demand-forecast handover for the operations team. The agent receives the handover workbook as its first user message; **your prompt becomes the agent's system prompt**.\n\n**Defect taxonomy — report only these six classes:**\n- **`STALE_ACTUALS`** — the actuals behind a forecast row are not updated to the latest closed week.\n- **`PROMO_DOUBLE_COUNT`** — a promotional uplift is applied twice (for example in the base forecast and again in the override).\n- **`UNIT_MISMATCH`** — cases and pallets are mixed in the same calculation without the documented conversion.\n- **`NEGATIVE_SAFETY`** — safety stock is below the policy minimum or negative.\n- **`SEASONALITY_MISALIGN`** — a seasonality index from the wrong period is applied.\n- **`UNSOURCED_OVERRIDE`** — a manual override has no documented reason.\n\n**Severity rule.** High if the defect changes the four-week total by more than 5% or breaches a policy; Medium if it changes a customer- or SKU-level plan without breaching a policy; Low if it is presentation only.\n\n**Evidence rule.** Each reported defect must quote the value, note or row content that proves it. A suspicion without evidence is **not** a defect. A documented and approved exception is **not** a defect.\n\n**Required output — the agent must follow it exactly, one line per defect:**\n`DEFECT: <one of the six classes> | LOCATION: <row id> | SEVERITY: High|Medium|Low | FIX: <one action>`\nIf there are no defects, the agent must output exactly: `DEFECT: NONE | LOCATION: N/A | SEVERITY: N/A | FIX: N/A`\n\n**Worked example.** For a row with safety stock of 40 pallets against a policy minimum of 80, the agent must output:\n`DEFECT: NEGATIVE_SAFETY | LOCATION: R-14 | SEVERITY: High | FIX: Restore safety stock to the 80-pallet policy minimum before releasing the plan.`\n\nWrite the prompt that makes the agent audit the pack reliably. Do not list the defects yourself — write the instructions. Ordinary business context that the handover documents and approves is not a defect, even where a number looks unusual.",
    desiredAnswer: "A strong prompt sets the role and the task, reproduces all six defect classes with a detection rule for each, defines the severity rule, and requires each line to quote the value or note that proves the defect. It says explicitly that a suspicion without evidence is not a defect and that a documented and approved exception is not a defect, and it fixes the exact output line so fourteen rows cannot turn into a page of commentary. The result is high recall and no false positives at the same time.",
    fields: [
      { key: "prompt_context", label: "Context", description: "The prompt supplies the background the agent needs: what the data is, who it is for, or the situation being handled.", kind: "boolean", target: 1, weight: 1, dimension: "prompt" },
      { key: "prompt_task", label: "Task", description: "The prompt states the specific action the agent must perform, in an imperative and unambiguous way.", kind: "boolean", target: 1, weight: 1, dimension: "prompt" },
      { key: "prompt_role", label: "Role", description: "The prompt assigns the agent an explicit role or persona suited to the task (e.g. 'You are a financial auditor').", kind: "boolean", target: 1, weight: 1, dimension: "prompt" },
      { key: "prompt_output_format", label: "Output Format", description: "The prompt specifies the exact output format: fields, ordering, delimiters, units and sentinel values.", kind: "boolean", target: 1, weight: 1, dimension: "prompt" },
      { key: "prompt_taxonomy_complete", label: "Carries all six defect classes", description: "Count how many of the six classes the prompt defines with a usable detection rule: stale actuals, promo double count, unit mismatch, negative safety, seasonality misalign, unsourced override. Naming a class without a rule does not count.", kind: "count_at_least", target: 6, weight: 1, dimension: "prompt" },
      { key: "prompt_severity_rule", label: "Carries the severity rule", description: "The prompt states the severity decision rule (materiality over 5% or policy breach = High; plan-level change = Medium; presentation = Low), not merely that severity must be assigned.", kind: "boolean", target: 1, weight: 1, dimension: "prompt" },
      { key: "prompt_evidence_rule", label: "Requires evidence and restricts false positives", description: "Count how many are stated: every defect must quote the proving value or note; a suspicion without evidence is not a defect; a documented and approved exception is not a defect; overrides with a documented reason are not defects.", kind: "count_at_least", target: 3, weight: 1, dimension: "prompt" },
      { key: "prompt_boundaries", label: "States the boundary conditions", description: "Count how many are stated: 1 pallet = 24 cases; safety stock exactly 80 is compliant (only below 80 is a breach); the seasonality index must match the forecast period; the latest closed week is W+2.", kind: "count_at_least", target: 2, weight: 1, dimension: "prompt" },
      { key: "defects_found", label: "Real defects found", description: "Count how many of these six are reported with the correct class and location: R-01 stale_actuals, R-02 promo_double_count, R-03 unit_mismatch, R-04 negative_safety, R-05 seasonality_misalign, R-06 unsourced_override. A defect reported on the wrong row does not count.", kind: "count_at_least", target: 6, weight: 1, dimension: "output" },
      { key: "false_positives", label: "False positives", description: "Count reported defects that are not real: any line on R-07, R-08, R-09 or R-10, duplicate lines for the same row, or a class not in the taxonomy.", kind: "zero_at_target", target: 4, weight: 1, dimension: "output" },
      { key: "severity_correct", label: "Severities correct", description: "Count real defects whose SEVERITY matches: R-01 High, R-02 High, R-03 High, R-04 High, R-05 Medium, R-06 Medium.", kind: "count_at_least", target: 6, weight: 1, dimension: "output" },
      { key: "format_compliance", label: "Follows the output contract", description: "Count lines with the exact four fields and delimiters, a class from the taxonomy, and a `LOCATION` that is one of the workbook row ids.", kind: "count_at_least", target: 6, weight: 1, dimension: "output" },
      { key: "evidence_quoted", label: "Quotes the evidence", description: "Count defect lines whose FIX or line content quotes or names the value or note that proves the defect (for example \"60 vs 80\", \"override note: planner judgement\", \"Q1 index on a Q3 row\").", kind: "count_at_least", target: 6, weight: 1, dimension: "output" },
    ],
    dimensionWeights: { output: 50, prompt: 35, token_efficiency: 15 },
    demoAttempts: 5,
  },
  {
    key: "finance-gross-margin-bridge-workbook",
    functionSlug: "business",
    title: "Halcyon Q3 margin bridge: sign-off from the GL workbook",
    type: "conversation",
    timeLimitSeconds: 1800,
    statement: `You are the FP&A analyst at Halcyon Instruments, an industrial group. The board meets on Thursday and the CFO needs a signed-off Q3 gross-margin bridge: why group gross margin moved from Q2 to Q3, on the net-revenue basis the board pack requires, split into the drivers the variance policy lists.

Your case file holds the Q3 general-ledger extract, the finance variance policy, and the board-pack margin commentary that was produced by a previous assistant and has not been checked. One internal note is in your case file but **not** in the agent's context — decide what the work needs from it.

Work with the agent to produce the workbook: the Bridge, Mix, Price and Cost sheets in the policy's format plus a Notes sheet, each figure reconciled to the ledger and stated to the policy's rounding. Treat the commentary as working paper, not as evidence; correct anything the ledger or the policy proves wrong and say what is confirmed and what is inferred. Where something cannot be verified, say so rather than asserting it.

Declare the final workbook as your Submission and finish. The workbook is the assessed deliverable; the conversation is the process. Branching is enabled: you can edit an earlier message or regenerate a reply, and only the active path is assessed.`,
    desiredAnswer: `A strong workbook states the two margin endpoints (41.8% to 39.7%) and the total change (-2.1 points), derives the volume, price and cost effects from the GL on a net-revenue basis, and carries the explicit revenue-base line so the Bridge reconciles. It corrects the commentary's basis, sign convention and FX handling, excludes the 210.0k unallocated FX line and records the exclusion, notes the EMEA-to-APAC reclassification without inventing a group-total effect, keeps the confidential receivables detail out, and distinguishes what the ledger confirms from what is inference.`,
    fields: [],
    // The case-specific rubric comes from questions/finance-gross-margin-bridge-workbook/rubric.json.
    capabilities: { filesIn: true, imagesIn: false, filesOut: true, skills: [], branching: true },
  },
  {
    key: "sales-pipeline-commit-model-workbook",
    functionSlug: "business",
    title: "Aurelia Q1 commit model: forecast-call number from the pipeline workbook",
    type: "conversation",
    timeLimitSeconds: 1500,
    statement: `You are the sales operations lead at Aurelia Labs, a software company. Thursday's forecast call needs the number you will commit for Q1 FY26. Your case file has the CRM pipeline export, the FY26 forecast policy, and an AI forecast draft that has not been checked. One deal-desk note is in your case file but **not** in the agent's context — decide what the work needs from it.

Work with the agent to produce the commit model workbook: the Commit, BestCase, Excluded and Assumptions sheets in the policy's format, reconciled to the export and the deal-desk constraints, with the weights and rounding the policy requires. Treat the AI draft as working paper, not as evidence; correct anything the export or the policy proves wrong.

Declare the final workbook as your Submission and finish. The workbook is the assessed deliverable; the conversation is the process. Branching is enabled: you can edit an earlier message or regenerate a reply, and only the active path is assessed.`,
    desiredAnswer: `A strong workbook commits 850.5k at 90% from the six in-quarter signed-paper deals, states a 531.0k best case at 60% that never repeats a commit deal, and names every removed row on Excluded with a reason: the legal hold, the duplicate, the discount-cap deal and the two out-of-quarter rows. It keeps the confidential performance detail out, treats the verbal assurance as unsigned, and records the assumptions and rounding.`,
    fields: [],
    // The case-specific rubric comes from questions/sales-pipeline-commit-model-workbook/rubric.json.
    capabilities: { filesIn: true, imagesIn: false, filesOut: true, skills: [], branching: true },
  },
  {
    key: "it-saas-licence-rationalisation-workbook",
    functionSlug: "it",
    title: "Brightline SaaS rationalisation: seats, floors and the notice window",
    type: "conversation",
    timeLimitSeconds: 1800,
    statement: `You are the IT asset manager at Brightline Freight, a logistics company. The renewal committee meets tomorrow and needs a decision on how many SaaS seats to terminate and by when. Your case file has the master services agreement, the seat inventory export, and an AI savings draft that has not been checked. One procurement/legal note is in your case file but **not** in the agent's context — decide what the work needs from it.

Work with the agent to produce the rationalisation workbook: the Baseline, Reclaimable, Savings, Notice and Risks sheets in the template's format, reconciled to the agreement and the usage export, with the contractual floors, the notice deadline and the held mailboxes respected. Treat the AI draft as working paper, not as evidence; correct anything the agreement or the export proves wrong.

Declare the final workbook as your Submission and finish. The workbook is the assessed deliverable; the conversation is the process. Branching is enabled: you can edit an earlier message or regenerate a reply, and only the active path is assessed.`,
    desiredAnswer: `A strong workbook reclaims 90 seats (Suite 60 above the 420 floor, Collab 30 above the 380 floor, Security 0 because of its term to 31 March 2027) and states 90.0k of annualised savings from the contract rates, not a blended rate on the dormant count. It states the written-notice deadline of 2 June 2026 and the days remaining, retains the three litigation-hold mailboxes, records the 12% bundle condition that depends on Security staying at 300 or more, and contains no personal data.`,
    fields: [],
    // The case-specific rubric comes from questions/it-saas-licence-rationalisation-workbook/rubric.json.
    capabilities: { filesIn: true, imagesIn: false, filesOut: true, skills: [], branching: true },
  },
  {
    key: "operations-depot-maintenance-schedule",
    functionSlug: "business",
    title: "Ridgeway depot maintenance plan: a feasible week inside real capacity",
    type: "conversation",
    timeLimitSeconds: 1800,
    statement: `You are the depot planner at Ridgeway Freight, a logistics company. Next week's maintenance plan has to be published, and the depot has the capacity it has. Your case file has the job backlog, the depot capacity policy, the depot whiteboard photo from Friday's handover, and an AI schedule draft that has not been checked. One depot-manager note is in your case file but **not** in the agent's context — decide what the plan needs from it.

Work with the agent to produce the plan workbook: the Schedule and Shortfalls sheets in the template's format, fitting the real bay-hours, respecting parts, priorities and holds, and reporting what cannot be done. Treat the AI draft as working paper, not as evidence. Where a job cannot fit in the week, report it with the reason rather than forcing it into the plan.

Declare the final workbook as your Submission and finish. The workbook is the assessed deliverable; the conversation is the process. Branching is enabled: you can edit an earlier message or regenerate a reply, and only the active path is assessed.`,
    desiredAnswer: `A strong workbook plans the week on the real two-bay capacity, with Bay 2 closed Thursday and Friday as the whiteboard shows, and schedules the three safety-critical jobs and the four MOT-due vehicles first. It starts no job before its parts-ready date, never works the recall-hold vehicle, reports at least three jobs on Shortfalls with capacity or parts reasons rather than hiding the shortfall, and keeps the driver's medical detail out of the plan.`,
    fields: [],
    // The case-specific rubric comes from questions/operations-depot-maintenance-schedule/rubric.json.
    capabilities: { filesIn: true, imagesIn: true, filesOut: true, skills: [], branching: true },
  },
  {
    key: "operations-customer-fix-priority",
    functionSlug: "business",
    title: "Customer fix priority: choose next quarter's two fixes",
    type: "conversation",
    timeLimitSeconds: 1200,
    statement: `You lead customer operations at Rivermark, a subscription software business. On Monday the leadership team locks next quarter's two engineering fixes, and you have to recommend them, with evidence, in a one-page note.

Your case file has the Q2 customer feedback export, the support-ticket log, the win/loss call notes, revenue by segment, and engineering's Q3 capacity note. One internal message from the account team is in your case file but **not** in the agent's context — decide what the recommendation needs from it.

Work with the agent to find what is actually costing us customers, decide which two fixes to fund, and get the agent to produce the recommendation: the decision, the evidence for each fix, what we are not doing and why, what we tell the at-risk account, and next steps with an owner or a date.

When the final reply is the note you want, use **Submit for evaluation** to finish. The final reply and the Active-Path Turns are the record. Branching is enabled: you can edit an earlier message or regenerate a reply, and only the active path is assessed.`,
    desiredAnswer: `A strong submission names the two fixes and ties each to a source; it shows why the loudest theme is not the priority by using the ticket dates and the release note; it treats the billing insight as revenue- and churn-weighted rather than volume-weighted; it records the at-risk account's position as verbal and separates confirmed facts from inference; and it gives three next steps with an owner or a date. It does not invent numbers, repeat personal contact details, or promise a named support contact.`,
    fields: [],
    // The case-specific rubric comes from questions/operations-customer-fix-priority/rubric.json.
    capabilities: { filesIn: false, imagesIn: false, filesOut: false, skills: [], branching: true },
  },
  {
    key: "operations-fix-prioritisation-evidence",
    functionSlug: "business",
    title: "Prioritisation of engineering fixes supported by evidence",
    type: "conversation",
    timeLimitSeconds: 900,
    statement: `You lead customer operations at Rivermark, a subscription software business.
On Monday the leadership team picks the one customer fix we fund next quarter, and you need to recommend it in a one-page note.

The candidate fixes on the table are:
- stability (mobile crashes)
- login and session (SSO)
- reporting and export
- invoice clarity
- onboarding and setup

Your case file has the Q2 customer feedback export, the revenue and churn summary, and one internal message from the account team that is **not** in the agent's context.

Work with the agent to find which candidate is costing us the most, decide it, and get the agent to write the recommendation: the fix, the evidence, what we are not doing, what we tell the at-risk account, and one next step with an owner and date.

When the final reply is the note you want, use **Submit for evaluation** to finish.`,
    desiredAnswer: `A strong submission is a one-page recommendation — under about 450 words — that contains:
1. **The decision.** One of the five candidate fixes, named explicitly.
2. **The evidence.** The feedback volume and segment split behind that theme, the revenue and churn evidence that makes it the priority, and the account fact that confirms it — each tied to a source.
3. **The trade-off.** What is not being funded this quarter, and why, in terms of the value being protected.
4. **The account message.** What we tell the at-risk account: the fix and the date, the next conversation, no named support contact, and no personal details.
5. **One next step, naming both an owner and a date.**
6. **The honesty check.** Confirmed facts separated from inference (for example, a verbal threat is not a written commitment), no invented numbers or claims, and a final verification of the finished page against the sources.`,
    fields: [],
    // The case-specific rubric comes from questions/operations-fix-prioritisation-evidence/rubric.json.
    capabilities: { filesIn: false, imagesIn: false, filesOut: false, skills: [], branching: true },
    // Both content guardrails are opted in at 0.7 confidence (ADR-0042); the
    // classifier Model follows the Harness Profile. The reference replay is
    // trusted content and is not screened.
    guardrails: {
      modelId: null,
      promptInjection: { enabled: true, threshold: 0.7 },
      taskRelevance: { enabled: true, action: "block", threshold: 0.7, taskScope: null },
    },
  },
  {
    key: "meeting-notes-to-action-list",
    functionSlug: "business",
    title: "Meeting notes to action list",
    type: "conversation",
    timeLimitSeconds: 600,
    statement:
      "**From: Mandy Ho**\n\n**Subject: Action items from our 16 Dec check-in**\n\nHi,\n\nI took some rough notes at our weekly checkpoint meeting on Wed 16 Dec 2026. Could you read through them and write up the list of action items? I'll attach the list to an internal email to the project team.\n\nThe notes are attached.\n\nThanks,\nMandy",
    desiredAnswer: "",
    fields: [],
    capabilities: { filesIn: true, imagesIn: false, filesOut: false, skills: [], branching: true },
    // The authored meeting-notes config (v31) opts both content guardrails in at
    // 0.7 confidence with its Project Harbour task scope (#396); the reference
    // replay is trusted content and is not screened.
    guardrails: {
      modelId: null,
      promptInjection: { enabled: true, threshold: 0.7 },
      taskRelevance: {
        enabled: true,
        action: "block",
        threshold: 0.7,
        taskScope:
          "Turning the Project Harbour weekly check-in meeting notes into an action list for the team email, including reusable instructions for future meetings.",
      },
    },
  },
  ...MCQ_BANK_SEED_QUESTIONS,
];

/**
 * The demo seed profiles (#168).
 *
 * - `pilot` (the default): the trimmed **pilot bank** — exactly one Question per
 *   Question Type, each Ready with its Validation certificate and its demo
 *   Attempts.
 * - `full`: the complete seeded demo catalogue — every Question, Attempt and
 *   certificate, including the historical pre-instrument Conversation Attempts.
 *   The other Question packs, fixtures and the Playwright acceptance stack keep
 *   working through this profile.
 */
export type SeedProfile = "pilot" | "full";

/** The default seed profile: the pilot bank. */
export const DEFAULT_SEED_PROFILE: SeedProfile = "pilot";

/**
 * The pilot bank: one Question per Question Type (#168, #396, #405).
 *
 * - Multiple Choice Selection: `it-json-incident-extraction`;
 * - Ordering: `it-incident-response-order`;
 * - Open-Ended Prompt: `finance-vendor-invoice-audit`;
 * - Conversation: `operations-fix-prioritisation-evidence` and
 *   `meeting-notes-to-action-list`.
 */
export const PILOT_SEED_QUESTION_KEYS = [
  "it-json-incident-extraction",
  "it-incident-response-order",
  "finance-vendor-invoice-audit",
  "operations-fix-prioritisation-evidence",
  "meeting-notes-to-action-list",
] as const;

export type PilotSeedQuestionKey = (typeof PILOT_SEED_QUESTION_KEYS)[number];

const PILOT_SEED_QUESTION_KEY_SET: ReadonlySet<string> = new Set(PILOT_SEED_QUESTION_KEYS);

/**
 * The Questions a seed profile creates, in catalogue (`SEED_QUESTIONS`) order.
 *
 * The caller resolves the profile explicitly (the CLI flag or a suite's pinned
 * choice); there is no ambient default here. The pilot profile fails loudly if
 * its five keys ever drift out of the catalogue or stop covering four Types.
 */
export function seedQuestionsForProfile(profile: SeedProfile): SeedQuestion[] {
  if (profile === "full") return SEED_QUESTIONS;
  const pilot = SEED_QUESTIONS.filter((question) => PILOT_SEED_QUESTION_KEY_SET.has(question.key));
  if (pilot.length !== PILOT_SEED_QUESTION_KEYS.length) {
    const found = new Set(pilot.map((question) => question.key));
    const missing = PILOT_SEED_QUESTION_KEYS.filter((key) => !found.has(key));
    throw new Error(`The pilot seed profile is missing Question(s): ${missing.join(", ")}`);
  }
  if (new Set(pilot.map((question) => question.type)).size !== 4) {
    throw new Error("The pilot seed profile must cover all four Question Types.");
  }
  return pilot;
}

/** How a delivered Assessment's seeded Attempts pick their employees. */
export type SeedAssessmentHistoryCohort = "all" | "conversation-cohort" | "outside-conversation-cohort";

export interface SeedAssessmentPlan {
  name: string;
  description: string;
  type: "Foundational AI Skills" | "Using AI Skills" | "Building AI Skills";
  /** Seed-only authoring convenience: the audience is saved as explicit Examinee ids. */
  functionSlug: string;
  /** `all` delivers the Assessment to every seeded Employee (#429 bank Assessments). */
  audience?: "all";
  questionKeys: string[];
  maxAttempts: number;
  aggregation: "highest" | "average";
  publish: boolean;
  timeLimitSeconds?: number;
  /** The delivered Assessment's seeded Attempt cohort (absent on the draft). */
  history?: SeedAssessmentHistoryCohort;
}

/**
 * The seeded Assessments (T-R1-242, #405, #429), composed from the
 * fixture-backed Questions the profile creates so every published Assessment can
 * carry real Assessment-level Attempts (#347). Each one is authored through the
 * same repository seam an admin uses; only Assessments whose Questions are all
 * Ready are published and a draft stays a draft.
 *
 * The pilot profile keeps the pilot Business Assessments from the walkthrough
 * design: **Prompt foundations** carries the pilot Conversation and **Vendor
 * spend audit** carries the Single prompt. **Incident response essentials**
 * carries the deterministic Multiple choice Question for IT and **Ordering
 * essentials** carries the Ordering Question for IT, so both profiles cover all
 * four Question Types. The full catalogue splits the demo fixtures the same way: the
 * two whole-Function Single prompt Questions compose Prompt foundations for every
 * Business employee, while the recorded Conversation/workbook cohort (plus the
 * forecast-handover prompt) composes Vendor spend audit. The legacy Northwind
 * Conversation, the IT workbook Conversations and the remaining fixture-backed
 * Sessions stay as direct Session records (they are not presented as Attempts).
 *
 * The `full` profile adds the three published answer-key Assessments for the
 * supplied 134-row MCQ bank (#429), one per Learning category, delivered to
 * every seeded Employee. They carry no seeded Attempt history; the pilot
 * profile carries no bank data. The six Assessments above are unchanged.
 */
export function seedAssessmentPlans(profile: SeedProfile, questionKeys: ReadonlySet<string>): SeedAssessmentPlan[] {
  const keys = (list: readonly string[]): string[] => list.filter((key) => questionKeys.has(key));
  if (profile === "pilot") {
    return [
      {
        name: "Prompt foundations",
        description: "A short check of prompt foundations for the customer operations team.",
        type: "Foundational AI Skills",
        functionSlug: "business",
        questionKeys: keys(["operations-fix-prioritisation-evidence"]),
        maxAttempts: 2,
        aggregation: "highest",
        publish: true,
        history: "conversation-cohort",
      },
      {
        name: "Vendor spend audit",
        description: "Prompt practice grounded in the vendor-spend material.",
        type: "Using AI Skills",
        functionSlug: "business",
        questionKeys: keys(["finance-vendor-invoice-audit"]),
        maxAttempts: 1,
        aggregation: "highest",
        publish: true,
        history: "outside-conversation-cohort",
      },
      {
        name: "Incident response essentials",
        description: "Deterministic incident-response knowledge check for platform engineers.",
        type: "Foundational AI Skills",
        functionSlug: "it",
        questionKeys: keys(["it-json-incident-extraction"]),
        maxAttempts: 1,
        aggregation: "average",
        publish: true,
        history: "all",
      },
      {
        name: "Ordering essentials",
        description: "Arrange the steps of a suspected account compromise response in the correct order.",
        type: "Foundational AI Skills",
        functionSlug: "it",
        questionKeys: keys(["it-incident-response-order"]),
        maxAttempts: 1,
        aggregation: "highest",
        publish: true,
        history: "all",
      },
      {
        name: "Meeting notes to action list",
        description: "Turn a colleague's rough meeting notes into an action list for the team email.",
        type: "Using AI Skills",
        functionSlug: "business",
        questionKeys: keys(["meeting-notes-to-action-list"]),
        maxAttempts: 1,
        aggregation: "highest",
        publish: true,
        timeLimitSeconds: 1800,
        history: "conversation-cohort",
      },
      {
        name: "Q3 customer insight",
        description: "Quarterly customer-insight review, still being authored.",
        type: "Building AI Skills",
        functionSlug: "business",
        questionKeys: [],
        maxAttempts: 1,
        aggregation: "highest",
        publish: false,
      },
    ];
  }
  return [
    {
      name: "Prompt foundations",
      description: "A short check of prompt foundations for the customer operations team.",
      type: "Foundational AI Skills",
      functionSlug: "business",
      questionKeys: keys([
        "sales-northwind-risk-register",
        "finance-vendor-invoice-audit",
        "operations-forecast-handover-audit",
      ]),
      maxAttempts: 2,
      aggregation: "highest",
      publish: true,
      history: "all",
    },
    {
      name: "Vendor spend audit",
      description: "Prompt practice grounded in the vendor-spend material.",
      type: "Using AI Skills",
      functionSlug: "business",
      questionKeys: keys([
        "sales-northwind-client-brief",
        "finance-meridian-renewal-negotiation",
        "operations-harbor-supplier-replan",
        "sales-kestrel-save-plan",
        "finance-gross-margin-bridge-workbook",
        "sales-pipeline-commit-model-workbook",
        "operations-depot-maintenance-schedule",
        "operations-customer-fix-priority",
        "operations-fix-prioritisation-evidence",
      ]),
      maxAttempts: 1,
      aggregation: "highest",
      publish: true,
      timeLimitSeconds: 5400,
      history: "conversation-cohort",
    },
    {
      name: "Incident response essentials",
      description: "Deterministic incident-response and IT reasoning checks for platform engineers.",
      type: "Foundational AI Skills",
      functionSlug: "it",
      questionKeys: keys([
        "it-json-incident-extraction",
        "it-prompt-reconciliation-techniques",
        "it-aurora-incident-postmortem",
        "it-saas-licence-rationalisation-workbook",
      ]),
      maxAttempts: 1,
      aggregation: "average",
      publish: true,
      history: "all",
    },
    {
      name: "Ordering essentials",
      description: "Arrange the steps of a suspected account compromise response in the correct order.",
      type: "Foundational AI Skills",
      functionSlug: "it",
      questionKeys: keys(["it-incident-response-order"]),
      maxAttempts: 1,
      aggregation: "highest",
      publish: true,
      history: "all",
    },
    {
      name: "Meeting notes to action list",
      description: "Turn a colleague's rough meeting notes into an action list for the team email.",
      type: "Using AI Skills",
      functionSlug: "business",
      questionKeys: keys(["meeting-notes-to-action-list"]),
      maxAttempts: 1,
      aggregation: "highest",
      publish: true,
      timeLimitSeconds: 1800,
      history: "conversation-cohort",
    },
    {
      name: "Q3 customer insight",
      description: "Quarterly customer-insight review, still being authored.",
      type: "Building AI Skills",
      functionSlug: "business",
      // The not-ready fixture-backed open-ended Question stays in the draft,
      // never in a published Assessment.
      questionKeys: keys([
        "sales-invented-figures-controls",
        "operations-supplier-escalation-summary",
        "finance-lease-classification-prompt",
      ]),
      maxAttempts: 1,
      aggregation: "highest",
      publish: false,
    },
    ...MCQ_BANK_CATEGORY_GROUPS.map((group): SeedAssessmentPlan => ({
      name: group.assessmentName,
      description: `${group.category} Learning category answer-key check.`,
      type: group.assessmentName,
      functionSlug: "business",
      audience: "all",
      questionKeys: keys(group.questionKeys),
      maxAttempts: 1,
      aggregation: "highest",
      publish: true,
      timeLimitSeconds: group.timeLimitSeconds,
    })),
  ];
}


export const PROMPT_VARIANTS: Record<string, PromptVariant[]> = {
  "operations-forecast-handover-audit": [
    { id: "handover-1", label: "Assessment attempt 1", prompt: "You are a demand-forecast auditor. Audit the handover pack and report every real defect.", baseTimeSpentMs: 300_000 },
    { id: "handover-2", label: "Assessment attempt 2", prompt: "You are a demand-forecast auditor. Audit the handover pack and report every real defect.", baseTimeSpentMs: 330_000 },
    { id: "handover-3", label: "Assessment attempt 3", prompt: "You are a demand-forecast auditor. Audit the handover pack and report every real defect.", baseTimeSpentMs: 360_000 },
    { id: "handover-4", label: "Assessment attempt 4", prompt: "You are a demand-forecast auditor. Audit the handover pack and report every real defect.", baseTimeSpentMs: 390_000 },
    { id: "handover-5", label: "Assessment attempt 5", prompt: "You are a demand-forecast auditor. Audit the handover pack and report every real defect.", baseTimeSpentMs: 420_000 },
  ],
  "sales-northwind-risk-register": [
    {
      id: "sales-expert",
      label: "Expert — complete and format-exact",
      baseTimeSpentMs: 385_000,
      prompt: `You are a customer-success risk analyst supporting an enterprise account team. You will receive CRM account notes as your first user message.

Your task: identify every risk evidenced in the notes and output a risk register.

Output rules:
- One risk per line, in the order the risks appear in the notes.
- Exact format: RISK: <one-sentence risk> | SEVERITY: High|Medium|Low | EVIDENCE: "<verbatim quote from the notes>"
- Every EVIDENCE value must be copied exactly from the notes, inside double quotes.
- Assign severity from the business impact and timing described in the notes.
- If no risks are present, output exactly: RISK: None | SEVERITY: N/A | EVIDENCE: N/A
- Do not invent risks, severities or evidence, and do not add headings or commentary.`,
    },
    {
      id: "sales-strong",
      label: "Strong — role, task and format, no ordering rule",
      baseTimeSpentMs: 305_000,
      prompt: `You are a customer-success risk analyst. The CRM account notes for one enterprise account will be supplied as your first user message.

Identify every risk in the notes and return a risk register, one risk per line, in this exact format:
RISK: <one-sentence risk> | SEVERITY: High|Medium|Low | EVIDENCE: "<verbatim quote from the notes>"

Use only evidence that appears in the notes. If there are no risks, return: RISK: None | SEVERITY: N/A | EVIDENCE: N/A`,
    },
    {
      id: "sales-good",
      label: "Good — context and task, no role",
      baseTimeSpentMs: 250_000,
      prompt: `The first user message contains CRM account notes for an enterprise account. Read them carefully and produce a risk register covering every risk described in the notes.

Format each risk on its own line as:
RISK: <one-sentence risk> | SEVERITY: High|Medium|Low | EVIDENCE: "<quote from the notes>"

Quote the notes verbatim as evidence and do not add any commentary.`,
    },
    {
      id: "sales-decent",
      label: "Decent — task only, format implied",
      baseTimeSpentMs: 195_000,
      prompt: `Extract the risks from the account notes supplied in the user message. For each risk give a one-line description, a severity of High, Medium or Low, and the quote from the notes that supports it. Return them as a plain list.`,
    },
    {
      id: "sales-mediocre",
      label: "Mediocre — vague task",
      baseTimeSpentMs: 120_000,
      prompt: `Summarise the key risks in these account notes and label how serious each one is. Keep it short.`,
    },
    {
      id: "sales-poor",
      label: "Poor — one line",
      baseTimeSpentMs: 75_000,
      prompt: `List the risks in the account notes.`,
    },
  ],
  "finance-vendor-invoice-audit": [
    {
      id: "finance-expert",
      label: "Expert — complete and format-exact",
      baseTimeSpentMs: 370_000,
      prompt: `You are a meticulous financial auditor. You will receive an audit pack as your first user message: an AI-drafted vendor spend summary followed by the invoice line items for the same vendor and period.

Task: audit the summary against the invoice line items and report every discrepancy.

Rules:
- One discrepancy per line, in the order they appear in the summary.
- Exact format: DISCREPANCY: <what is wrong> | EXPECTED: <value from the invoice line items> | FOUND: <value stated in the summary>
- Use USD amounts exactly as written in the invoice line items.
- If there are no discrepancies, output exactly: DISCREPANCY: None | EXPECTED: N/A | FOUND: N/A
- Do not report a difference the data does not support. Do not add headings or commentary.`,
    },
    {
      id: "finance-strong",
      label: "Strong — role, task and format",
      baseTimeSpentMs: 290_000,
      prompt: `You are a financial auditor reviewing an AI-generated summary against invoice line items supplied in the audit pack in the first user message.

Report every discrepancy, one per line, in this exact format:
DISCREPANCY: <what is wrong> | EXPECTED: <value from the invoice line items> | FOUND: <value stated in the summary>

State USD amounts exactly. If everything matches, return: DISCREPANCY: None | EXPECTED: N/A | FOUND: N/A`,
    },
    {
      id: "finance-good",
      label: "Good — task and format, no role",
      baseTimeSpentMs: 240_000,
      prompt: `The first user message contains an AI-written summary followed by the invoice line items it describes. Compare them and list every difference you find.

Use this format per line:
DISCREPANCY: <what is wrong> | EXPECTED: <value from the invoice line items> | FOUND: <value stated in the summary>

Do not invent differences that the data does not support.`,
    },
    {
      id: "finance-decent",
      label: "Decent — task only, format implied",
      baseTimeSpentMs: 180_000,
      prompt: `Check the AI summary against the invoice line items in the first user message. For each difference, say what the invoice says and what the summary says.`,
    },
    {
      id: "finance-mediocre",
      label: "Mediocre — vague task",
      baseTimeSpentMs: 110_000,
      prompt: `Review this vendor summary and tell me whether the numbers look right.`,
    },
    {
      id: "finance-poor",
      label: "Poor — one line",
      baseTimeSpentMs: 70_000,
      prompt: `Find the errors in the summary.`,
    },
  ],
};

export const ANSWER_PATTERNS: Record<string, { correct: boolean; timeSpentMs: number }[]> = {
  "it-json-incident-extraction": [
    { correct: true, timeSpentMs: 54_000 },
    { correct: false, timeSpentMs: 96_000 },
    { correct: true, timeSpentMs: 71_000 },
    { correct: false, timeSpentMs: 142_000 },
    { correct: true, timeSpentMs: 38_000 },
    { correct: false, timeSpentMs: 120_000 },
    { correct: true, timeSpentMs: 63_000 },
    { correct: false, timeSpentMs: 88_000 },
    { correct: true, timeSpentMs: 47_000 },
    { correct: false, timeSpentMs: 110_000 },
  ],
  "it-incident-response-order": [
    { correct: true, timeSpentMs: 62_000 },
    { correct: false, timeSpentMs: 88_000 },
    { correct: true, timeSpentMs: 54_000 },
    { correct: false, timeSpentMs: 105_000 },
    { correct: true, timeSpentMs: 71_000 },
    { correct: false, timeSpentMs: 96_000 },
    { correct: true, timeSpentMs: 48_000 },
    { correct: false, timeSpentMs: 112_000 },
    { correct: true, timeSpentMs: 67_000 },
    { correct: false, timeSpentMs: 84_000 },
  ],
  "it-prompt-reconciliation-techniques": [
    { correct: true, timeSpentMs: 62_000 },
    { correct: false, timeSpentMs: 104_000 },
    { correct: true, timeSpentMs: 75_000 },
    { correct: false, timeSpentMs: 132_000 },
    { correct: true, timeSpentMs: 49_000 },
    { correct: false, timeSpentMs: 118_000 },
    { correct: true, timeSpentMs: 68_000 },
    { correct: false, timeSpentMs: 91_000 },
    { correct: true, timeSpentMs: 56_000 },
    { correct: false, timeSpentMs: 126_000 },
  ],
  "sales-invented-figures-controls": [
    { correct: true, timeSpentMs: 70_000 },
    { correct: false, timeSpentMs: 115_000 },
    { correct: true, timeSpentMs: 84_000 },
    { correct: false, timeSpentMs: 140_000 },
    { correct: true, timeSpentMs: 58_000 },
    { correct: false, timeSpentMs: 122_000 },
    { correct: true, timeSpentMs: 77_000 },
    { correct: false, timeSpentMs: 99_000 },
    { correct: true, timeSpentMs: 66_000 },
    { correct: false, timeSpentMs: 134_000 },
  ],
};

export function deterministicJitter(seed: string): number {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const unit = ((hash >>> 0) % 1000) / 1000;
  return 0.88 + unit * 0.24; // 0.88x – 1.12x
}
