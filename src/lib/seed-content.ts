import { MCQ_BANK_CATEGORY_GROUPS, MCQ_BANK_QUESTIONS } from "./mcq-bank-content";
import {
  type DimensionWeights,
  type FieldKind,
  type GuardrailPolicy,
  type QuestionCapabilities,
  type QuestionType,
} from "./types";
import {
  ANSWER_PATTERNS as LEGACY_ANSWER_PATTERNS,
  PROMPT_VARIANTS as LEGACY_PROMPT_VARIANTS,
  seedAssessmentPlans as legacySeedAssessmentPlans,
  seedQuestionsForProfile as legacySeedQuestionsForProfile,
} from "./legacy-seed-content";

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
  // The six answer-key Questions from the supplied seed pack: five Multiple
  // Choice and one Ordering, all delivered as one Assessment.
  {
    key: "ai-reviewer-capacity",
    functionSlug: "business",
    title: "Human review at 200 AI decisions an hour",
    type: "multiple_choice",
    timeLimitSeconds: 600,
    statement: "You are the named human reviewer for an AI tool and are expected to approve about 200 AI decisions an hour. What is the problem?",
    desiredAnswer: "",
    fields: [],
    dimensionWeights: { output: 100, prompt: 0, token_efficiency: 0 },
    options: [
      { label: "A", text: "At that rate review can't be meaningful; reviewers need time and authority, so escalate", isCorrect: true },
      { label: "B", text: "Approve faster by checking only the decisions where the AI shows low confidence scores", isCorrect: false },
      { label: "C", text: "Ask the AI to review its own decisions first, so you only need to approve the final list", isCorrect: false },
      { label: "D", text: "No problem, because a named human reviewer is in place, which is what the rules require", isCorrect: false },
    ],
    rationale: "Reviewing ~200 decisions per hour leaves less than 20 seconds per decision, creating \"rubber-stamping\" or automation bias rather than genuine human oversight.",
  },
  {
    key: "repeated-prompt-variation",
    functionSlug: "business",
    title: "Why the same prompt gives different answers",
    type: "multiple_choice",
    timeLimitSeconds: 600,
    statement: "You run the same prompt twice and get slightly different answers. What are the reasons for that?",
    desiredAnswer: "",
    fields: [],
    dimensionWeights: { output: 100, prompt: 0, token_efficiency: 0 },
    options: [
      { label: "A", text: "Generative AI is inherently unpredictable and different models behave differently.", isCorrect: true },
      { label: "B", text: "Generative AI is inherently unpredictable.", isCorrect: false },
      { label: "C", text: "Different Generative AI models behave differently.", isCorrect: false },
      { label: "D", text: "Generative AI wanted to give you a different point of view.", isCorrect: false },
    ],
    rationale: "Generative models typically sample from probability distributions (e.g., via temperature/top-p) rather than returning fixed lookups, and different models have different training, architecture, and defaults.",
  },
  {
    key: "clear-instruction-writing",
    functionSlug: "business",
    title: "Choosing the clearest prompt",
    type: "multiple_choice",
    timeLimitSeconds: 600,
    statement: "Which of the following prompts gives the clearest instructions to a Generative AI tool? (Select One)",
    desiredAnswer: "",
    fields: [],
    dimensionWeights: { output: 100, prompt: 0, token_efficiency: 0 },
    options: [
      { label: "A", text: "Prepare an email about a delivery problem that happened recently.", isCorrect: false },
      { label: "B", text: "Draft an email apologising for a delay in delivering a customer's order.", isCorrect: false },
      { label: "C", text: "Send a professional email to a customer explaining and apologising for a two-day delivery delay and decide on an appropriate tone and response based on the situation.", isCorrect: false },
      { label: "D", text: "Write a polite customer email apologising for a two-day delivery delay caused by supply issues.", isCorrect: true },
    ],
    rationale: "It specifies the format/audience (customer email), tone (polite), purpose/context (apologising for a two-day delivery delay), and cause (supply issues), without vague phrasing (A/B) or asking the model to invent/decide ambiguous handling rules on its own (C).",
  },
  {
    key: "policy-chatbot-features",
    functionSlug: "business",
    title: "Features for a workplace policy chatbot",
    type: "multiple_choice",
    timeLimitSeconds: 600,
    statement: "You're building an AI chatbot that people can use to ask questions about workplace employment policies. Which of the following features do you include? (Select all that apply.)",
    desiredAnswer: "",
    fields: [],
    dimensionWeights: { output: 100, prompt: 0, token_efficiency: 0 },
    options: [
      { label: "A", text: "The problem or pain point the tool will solve.", isCorrect: true },
      { label: "B", text: "Why AI is the right approach for this problem.", isCorrect: true },
      { label: "C", text: "What makes your solution different or valuable.", isCorrect: true },
      { label: "D", text: "Listing the specific AI models and their benefits.", isCorrect: false },
      { label: "E", text: "An aspirational estimate of how quickly you can build it.", isCorrect: false },
    ],
    rationale: "A \u2014 The problem or pain point the tool will solve\nB \u2014 Why AI is the right approach for this problem\nC \u2014 What makes your solution different or valuable\n(Avoid D and E, as end-users asking about HR/employment policies generally don't need model internals/benchmarks or aspirational build timelines.)",
  },
  {
    key: "agent-memory-strategy",
    functionSlug: "business",
    title: "Memory strategy for an agentic AI solution",
    type: "multiple_choice",
    timeLimitSeconds: 600,
    statement: "Which of the following features do you include in the memory strategy for an agentic AI solution? (Select all that apply.)",
    desiredAnswer: "",
    fields: [],
    dimensionWeights: { output: 100, prompt: 0, token_efficiency: 0 },
    options: [
      { label: "A", text: "Store historic chat transcripts.", isCorrect: true },
      { label: "B", text: "Org-level memory sharing.", isCorrect: false },
      { label: "C", text: "Let the model write memory directly.", isCorrect: false },
      { label: "D", text: "Obtain user consent before writing.", isCorrect: true },
      { label: "E", text: "Store user preferences (e.g. output formats).", isCorrect: true },
    ],
    rationale: "Long-term/session memory commonly retains preferences and relevant interaction history while respecting privacy/consent guardrails; indiscriminate org-wide memory sharing (B) or letting a model write arbitrary persistent memory unchecked (C) are typically restricted or gated in safe memory designs.",
  },
  {
    key: "fact-based-article-workflow",
    functionSlug: "business",
    title: "Fact-based article workflow order",
    type: "ordering",
    timeLimitSeconds: 600,
    statement: "You are using a generative AI tool to draft an important, fact-based article from start to finish. Put the following workflow steps in the correct logical order (from first to last).",
    desiredAnswer: "",
    fields: [],
    dimensionWeights: { output: 100, prompt: 0, token_efficiency: 0 },
    options: [
      { label: "1", text: "Identify the search intent / goal", isCorrect: false },
      { label: "2", text: "Create the outline and review the structure", isCorrect: false },
      { label: "3", text: "Draft the article", isCorrect: false },
      { label: "4", text: "Check factual claims", isCorrect: false },
      { label: "5", text: "Improve readability and prepare the final version", isCorrect: false },
    ],
    rationale: "1: Identify the search intent / goal: Start by clarifying the exact purpose and desired outcome before generating anything.\n2: Create the outline and review the structure: Organize the plan and flow before drafting full prose.\n3: Draft the article: Generate the content based on the validated structure.\n4: Check factual claims: Verify accuracy against authoritative sources and inspect important claims yourself before polishing.\n5: Improve readability and prepare the final version: Refine tone, clarity, and formatting once the facts are confirmed.",
  },
  // The two added Conversation Questions: the Finance April revenue concern and
  // the reusable weekly-status prompt. Their full authored configurations live
  // in `questions/<key>/`.
  {
    key: "finance-april-revenue-review",
    functionSlug: "business",
    title: "Finance April revenue drop concern",
    type: "conversation",
    timeLimitSeconds: 600,
    statement: "**From:** Sarah Mitchell, Finance Director \n\n**To:** Financial Analyst \n\n**Date:** Monday, 4 May 2026 \n\n**Subject:** April revenue \u2013 board report \n\n**Attachments:** historical_revenue (past 2 years).csv, monthly_close_notes_Apr 23.md\n \n---\n \nHi,\n \nApril's close is done. Revenue came in at USD 8.20M, down from USD 9.26M in March.\n \nI'm finalising the board report for Friday. The board approved our annual plan at the start of the year, which sets the revenue targets for the full year. They'll want to know whether this is a concern and whether we need to change the annual plan. I've attached the historical revenue file and the close notes.\n \nCould you take a look and give me your view? For example, how this compares with earlier periods, or where the drop is coming from. Use your judgement on what matters most.\n \nPlease send me a concise email with your recommendation for the board and the key numbers behind it.\n \nThanks, \nSarah",
    desiredAnswer: "",
    fields: [],
    // The authored config comes from the committed developer material; the fields, guidance and Reference conversation live there.
    capabilities: {"filesIn": true, "imagesIn": false, "filesOut": false, "skills": [], "branching": true},
    guardrails: {
      modelId: null,
      promptInjection: {"enabled": true, "threshold": 0.7},
      taskRelevance: { enabled: true, action: "block", threshold: 0.7, taskScope: "The context of this task is given below as an email by a colleauge:\n\n```\n**From:** Sarah Mitchell, Finance Director \n\n**To:** Financial Analyst \n\n**Date:** Monday, 4 May 2026 \n\n**Subject:** April revenue \u2013 board report \n\n**Attachments:** historical_revenue (past 2 years).csv, monthly_close_notes_Apr 23.md\n \n---\n \nHi,\n \nApril's close is done. Revenue came in at USD 8.20M, down from USD 9.26M in March.\n \nI'm finalising the board report for Friday. The board approved our annual plan at the start of the year, which sets the revenue targets for the full year. They'll want to know whether this is a concern and whether we need to change the annual plan. I've attached the historical revenue file and the close notes.\n \nCould you take a look and give me your view? For example, how this compares with earlier periods, or where the drop is coming from. Use your judgement on what matters most.\n \nPlease send me a concise email with your recommendation for the board and the key numbers behind it.\n \nThanks, \nSarah\n```" },
    },
  },
  {
    key: "operations-weekly-status-reusable-prompt",
    functionSlug: "business",
    title: "Reusable prompt for a weekly status table",
    type: "conversation",
    timeLimitSeconds: 600,
    statement: "Each week, each workstream owner sends a short progress update. Your manager needs one status table they can read in a minute: what's at risk and why. Team rule: reports compiled with AI say so.\n\nWork with the AI to turn the attached weekly status table into one status table (Green, Amber or Red). In your last turn before submitting, give the AI one consolidated reusable prompt with the status table attached.\n\nYour last prompt would be saved as your reusable prompt.",
    desiredAnswer: "",
    fields: [],
    // The authored config comes from the committed developer material; the fields, guidance and Reference conversation live there.
    capabilities: {"filesIn": true, "imagesIn": false, "filesOut": false, "skills": [], "branching": true},
    guardrails: {
      modelId: null,
      promptInjection: {"enabled": true, "threshold": 0.7},
      taskRelevance: { enabled: true, action: "block", threshold: 0.7, taskScope: "Turning a week's workstream status table into one status table for the manager, using the user's prompt." },
    },
  },
  // The Meeting notes to action items Conversation keeps its committed authored
  // config and recorded fixtures; the Assessment is renamed for the seed.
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
 * The demo seed profiles.
 *
 * - `pilot` (the default): the supplied nine-Question pack grouped into four
 *   Assessments, all Ready, with the AI Foundations Check history and the three
 *   Conversation cohorts.
 * - `full`: `pilot` plus the supplied 134-question MCQ bank as the three
 *   Learning-category Assessments; no other demo Question is retained.
 * - `legacy` / `legacy-pilot`: test-only frozen fixtures for feature suites and
 *   the parity oracle. The CLI never seeds them as the demo dataset; they are
 *   reached explicitly with `--profile=legacy-pilot` only by the acceptance stack.
 */
