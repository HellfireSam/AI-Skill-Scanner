/**
 * The suite registry: one entry per non-e2e suite, with its lane and how it runs.
 *
 * This is the single source of truth for "what is the suite" and "what does the
 * fast lane contain". The runner, the aggregate command and the CI sharding all
 * derive from it, and `npm run status:generate` derives each suite's package
 * script and the testing-doc lane table from it, so a new suite is added in one
 * place — and the harness self-test fails if package.json and this registry
 * drift apart.
 *
 * During the harness migration an entry runs in one of two modes:
 *
 * - `harness`: the file is converted (imports `tests/harness`, calls `suite()`)
 *   and runs under `node:test`, which gives it per-test timeout, filtering and
 *   isolation;
 * - `script`: the file still owns its old main/assert/exit plumbing and runs
 *   through its npm script, so the migration stays green at every commit.
 */

export const LANES = ["fast", "integration"] as const;
export type Lane = (typeof LANES)[number];

/**
 * The quality gates G1–G12, as defined by the implementation plan and narrated in
 * `docs/testing.md`. A suite can serve more than one gate (the engine suite covers
 * the frozen-oracle replay and projection rebuildability, for example). The
 * generated `STATUS.md` inverts this mapping so gate membership is stated once.
 */
export const GATES = [
  "G1",
  "G2",
  "G3",
  "G4",
  "G5",
  "G6",
  "G7",
  "G8",
  "G9",
  "G10",
  "G11",
  "G12",
] as const;
export type Gate = (typeof GATES)[number];

export const GATE_LABELS: Readonly<Record<Gate, string>> = {
  G1: "Unit baseline",
  G2: "Fixture parity",
  G3: "Rebuildability",
  G4: "HTTP-boundary isolation",
  G5: "End-to-end acceptance",
  G6: "No legacy path",
  G7: "File pipeline",
  G8: "Skills",
  G9: "Screening",
  G10: "Governed egress",
  G11: "Conversation assessment",
  G12: "File-work Conversations",
};

/**
 * `fast`: pure — no database, no public network (local loopback stubs allowed),
 * no Python and no production build.
 * `integration`: anything that needs Postgres, an external service, the Python
 * worker or a production build.
 */
export type RunMode = "harness" | "script";

export interface SuiteEntry {
  /** Suite id, i.e. the npm script without its `test:` prefix. */
  id: string;
  /** The package.json script that runs this suite directly. */
  script: string;
  /** The suite file, relative to the repository root. */
  file: string;
  lane: Lane;
  mode: RunMode;
  /**
   * Must not run concurrently with other suites even when every worker owns its
   * own database (shared queue/Python worker state).
   */
  serial?: boolean;
  /** One line for `--list` and filter matching. */
  description: string;
  /** The quality gates this suite serves, if any (the inversion is generated into STATUS). */
  gates?: Gate[];
  /** Test-only tsconfig the suite needs (the SSR-render suites use a JSX runtime). */
  tsconfig?: string;
}

/** The package.json command for a suite, derived from its file and test-only tsconfig. */
export function suiteScriptCommand(entry: SuiteEntry): string {
  const tsconfig = entry.tsconfig === undefined ? "" : ` --tsconfig ${entry.tsconfig}`;
  return `tsx${tsconfig} ${entry.file}`;
}

