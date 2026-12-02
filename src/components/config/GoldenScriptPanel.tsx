"use client";

import type { ConversationGoldenScript } from "@/lib/types";
import { ReplayExpectations } from "@/components/config/ReplayExpectations";
import { SectionHeading, Stamp } from "@/components/ui";

interface Props {
  questionKey: string;
  script: ConversationGoldenScript;
}

/**
 * Read-only Golden Script (ADR-0011). It is developer-owned material: the admin
 * can inspect the ordered inputs and declared expectations, and the replay action
 * lives with the Validation certificate; the script itself is never editable here.
 */
export function GoldenScriptPanel({ questionKey, script }: Props) {
  return (
    <section className="panel scroll-mt-20" id="golden-script">
      <div className="plate-head">
        <SectionHeading
          title="Golden Script"
          subtitle="Developer-owned replay script. The admin cannot edit it; Queue a replay from the validation certificate."
        />
        <Stamp tone="neutral">v{script.version}</Stamp>
      </div>
      <div className="plate-body space-y-3">
        <div className="kv">
          <div className="kv-row">
            <span className="kv-key">Directory</span>
            <span className="kv-val font-mono text-[12px]">questions/{questionKey}/golden-script.json</span>
          </div>
          <div className="kv-row">
            <span className="kv-key">Turns</span>
            <span className="kv-val num">{script.turns.length}</span>
          </div>
        </div>
        <ReplayExpectations expectations={script.expectations} />
        <div className="space-y-2">
          {script.turns.map((turn, index) => (
            <details key={index} className="border border-rule bg-paper">
              <summary className="disclosure px-3 py-2">
                <span className="text-[12px] font-medium text-graphite">
                  Turn {index + 1} · {turn.label ?? "scripted input"}
                </span>
              </summary>
              <div className="border-t border-rule p-3">
                <div className="label">Examinee input</div>
                <pre className="mono-block max-h-[160px] scroll-thin whitespace-pre-wrap">{turn.input}</pre>
              </div>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