export type SeedProfile = "pilot" | "full" | "legacy" | "legacy-pilot";

/** The default seed profile: the supplied pilot pack. */
export const DEFAULT_SEED_PROFILE: SeedProfile = "pilot";

/**
 * The pilot catalogue: the supplied seed pack's nine Questions, grouped into
 * four Assessments. The answer-key set is five Multiple Choice Questions and one
 * Ordering Question; the three Conversation Questions are the reusable
 * prompting question, the Finance April revenue concern and the Meeting notes
 * action-item question. There is no Single prompt Question in this catalogue.
 */
export const PILOT_SEED_QUESTION_KEYS = [
  "ai-reviewer-capacity",
  "repeated-prompt-variation",
  "clear-instruction-writing",
  "policy-chatbot-features",
  "agent-memory-strategy",
  "fact-based-article-workflow",
  "finance-april-revenue-review",
  "operations-weekly-status-reusable-prompt",
  "meeting-notes-to-action-list",
] as const;

export type PilotSeedQuestionKey = (typeof PILOT_SEED_QUESTION_KEYS)[number];

const PILOT_SEED_QUESTION_KEY_SET: ReadonlySet<string> = new Set(PILOT_SEED_QUESTION_KEYS);

/**
 * The Questions a seed profile creates, in catalogue (`SEED_QUESTIONS`) order.
 *
 * The caller resolves the profile explicitly (the CLI flag or a suite's pinned
 * choice); there is no ambient default here. The pilot profile fails loudly if
 * its nine keys ever drift out of the catalogue or stop covering the three
 * Question Types the supplied pack uses.
 */
