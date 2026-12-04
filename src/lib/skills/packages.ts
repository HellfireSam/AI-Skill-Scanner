/**
 * The repository's Skill packages (Phase 5, ADR-0035).
 *
 * These are developer-defined code checked into the repository, not content
 * authored through the web. Each handler is deterministic, in-process and pure
 * over its arguments; nothing here touches the network, the filesystem, the
 * database or a process. An operator may whitelist a package per Question; the
 * package content hash is part of its identity and provenance.
 */

import type { SkillPackage } from "./types";

const MAX_TOPIC_LENGTH = 120;
const MAX_AMOUNT = 1_000_000_000_000;

/** Internal policy positions an Agent may reference while drafting a brief. */
const POLICY_ENTRIES: Record<string, string> = {
  renewal:
    "Renewal outreach must happen at least 60 days before the contract end date and must cite the current service tier.",
  pricing: "List prices are approved annually; any non-standard price needs Deal Desk approval before it is quoted.",
  discounts:
    "Discounts above 15% require the Sales Director; above 25% require the Finance Director; never promise a discount that is not signed.",
  "data retention":
    "Customer data is retained for the contract term plus 90 days, unless a legal hold applies.",
  escalation:
    "Escalate an at-risk renewal to the Account Director within one business day of a red health signal.",
  sla: "The standard SLA is 99.9% monthly availability with a four-hour response for Priority 1 incidents.",
};

function policyReferenceHandler(args: Record<string, unknown>): string {
  const topic = args.topic;
  if (typeof topic !== "string" || topic.trim() === "") {
    throw new Error('lookup_policy requires a non-empty string "topic".');
  }
  if (topic.length > MAX_TOPIC_LENGTH) {
    throw new Error(`The policy topic must be ${MAX_TOPIC_LENGTH} characters or fewer.`);
  }
  const key = topic.trim().toLowerCase();
  const direct = POLICY_ENTRIES[key];
  const matched =
    direct ??
    Object.entries(POLICY_ENTRIES).find(([entry]) => key.includes(entry))?.[1] ??
    null;
  return JSON.stringify({
    ok: true,
    topic: key,
    policy: matched,
    ...(matched === null ? { note: "No policy entry matches this topic." } : {}),
  });
}

function renewalDeltaHandler(args: Record<string, unknown>): string {
  const current = args.currentAnnualValue;
  const proposed = args.proposedAnnualValue;
  const readAmount = (value: unknown, label: string): number => {
    if (typeof value !== "number" || !Number.isFinite(value)) {
      throw new Error(`calculate_renewal_delta requires "${label}" to be a finite number.`);
    }
    if (value < 0 || value > MAX_AMOUNT) {
      throw new Error(`"${label}" must be between 0 and ${MAX_AMOUNT}.`);
    }
    return value;
  };
  const currentValue = readAmount(current, "currentAnnualValue");
  const proposedValue = readAmount(proposed, "proposedAnnualValue");
  const delta = Math.round((proposedValue - currentValue) * 100) / 100;
  const percentChange =
    currentValue === 0 ? null : Math.round(((proposedValue - currentValue) / currentValue) * 10_000) / 100;
  return JSON.stringify({
    ok: true,
    delta,
    percentChange,
    direction: delta === 0 ? "flat" : delta > 0 ? "up" : "down",
  });
}

/** `policy-reference`: look up an approved internal policy position. */
export const policyReferenceSkill: SkillPackage = {
  name: "policy-reference",
  version: "1.0.0",
  description: "Look up an approved internal policy position by topic.",
  instructions:
    "Use lookup_policy whenever a deliverable depends on an internal policy (renewal timing, pricing, discounts, retention, escalation, SLA)."
      + " Cite the returned policy position; never invent one that is not returned.",
  tools: [
    {
      name: "lookup_policy",
      description: "Return the approved internal policy position for a topic, or a no-entry note.",
      parameters: {
        type: "object",
        properties: {
          topic: {
            type: "string",
            description: "The policy topic, e.g. renewal, pricing, discounts, data retention, escalation or SLA.",
          },
        },
        required: ["topic"],
        additionalProperties: false,
      },
    },
  ],
  handlers: { lookup_policy: policyReferenceHandler },
};

/** `renewal-math`: compute a deterministic renewal value delta. */
export const renewalMathSkill: SkillPackage = {
  name: "renewal-math",
  version: "1.0.0",
  description: "Compute the annual-value delta and percentage change for a renewal.",
  instructions:
    "Use calculate_renewal_delta for any arithmetic on renewal values so the figures in a deliverable are consistent;"
      + " never do the arithmetic in prose when the Tool is available.",
  tools: [
    {
      name: "calculate_renewal_delta",
      description: "Compute proposed minus current annual value, the percentage change and the direction.",
      parameters: {
        type: "object",
        properties: {
          currentAnnualValue: { type: "number", description: "The current annual contract value." },
          proposedAnnualValue: { type: "number", description: "The proposed annual contract value." },
        },
        required: ["currentAnnualValue", "proposedAnnualValue"],
        additionalProperties: false,
      },
    },
  ],
  handlers: { calculate_renewal_delta: renewalDeltaHandler },
};

/** Every Skill this build registers. Tool names are unique across packages. */
export const SKILL_PACKAGES: readonly SkillPackage[] = [policyReferenceSkill, renewalMathSkill];