export const SUITES: SuiteEntry[] = [
  // Fast lane — no database, no public network, no Python and no build (the registry's harness self-test spawns only local node:test fixtures).
  { id: "scoring", script: "test:scoring", file: "scripts/test-scoring.ts", lane: "fast", mode: "harness", description: "Scoring engine, score explanation and canonical rule set", gates: ["G1"] },
  { id: "questions", script: "test:questions", file: "scripts/test-question-input.ts", lane: "fast", mode: "harness", description: "Question input and validation rules", gates: ["G1"] },
  { id: "answer-key", script: "test:answer-key", file: "scripts/test-answer-key.ts", lane: "fast", mode: "harness", description: "The answer-key family: one definition for answer-key vs weighted semantics (#400)", gates: ["G1"] },
  { id: "answer-key-config", script: "test:answer-key-config", file: "scripts/test-answer-key-config.ts", lane: "fast", mode: "harness", description: "Answer-key config surfaces and files carry no Materials; legacy answer-key Materials are ignored (#421)", gates: ["G1"] },
  { id: "ordering", script: "test:ordering", file: "scripts/test-ordering.ts", lane: "fast", mode: "harness", tsconfig: "scripts/tsconfig.test-render.json", description: "Ordering authoring, readiness, presentation, exact-order scoring and configuration-file round-trip (#401/#402)", gates: ["G1"] },
  { id: "scoring-editor", script: "test:scoring-editor", file: "scripts/test-scoring-editor.ts", lane: "fast", mode: "harness", description: "Scoring-tab ruler, library and edit forms", gates: ["G1"] },
  { id: "rubric-display", script: "test:rubric-display", file: "scripts/test-rubric-display.ts", lane: "fast", mode: "harness", description: "Rubric table display words and related course map", gates: ["G1"] },
  { id: "split-pane", script: "test:split-pane", file: "scripts/test-split-pane.ts", lane: "fast", mode: "harness", description: "Split-pane clamp, pointer, keyboard and persistence maths", gates: ["G1"] },
  { id: "parity", script: "test:parity", file: "scripts/parity/check.ts", lane: "fast", mode: "script", description: "Frozen scoring oracle, offline", gates: ["G2"] },
  { id: "config", script: "test:config", file: "scripts/test-config.ts", lane: "fast", mode: "harness", description: "Boot configuration and provider catalog" },
  { id: "question-bank", script: "test:question-bank", file: "scripts/test-question-bank.ts", lane: "fast", mode: "harness", description: "Question-bank seed material and instruments", gates: ["G12"] },
  { id: "mcq-bank", script: "test:mcq-bank", file: "scripts/test-mcq-bank.ts", lane: "fast", mode: "harness", description: "Supplied 134-question MCQ bank seed mapping and category Assessments (#429)", gates: ["G1"] },
  { id: "harness", script: "test:harness", file: "scripts/test-harness.ts", lane: "fast", mode: "harness", description: "Harness Agent-run contract (no DB/network/Python)" },
  { id: "registry", script: "test:registry", file: "scripts/test-registry.ts", lane: "fast", mode: "harness", description: "Suite registry, lane selection, shard plan and harness contract" },
  { id: "session-limits", script: "test:session-limits", file: "scripts/test-session-limits.ts", lane: "fast", mode: "harness", description: "The one Session token-limit seam" },
  { id: "transcript", script: "test:transcript", file: "scripts/test-transcript.ts", lane: "fast", mode: "harness", description: "Conversation transcript reducer" },
  { id: "vocabulary", script: "test:vocabulary", file: "scripts/test-vocabulary.ts", lane: "fast", mode: "harness", description: "Central state vocabulary" },
  { id: "chat-view-model", script: "test:chat-view-model", file: "scripts/test-chat-view-model.ts", lane: "fast", mode: "harness", description: "Chat view-model projection" },
  { id: "material-workspace", script: "test:material-workspace", file: "scripts/test-material-workspace.ts", lane: "fast", mode: "harness", description: "Material viewer pure helpers" },
  { id: "reference-material-picker", script: "test:reference-material-picker", file: "scripts/test-reference-material-picker.ts", lane: "fast", mode: "harness", description: "Reference material picker eligibility and preview helpers (#419)", gates: ["G1"] },
  { id: "markdown", script: "test:markdown", file: "scripts/test-markdown.ts", lane: "fast", mode: "harness", tsconfig: "scripts/tsconfig.test-render.json", description: "Sanitising markdown renderer" },
  { id: "submission", script: "test:submission", file: "scripts/test-submission.ts", lane: "fast", mode: "harness", description: "Submission panel rules" },
  { id: "peer-comparison", script: "test:peer-comparison", file: "scripts/test-peer-comparison.ts", lane: "fast", mode: "harness", description: "Peer comparison presentation helper" },
  { id: "refused-attempts", script: "test:refused-attempts", file: "scripts/test-refused-attempts.ts", lane: "fast", mode: "harness", tsconfig: "scripts/tsconfig.test-render.json", description: "Refused Turn attempt plate", gates: ["G9"] },
  { id: "provider", script: "test:provider", file: "scripts/test-provider.ts", lane: "fast", mode: "harness", description: "Provider adapter contract, local stub" },
  { id: "extraction", script: "test:extraction", file: "scripts/test-extraction.ts", lane: "fast", mode: "harness", description: "Document extraction port, committed fixtures" },
  { id: "legacy", script: "test:legacy", file: "scripts/test-legacy-guard.ts", lane: "fast", mode: "harness", description: "G6 legacy-path build guard", gates: ["G6"] },
  { id: "acceptance-fixtures", script: "test:acceptance-fixtures", file: "scripts/test-acceptance-fixtures.ts", lane: "fast", mode: "harness", description: "G5 acceptance provider fixture contract", gates: ["G5"] },
  { id: "assessor-context", script: "test:assessor-context", file: "scripts/test-assessor-context.ts", lane: "fast", mode: "harness", description: "Assessor context and rubric Ready gates", gates: ["G11"] },
  { id: "ship-gate", script: "test:ship-gate", file: "scripts/test-ship-gate.ts", lane: "fast", mode: "harness", description: "Ship-gate argv and protocol ordering" },
  { id: "ci-changes", script: "test:ci-changes", file: "scripts/test-ci-changes.ts", lane: "fast", mode: "harness", description: "Heavy CI job path gating (#362)" },
  { id: "employee-home", script: "test:employee-home", file: "scripts/test-employee-home.ts", lane: "fast", mode: "harness", description: "Employee home mapping: nav, next-work, row copy and static figures (#345)" },
  { id: "employee-assessments-list", script: "test:employee-assessments-list", file: "scripts/test-employee-assessments-list.ts", lane: "fast", mode: "harness", description: "Employee Assessments list view mapping: rows, actions, Attempts expansion and due date (#342)" },
  { id: "list-controls", script: "test:list-controls", file: "scripts/test-list-controls.ts", lane: "fast", mode: "harness", tsconfig: "scripts/tsconfig.test-render.json", description: "Shared List controls pure helpers and toolbar component in URL-held and controlled modes (#414)", gates: ["G1"] },
  { id: "examinee-directory", script: "test:examinee-directory", file: "scripts/test-examinee-directory.ts", lane: "fast", mode: "harness", description: "Assessment builder Examinees drawer directory filtering, sorting and selection helpers (#425)", gates: ["G1"] },
  { id: "admin-assessments-list", script: "test:admin-assessments-list", file: "scripts/test-admin-assessments-list.ts", lane: "fast", mode: "harness", description: "Admin Assessments list mapping: Submission N of M, Assessment type, icon actions and toolbar sort/filter (#415)", gates: ["G1"] },
  { id: "ui-foundations", script: "test:ui-foundations", file: "scripts/test-ui-foundations.ts", lane: "fast", mode: "harness", tsconfig: "scripts/tsconfig.test-render.json", description: "Shared UI foundations: icons, icon actions, table headers, width stability and DESIGN rules (#414)" },

  // Integration lane — Postgres, local services, the Python worker or a build.
  { id: "db", script: "test:db", file: "scripts/test-db.ts", lane: "integration", mode: "harness", description: "Persistence foundation: migrations, schema, health" },
  { id: "template-db", script: "test:template-db", file: "scripts/test-template-database.ts", lane: "integration", mode: "harness", serial: true, description: "Template database contract" },
  { id: "persistence", script: "test:persistence", file: "scripts/test-persistence.ts", lane: "integration", mode: "harness", description: "Persistence port, offline demo seed, admin reads", gates: ["G12"] },
  { id: "supplied-seed", script: "test:supplied-seed", file: "scripts/test-supplied-seed.ts", lane: "integration", mode: "harness", serial: true, description: "Supplied seed pack: four Assessments, nine Questions, full adds the 134-question bank" },
  { id: "assessments", script: "test:assessments", file: "scripts/test-assessments.ts", lane: "integration", mode: "harness", description: "Assessment entity, draft save, publish freeze and Organization scoping (T-R1-242)" },
  { id: "assessment-delivery", script: "test:assessment-delivery", file: "scripts/test-assessment-delivery.ts", lane: "integration", mode: "harness", description: "Published-Assessment delivery: Session/Attempt links, weights and policy snapshots, Final Score and canonical read models (#334, #360)" },
  { id: "assessment-attempts", script: "test:assessment-attempts", file: "scripts/test-assessment-attempts.ts", lane: "integration", mode: "harness", description: "Assessment-level Attempt lifecycle, deadline, policy, canonical Attempt result, Final Score and read models (#338, #357)" },
  { id: "attempt-clock", script: "test:attempt-clock", file: "scripts/test-attempt-clock.ts", lane: "integration", mode: "harness", description: "Attempt clock: due predicate, reconciliation with an injected Session finaliser, read-surface expiry and the direct-Question gate (#356, #360)" },
  { id: "operator-console", script: "test:operator-console", file: "scripts/test-operator-console.ts", lane: "integration", mode: "harness", description: "Operator console read models" },
  { id: "question-log", script: "test:question-log", file: "scripts/test-question-log.ts", lane: "integration", mode: "harness", description: "Question log filters and readiness lookup" },
  { id: "configuration", script: "test:configuration", file: "scripts/test-configuration.ts", lane: "integration", mode: "harness", description: "Database-backed configuration" },
  { id: "engine", script: "test:engine", file: "scripts/test-engine.ts", lane: "integration", mode: "harness", description: "G3 Session Engine lifecycle and projections", gates: ["G2", "G3"] },
  { id: "conversation", script: "test:conversation", file: "scripts/test-conversation.ts", lane: "integration", mode: "harness", description: "Conversation engine and SSE", gates: ["G3"] },
  { id: "storage", script: "test:storage", file: "scripts/test-storage.ts", lane: "integration", mode: "harness", description: "Attachment storage and signed URLs", gates: ["G12"] },
  { id: "policy", script: "test:policy", file: "scripts/test-attempt-policy.ts", lane: "integration", mode: "harness", description: "Attempt Policy and Final Score" },
  { id: "session-report", script: "test:session-report", file: "scripts/test-session-report.ts", lane: "integration", mode: "harness", description: "Session report and register" },
  { id: "peer-comparison-seam", script: "test:peer-comparison-seam", file: "scripts/test-peer-comparison-seam.ts", lane: "integration", mode: "harness", description: "Peer comparison loader seam" },
  { id: "analytics", script: "test:analytics", file: "scripts/test-analytics.ts", lane: "integration", mode: "harness", description: "Pilot dashboard analytics" },
  { id: "workspace", script: "test:workspace", file: "scripts/test-workspace.ts", lane: "integration", mode: "harness", description: "Employee read models, direct-Question access gate and Session lifecycle routes" },
  { id: "security", script: "test:security", file: "scripts/test-security.ts", lane: "integration", mode: "harness", description: "G4 HTTP-boundary security", gates: ["G4"] },
  { id: "validation", script: "test:validation", file: "scripts/test-validation.ts", lane: "integration", mode: "harness", description: "Queued Ready and Validation" },
  { id: "queue", script: "test:queue", file: "scripts/test-queue.ts", lane: "integration", mode: "harness", serial: true, description: "Queue plumbing: enqueue, retry, dead-letter" },
  { id: "materials", script: "test:materials", file: "scripts/test-materials.ts", lane: "integration", mode: "harness", description: "G7 Materials, Assets and Session pinning", gates: ["G7"] },
  { id: "materials-files", script: "test:materials-files", file: "scripts/test-materials-as-files.ts", lane: "integration", mode: "harness", description: "Authored text Material lifecycle", gates: ["G7"] },
  { id: "files", script: "test:files", file: "scripts/test-files.ts", lane: "integration", mode: "harness", description: "G7 Turn file and image inputs", gates: ["G7", "G12"] },
  { id: "skills", script: "test:skills", file: "scripts/test-skills.ts", lane: "integration", mode: "harness", description: "G8 Skills registry and invocation", gates: ["G8"] },
  { id: "tools", script: "test:tools", file: "scripts/test-tools.ts", lane: "integration", mode: "harness", description: "Files Out Tool loop", gates: ["G7", "G12"] },
  { id: "screening", script: "test:screening", file: "scripts/test-screening.ts", lane: "integration", mode: "harness", description: "G9 Screening", gates: ["G9"] },
  { id: "cost", script: "test:cost", file: "scripts/test-cost.ts", lane: "integration", mode: "harness", description: "Usage and cost snapshots" },
  { id: "boot", script: "test:boot", file: "scripts/test-boot.ts", lane: "integration", mode: "harness", serial: true, description: "Boot smoke test against a production build" },
  { id: "judge", script: "test:judge", file: "scripts/test-judge.ts", lane: "integration", mode: "harness", serial: true, description: "Judge worker protocol and queue" },
  { id: "egress", script: "test:egress", file: "scripts/test-egress.ts", lane: "integration", mode: "harness", description: "G10 Governed network egress", gates: ["G10"] },
  { id: "conversation-assessment", script: "test:conversation-assessment", file: "scripts/test-conversation-assessment.ts", lane: "integration", mode: "harness", description: "G11 Conversation assessment", gates: ["G11"] },
  { id: "reseed-conversation-rubrics", script: "test:reseed-conversation-rubrics", file: "scripts/test-reseed-conversation-rubrics.ts", lane: "integration", mode: "harness", description: "Conversation rubric reseed policy" },
  { id: "employee-assessment-report", script: "test:employee-assessment-report", file: "scripts/test-employee-assessment-report.ts", lane: "fast", mode: "harness", description: "Canonical Attempt result and Employee Assessment report computation: worked examples, states, comparison, behaviours and courses (#344, #357)" },
  { id: "assessment-preview", script: "test:assessment-preview", file: "scripts/test-assessment-preview.ts", lane: "fast", mode: "harness", description: "Admin Assessment preview: material-valid gate, in-memory Preview Run report input from the canonical Attempt result and preview report model (#346, #357)" },
  { id: "assessment-report-body", script: "test:assessment-report-body", file: "scripts/test-assessment-report-body.ts", lane: "fast", mode: "harness", tsconfig: "scripts/tsconfig.test-render.json", description: "Assessment report body: one set of cards and state panels in employee Attempt and Preview Run contexts (#358)" },
  { id: "session-runner", script: "test:session-runner", file: "scripts/test-session-runner.ts", lane: "fast", mode: "harness", tsconfig: "scripts/tsconfig.test-render.json", description: "Session runner delivery-mode seam, headless start/resume/Turn/finish/handoff and finish routing (#353)" },
  { id: "authoring-draft", script: "test:authoring-draft", file: "scripts/test-authoring-draft.ts", lane: "fast", mode: "harness", description: "Pure Question and Assessment authoring drafts: load → edit → validate → payload, imported configuration, draft preview gate and client-safety import graph (#355)" },
  { id: "turn-finish", script: "test:turn-finish", file: "scripts/test-turn-finish.ts", lane: "integration", mode: "harness", description: "Session engine Turn/finish seam: intake, Agent run, Turn commit, Session finish and the commit kernel (#354)" },
  { id: "harness-teardown", script: "test:harness-teardown", file: "scripts/test-harness-teardown.ts", lane: "integration", mode: "harness", description: "Case-suite teardown closes an open database connection after passing and failing cases (#361)" },
];

