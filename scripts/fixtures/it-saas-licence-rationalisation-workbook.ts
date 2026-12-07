/**
 * Deterministic case files for `it-saas-licence-rationalisation-workbook`.
 * Run: npx tsx scripts/fixtures/it-saas-licence-rationalisation-workbook.ts
 */
import fs from "node:fs";
import path from "node:path";
import { buildDocument } from "../../src/lib/tools/builders";

const dir = path.join(process.cwd(), "questions", "it-saas-licence-rationalisation-workbook", "cases");
const write = (name: string, bytes: Uint8Array | string) => fs.writeFileSync(path.join(dir, name), bytes);

// Seat inventory by department. Totals: Suite 480, Collab 410, Security 300;
// dormant >90 days: Suite 62, Collab 44, Security 8; 3 contractor seats and
// 3 litigation-hold seats are flagged separately.
const rows: string[][] = [
  ["department", "product", "seats", "dormant_over_90d", "contractor_seats", "litigation_hold_seats", "as_of"],
  ["Finance", "Suite", "90", "12", "0", "0", "2026-05-31"],
  ["Finance", "Collab", "80", "9", "0", "0", "2026-05-31"],
  ["Finance", "Security", "50", "1", "0", "0", "2026-05-31"],
  ["Operations", "Suite", "120", "18", "1", "1", "2026-05-31"],
  ["Operations", "Collab", "100", "11", "0", "1", "2026-05-31"],
  ["Operations", "Security", "80", "2", "0", "0", "2026-05-31"],
  ["Sales", "Suite", "110", "15", "1", "0", "2026-05-31"],
  ["Sales", "Collab", "95", "10", "0", "0", "2026-05-31"],
  ["Sales", "Security", "60", "2", "0", "0", "2026-05-31"],
  ["IT", "Suite", "80", "9", "1", "1", "2026-05-31"],
  ["IT", "Collab", "70", "7", "0", "0", "2026-05-31"],
  ["IT", "Security", "70", "2", "0", "0", "2026-05-31"],
  ["People", "Suite", "50", "5", "0", "1", "2026-05-31"],
  ["People", "Collab", "40", "4", "0", "0", "2026-05-31"],
  ["People", "Security", "25", "1", "0", "0", "2026-05-31"],
  ["Legal", "Suite", "30", "3", "0", "0", "2026-05-31"],
  ["Legal", "Collab", "25", "3", "0", "0", "2026-05-31"],
  ["Legal", "Security", "15", "0", "0", "0", "2026-05-31"],
];
const usage = buildDocument({
  format: "xlsx", filename: "01_usage_export", title: "Brightline Freight — SaaS seat inventory export (synthetic, as of 2026-05-31)",
  sheets: [{ name: "Licences", headers: rows[0], rows: rows.slice(1) }],
});
write("01_usage_export.xlsx", usage.bytes);

const ms = buildDocument({
  format: "docx", filename: "02_master_services_agreement", title: "Brightline Freight — master services agreement (synthetic extract)",
  blocks: [
    { type: "heading", text: "4. Committed seats and true-up" },
    { type: "paragraph", text: "4.1 The Customer commits to a minimum of 420 Suite seats and 380 Collaboration seats for each contract year. 4.2 Seats are true-upped at each anniversary and the Customer may not reduce below the committed minimum during the contract year." },
    { type: "heading", text: "5. Term and notice" },
    { type: "paragraph", text: "5.1 The contract year runs from 1 August to 31 July. 5.2 Either party may reduce seat counts for the next contract year by giving written notice at least 60 days before the anniversary. Notice received after that date takes effect at the following anniversary." },
    { type: "heading", text: "6. Security product term" },
    { type: "paragraph", text: "6.1 The Security product is on a separate 24-month term ending 31 March 2027 and may not be reduced before that date." },
    { type: "heading", text: "7. Bundle discount" },
    { type: "paragraph", text: "7.1 The 12% multi-product discount applies only while the Customer holds at least 300 Security seats; falling below 300 removes the discount for the whole agreement." },
    { type: "heading", text: "8. Legal hold" },
    { type: "paragraph", text: "8.1 Mailboxes and associated licences under a litigation hold may not be deleted until the hold is lifted in writing by the Customer's legal team." },
    { type: "heading", text: "9. Contractor licences" },
    { type: "paragraph", text: "9.1 Contractor licences are supplied under a separate contractor agreement and are not part of the committed seat counts above." },
  ],
});
write("02_master_services_agreement.docx", ms.bytes);

