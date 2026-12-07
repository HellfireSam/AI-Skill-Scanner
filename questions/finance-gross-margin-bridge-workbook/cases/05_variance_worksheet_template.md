# Variance workbook — required structure (synthetic case reference)

The workbook is a single .xlsx file named `Q3_margin_bridge.xlsx` with five sheets, in this order:

| Sheet | Columns | Content |
|---|---|---|
| `Bridge` | Driver | Points | Prior-period margin %, the driver lines, the revenue-base line, current-period margin %, total change in points. One decimal place. |
| `Mix` | Product | Volume effect (k) | Product-level volume effect from the policy formula, plus a Total row. |
| `Price` | Product | Price effect (k) | Product-level price effect, plus a Total row. |
| `Cost` | Product | Cost effect (k) | Product-level cost effect, plus a Total row. |
| `Notes` | Item | Detail | The basis, the sign convention, the FX exclusion, the reclassification, the rounding/tolerance basis, and anything stated as inference rather than confirmed by the GL. |

Rules for the numbers:

- Net revenue basis; favourable positive, unfavourable negative; a cost increase is a negative cost effect.
- Points are calculated on prior-period net revenue and rounded to one decimal.
- Dollar effects are stated in k to one decimal.
- The Bridge balances when the driver lines plus the revenue-base line equal the change in margin points, within 0.1 point.