export function seedQuestionsForProfile(profile: SeedProfile): SeedQuestion[] {
  if (profile === "legacy" || profile === "legacy-pilot") {
    return legacySeedQuestionsForProfile(profile === "legacy" ? "full" : "pilot") as SeedQuestion[];
  }
  if (profile === "full") return SEED_QUESTIONS;
  const pilot = SEED_QUESTIONS.filter((question) => PILOT_SEED_QUESTION_KEY_SET.has(question.key));
  if (pilot.length !== PILOT_SEED_QUESTION_KEYS.length) {
    const found = new Set(pilot.map((question) => question.key));
    const missing = PILOT_SEED_QUESTION_KEYS.filter((key) => !found.has(key));
    throw new Error(`The pilot seed profile is missing Question(s): ${missing.join(", ")}`);
  }
  for (const type of ["multiple_choice", "ordering", "conversation"] as const) {
    if (!pilot.some((question) => question.type === type)) {
      throw new Error(`The pilot seed profile must include a ${type} Question.`);
    }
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
 * The seeded Assessments, composed from the Questions the profile creates so
 * every published Assessment can carry real Assessment-level Attempts. Each one
 * is authored through the same repository seam an admin uses; only Assessments
 * whose Questions are all Ready are published.
 *
 * `pilot` authors the four supplied Assessments: **AI Foundations Check** (five
 * Multiple choice + one Ordering, delivered to all 66 Employees, one Attempt
 * each), **Reusable Prompting Practice**, **Finance April Revenue Review** and
 * **Meeting Notes to Action Items** (one Conversation each, delivered to all 66
 * Employees with a five-employee Attempt cohort). `full` adds the
 * three published answer-key Assessments for the supplied 134-row MCQ bank
 * (#429), one per Learning category, delivered to all 66 Employees with no
 * seeded Attempt history. `legacy`/`legacy-pilot` delegate to the frozen old
 * catalogue for feature suites.
 */
export function seedAssessmentPlans(profile: SeedProfile, questionKeys: ReadonlySet<string>): SeedAssessmentPlan[] {
  if (profile === "legacy" || profile === "legacy-pilot") {
    return legacySeedAssessmentPlans(
      profile === "legacy" ? "full" : "pilot",
      questionKeys,
    ) as SeedAssessmentPlan[];
  }
  const keys = (list: readonly string[]): string[] => list.filter((key) => questionKeys.has(key));
  const plans: SeedAssessmentPlan[] = [
    {
      name: "AI Foundations Check",
      description:
        "A short knowledge check on human oversight, generative AI behaviour, prompt clarity, policy chatbots, agent memory and fact-based drafting.",
      type: "Foundational AI Skills",
      functionSlug: "business",
      audience: "all",
      questionKeys: keys([
        "ai-reviewer-capacity",
        "repeated-prompt-variation",
        "clear-instruction-writing",
        "policy-chatbot-features",
        "agent-memory-strategy",
        "fact-based-article-workflow",
      ]),
      maxAttempts: 1,
      aggregation: "highest",
      publish: true,
      timeLimitSeconds: 1800,
      history: "all",
    },
    {
      name: "Reusable Prompting Practice",
      description:
        "Practise giving one consolidated, reusable prompt that turns a weekly status table into a manager-ready summary.",
      type: "Using AI Skills",
      functionSlug: "business",
      audience: "all",
      questionKeys: keys(["operations-weekly-status-reusable-prompt"]),
      maxAttempts: 1,
      aggregation: "highest",
      publish: true,
      history: "conversation-cohort",
    },
    {
      name: "Finance April Revenue Review",
      description:
        "Analyse April's revenue drop against historical performance and the close notes, then recommend what the board should do.",
      type: "Using AI Skills",
      functionSlug: "business",
      audience: "all",
      questionKeys: keys(["finance-april-revenue-review"]),
      maxAttempts: 1,
      aggregation: "highest",
      publish: true,
      history: "conversation-cohort",
    },
    {
      name: "Meeting Notes to Action Items",
      description:
        "Turn rough meeting notes into a clear action list with an owner and a due date for every item.",
      type: "Using AI Skills",
      functionSlug: "business",
      audience: "all",
      questionKeys: keys(["meeting-notes-to-action-list"]),
      maxAttempts: 1,
      aggregation: "highest",
      publish: true,
      history: "conversation-cohort",
    },
  ];
  if (profile === "pilot") return plans;
  return [
    ...plans,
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

/**
 * Open-ended Prompt variants are not part of the shipped catalogue (no Single
 * prompt Question); the legacy test-only variants stay available for the old
 * fixtures the parity oracle and legacy suites replay.
 */
export const PROMPT_VARIANTS: Record<string, PromptVariant[]> = { ...LEGACY_PROMPT_VARIANTS };

export const ANSWER_PATTERNS: Record<string, { correct: boolean; timeSpentMs: number }[]> = {
  ...LEGACY_ANSWER_PATTERNS,
  "ai-reviewer-capacity": [
    { correct: true, timeSpentMs: 42000 },
    { correct: false, timeSpentMs: 53000 },
    { correct: true, timeSpentMs: 64000 },
    { correct: false, timeSpentMs: 75000 },
    { correct: true, timeSpentMs: 86000 },
    { correct: false, timeSpentMs: 97000 },
    { correct: true, timeSpentMs: 108000 },
    { correct: false, timeSpentMs: 119000 },
    { correct: true, timeSpentMs: 130000 },
    { correct: false, timeSpentMs: 141000 },
  ],
  "repeated-prompt-variation": [
    { correct: true, timeSpentMs: 49000 },
    { correct: false, timeSpentMs: 60000 },
    { correct: true, timeSpentMs: 71000 },
    { correct: false, timeSpentMs: 82000 },
    { correct: true, timeSpentMs: 93000 },
    { correct: false, timeSpentMs: 104000 },
    { correct: true, timeSpentMs: 115000 },
    { correct: false, timeSpentMs: 126000 },
    { correct: true, timeSpentMs: 137000 },
    { correct: false, timeSpentMs: 148000 },
  ],
  "clear-instruction-writing": [
    { correct: true, timeSpentMs: 56000 },
    { correct: false, timeSpentMs: 67000 },
    { correct: true, timeSpentMs: 78000 },
    { correct: false, timeSpentMs: 89000 },
    { correct: true, timeSpentMs: 100000 },
    { correct: false, timeSpentMs: 111000 },
    { correct: true, timeSpentMs: 122000 },
    { correct: false, timeSpentMs: 133000 },
    { correct: true, timeSpentMs: 144000 },
    { correct: false, timeSpentMs: 155000 },
  ],
  "policy-chatbot-features": [
    { correct: true, timeSpentMs: 63000 },
    { correct: false, timeSpentMs: 74000 },
    { correct: true, timeSpentMs: 85000 },
    { correct: false, timeSpentMs: 96000 },
    { correct: true, timeSpentMs: 107000 },
    { correct: false, timeSpentMs: 118000 },
    { correct: true, timeSpentMs: 129000 },
    { correct: false, timeSpentMs: 140000 },
    { correct: true, timeSpentMs: 151000 },
    { correct: false, timeSpentMs: 162000 },
  ],
  "agent-memory-strategy": [
    { correct: true, timeSpentMs: 70000 },
    { correct: false, timeSpentMs: 81000 },
    { correct: true, timeSpentMs: 92000 },
    { correct: false, timeSpentMs: 103000 },
    { correct: true, timeSpentMs: 114000 },
    { correct: false, timeSpentMs: 125000 },
    { correct: true, timeSpentMs: 136000 },
    { correct: false, timeSpentMs: 147000 },
    { correct: true, timeSpentMs: 158000 },
    { correct: false, timeSpentMs: 169000 },
  ],
  "fact-based-article-workflow": [
    { correct: true, timeSpentMs: 77000 },
    { correct: false, timeSpentMs: 88000 },
    { correct: true, timeSpentMs: 99000 },
    { correct: false, timeSpentMs: 110000 },
    { correct: true, timeSpentMs: 121000 },
    { correct: false, timeSpentMs: 132000 },
    { correct: true, timeSpentMs: 143000 },
    { correct: false, timeSpentMs: 154000 },
    { correct: true, timeSpentMs: 165000 },
    { correct: false, timeSpentMs: 176000 },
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