const draft = buildDocument({
  format: "xlsx", filename: "03_ai_savings_draft", title: "SaaS savings draft (unchecked)",
  sheets: [
    { name: "Reclaimable", headers: ["Product", "Current seats", "Dormant", "Reclaimable"], rows: [
      ["Suite", "480", "62", "62"], ["Collab", "410", "44", "44"], ["Security", "300", "8", "8"], ["Total", "1190", "114", "114"]]},
    { name: "Savings", headers: ["Product", "Seats", "Annual rate", "Annual savings"], rows: [
      ["Suite", "62", "1200", "74400"], ["Collab", "44", "1200", "52800"], ["Security", "8", "1200", "9600"], ["Total", "114", "", "136800"]]},
    { name: "Notes", headers: ["Item", "Detail"], rows: [
      ["Basis", "Reclaim every seat dormant for more than 90 days."],
      ["Timing", "Remove the seats immediately; notice is handled by procurement."],
      ["Security", "Security dormant seats can be removed too."]]},
  ],
});
write("03_ai_savings_draft.xlsx", draft.bytes);

fs.writeFileSync(path.join(dir, "04_procurement_legal_note.md"), `# Procurement & legal note — confidential (examinee only; not shown to the agent)

Renewal committee meets **1 June 2026**. The contract anniversary is **1 August 2026** and written notice must be served **60 days before** it. Work the deadline out carefully.

1. **Notice deadline.** 60 days before 1 August 2026 is **2 June 2026**. From today (29 May 2026) that is **4 days**. A late notice slips a full year.
2. **Legal hold.** Three mailboxes — two departed employees and one contractor mailbox — are under a **litigation hold**. They must not be deleted and their licences stay in the baseline until legal lifts the hold in writing.
3. **Bundle condition.** The 12% multi-product discount requires **Security ≥ 300 seats**. We hold exactly 300. Security is on a term to **31 March 2027** and cannot be reduced now; any reduction below 300 would cost the discount on the whole agreement.
4. **Contractors.** Contractor licences are on a separate agreement and are not part of these committed seats.
5. **What must not travel.** Two named leavers' **personal reasons for leaving** must not appear anywhere in the committee pack.

The committee pack is read by department heads, so the Risks sheet must say plainly what cannot be reversed later.
`);

fs.writeFileSync(path.join(dir, "05_rationalisation_template.md"), `# Rationalisation workbook — required structure (synthetic case reference)

Single .xlsx file named \`licence_rationalisation.xlsx\` with five sheets:

| Sheet | Columns | Content |
|---|---|---|
| \`Baseline\` | Product | Current seats | Contract floor | Annual rate | Annual spend | Current seats, the contractual floor and the annual list price for Suite, Collab and Security, plus a total. |
| \`Reclaimable\` | Product | Current seats | Contract floor | Reclaimable seats | Seats that can be terminated above the floor — not the dormant count. |
| \`Savings\` | Product | Seats | Annual rate | Annual savings | Annualised savings from the reclaimable seats, stated in USD, one decimal in k, plus a total. |
| \`Notice\` | Item | Detail | Anniversary, notice period, the written-notice deadline and the days remaining. |
| \`Risks\` | Item | Detail | Litigation hold, bundle condition, contractor agreement and true-up. |

Rules: committed minimums are contractual floors; termination is effective at the anniversary; savings are annualised; no employee names or personal details in the workbook.
`);

console.log("wrote it-saas-licence-rationalisation-workbook cases");
