import { defaultPromptFields } from "./question-config";
import { type DimensionWeights, type FieldKind, type QuestionCapabilities, type QuestionType } from "./types";

export interface SeedFunction {
  slug: string;
  name: string;
  order: number;
}

export interface SeedEmployee {
  name: string;
  email: string;
  functionSlug: string;
  seniority: string;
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
  fields: SeedField[];
  options?: SeedOption[];
}

export interface PromptVariant {
  id: string;
  label: string;
  prompt: string;
  baseTimeSpentMs: number;
}

export const SEED_FUNCTIONS: SeedFunction[] = [
  { slug: "sales", name: "Sales", order: 1 },
  { slug: "finance", name: "Finance", order: 2 },
  { slug: "it", name: "IT", order: 3 },
  { slug: "operations", name: "Operations", order: 4 },
];

export const EMPLOYEE_COUNTS: Record<string, number> = {
  sales: 20,
  finance: 18,
  it: 20,
  operations: 8,
};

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

const SENIORITIES = ["Junior", "Mid", "Senior", "Mid", "Senior", "Lead"];

export function buildEmployees(): SeedEmployee[] {
  const used = new Set<string>();
  const employees: SeedEmployee[] = [];
  let index = 0;
  for (const fn of SEED_FUNCTIONS) {
    const count = EMPLOYEE_COUNTS[fn.slug] ?? 0;
    for (let i = 0; i < count; i += 1) {
      const first = FIRST_NAMES[index % FIRST_NAMES.length];
      const last = LAST_NAMES[(index * 7 + i) % LAST_NAMES.length];
      let name = `${first} ${last}`;
      let suffix = 2;
      while (used.has(name)) {
        name = `${first} ${last} ${suffix}`;
        suffix += 1;
      }
      used.add(name);
      const emailLocal = name.toLowerCase().replace(/[^a-z]+/g, ".").replace(/^\.+|\.+$/g, "");
      employees.push({
        name,
        email: `${emailLocal}@northstar-demo.com`,
        functionSlug: fn.slug,
        seniority: SENIORITIES[index % SENIORITIES.length],
      });
      index += 1;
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
    kind: "count_at_most",
    target: 0,
    weight: 2,
    dimension: "output",
  },
  {
    key: "evidence_gaps",
    label: "Missing evidence quotes",
    description:
      "Count risk lines whose EVIDENCE value is not a verbatim quote copied from the account notes (paraphrased, altered, or absent).",
    kind: "count_at_most",
    target: 0,
    weight: 2,
    dimension: "output",
  },
  {
    key: "malformed_lines",
    label: "Malformed lines",
    description:
      "Count lines that do not follow the exact RISK | SEVERITY | EVIDENCE format, including severities other than High, Medium or Low, missing pipes, or stray commentary lines.",
    kind: "count_at_most",
    target: 0,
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
    kind: "count_at_most",
    target: 0,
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
    kind: "count_at_most",
    target: 0,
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
    kind: "count_at_most",
    target: 0,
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

export const SEED_QUESTIONS: SeedQuestion[] = [
  {
    key: "sales-northwind-risk-register",
    functionSlug: "sales",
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
    functionSlug: "finance",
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
    dimensionWeights: { output: 80, prompt: 0, token_efficiency: 0, time_spent: 20, execution_time: 0 },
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
    key: "operations-supplier-escalation-summary",
    functionSlug: "operations",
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
    functionSlug: "sales",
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
];

export const PROMPT_VARIANTS: Record<string, PromptVariant[]> = {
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
