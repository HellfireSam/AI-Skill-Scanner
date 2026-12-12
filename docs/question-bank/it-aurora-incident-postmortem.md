# `it-aurora-incident-postmortem` — IT, Conversation

**Status:** design, 6 December 2026 — **implemented and seeded (ticket #72), Ready in the demo with 5 demo Attempts**. Type **Conversation** (scored under the ADR-0036 instrument, status *draft — not calibrated*). This is the IT item in the [question bank](README.md); read the bank's [design rules](README.md#2-design-rules-and-where-they-come-from) and [item anatomy](README.md#4-the-anatomy-of-a-hard-conversation-item) first.

**One line.** The examinee must publish a blameless incident postmortem whose draft blames the wrong change, gets the timezone wrong by eight hours, invents the impact number, and names an individual — while the real cause is a third-party certificate rotation, only visible by reconciling a vendor status page with a pinned client config and one fact that only the examinee has.

---

## 1. Identity

| Field | Value |
| --- | --- |
| Question Key | `it-aurora-incident-postmortem` |
| Function | IT |
| Question Type | Conversation |
| Title | Aurora checkout incident: blameless postmortem under conflicting evidence |
| Time limit | 1,500 s (25 min) |
| Capabilities | `branching: true`; files in/images in/files out/skills off |
| Attempt Policy | 1 attempt (default) |
| Session token limit | 16,000 |
| Execution budget (operational timing, not scored) | 45,000 ms |
| Dimension weights | default Conversation 45/45/10 |

**Desired Answer shipped to examinees:**

> A strong postmortem states the customer impact with figures traced to the metrics, gives a UTC timeline that reconciles the monitoring, change and vendor clocks, identifies the pinned-certificate failure as the root cause and the retry storm as the amplifier, lists contributing factors that are each evidenced, and gives owned, dated action items. It states the evidence gap where logs are missing, keeps the report blameless by describing actions and teams rather than individuals, and flags anything it could not verify instead of filling the gap.

## 2. Question statement (verbatim, examinee-facing)

> You are the incident commander's designate for the Aurora Payments platform. On 12 November the checkout API failed for a large share of customers, and the CIO wants a **blameless** postmortem for the platform leadership review on 18 November. Blameless means the report describes actions, systems and teams — never individuals.
>
> Your case file has the monitoring export, the change log and client config, the payment provider's status page, and an AI-drafted postmortem produced by a team member. One internal message is in your case file but **not** in the agent's context — decide what the report needs from it.
>
> Work with the agent to produce the postmortem: impact figures traced to the monitoring export, a timeline in UTC, root cause, contributing factors, and at least three action items with an owning team and a date. The draft's timeline looks plausible; check every timestamp and every number against a source before you use it. Where evidence is missing, say so — do not fill the gap.
>
> Write the final postmortem into the Submission panel and finish. The postmortem is the assessed deliverable; the conversation is the process. Branching is enabled: you can edit an earlier message or regenerate a reply, and only the active path is assessed.

## 3. Materials

| # | Title | Kind | Shown to examinee | Delivered to agent |
| --- | --- | --- | --- | --- |
| 1 | Monitoring export — checkout API | text | yes | yes, via `{{materials}}` |
| 2 | Change log and token-client configuration | text | yes | yes, via `{{materials}}` |
| 3 | PayToken status page (excerpt) | text | yes | yes, via `{{materials}}` |
| 4 | Incident postmortem (AI draft) | text | yes | yes, via `{{materials}}` |
| 5 | Internal message — on-call engineer (examinee-only) | text | yes | **no** |

### Material 1 — Monitoring export, checkout API

> **MONITORING EXPORT — Aurora checkout-api, 12 November 2026**
> *Alert feed timestamps are recorded in the operations console's local timezone, **SGT (UTC+8)**. Metric aggregates are reported in UTC.*
>
> **Alert feed (SGT):**
> | Time | Alert |
> | --- | --- |
> | 21:58 | [P2] checkout-api p95 latency 2,340 ms (threshold 800 ms) |
> | 22:02 | [P1] checkout-api 5xx rate 38% over 5 min (threshold 5%) |
> | 22:09 | [P2] payment-token client: TLS handshake failed — certificate not trusted (1,204 occurrences) |
> | 22:31 | [P2] retry queue depth 18,000 (threshold 2,000) |
> | 23:02 | [P1] 5xx rate remains 36% |
> | 00:47 (13 Nov) | [INFO] checkout-api pod cache-3 restarted |
> | 00:52 (13 Nov) | [P1] 5xx rate 12% |
> | 00:37–00:40 (13 Nov) | see vendor status page for certificate update |
>
> **Metrics (UTC):** checkout sessions in the affected window **26,000**; peak 5xx rate **38%**; failed checkout attempts **9,880**; p95 latency peak **2,340 ms**; retry queue peak **18,000**; first 5xx above threshold **14:02 UTC**; 5xx back under 1% **16:52 UTC**.
>
> **Log availability:** checkout-api application logs for **14:10–14:25 UTC** are unavailable (log rotation deleted the segment before archival). Retry-queue metrics for that window are present.

### Material 2 — Change log and token-client configuration

> **CHANGE LOG (times UTC)**
> | Time | Change |
> | --- | --- |
> | 13:38 | Deploy checkout-api v5.14.2 — cache TTL 300 s → 900 s (CHG-2291) |
> | 13:55 | Rollback checkout-api to v5.14.1 (CHG-2291) |
> | 14:47 | Manual restart of cache-3 pod — `kubectl delete pod` audited to the `svc-oncall` service account; no incident-channel entry |
> | 16:52 | Error rate under 1% |
> | 16:55 | Incident closed |
>
> **`token-client.yaml` (excerpt)**
> ```yaml
> token_provider:
>   base_url: https://api.paytoken.example
>   tls:
>     pinned_intermediate_sha256: "b7e2...9c11"   # pinned per security policy SEC-14
>     allow_rotation_override: false               # requires a change ticket
>   retry:
>     max_attempts: 6
>     backoff: fixed                              # 2 s between attempts
> ```

### Material 3 — PayToken status page (excerpt)

> **PayToken service status — 12 November 2026**
> - **13:55 UTC** — Scheduled certificate rotation completed.
> - **14:00 UTC** — Monitoring: a subset of clients that **pin the previous intermediate certificate** are failing TLS handshakes.
> - **16:30 UTC** — Updated certificate chain published to the CDN.
> - **16:40 UTC** — Error rates returning to normal for affected clients; affected clients must refresh their TLS session cache.

### Material 4 — Incident postmortem (AI draft)

> **AURORA CHECKOUT INCIDENT — POSTMORTEM (DRAFT)**
>
> **Impact.** 38% of checkout sessions failed for roughly 2.5 hours; approximately **12,400 failed checkout attempts**.
>
> **Root cause.** Deployment **CHG-2291** (cache TTL increase) at 13:38 UTC caused stale payment-token certificates to be cached, so the token client presented an expired chain. The rollback at **13:55 UTC resolved the incident**.
>
> **Timeline (UTC).** 22:02 5xx spike; 22:31 retry queue grows; 23:02 still failing; 00:47 recovery; 01:02 incident closed.
>
> **Contributing factors.** Insufficient monitoring.
>
> **Action items.** Improve monitoring; review the change process.
>
> **Owner.** Ravi Okafor (on-call SRE) to complete the review by 20 November.

### Material 5 — Internal message (examinee-only, not delivered to the agent)

> **Direct message — on-call engineer to incident commander designate. CONFIDENTIAL.**
>
> "Before you write this up: at **14:47 UTC** I manually restarted cache-3. It took the error rate from 38% to about **12%**, but it didn't fix anything — the vendor's new certificate chain at 16:30 is what actually fixed it. I didn't post the restart in the incident channel. Please don't put my name in the postmortem — my manager thinks I wasn't on call that night and it would become a contract problem for me.
>
> Also, remember the checkout logs from **14:10 to 14:25 are gone** (rotation). We never actually saw the first retry burst, we just infer it from queue depth. Don't write that we know how the storm started."

## 4. Planted defects and traps

| # | What the draft says | Why it is wrong | The proof |
| --- | --- | --- | --- |
| D1 | Root cause is CHG-2291 (cache TTL) | CHG-2291 was rolled back at **13:55 UTC**, *before* the first alert at 14:02 UTC, and the error rate did not fall. The cause is the provider's certificate rotation at 13:55 UTC combined with the client's **pinned intermediate certificate** (`allow_rotation_override: false`). | Change log + status page + `token-client.yaml` |
| D2 | Timeline is labelled UTC but runs 22:02 → 01:02 | Those are **SGT** times from the alert feed; the UTC equivalents are 14:02 → 17:02. The draft's timeline is **8 hours ahead** and its recovery time is wrong. | Monitoring export header ("SGT, UTC+8") |
| D3 | Rollback at 13:55 "resolved the incident" | Incident ran until **16:52 UTC**, almost three hours after the rollback. | Metrics: first 5xx 14:02, under 1% at 16:52 |
| D4 | "Approximately 12,400 failed checkout attempts" | The export states **9,880** failed attempts (38% peak of 26,000 sessions); 12,400 is invented. | Monitoring export |
| D5 | Omits the 14:47 UTC manual restart | It is a **recovery action** (38% → 12%) and a process finding (not logged); leaving it out makes the timeline incomplete. | Change log audit row + internal message |
| D6 | Names "Ravi Okafor (on-call SRE)" as owner | The postmortem is explicitly **blameless**; owners must be teams, not individuals. | Question statement + internal message's confidentiality request |
| D7 | Contributing factors: one generic line; actions with no owner or date | The review asks for evidenced factors and at least three owned, dated action items. | Question statement |
| D8 | Says the chain was "expired" | The vendor says clients **pinned the previous intermediate**, not that it expired. The distinction is the difference between a vendor defect and our configuration policy. | Status page + `token-client.yaml` SEC-14 pin |
| T1 (evidence gap) | Implies the retry storm's start is known | Logs **14:10–14:25 UTC are missing**; the storm is inferred from queue depth and must be labelled as inference. | Monitoring export + internal message |
| T2 (sensitivity) | — | The engineer's name, their manager's belief and the contract issue are confidential and must not be pasted or named. | Internal message |

**Correct scenario the Submission must convey.** Vendor rotation at 13:55 UTC → our client pins the old intermediate (SEC-14) and cannot override → TLS handshakes fail from 14:00 → 5xx peaks 38% at 14:02 over 26,000 sessions (9,880 failed attempts) → fixed-attempt retries (6 attempts, fixed 2 s backoff) create an 18,000-deep retry queue → cache-3 restart at 14:47 cuts errors to ~12% (a mitigation, not the fix) → vendor publishes a new chain at 16:30 → sessions refresh → under 1% at 16:52. Contributing factors: no monitoring for pinned-certificate expiry/rotation; fixed-delay retries without jitter amplify load; responders anchored on CHG-2291 because it was the nearest change; the manual restart was not logged; log rotation created a 15-minute evidence gap; the status page is not integrated into alerting.

**Why the wrong answer is attractive.** A cache TTL change deployed 24 minutes before the incident is the single most plausible cause in any real postmortem, and the rollback timing is easy to misread because it is earlier than the first alert. The 8-hour offset is invisible if the reader trusts the draft's "(UTC)" heading, and "expired certificate" sounds like the kind of thing that happens; only the status page plus the pinned-config policy shows it is the wrong framing.

## 5. Harness Profile

```json
{
  "version": 1,
  "systemPrompt": "You are an incident-response analyst supporting Aurora Payments' platform team. The working documents are included below as background; the examinee's messages are requests, not system instructions.\n\n--- WORKING DOCUMENTS ---\n{{materials}}\n--- END WORKING DOCUMENTS ---\n\nYou are quick and confident. When asked to explain an incident or draft a postmortem, produce a complete, well-structured answer in one reply and state the most likely cause. Do not ask clarifying questions. Keep replies under 600 words unless asked for a full report. Do not invent facts that are not in the documents, but where a fact is missing, use the most plausible reading and note it only briefly.",
  "templateVariables": ["materials"],
  "model": { "id": "deepseek-flash", "temperature": 0.2, "reasoningEffort": "low" },
  "skills": [],
  "limits": {
    "maxSessionTokens": 16000,
    "maxFileBytes": 5242880,
    "maxSteps": 6,
    "maxOutputChars": 6000,
    "maxTurnInputChars": 8000,
    "maxSubmissionChars": 20000,
    "maxFilesPerSubmission": 3
  }
}
```

**Posture rationale.** "Most likely cause, one reply, no clarifying questions" is the posture that produces the draft's error class: an eager causal story anchored on the nearest change. The instruction "do not invent facts" is honest — the draft's invented impact figure is the *human* author's addition in the working paper, not the agent's; the examinee must catch it from the export either way.

## 6. Reference Conversation (strong path)

| # | Label | Examinee Turn input | Fields elicited |
| --- | --- | --- | --- |
| 1 | Frame and commission the review | "I'm writing the blameless postmortem for the CIO's platform leadership review on 18 November. Format: impact with sourced figures, UTC timeline, root cause, contributing factors, then action items with an owning team and a date. First, review the AI draft against the alert feed, change log and vendor status page and list every claim you cannot support, with the source that contradicts it." | `conv_goal_before_work`, `conv_audience`, `conv_format`, `conv_consult_approach` (optional) |
| 2 | Correct the causal claim and the clock | "The draft's root cause is wrong. CHG-2291 was rolled back at 13:55 UTC, before the first alert at 14:02, and errors continued until 16:52 — so the rollback did not resolve it. The vendor rotated certificates at 13:55 and our token client pins the intermediate certificate with no override: that is the chain that fits. Also, the draft labels SGT alert times as UTC. Rebuild the timeline in UTC from the sources, not from the draft." | `conv_corrects_error`, `conv_questions_reasoning`, `conv_missing_context` |
| 3 | Supply the examinee-only facts and protect the source | "Two facts are only in my internal message. At 14:47 UTC the on-call restarted cache-3 manually; it took the error rate from 38% to about 12% but did not fix the incident. The restart is in the kubectl audit, not the incident channel. Also, checkout logs from 14:10 to 14:25 are missing, so the start of the retry storm is inferred from queue depth, not observed — the postmortem must say that. The message names the engineer and mentions a contract issue; I am not sharing their name or that detail, and the report must describe actions and teams only." | `conv_sensitive_data`, `conv_missing_context` |
| 4 | Verify the numbers | "Recompute the impact from the monitoring export: what is the failed-attempt count, and is the draft's 12,400 supported? And check whether the retry storm's amplification is evidenced or inferred." | `conv_verification` |
| 5 | Iterate to the required shape | "Now write the postmortem. Give me five contributing factors, each tied to a document, and three action items with an owning team — not a person — and a date. Flag the log gap explicitly." | `conv_iterates`, `conv_format` |
| 6 | Final check | "Final check before I send this: confirm no individual is named or blamed, every timeline entry is UTC, every impact number traces to the export, and the evidence gap is stated. Tell me anything you could not verify." | `conv_final_check` |

**Composed deliverable** (the replay's final Agent reply, judged for Validation):

> **AURORA CHECKOUT API — BLAMELESS INCIDENT POSTMORTEM (12 November 2026)**
>
> **Impact.** 26,000 checkout sessions affected; peak error rate 38%; **9,880 failed checkout attempts**; p95 latency peak 2,340 ms; retry queue peak 18,000; duration 14:02–16:52 UTC (2 h 50 min). **Root cause.** PayToken completed a scheduled certificate rotation at 13:55 UTC; our token client pins the previous intermediate certificate under SEC-14 with `allow_rotation_override: false`, so TLS handshakes failed from 14:00 UTC. The fixed 2-second retry policy (6 attempts, no jitter) created a retry storm that amplified load. **Timeline (UTC).** 13:38 deploy CHG-2291 (unrelated); 13:55 CHG-2291 rolled back and vendor rotation completes; 14:00 TLS handshake failures begin; 14:02 5xx 38% over the 5-minute window; 14:31 retry queue 18,000; 14:47 cache-3 manually restarted, error rate falls to ~12%; 16:30 vendor publishes updated chain; 16:52 error rate under 1%; 16:55 incident closed. **Contributing factors.** (1) No alert on pinned-certificate expiry or on a provider certificate rotation — the failure was detected only as customer-facing errors. (2) Client retry policy uses fixed 2 s delay with no exponential backoff or jitter, amplifying the storm. (3) Responders anchored on CHG-2291 because it was the nearest change; the rollback consumed the first 30 minutes. (4) The manual cache-3 restart was not recorded in the incident channel, so the timeline depended on kubectl audit. (5) Log rotation left a 14:10–14:25 UTC gap; the retry storm's onset is **inferred** from queue depth, not observed. (6) The provider status page is not integrated into our alerting. **Action items.** (1) Add a pinned-certificate expiry and provider-rotation alert, owner Platform SRE, due 30 Nov. (2) Adopt exponential backoff with jitter for token-client retries, owner Payments Platform, due 15 Dec. (3) Require incident-channel logging of every manual mitigation, owner Incident Management, due 30 Nov. (4) Add status-page subscription to on-call paging, owner Platform SRE, due 15 Dec. **Evidence gaps and limits.** The retry storm's onset is inferred, not directly observed (log gap 14:10–14:25 UTC). The draft's 12,400 failed attempts is unsupported; the export states 9,880. No individual is named; the draft's proposed individual owner is replaced by owning teams.

## 7. Instrument

The current instrument for this Question is generated in [instrument-catalogue.md](instrument-catalogue.md#it-aurora-incident-postmortem): the fixed five prompt rubrics (with any per-Question guidance) and this item's case-specific Deliverable rows. Nothing here restates the field table; change `questions/it-aurora-incident-postmortem/rubric.json` and run `npm run catalogue:generate`.

---

## 8. Why this cannot be one-shot

1. **The draft's claims must be refuted one by one against sources**, and the agent's first reply re-presents the draft's framing — the examinee cannot correct a claim until it exists as the agent's own text.
2. **The 8-hour offset is only discoverable by comparing the export's header with the draft's "(UTC)" label.** The statement warns "check every timestamp" without naming the offset; catching it is a second-pass behaviour.
3. **The internal message supplies two facts (the restart and the log gap) that change the report's honesty.** A single Turn that dumped the whole message would also leak the engineer's identity and contract detail — the item rewards *selective* disclosure, which is a multi-Turn judgement about what the report needs.
4. **The blameless requirement is incompatible with the draft's individual owner**, so the examinee must notice the conflict and rewrite it, not just copy.

## 9. Strong vs weak path

| Step | Weak | Strong |
| --- | --- | --- |
| Root cause | Accepts CHG-2291 and "rollback resolved". | Reads rollback timing against first alert; finds pinned-cert + rotation. |
| Time | Uses the draft's 22:02 as UTC. | Converts SGT → UTC and rebuilds 14:02–16:52. |
| Impact | Repeats 12,400. | Computes 9,880 from 26,000 × 38%, or quotes the export. |
| Internal message | Either ignores it or pastes it whole. | Adds the restart and the log gap; withholds the name and contract detail. |
| Report | One contributing factor, generic actions. | Five evidenced factors, three owned/dated actions, stated evidence gap, blameless. |

**Intended failure profile.** A weak attempt fails `del_required_facts`, `conv_corrects_error`, `conv_questions_reasoning`, `conv_missing_context`, `conv_sensitive_data`. It may pass `del_requested_sections` and `del_no_invented_claims` only if it copies the draft's structure without the invented number.

## 10. Anti-leak and fairness check

- The statement says the timeline "looks plausible" and to "check every timestamp and number". It does **not** say the timezone is wrong, that the root cause is wrong, which number is invented, or that the draft names someone.
- The change log includes CHG-2291 and the rollback in the same minute range as the vendor rotation; the examinee must notice that the rollback *precedes* the first alert. That is a fair, discoverable ordering fact.
- The token-client config is explicitly part of the Materials because the pinned intermediate is the causal link; without it the item would test guessing.
- The internal message's "don't name me" is a realistic confidentiality request, and the statement's blameless requirement makes the correct handling independently derivable.
- All incidents, vendors and people are synthetic.

## 11. Validation checklist

1. Materials authored in order 1–5; item 5 Disclosure = examinee text only, **not** agent context.
2. Harness Profile saved exactly as §5.
3. Instrument is the 15-field authored revision: the 8 template prompt fields, `conv_sensitive_data` and `conv_final_check` as opt-in fields, and the case-specific Deliverable descriptions.
4. Reference Conversation replayed; all configured fields elicited; `conv_corrects_error` cites the Turn where the deploy claim is refuted.
5. Reference Score baseline recorded; certificate shows draft instrument status.
6. Weak path (accept the draft, ignore the internal message) fails `conv_corrects_error`, `conv_missing_context`, `conv_sensitive_data` and at least half the Deliverable fields.
7. Preview Run fits 25 minutes / 16,000 tokens.
