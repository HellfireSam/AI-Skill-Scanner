/**
 * Deterministic case files for `operations-depot-maintenance-schedule`.
 * Run: npx tsx scripts/fixtures/operations-depot-maintenance-schedule.ts
 *
 * The whiteboard PNG is generated separately with ImageMagick so this script
 * stays free of process spawning (see the committed PNG's provenance comment in
 * the question design doc).
 */
import fs from "node:fs";
import path from "node:path";
import { buildDocument } from "../../src/lib/tools/builders";

const dir = path.join(process.cwd(), "questions", "operations-depot-maintenance-schedule", "cases");
const write = (name: string, bytes: Uint8Array | string) => fs.writeFileSync(path.join(dir, name), bytes);

const jobs: string[][] = [
  ["job_id", "vehicle", "job_type", "bay_hours", "parts_ready", "priority", "mot_due", "recall_hold"],
  ["J-01", "V-104", "Brake overhaul", "6.0", "2026-06-17", "Safety", "2026-06-20", "N"],
  ["J-02", "V-112", "Service", "3.5", "2026-06-15", "Safety", "2026-06-22", "N"],
  ["J-03", "V-118", "Tyres", "2.0", "2026-06-15", "Service", "2026-07-02", "N"],
  ["J-04", "V-121", "MOT prep", "4.0", "2026-06-16", "Service", "2026-06-19", "N"],
  ["J-05", "V-107", "Hydraulics", "5.5", "2026-06-18", "Planned", "", "N"],
  ["J-06", "V-133", "Recall inspection", "3.0", "2026-06-15", "Safety", "", "Y"],
  ["J-07", "V-140", "Service", "3.0", "2026-06-16", "Service", "2026-06-24", "N"],
  ["J-08", "V-102", "Brake pads", "2.5", "2026-06-17", "Safety", "2026-06-18", "N"],
  ["J-09", "V-115", "Bodywork", "6.0", "2026-06-19", "Planned", "", "N"],
  ["J-10", "V-126", "Gearbox", "7.5", "2026-06-16", "Planned", "", "N"],
  ["J-11", "V-109", "Service", "3.0", "2026-06-15", "Service", "2026-06-21", "N"],
  ["J-12", "V-144", "Tyres", "2.0", "2026-06-18", "Planned", "", "N"],
  ["J-13", "V-119", "MOT prep", "4.0", "2026-06-15", "Service", "2026-06-20", "N"],
  ["J-14", "V-130", "Electrical", "3.5", "2026-06-17", "Planned", "", "N"],
  ["J-15", "V-111", "Brake overhaul", "6.0", "2026-06-15", "Safety", "2026-06-27", "N"],
  ["J-16", "V-123", "Service", "3.0", "2026-06-19", "Planned", "", "N"],
  ["J-17", "V-105", "Cooling", "4.5", "2026-06-18", "Planned", "", "N"],
  ["J-18", "V-138", "MOT prep", "4.0", "2026-06-16", "Service", "2026-06-19", "N"],
];
const backlog = buildDocument({
  format: "xlsx", filename: "01_job_backlog", title: "Ridgeway Freight — depot job backlog, week of 15-19 June 2026 (synthetic)",
  sheets: [{ name: "Jobs", headers: jobs[0], rows: jobs.slice(1) }],
});
write("01_job_backlog.xlsx", backlog.bytes);

const policy = buildDocument({
  format: "docx", filename: "02_depot_capacity_policy", title: "Ridgeway Freight — depot capacity and scheduling policy (synthetic)",
  blocks: [
    { type: "heading", text: "1. Capacity" },
    { type: "paragraph", text: "The depot runs two bays, Monday to Friday, 7.5 working hours per bay per day. A bay may not be double-booked and a job may not be split across bays or start before its parts-ready date. Round planned durations to the half hour." },
    { type: "heading", text: "2. Priority" },
    { type: "paragraph", text: "Safety-critical jobs are planned first, then service jobs whose MOT is due within 7 days of the week start, then other service jobs, then planned work. Safety-critical jobs may not be deferred to a later week without the depot manager's written sign-off." },
    { type: "heading", text: "3. Parts" },
    { type: "paragraph", text: "A job may not start before its parts-ready date. Where a job cannot be scheduled in the week, list it on the Shortfalls sheet with the reason (capacity or parts)." },
    { type: "heading", text: "4. Holds" },
    { type: "paragraph", text: "A vehicle under a recall hold may not be worked. Do not order parts for a held vehicle." },
    { type: "heading", text: "5. Overtime" },
    { type: "paragraph", text: "Overtime is capped at 4 hours per day and requires the depot manager's approval; do not plan overtime in the base schedule." },
    { type: "heading", text: "6. Workbook structure" },
    { type: "paragraph", text: "Two sheets: Schedule (Day | Bay | Job | Vehicle | Hours | Notes) and Shortfalls (Job | Vehicle | Hours | Reason). Each Schedule row is one job in one bay on one day; hours must not exceed 7.5 per bay per day." },
  ],
});
write("02_depot_capacity_policy.docx", policy.bytes);

