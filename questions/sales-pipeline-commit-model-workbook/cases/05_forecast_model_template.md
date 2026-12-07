# Commit model — required structure (synthetic case reference)

Single .xlsx file named `Q_commit_model.xlsx` with four sheets:

| Sheet | Columns | Content |
|---|---|---|
| `Commit` | Opportunity | Account | Amount k | Weight | Weighted k | Only Commit-eligible deals, each weighted 90%, plus a total. |
| `BestCase` | Opportunity | Account | Amount k | Weight | Weighted k | In-quarter Negotiation/Contracting deals that are not Commit-eligible, weighted 60%, plus a total. Never repeat a Commit deal. |
| `Excluded` | Opportunity | Account | Amount k | Reason | Every row removed from both buckets: out-of-quarter, duplicate, legal hold, over the discount cap. |
| `Assumptions` | Item | Detail | Quarter cut-off, weights, signed-paper rule, discount cap, duplicate rule, and any judgement you made. |

All amounts in k, one decimal. The Commit total must be the sum of the Weighted k column, and the same for Best Case.
