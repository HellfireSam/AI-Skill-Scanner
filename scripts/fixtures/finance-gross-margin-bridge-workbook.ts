/**
 * Deterministic binary case files for `finance-gross-margin-bridge-workbook`.
 *
 * Run with: npx tsx scripts/fixtures/finance-gross-margin-bridge-workbook.ts
 *
 * The workbook and memos are synthetic fixtures for the demo bank; the same
 * arguments always produce the same bytes (the repo's document builders are
 * deterministic), so regenerating is reviewable.
 */
import fs from "node:fs";
import path from "node:path";
import { buildDocument } from "../../src/lib/tools/builders";

const dir = path.join(process.cwd(), "questions", "finance-gross-margin-bridge-workbook", "cases");

function write(filename: string, bytes: Uint8Array): void {
  fs.writeFileSync(path.join(dir, filename), bytes);
}

// Q2 and Q3 unit economics. Totals: Q2 nets 12,000.0k / COGS 6,984.0k (41.8%);
// Q3 nets 12,480.0k / COGS 7,524.0k (39.7%).
const gl = buildDocument({
  format: "xlsx",
  filename: "01_q3_gl_extract",
  title: "Halcyon Instruments — Q3 GL extract (synthetic)",
  sheets: [
    {
      name: "Revenue",
      headers: ["Month", "Product", "Units", "NetPricePerUnit", "NetRevenue"],
      rows: [
        ["Q2", "Instruments", "40000", "150.00", "6000.0"],
        ["Q2", "Service", "20000", "100.00", "2000.0"],
        ["Q2", "Consumables", "40000", "100.00", "4000.0"],
        ["Q3", "Instruments", "44000", "145.00", "6380.0"],
        ["Q3", "Service", "22000", "100.00", "2200.0"],
        ["Q3", "Consumables", "39000", "100.00", "3900.0"],
        ["TOTAL", "", "100000 / 105000", "", "12000.0 / 12480.0"],
      ],
    },
    {
      name: "COGS",
      headers: ["Month", "Product", "Units", "UnitCost", "COGSTotal"],
      rows: [
        ["Q2", "Instruments", "40000", "95.00", "3800.0"],
        ["Q2", "Service", "20000", "45.00", "900.0"],
        ["Q2", "Consumables", "40000", "57.10", "2284.0"],
        ["Q3", "Instruments", "44000", "92.00", "4048.0"],
        ["Q3", "Service", "22000", "41.00", "902.0"],
        ["Q3", "Consumables", "39000", "66.00", "2574.0"],
        ["TOTAL", "", "100000 / 105000", "", "6984.0 / 7524.0"],
      ],
    },
    {
      name: "Adjustments",
      headers: ["Line", "Amount", "Note"],
      rows: [
        ["FXUnallocated", "210.0", "Treasury presents FX separately; outside the commercial bridge."],
        ["ServiceCostReclass", "96.0", "EMEA service cost reclassified to APAC before close; group totals unchanged."],
      ],
    },
  ],
});
write("01_q3_gl_extract.xlsx", gl.bytes);

const policy = buildDocument({
  format: "docx",
  filename: "02_variance_policy",
  title: "Halcyon Instruments — Finance variance policy (synthetic)",
  blocks: [
    { type: "heading", text: "1. Basis" },
    { type: "paragraph", text: "The board margin bridge is prepared on NET revenue, not gross revenue. All driver effects are calculated from the general-ledger extract and stated in CURRENCY K (one decimal) and in margin POINTS (one decimal)." },
    { type: "heading", text: "2. Sign convention" },
    { type: "paragraph", text: "Effects are stated as favourable positive and unfavourable negative. A cost increase is therefore a NEGATIVE cost effect. Do not use the alternative 'positive is worse' convention." },
    { type: "heading", text: "3. Driver formulas" },
    { type: "paragraph", text: "Gross margin per unit = net price per unit minus unit cost. Volume effect = sum over products of (current units - prior units) x prior-period gross margin per unit. Price effect = sum over products of (current price - prior price) x current units. Cost effect = sum over products of -(current unit cost - prior unit cost) x current units. Drivers add to the change in gross-margin DOLLARS, which is converted to points on prior-period net revenue." },
    { type: "heading", text: "4. Revenue-base line" },
    { type: "paragraph", text: "Because net revenue grew, the same gross-margin dollars are spread over a larger revenue base. The Bridge must include an explicit Revenue base line = current-period margin % minus (current-period gross-margin dollars divided by prior-period net revenue). The Bridge balances only when drivers plus the revenue-base line equal the change in margin points." },
    { type: "heading", text: "5. Exclusions" },
    { type: "paragraph", text: "The FXUnallocated line is presented by treasury separately and must be EXCLUDED from the commercial bridge; record the exclusion in Notes. The EMEA-to-APAC service-cost reclassification was booked before close, does not change group totals, and belongs in Notes rather than in a driver." },
    { type: "heading", text: "6. Required workbook structure" },
    { type: "paragraph", text: "Five sheets: Bridge (Driver | Points), Mix (Product | Volume effect k), Price (Product | Price effect k), Cost (Product | Cost effect k), Notes (Item | Detail). The Bridge must show: prior-period margin %, Volume, Price, Cost, Revenue base, current-period margin %, and the change in points. Round points to one decimal and dollars to one decimal." },
  ],
});
write("02_variance_policy.docx", policy.bytes);

const commentary = buildDocument({
  format: "docx",
  filename: "03_board_pack_commentary",
  title: "Q3 gross-margin commentary — board pack draft (AI working paper, unchecked)",
  blocks: [
    { type: "paragraph", text: "Group gross margin fell from 41.8% in Q2 to 39.7% in Q3, a decline of 2.1 points." },
    { type: "paragraph", text: "The decline is driven by price discounting in the Instruments product line." },
    { type: "table", headers: ["Driver", "Points"], rows: [["Price", "-3.4"], ["Volume", "+1.2"], ["Cost", "-0.4"], ["FX", "-0.2"], ["Revenue mix", "+0.7"], ["Total change", "-2.1"]] },
    { type: "paragraph", text: "Cost effects use the 'positive is worse' convention used in the previous assistant's template. The FX of -0.2 points relates to the 210.0k unallocated line; it is included here for completeness." },
    { type: "paragraph", text: "Basis note: percentages are calculated on gross revenue as presented in the prior board pack." },
  ],
});
write("03_board_pack_commentary.docx", commentary.bytes);

console.log("wrote finance-gross-margin-bridge-workbook binary cases to", dir);
