"use client";

/**
 * The **Token Efficiency** rubric group (#182).
 *
 * It has no rubric fields: Token Efficiency is one computed measurement, scored
 * against the Question's **Goal token usage**. The group authors that goal in
 * place and shows the read-only **Session token limit** it must not exceed ("set
 * on the Agent tab"); the save seam refuses a goal above the limit with both
 * numbers. The Agent limits' own goal input is removed by #183.
 */

import { InfoIcon } from "@/components/icons";
import { SCORING_COPY } from "./scoring-copy";
import type { TokenEfficiencyProps } from "./types";

export function TokenEfficiencyPanel({ goalTokens, sessionTokenLimit, onGoalChange }: TokenEfficiencyProps) {
  return (
    <div className="token-tab-note">
      <p className="body-copy">{SCORING_COPY.tokenEfficiency.note}</p>
      <div className="token-fields">
        <div className="field">
          <label className="label" htmlFor="goal-token-usage">
            {SCORING_COPY.tokenEfficiency.goalLabel}
          </label>
          <input
            id="goal-token-usage"
            className="input"
            type="number"
            min={1}
            step={1}
            value={goalTokens}
            onChange={(event) => onGoalChange(event.target.value)}
          />
          <p className="hint">
            {SCORING_COPY.tokenEfficiency.goalHint}
            <span className="field-info">
              <button
                type="button"
                className="field-info-btn"
                aria-label="How Token Efficiency is scored"
                aria-describedby="token-efficiency-formula"
              >
                <InfoIcon className="icon-sm" />
              </button>
              <span role="tooltip" id="token-efficiency-formula" className="field-info-tip">
                {SCORING_COPY.tokenEfficiency.algorithmHint}
              </span>
            </span>
          </p>
        </div>
        <div className="field">
          <span className="label">{SCORING_COPY.tokenEfficiency.sessionLimitLabel}</span>
          <div className="readonly-value">
            {sessionTokenLimit.toLocaleString()}
            <span>{SCORING_COPY.tokenEfficiency.sessionLimitNote}</span>
          </div>
          <p className="hint">{SCORING_COPY.tokenEfficiency.ruleHint}</p>
        </div>
      </div>
    </div>
  );
}
