# Maintenance plan — required structure (synthetic case reference)

Single .xlsx file named `maintenance_week_plan.xlsx` with two sheets:

| Sheet | Columns | Content |
|---|---|---|
| `Schedule` | Day | Bay | Job | Vehicle | Hours | Notes | One row per job per bay per day, Monday to Friday, 15-19 June 2026. |
| `Shortfalls` | Job | Vehicle | Hours | Reason | Every job that cannot be scheduled in the week, with a capacity or parts reason. |

Rules: no bay over 7.5 hours on any day; no double-booking; no job starts before its parts-ready date; a recall-hold vehicle is never scheduled; safety-critical and MOT-due jobs come first.