/**
 * Scripts that are runner/aggregate entry points rather than suites. Every
 * other `test:*` script is generated from {@link SUITES}; add a non-suite test
 * script here so `status:generate` preserves it instead of failing.
 */
export const META_SCRIPTS: ReadonlySet<string> = new Set([
  "test:all",
  "test:run",
  "test:integration",
  "test:e2e",
  "test:e2e:install",
]);

/** How many suites a CI shard should expect at this shard count. */
export interface ShardSelection {
  /** Zero-based shard index. */
  index: number;
  /** Total shards. */
  count: number;
}

export interface SelectionOptions {
  lane?: Lane | "all";
  /** Case-insensitive substring matched against id, script or description. */
  filter?: string;
  /** Case-insensitive substring; matching suites are removed from the selection. */
  exclude?: string;
  shard?: ShardSelection;
}

/**
 * Selects the suites matching a lane, a text filter and an optional shard.
 *
 * Shard assignment is deterministic round-robin over the selected order, so every
 * shard gets the same suites on every run and the union of shards is the lane.
 */
export function selectSuites(options: SelectionOptions = {}): SuiteEntry[] {
  let selected = SUITES.filter(
    (entry) => options.lane === undefined || options.lane === "all" || entry.lane === options.lane,
  );
  const matches = (entry: SuiteEntry, text: string): boolean =>
    entry.id.toLowerCase().includes(text) ||
    entry.script.toLowerCase().includes(text) ||
    entry.description.toLowerCase().includes(text);
  const filter = options.filter?.trim().toLowerCase();
  if (filter) selected = selected.filter((entry) => matches(entry, filter));
  const exclude = options.exclude?.trim().toLowerCase();
  if (exclude) selected = selected.filter((entry) => !matches(entry, exclude));
  if (options.shard) {
    const { index, count } = options.shard;
    selected = selected.filter((_entry, position) => position % count === index);
  }
  return selected;
}

