/**
 * Import the round-1 design revisions as consideration tickets on the new board.
 *
 * These are legacy proposals: they are registered on the board and point at the
 * existing round-1 surfaces, but they are NOT confirmed and do not enter rework
 * until a person confirms them. Re-running skips existing ticket directories.
 *
 *   npm run review:import-round1
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { buildTickets } from "./build-tickets.mjs";

const ROOT = process.cwd();
const TICKETS = "docs/review/tickets";
const BASE = new Date("2026-12-10T09:30:00.000Z");

const tickets = [
  {
    id: "T-R1-228",
    title: "Rubric rule row — Direction A metadata and criteria alignment",
    target: "uiux",
    nodes: ["question-config-conversation-scoring"],
    brief: "Finalise the rubric rule row: title on the left, Direction A inline metadata, criteria aligned under the title after the grip, drag reorder.",
    summary: "Round-1 ticket #228. Direction A is applied; review and confirm before moving to rework.",
    screens: { "question-config-conversation-scoring": "round-1/228-rubric-rule-row/surface.html?view=scoring&chrome=0&controls=0" },
    nodeDefs: { "question-config-conversation-scoring": { label: "Question config · Conversation scoring", group: "Content", parent: "question-log" } },
    notes: "Round-1 review #228. Source: round-1/228-rubric-rule-row/notes.md.",
  },
  {
    id: "T-R1-236",
    title: "Configuration templates — selected default top and template editor",
    target: "both",
    nodes: ["configuration-templates", "template-config-conversation"],
    brief: "Keep the selected default at the top of the library with no promoted indicator; use the one-page template editor with the left navigator and no validation.",
    summary: "Round-1 ticket #236. Library and template editor imported for continued review.",
    screens: {
      "configuration-templates": "round-1/236-platform-defaults/surface.html?view=list&chrome=0&controls=0",
      "template-config-conversation": "round-1/236-platform-defaults/surface.html?view=editor&chrome=0&controls=0",
    },
    nodeDefs: {
      "configuration-templates": { label: "Configuration templates", group: "Content", parent: "question-log" },
      "template-config-conversation": { label: "Template config · Conversation", group: "Content", parent: "configuration-templates" },
    },
    notes: "Round-1 review #236. The second screen is the template editor. Source: round-1/236-platform-defaults/notes.md.",
  },
  {
    id: "T-R1-242",
    title: "Assessments — list polish and builder",
    target: "both",
    nodes: ["assessments", "assessment-builder"],
    brief: "Assessments list with one separator, edit-icon actions and search; builder with light ruled sections, Publish at the top and compact examinee rows.",
    summary: "Round-1 ticket #242. Assessment list and builder imported for continued review.",
    screens: {
      assessments: "round-1/242-assignment-spike/surface.html?view=list&chrome=0&controls=0",
      "assessment-builder": "round-1/242-assignment-spike/surface.html?view=builder&nav=light&chrome=0&controls=0",
    },
    nodeDefs: {
      assessments: { label: "Assessments", group: "Assessments" },
      "assessment-builder": { label: "New assessment", group: "Assessments", parent: "assessments" },
    },
    notes: "Round-1 review #242. Source: round-1/242-assignment-spike/notes.md.",
  },
  {
    id: "T-R1-263",
    title: "Multiple choice question config — vertical navigator and rationale",
    target: "uiux",
    nodes: ["question-config-mcq"],
    brief: "Keep the shared vertical navigator and one long page; merge rationale into Answer options; no visibility helper; no Function config.",
    summary: "Round-1 ticket #263. MCQ configuration imported for continued review.",
    screens: { "question-config-mcq": "round-1/263-mcq-workbench/surface.html?view=desktop&chrome=0&controls=0" },
    nodeDefs: { "question-config-mcq": { label: "Question config · Multiple choice", group: "Content", parent: "question-log" } },
    notes: "Round-1 review #263. Source: round-1/263-mcq-workbench/notes.md.",
  },
  {
    id: "T-R1-269",
    title: "Single prompt question config — vertical navigator and validation",
    target: "both",
    nodes: ["question-config-single"],
    brief: "Use the shared vertical config navigator and one long page; validation is a page section; keep the guardrail and materials design.",
    summary: "Round-1 ticket #269. Single prompt configuration imported for continued review.",
    screens: { "question-config-single": "round-1/269-guardrails-prototype/index.html?chrome=0&controls=0" },
    nodeDefs: { "question-config-single": { label: "Question config · Single prompt", group: "Content", parent: "question-log" } },
    notes: "Round-1 review #269. Source: round-1/269-guardrails-prototype/notes.md.",
  },
  {
    id: "T-R1-271",
    title: "Single-turn session views — MCQ and Single prompt",
    target: "both",
    nodes: ["session-mcq", "session-single"],
    brief: "Keep the single-turn session views aligned with the conversation session shell; the earlier round-1 focus split is retained for reference and needs rework.",
    summary: "Round-1 ticket #271. Session views imported; the conversation-shell rework is still under consideration.",
    screens: {
      "session-mcq": "round-1/271-single-turn-session-prototype/index.html?view=mcq&chrome=0&controls=0",
      "session-single": "round-1/271-single-turn-session-prototype/index.html?view=single&chrome=0&controls=0",
    },
    nodeDefs: {
      "session-mcq": { label: "Session · Multiple choice", group: "Examinee", parent: "examinee-home" },
      "session-single": { label: "Session · Single prompt", group: "Examinee", parent: "examinee-home" },
    },
    notes: "Round-1 review #271. Source: round-1/271-single-turn-session-prototype/notes.md.",
  },
  {
    id: "T-R1-273",
    title: "Conversation question config — material picker and problem statement",
    target: "uiux",
    nodes: ["question-config-conversation"],
    brief: "Keep one Insert control with grouped materials and variables; the problem statement variable renders its content; the Session token hint is an info tooltip.",
    summary: "Round-1 ticket #273. Conversation configuration and material picker imported for continued review.",
    screens: { "question-config-conversation": "round-1/273-material-picker/surface.html?view=prompt-closed&chrome=0&controls=0" },
    nodeDefs: { "question-config-conversation": { label: "Question config · Conversation", group: "Content", parent: "question-log" } },
    notes: "Round-1 review #273. Source: round-1/273-material-picker/notes.md.",
  },
];

async function exists(path) {
  try { await readFile(path); return true; } catch { return false; }
}

for (const [index, entry] of tickets.entries()) {
  const directory = join(TICKETS, entry.id);
  if (await exists(join(directory, "ticket.json"))) {
    console.log(`skip ${entry.id} (exists)`);
    continue;
  }
  const created = new Date(BASE.getTime() + index * 1000).toISOString();
  const ticket = {
    id: entry.id,
    title: entry.title,
    status: "consideration",
    target: entry.target,
    issuedBy: "Review round 1",
    nodes: entry.nodes,
    brief: entry.brief,
    summary: entry.summary,
    createdAt: created,
    updatedAt: created,
    confirmedAt: null,
    implementedAt: null,
    proposal: { screens: entry.screens, nodes: entry.nodeDefs, groups: null },
    notes: entry.notes,
  };
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, "ticket.json"), JSON.stringify(ticket, null, 2) + "\n");
  await writeFile(join(directory, "notes.md"), `# ${entry.id} — ${entry.title}\n\n${entry.notes}\n\nImported as a **consideration** ticket: it does not enter the rework space until confirmed.\n`);
  console.log(`imported ${entry.id}`);
}

const result = await buildTickets(ROOT);
console.log(`tickets on board: ${result.tickets.length}`);
