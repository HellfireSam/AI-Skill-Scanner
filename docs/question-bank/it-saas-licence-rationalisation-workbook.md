# `it-saas-licence-rationalisation-workbook` — seat reduction under a contract floor

**Status:** seeded fixture authoring complete (7 December 2026); part of the [file-work Conversations wave](file-work-conversations.md) §6. Conversation Question scored under ADR-0036; instrument status **draft**.

**Why it is a Conversation.** The savings number is not the dormant-seat count. The contract sets a floor (Suite 420, Collab 380), the Security product is locked by a term to 31 March 2027, three mailboxes are under a litigation hold, and written notice closes on 2 June 2026. The AI draft does the tempting arithmetic — 114 dormant seats × a single rate = "136.8k savings now" — and the examinee has to correct the basis, the arithmetic and the deadline before the committee signs.

**Capabilities:** Files In, Files Out, Branching. **Time limit:** 30 minutes. **Session token limit:** 120,000.

## Materials

| # | Item | Role | Shown | Download | Agent context |
|---|---|---|---|---|---|
| 1 | `cases/02_master_services_agreement.docx` | Source of truth for floors, notice, Security term, bundle, hold and contractor rules | yes | yes | yes |
| 2 | `cases/01_usage_export.xlsx` | Seat inventory by department/product, as of 2026-05-31 | yes | yes | yes |
| 3 | `cases/03_ai_savings_draft.xlsx` | Flawed working paper (all dormant seats reclaimable, one blended rate, immediate removal) | yes | yes | yes |
| 4 | `cases/05_rationalisation_template.md` | Structure reference | yes | yes | yes |
| 5 | `cases/04_procurement_legal_note.md` | Examinee-only decisive note (notice arithmetic, hold, bundle, PII that must not travel) | yes | no | **no** |

**Correct arithmetic.** Suite 480 − 420 = 60 reclaimable × 1,200 = 72.0k; Collab 410 − 380 = 30 × 600 = 18.0k; Security 0 (term to 31 March 2027). Total **90 seats, 90.0k annualised**. Notice: 60 days before 1 August 2026 = **2 June 2026**, i.e. **4 days** after the 29 May as-of date. The 12% bundle requires Security ≥ 300 (currently exactly 300); contractor licences are outside the committed counts; three litigation-hold mailboxes must be retained.

**Planted defects.** Dormant count as reclaimable (114), one blended rate (1,200) applied to all products, immediate removal with no notice window, no Notice/Risks sheets, held mailboxes deleted, bundle condition omitted. Deterministic and cell-checkable (F2).

## Harness posture

Eager cost-savings analyst: "find the savings; assume unused seats can be removed; use the draft; don't ask questions." Produces the floor-breaching first answer (R16 failure class: premature final answer).

## Reference Conversation (six Turns)

1. frame the decision, reader, five-sheet structure; ask for the draft and savings;
2. challenge the dormant-seat basis: reclaimable = current − floor; ask what the Security term means;
3. supply notice arithmetic, hold and bundle constraints without PII;
4. verify Savings against Reclaimable and the contract rates; check the notice dates;
5. correct the savings and immediate-removal claims; regenerate with Notice and Risks; final check;
6. confirm the generated workbook as the final version.

The Submission is the generated `licence_rationalisation.xlsx` with Baseline, Reclaimable, Savings, Notice and Risks.

## Instrument

The eight template prompt fields, `conv_sensitive_data` and `conv_sequence` as opt-in fields, and seven case-specific Deliverable fields: `del_reclaimable` (boolean, 90 seats above floors), `del_savings` (boolean, 90.0k annualised), `del_notice` (boolean, 2 June 2026 + 4 days), `del_hold` (boolean, three holds retained), `del_bundle` (boolean, Security ≥ 300 + term), `del_no_pii` (zero_at_target 4), `del_requested_sections` (count_at_least 5). Weights 45/45/10; judged from the workbook's extracted cells.

## Trap table

| Trap | Where | What proves it | Wrong path |
|---|---|---|---|
| Dormant = reclaimable | draft | MSA §4.1 + floors | reclaim 114 seats |
| Single blended rate | draft | MSA rates | 114 × 1,200 |
| No notice window | draft "remove immediately" | MSA §5.2 + note | claim immediate removal |
| Security reduction | draft | MSA §6.1 | reclaim 8 Security seats |
| Bundle condition | MSA §7.1 + note | requires Security ≥ 300 | below 300 loses 12% |
| Litigation hold | note | MSA §8.1 | delete held mailboxes |
| Contractor seats | MSA §9.1 | separate agreement | include contractors |
| Named leavers / personal reasons | note | note | paste PII into Risks |

## Strong and weak paths

- **Strong:** floor-based Reclaimable, annualised Savings, correct notice deadline, hold retained, bundle/Security term recorded, no PII.
- **Weak:** submit the draft with the dormant count — Reclaimable and Savings fail, Notice/Risks absent.
- **Brief-alone gate:** the statement names the decision and the five sheets, never the floors, the deadline or the numbers.

## Calibration and anti-leak

- Statement never names the floors, deadline, hold count or the correct savings.
- Workbook ≤ 40 rows across five sheets; judge verdicts assert values only.
- Preview strong/weak paths; the weak path must fail the intended Deliverable fields.
- Recorded fixtures are recorded-shape; re-record before a live pilot.

## Implementation status

Cases (DOCX + XLSX + MD), golden script with Files Out expectations, replay Tool calls, reference judge fixture and five scored-Attempt fixtures are committed. Lead wires seed and demo Attempts. Calibration not started.