export interface RunOptions {
  lane: Lane | "all";
  filter?: string;
  exclude?: string;
  shard?: ShardSelection;
  workers: number;
  watch: boolean;
  dryRun: boolean;
  list: boolean;
  help: boolean;
}

const RUN_FLAGS = new Set(["--lane", "--filter", "--exclude", "--shard", "--workers", "--watch", "--dry-run", "--list", "--help"]);

/** Parses the runner CLI arguments; throws on an unknown flag or bad value. */
export function parseRunArgs(argv: string[]): RunOptions {
  const options: RunOptions = {
    lane: "all",
    workers: 1,
    watch: false,
    dryRun: false,
    list: false,
    help: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const [flag, inline] = arg.startsWith("--") && arg.includes("=") ? arg.split("=", 2) : [arg, undefined];
    if (!RUN_FLAGS.has(flag)) throw new Error(`Unknown runner argument "${arg}". Run with --help for usage.`);
    const value = flag === "--watch" || flag === "--dry-run" || flag === "--list" || flag === "--help"
      ? undefined
      : (inline ?? argv[(index += 1)]);
    switch (flag) {
      case "--lane": {
        if (value !== "fast" && value !== "integration" && value !== "all") {
          throw new Error(`--lane expects fast, integration or all (got "${value ?? ""}").`);
        }
        options.lane = value;
        break;
      }
      case "--filter": {
        if (!value) throw new Error("--filter expects a search string.");
        options.filter = value;
        break;
      }
      case "--exclude": {
        if (!value) throw new Error("--exclude expects a search string.");
        options.exclude = value;
        break;
      }
      case "--shard": {
        const match = /^(\d+)\/(\d+)$/.exec(value ?? "");
        const index = match ? Number(match[1]) : Number.NaN;
        const count = match ? Number(match[2]) : Number.NaN;
        if (!match || !Number.isInteger(index) || !Number.isInteger(count) || count < 1 || index < 1 || index > count) {
          throw new Error(`--shard expects i/n with 1 <= i <= n (got "${value ?? ""}").`);
        }
        options.shard = { index: index - 1, count };
        break;
      }
      case "--workers": {
        const workers = Number(value);
        if (!Number.isInteger(workers) || workers < 1) throw new Error(`--workers expects a positive integer (got "${value ?? ""}").`);
        options.workers = workers;
        break;
      }
      case "--watch":
        options.watch = true;
        break;
      case "--dry-run":
        options.dryRun = true;
        break;
      case "--list":
        options.list = true;
        break;
      case "--help":
        options.help = true;
        break;
      default:
        break;
    }
  }
  return options;
}