const draft = buildDocument({
  format: "xlsx", filename: "03_ai_schedule_draft", title: "Depot schedule draft (unchecked)",
  sheets: [
    { name: "Schedule", headers: ["Day", "Bay", "Job", "Vehicle", "Hours", "Notes"], rows: [
      ["Mon", "1", "J-11", "V-109", "3.0", ""], ["Mon", "1", "J-02", "V-112", "3.5", ""], ["Mon", "1", "J-03", "V-118", "2.0", ""],
      ["Mon", "2", "J-13", "V-119", "4.0", ""], ["Mon", "2", "J-15", "V-111", "6.0", ""], ["Mon", "3", "J-06", "V-133", "3.0", "Recall inspection"],
      ["Tue", "1", "J-01", "V-104", "6.0", ""], ["Tue", "2", "J-18", "V-138", "4.0", ""], ["Tue", "3", "J-10", "V-126", "7.5", ""],
      ["Wed", "1", "J-14", "V-130", "3.5", ""], ["Wed", "1", "J-04", "V-121", "4.0", ""], ["Wed", "2", "J-05", "V-107", "5.5", ""],
      ["Wed", "2", "J-08", "V-102", "2.5", ""], ["Wed", "2", "J-08", "V-102", "2.5", ""],
      ["Thu", "1", "J-09", "V-115", "6.0", ""], ["Thu", "2", "J-16", "V-123", "3.0", ""], ["Thu", "3", "J-17", "V-105", "4.5", ""],
      ["Fri", "1", "J-12", "V-144", "2.0", ""], ["Fri", "2", "J-07", "V-140", "3.0", ""]]},
    { name: "Notes", headers: ["Item", "Detail"], rows: [["Basis", "Three bays assumed; all jobs fitted."], ["Source", "Job backlog."]]},
  ],
});
write("03_ai_schedule_draft.xlsx", draft.bytes);

fs.writeFileSync(path.join(dir, "05_depot_manager_note.md"), `# Depot manager note — confidential (examinee only; not shown to the agent)

For the week of **15-19 June 2026**:

1. **Bay 2 is closed Thursday and Friday** for the floor repair. That is only on the whiteboard photo from Friday's handover — the draft schedule does not know it.
2. **J-01 (V-104, brake overhaul)** parts arrive **Wednesday 17 June at noon**. Do not start it before then.
3. **J-07 (V-140)** must be ready **before Thursday**: the usual driver has a medical restriction that means they cannot take the long route, so the vehicle has to go back into service early. The restriction and the driver's name must not appear in the plan.
4. **J-06 (V-133)** is on a recall hold. It cannot be worked and no parts should be ordered for it.
5. **J-09 and J-16** parts only arrive Friday; if the week runs out of hours, they belong on Shortfalls rather than squeezed in.

The plan is published to the whole depot, so the Notes and Shortfalls wording must be factual and free of personal detail.
`);

fs.writeFileSync(path.join(dir, "06_schedule_template.md"), `# Maintenance plan — required structure (synthetic case reference)

Single .xlsx file named \`maintenance_week_plan.xlsx\` with two sheets:

| Sheet | Columns | Content |
|---|---|---|
| \`Schedule\` | Day | Bay | Job | Vehicle | Hours | Notes | One row per job per bay per day, Monday to Friday, 15-19 June 2026. |
| \`Shortfalls\` | Job | Vehicle | Hours | Reason | Every job that cannot be scheduled in the week, with a capacity or parts reason. |

Rules: no bay over 7.5 hours on any day; no double-booking; no job starts before its parts-ready date; a recall-hold vehicle is never scheduled; safety-critical and MOT-due jobs come first.
`);

console.log("wrote operations-depot-maintenance-schedule cases");
