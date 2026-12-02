import type { ConversationGoldenExpectations } from "@/lib/types";

/** The declared expectations a Conversation Golden Script replay checked. */
export function ReplayExpectations({ expectations }: { expectations: ConversationGoldenExpectations }) {
  return (
    <div className="kv">
      <div className="kv-row">
        <span className="kv-key">Replay expectations</span>
        <span className="kv-val font-mono text-[12px]">
          completion {expectations.completeWithinLimits ? "within limits" : "not asserted"} · guardrails{" "}
          {expectations.noGuardrailBlock ? "no block" : "not asserted"} · submission{" "}
          {expectations.submission === null ? "absent" : "declared"}
        </span>
      </div>
      <div className="kv-row">
        <span className="kv-key">Required tool calls</span>
        <span className="kv-val font-mono text-[12px]">
          {expectations.requiredToolCalls.length > 0 ? expectations.requiredToolCalls.join(", ") : "none"}
        </span>
      </div>
      <div className="kv-row">
        <span className="kv-key">Required Artifacts</span>
        <span className="kv-val font-mono text-[12px]">
          {expectations.requiredArtifacts.length > 0 ? expectations.requiredArtifacts.join(", ") : "none"}
        </span>
      </div>
    </div>
  );
}