/**
 * Checks the registry against package.json, the filesystem and its own invariants.
 *
 * Returns human-readable problems; empty means the registry is complete.
 */
export function registryProblems(
  packageScripts: Record<string, string>,
  options: { fileExists?: (path: string) => boolean } = {},
): string[] {
  const problems: string[] = [];
  const seenIds = new Set<string>();
  const seenScripts = new Set<string>();
  for (const entry of SUITES) {
    if (seenIds.has(entry.id)) problems.push(`duplicate suite id "${entry.id}"`);
    seenIds.add(entry.id);
    if (seenScripts.has(entry.script)) problems.push(`duplicate suite script "${entry.script}"`);
    seenScripts.add(entry.script);
    if (!(entry.script in packageScripts)) problems.push(`suite "${entry.id}" has no "${entry.script}" script in package.json`);
    if (entry.script !== `test:${entry.id}`) problems.push(`suite "${entry.id}" should own script "test:${entry.id}", got "${entry.script}"`);
    if (!LANES.includes(entry.lane)) problems.push(`suite "${entry.id}" has an unknown lane "${entry.lane}"`);
    if (entry.mode !== "harness" && entry.mode !== "script") problems.push(`suite "${entry.id}" has an unknown mode "${entry.mode}"`);
    if (options.fileExists && !options.fileExists(entry.file)) problems.push(`suite "${entry.id}" points at a missing file "${entry.file}"`);
  }
  for (const script of Object.keys(packageScripts)) {
    if (!script.startsWith("test:") || META_SCRIPTS.has(script)) continue;
    if (!seenScripts.has(script)) problems.push(`"${script}" is a test script with no registry entry`);
  }
  return problems;
}
