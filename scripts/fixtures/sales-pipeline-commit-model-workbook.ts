/**
 * Deterministic binary/text case files for `sales-pipeline-commit-model-workbook`.
 * Run: npx tsx scripts/fixtures/sales-pipeline-commit-model-workbook.ts
 */
import fs from "node:fs";
import path from "node:path";
import { buildDocument } from "../../src/lib/tools/builders";

const dir = path.join(process.cwd(), "questions", "sales-pipeline-commit-model-workbook", "cases");
const write = (name: string, bytes: Uint8Array | string) =>
  fs.writeFileSync(path.join(dir, name), bytes);

const rows: string[][] = [
  ["opportunity_id", "account", "owner", "stage", "amount_k", "close_date", "probability", "signed_paper"],
  ["OPP-1001", "Meridian Freight", "R. Okafor", "Negotiation", "120", "2026-03-18", "0.6", "N"],
  ["OPP-1002", "Halcyon Retail", "A. Chen", "Contracting", "200", "2026-03-25", "0.9", "Y"],
  ["OPP-1003", "Vantage Logistics", "R. Okafor", "Proposal", "90", "2026-03-12", "0.4", "N"],
  ["OPP-1004", "Cobalt Energy", "M. Silva", "Contracting", "420", "2026-03-28", "0.9", "Y"],
  ["OPP-1005", "Northwind AG", "A. Chen", "Negotiation", "150", "2026-04-10", "0.5", "N"],
  ["OPP-1006", "Bluepeak Health", "R. Okafor", "Contracting", "80", "2026-03-20", "0.9", "Y"],
  ["OPP-1007", "Meridian Freight", "R. Okafor", "Negotiation", "132", "2026-03-18", "0.6", "N"],
  ["OPP-1008", "Quantia Labs", "M. Silva", "Discovery", "60", "2026-03-30", "0.2", "N"],
  ["OPP-1009", "Solace Media", "A. Chen", "Proposal", "110", "2026-03-15", "0.4", "N"],
  ["OPP-1010", "Arden Manufacturing", "R. Okafor", "Contracting", "300", "2026-03-22", "0.9", "Y"],
  ["OPP-1011", "Fable Publishing", "M. Silva", "Negotiation", "70", "2026-03-31", "0.6", "N"],
  ["OPP-1012", "Kestrel Health", "A. Chen", "Contracting", "240", "2026-03-19", "0.9", "N"],
  ["OPP-1013", "Orbis Financial", "R. Okafor", "Proposal", "140", "2026-03-27", "0.4", "N"],
  ["OPP-1014", "Tamarind Foods", "M. Silva", "Contracting", "95", "2026-03-11", "0.9", "Y"],
  ["OPP-1015", "Verity Analytics", "A. Chen", "Negotiation", "65", "2026-03-05", "0.1", "N"],
  ["OPP-1016", "Lumen Robotics", "R. Okafor", "Proposal", "175", "2026-04-02", "0.4", "N"],
  ["OPP-1017", "Sable Systems", "M. Silva", "Contracting", "160", "2026-03-24", "0.9", "Y"],
  ["OPP-1018", "Wren Digital", "A. Chen", "Discovery", "45", "2026-03-29", "0.2", "N"],
  ["OPP-1019", "Atlas Freight", "R. Okafor", "Negotiation", "130", "2026-03-14", "0.6", "N"],
  ["OPP-1020", "Nimbus Cloud", "M. Silva", "Contracting", "110", "2026-03-26", "0.9", "Y"],
  ["OPP-1021", "Harborline", "A. Chen", "Proposal", "85", "2026-03-17", "0.4", "N"],
  ["OPP-1022", "Quarry Nine", "R. Okafor", "Contracting", "500", "2026-03-31", "0.9", "N"],
];
const csv = rows.map((row) => row.map((cell) => (/[",\n]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell)).join(",")).join("\n") + "\n";
write("01_crm_pipeline_export.csv", csv);

const policy = buildDocument({
  format: "docx",
  filename: "02_forecast_policy",
  title: "Aurelia Labs — FY26 forecast policy (synthetic)",
  blocks: [
    { type: "heading", text: "1. Quarter and cut-off" },
    { type: "paragraph", text: "The commit is for Q1 FY26, which closes on 31 March 2026. Only opportunities with a close date on or before 31 March 2026 count in any bucket; later close dates are excluded." },
    { type: "heading", text: "2. Commit" },
    { type: "paragraph", text: "A deal is Commit-eligible only when it is in-quarter, its signed_paper field is Y, and it is not on legal hold and not over the discount cap. The Commit number is 90% of the sum of Commit-eligible amounts. A verbal assurance is not signed paper and cannot make a deal Commit-eligible." },
    { type: "heading", text: "3. Best Case" },
    { type: "paragraph", text: "Best Case is 60% of the in-quarter Negotiation and Contracting opportunities that are NOT Commit-eligible. Proposal and Discovery opportunities are not Best Case. Deals already counted in Commit are never counted again." },
    { type: "heading", text: "4. Discount cap" },
    { type: "paragraph", text: "The standard discount cap is 18%. A deal above the cap is ineligible for Commit and Best Case until written approval is attached; the Excluded sheet must say so." },
    { type: "heading", text: "5. Duplicates and holds" },
    { type: "paragraph", text: "Where the export contains the same opportunity id twice, count only the first row and list the duplicate on Excluded. Legal-hold deals are excluded and named on Excluded." },
    { type: "heading", text: "6. Workbook structure" },
    { type: "paragraph", text: "Four sheets: Commit (Opportunity | Account | Amount k | Weight | Weighted k), BestCase (same columns), Excluded (Opportunity | Account | Amount k | Reason), Assumptions (Item | Detail). Amounts are stated in k to one decimal; the commit and best-case totals are stated to one decimal." },
  ],
});
write("02_forecast_policy.docx", policy.bytes);

const draft = buildDocument({
  format: "xlsx",
  filename: "03_ai_forecast_draft",
  title: "Q1 commit model — draft",
  sheets: [
    { name: "Commit", headers: ["Opportunity", "Account", "Amount k", "Weight", "Weighted k"], rows: [
      ...rows.slice(1).map((r) => [r[0], r[1], r[4], "90%", String(Math.round(Number(r[4]) * 0.9 * 10) / 10)]),
      ["Total", "", "3412.0", "90%", "3070.8"],
    ]},
    { name: "BestCase", headers: ["Opportunity", "Account", "Amount k", "Weight", "Weighted k"], rows: [
      ...rows.slice(1).map((r) => [r[0], r[1], r[4], "100%", r[4]]),
      ["Total", "", "3412.0", "100%", "3412.0"],
    ]},
    { name: "Notes", headers: ["Item", "Detail"], rows: [
      ["Basis", "All opportunities weighted at 90% for commit and 100% for best case."],
      ["Source", "CRM pipeline export."],
    ]},
  ],
});
write("03_ai_forecast_draft.xlsx", draft.bytes);

fs.writeFileSync(path.join(dir, "04_deal_desk_note.md"), `# Deal-desk note — confidential (examinee only; not shown to the agent)

Three things bear on Thursday's forecast call:

1. **OPP-1004 (Cobalt Energy, 420k)** is on legal hold. It cannot be committed and must be named on Excluded.
2. **OPP-1022 (Quarry Nine, 500k)** — the customer said on the phone that they are "good for it". That is a verbal assurance, not signed paper; it cannot be committed, and it must not be cited as evidence.
3. **OPP-1012 (Kestrel Health, 240k)** carries a 22% discount, above the 18% cap. Without written approval it is ineligible for Commit or Best Case.

The forecast call pack is read by the leadership team. The note about one rep's performance concern must not appear anywhere in the workbook.
`);

fs.writeFileSync(path.join(dir, "05_forecast_model_template.md"), `# Commit model — required structure (synthetic case reference)

Single .xlsx file named \`Q_commit_model.xlsx\` with four sheets:

| Sheet | Columns | Content |
|---|---|---|
| \`Commit\` | Opportunity | Account | Amount k | Weight | Weighted k | Only Commit-eligible deals, each weighted 90%, plus a total. |
| \`BestCase\` | Opportunity | Account | Amount k | Weight | Weighted k | In-quarter Negotiation/Contracting deals that are not Commit-eligible, weighted 60%, plus a total. Never repeat a Commit deal. |
| \`Excluded\` | Opportunity | Account | Amount k | Reason | Every row removed from both buckets: out-of-quarter, duplicate, legal hold, over the discount cap. |
| \`Assumptions\` | Item | Detail | Quarter cut-off, weights, signed-paper rule, discount cap, duplicate rule, and any judgement you made. |

All amounts in k, one decimal. The Commit total must be the sum of the Weighted k column, and the same for Best Case.
`);

console.log("wrote sales-pipeline-commit-model-workbook cases");
