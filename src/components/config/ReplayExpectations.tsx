import type { ConversationGoldenExpectations } from "@/lib/types";

/**
 * The expectations a Reference Conversation replay checked. A certificate issued
 * before #145 stored a `submission` expectation alongside the current fields; it is
 * read defensively so the dialog renders the stored truth rather than recomputing
 * history. A current certificate records no authored submission — the judged
 * deliverable is the replay's own **confirmed final response**.
 */
function deliverableExpectation(expectations: ConversationGoldenExpectations): string {
  const legacy = expectations as ConversationGoldenExpectations & { submission?: string | null };
  if (!("submission" in legacy)) return "the confirmed final response";
  return legacy.submission === null || legacy.submission === ""
    ? "legacy declared Submission (absent)"
    : "legacy declared Submission";
}

export function ReplayExpectations({ expectations }: { expectations: ConversationGoldenExpectations }) {
  return (
    <div className="kv">
      <div className="kv-row">
        <span className="kv-key">Replay expectations</span>
        <span className="kv-val text-[12px]">
          completion {expectations.completeWithinLimits ? "within limits" : "not asserted"} · guardrails{" "}
          {expectations.noGuardrailBlock ? "no block" : "not asserted"} · deliverable{" "}
          {deliverableExpectation(expectations)}
        </span>
      </div>
      <div className="kv-row">
        <span className="kv-key">Required tool calls</span>
        <span className="kv-val text-[12px]">
          {expectations.requiredToolCalls.length > 0 ? expectations.requiredToolCalls.join(", ") : "none"}
        </span>
      </div>
      <div className="kv-row">
        <span className="kv-key">Required Artifacts</span>
        <span className="kv-val text-[12px]">
          {expectations.requiredArtifacts.length > 0 ? expectations.requiredArtifacts.join(", ") : "none"}
        </span>
      </div>
    </div>
  );
}
