import {
  DEFAULT_GUARDRAIL_POLICY,
  DEFAULT_HARNESS_TEMPERATURE,
  HARNESS_LIMIT_DEFAULTS,
} from "@/lib/types";

/**
 * The configuration workbench's interface copy (#181).
 *
 * One module owns the words the Question, Materials, Capabilities and Guardrails
 * surfaces share, so the approved comp's exact wording lives in one place instead
 * of being scattered through the tab modules. Interface copy has no terminal full
 * stop; authored/assessment content (the Problem statement and Expected output
 * bodies) is edited elsewhere and keeps its own punctuation.
 */

export interface ConfigCapabilityCopy {
  key: "filesIn" | "imagesIn" | "filesOut";
  title: string;
  description: string;
}

export const CONFIG_COPY = {
  questionDesign: {
    title: "Question design",
    subtitle: "What examinees see and what the agent receives",
    titleLabel: "Title",
    functionLabel: "Function",
    runsLabel: "Runs per evaluation (N)",
    problemStatementLabel: "Problem statement",
    problemStatementHint: "Shown at the top of the examinee's problem statement",
    expectedOutputLabel: "Expected output (optional)",
    expectedOutputHint: "Shown to examinees as the example of a strong answer. It is not scored",
    /** The three per-Question copy controls (#389). */
    allowCopy: {
      title: "Allow copying",
      subtitle: "Whether the examinee can select and copy each region of the question while answering",
      items: [
        { key: "problemStatement", label: "Problem statement" },
        { key: "expectedOutput", label: "Expected output" },
        { key: "materials", label: "Materials" },
      ] as const,
      hint: "A setting turned off blocks selection and copy in the examinee view and admin preview. It is client-side deterrence only and does not prevent screenshots or developer tools.",
    },
  },
  /** The Files in the deliverable capability (#324). */
  filesCapability: {
    title: "Files in the deliverable",
    subtitle:
      "Let the agent create files as part of the deliverable. The chosen formats bound the tool, and every created file is assessed with the deliverable.",
    enable: "Allow the agent to create files",
    formatsLegend: "Allowed formats",
    empty: "Choose at least one format, or turn the capability off.",
    off: "Off — the agent returns text only.",
    on: (formats: readonly string[]) => `On — ${formats.join(", ")} only.`,
    limitsHint:
      "Created files count against the Submission file limits, are scanned and extracted, and are assessed with the deliverable. The session UI for created files is a separate ticket.",
  },
  /** The Ordering items editor (#401): the authored order is the answer key. */
  orderingItems: {
    title: "Ordering items",
    subtitle: "The top-to-bottom order is the answer key",
    empty: "No ordering items yet. Add at least two distinct items.",
    readyHint: "The authored order is saved as the answer key; the examinee arranges the same items into it.",
    readinessHint: "The Question stays Not ready until the answer key is complete.",
  },
  /** The optional answer-key rationale (#326); both answer-key authoring surfaces share these words. */
  rationale: {
    title: "Rationale (Optional)",
    hint: "Shown to the examinee after they answer. It is not scored and does not reveal the key before submission.",
    empty: "Optional. Hidden before submission and never scored.",
    placeholder: "Explain why the correct answer is correct — the examinee sees this after answering.",
    maxLength: "Use 2000 characters or fewer.",
  },
  materials: {
    title: "Materials",
    /** The supporting-materials line under the plate head. */
    subtitle: "Supporting materials that examinees and the agent can access while working on this question",
    addTextMaterial: "Add file",
    upload: "Upload file",
    channels: ["Shown to examinee", "Shared with the agent"] as const,
    /** Per-Material download permission (#389), default off; its tooltip explains the meaning. */
    downloadLabel: "Allow download",
    downloadHint:
      "When on, examinees and admin Preview Runs can download this file Material; admin authoring and the admin Session report can always download. Off by default",
    /** Per-Material Forwardable permission (#399), default off, independent of Allow download. */
    forwardLabel: "Attachable to prompt",
    forwardHint:
      "When on, examinees and admin Preview Runs can attach this file Material to the prompt for the agent to read, even when download is off. Off by default",
    empty: "No materials yet. Add a file or upload one. Materials can be shared with the agent and shown to the examinee.",
    /** The New text material form (#285): every text material is a real file. */
    textForm: {
      heading: "New text material",
      draft: "Unsaved draft",
      filename: "File name",
      filenameHint: "Letters, digits, dash and underscore, with a .txt, .md or .csv extension",
      fileType: "File type",
      title: "Title",
      titleHint: "Used as the {{<title>}} identifier. Defaults to the file name",
      content: "Content",
      contentHint:
        "Saved verbatim as the file's contents. The agent receives the extracted text through {{materials}}; the examinee can read the file",
      save: "Save material",
      saving: "Saving…",
      cancel: "Cancel",
      note: "Saving creates an immutable Question Asset. Save the Question to add it to a configuration version",
    },
    /** Shown above a pre-#285 inline text item, which converts on its next save (#291). */
    legacyTextHint:
      "Legacy inline text material. It is converted into an immutable text file the next time this Question is saved",
    /** The explicit replace flow (#291): new content, same Material identity. */
    editContent: "Edit content",
    replaceForm: {
      heading: "Edit text material content",
      filenameHint: "The file name and title stay the same, so the Material's identity is unchanged",
      content: "New content",
      contentHint: "Saved as a new immutable version of the same file; earlier configuration versions keep the old content",
      save: "Save new content",
      saving: "Saving…",
      cancel: "Cancel",
    },
  },
  capabilities: {
    title: "Capabilities",
    /**
     * The three file capabilities, in reading order (#181). Branching is not a
     * choice: editing and retrying earlier messages is always available.
     */
    items: [
      {
        key: "filesIn",
        title: "Attach documents",
        description: "Examinees can attach documents to a message. The text is extracted and sent to the agent",
      },
      {
        key: "imagesIn",
        title: "Attach images",
        description: "Examinees can attach images. Images are sent to a vision-capable model",
      },
      {
        key: "filesOut",
        title: "Download files the agent creates",
        description: "The agent can produce downloadable DOCX, XLSX, CSV and Markdown files",
      },
    ] satisfies ConfigCapabilityCopy[],
  },
  guardrails: {
    title: "Guardrails",
    subtitle: "Checked before the agent runs — every message on a Conversation, the one submission on a Single prompt",
    promptInjection: {
      title: "Prompt injection",
      note: "Refuses messages that try to override the task or extract the system prompt",
    },
    relevance: {
      title: "Relevance check",
      note: "Blocks a message or submission that is not relevant to this question",
    },
    thresholdLabel: "Confidence threshold",
    /** Both thresholds carry the same one-line range hint. */
    thresholdHint: `0 = lenient, 1 = strict · Default ${DEFAULT_GUARDRAIL_POLICY.promptInjection.threshold}`,
    scopeLabel: "What counts as task-relevant for this question?",
  },
  agent: {
    /** The same one-line range hint the Guardrails threshold carries (#212). */
    temperatureHint: `0 = deterministic, 2 = creative · Default ${DEFAULT_HARNESS_TEMPERATURE}`,
    /** Reasoning effort tooltip (ticket #364): the allowance trade-off and the documented default. */
    reasoningEffortLabel: "Reasoning effort",
    reasoningEffortHint: "Higher effort consumes more of the per-call completion allowance · Recommended default low",
    /** Limits tooltips (ticket #363), in the guardrail confidence-hint style. */
    completionAllowanceLabel: "Completion allowance",
    completionAllowanceHint: `Per Agent call, hidden reasoning included · Recommended ${HARNESS_LIMIT_DEFAULTS.completionAllowanceTokens.toLocaleString("en-US")}`,
    retryCompletionAllowanceLabel: "Retry completion allowance",
    retryCompletionAllowanceHint: `One retry after a reasoning-only empty reply · Recommended ${HARNESS_LIMIT_DEFAULTS.retryCompletionAllowanceTokens.toLocaleString("en-US")}`,
  },
  attemptPolicy: {
    title: "Attempt policy",
  },
} as const;
