/**
 * Build the ticket index and the confirmed-only rework manifest.
 *
 *   docs/review/src/manifest.json           current shipped truth
 * + confirmed/implemented tickets in order
 * = docs/review/rework/manifest.json       rework tree
 *
 * Unconfirmed tickets are listed on the board but never enter the rework tree.
 * Review-only tooling; no product code.
 */
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const REVIEW = "docs/review";
const TICKETS = "docs/review/tickets";
const SRC_MANIFEST = "docs/review/src/manifest.json";
const REWORK_MANIFEST = "docs/review/rework/manifest.json";
const TICKET_INDEX = "docs/review/tickets/index.json";

export const TICKET_STATUSES = ["consideration", "confirmed", "implemented", "rejected"];
export const TICKET_TARGETS = ["uiux", "tree-flow", "both"];

function isoNow() {
  return new Date().toISOString();
}

/** A ticket id is a directory name: start alphanumeric, no separators, no `..`. */
function assertTicketId(id) {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(id) || id.includes("..")) throw new Error("Invalid ticket id");
}

function asString(value) {
  return typeof value === "string" ? value.trim() : "";
}

function readJson(path) {
  return readFile(path, "utf8").then((text) => JSON.parse(text));
}

async function exists(path) {
  try {
    await readFile(path);
    return true;
  } catch {
    return false;
  }
}

function ticketSummary(ticket, directory) {
  const proposal = ticket.proposal && typeof ticket.proposal === "object" ? ticket.proposal : {};
  const screens = proposal.screens && typeof proposal.screens === "object" ? proposal.screens : {};
  return {
    id: ticket.id,
    title: ticket.title,
    status: ticket.status,
    target: ticket.target,
    issuedBy: asString(ticket.issuedBy) || "Unattributed",
    nodes: Array.isArray(ticket.nodes) ? ticket.nodes : [],
    summary: asString(ticket.summary),
    brief: asString(ticket.brief),
    createdAt: ticket.createdAt || null,
    updatedAt: ticket.updatedAt || null,
    confirmedAt: ticket.confirmedAt || null,
    implementedAt: ticket.implementedAt || null,
    proposalScreens: screens,
    url: `ticket.html?id=${encodeURIComponent(ticket.id)}`,
    directory,
  };
}

export function ticketPrompt(ticket) {
  return [
    "Read docs/review/WORKFLOW.md before doing anything else.",
    "",
    `Ticket: ${ticket.id}`,
    `Title: ${ticket.title}`,
    `Issued by: ${ticket.issuedBy || "Unattributed"}`,
    `Target: ${ticket.target}`,
    `Affected nodes: ${ticket.nodes.length ? ticket.nodes.join(", ") : "to be identified"}`,
    `Brief: ${ticket.brief}`,
    "",
    "Work only in:",
    `  docs/review/tickets/${ticket.id}/`,
    "",
    "Create or update proposal screens under that ticket directory (for example proposal/screen.html),",
    "add them to ticket.json under proposal.screens keyed by rework node id, and set proposal.nodes or",
    "proposal.groups only when the tree/flow itself changes. Use relative asset paths that work from",
    "both docs/review/tickets/" + ticket.id + "/proposal/ and docs/review/rework/.",
    "If proposal.screens currently points at a round-1/ artefact, treat it as reference only: create the",
    "new proposal under this ticket and update proposal.screens to the ticket-relative file.",
    "Do not edit docs/review/src/**, docs/review/rework/**, or src/**.",
    "Do not confirm the ticket yourself; the user confirms it on the ticket board.",
    "When the proposal is ready, run: npm run review:build-tickets",
    "Then report what changed and the ticket URL.",
  ].join("\n");
}

export async function createTicket(root, input) {
  const title = asString(input.title);
  const target = asString(input.target) || "uiux";
  const brief = asString(input.brief);
  const issuedBy = asString(input.issuedBy);
  const nodes = Array.isArray(input.nodes) ? input.nodes.map(asString).filter(Boolean) : [];
  if (!title) throw new Error("A ticket title is required");
  if (!issuedBy) throw new Error("Issued by is required");
  if (!brief) throw new Error("A ticket brief is required");
  if (!TICKET_TARGETS.includes(target)) throw new Error("Unknown ticket target");

  const date = new Date();
  const stamp = `${date.getUTCFullYear()}${String(date.getUTCMonth() + 1).padStart(2, "0")}${String(date.getUTCDate()).padStart(2, "0")}`;
  await mkdir(join(root, TICKETS), { recursive: true });
  const entries = await readdir(join(root, TICKETS), { withFileTypes: true });
  const sequence = entries
    .filter((entry) => entry.isDirectory() && entry.name.startsWith(`T-${stamp}-`))
    .map((entry) => Number(entry.name.split("-").pop()))
    .filter((value) => Number.isInteger(value))
    .reduce((max, value) => Math.max(max, value), 0) + 1;
  const id = `T-${stamp}-${String(sequence).padStart(3, "0")}`;
  const directory = join(REVIEW, "tickets", id);
  const ticket = {
    id,
    title,
    status: "consideration",
    target,
    issuedBy,
    nodes,
    brief,
    summary: "",
    createdAt: isoNow(),
    updatedAt: isoNow(),
    confirmedAt: null,
    implementedAt: null,
    proposal: { screens: {}, nodes: {}, groups: null },
    notes: "",
  };
  await mkdir(join(root, directory, "proposal"), { recursive: true });
  await writeFile(join(root, directory, "ticket.json"), JSON.stringify(ticket, null, 2) + "\n");
  await writeFile(join(root, directory, "notes.md"), `# ${id} — ${title}\n\n${brief}\n\n## Proposal\n\n_Pending AI proposal._\n`);
  await buildTickets(root);
  return { ticket, prompt: ticketPrompt(ticket) };
}

export async function setTicketStatus(root, id, status) {
  assertTicketId(id);
  if (!TICKET_STATUSES.includes(status)) throw new Error("Unknown ticket status");
  const ticketPath = join(root, TICKETS, id, "ticket.json");
  if (!(await exists(ticketPath))) throw new Error("Ticket not found");
  const ticket = await readJson(ticketPath);
  ticket.status = status;
  ticket.updatedAt = isoNow();
  if (status === "confirmed") ticket.confirmedAt = isoNow();
  if (status === "implemented") {
    ticket.confirmedAt = ticket.confirmedAt || isoNow();
    ticket.implementedAt = isoNow();
  }
  await writeFile(ticketPath, JSON.stringify(ticket, null, 2) + "\n");
  await buildTickets(root);
  return ticket;
}

/**
 * Edit a ticket's human-facing description: title, summary and brief. This is
 * the board's Edit action (#Wireframe Reworker). Status, target, nodes and the
 * proposal are deliberately not editable here — they are separate actions or
 * live in the ticket directory. `updatedAt` is bumped and the generated index
 * is rebuilt; a matching `notes.md` heading is kept in step with the title.
 */
export async function updateTicket(root, id, input) {
  assertTicketId(id);
  const ticketPath = join(root, TICKETS, id, "ticket.json");
  if (!(await exists(ticketPath))) throw new Error("Ticket not found");
  const ticket = await readJson(ticketPath);
  const has = (key) => Object.prototype.hasOwnProperty.call(input, key);
  const title = has("title") ? asString(input.title) : asString(ticket.title);
  const summary = has("summary") ? asString(input.summary) : asString(ticket.summary);
  const brief = has("brief") ? asString(input.brief) : asString(ticket.brief);
  if (!title) throw new Error("A ticket title is required");
  if (!brief) throw new Error("A ticket description is required");
  const previousTitle = asString(ticket.title);
  ticket.title = title;
  ticket.summary = summary;
  ticket.brief = brief;
  ticket.updatedAt = isoNow();
  await writeFile(ticketPath, JSON.stringify(ticket, null, 2) + "\n");

  // Keep the working notes' heading in step with a renamed ticket, when it
  // carries the standard "# <id> — <title>" first line. Anything else is left
  // alone: notes.md is the AI/human working file, not generated copy.
  const notesPath = join(root, TICKETS, id, "notes.md");
  if (await exists(notesPath)) {
    const notes = await readFile(notesPath, "utf8");
    const firstBreak = notes.indexOf("\n");
    const firstLine = firstBreak === -1 ? notes : notes.slice(0, firstBreak);
    const heading = new RegExp(`^# ${id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} — `);
    if (previousTitle !== title && heading.test(firstLine)) {
      const rest = firstBreak === -1 ? "" : notes.slice(firstBreak);
      await writeFile(notesPath, `# ${id} — ${title}${rest}`);
    }
  }

  await buildTickets(root);
  return ticket;
}

function reworkRelativeSrc(srcPath, root) {
  if (typeof srcPath !== "string" || !srcPath || /^(?:[a-z]+:)?\/\//i.test(srcPath) || srcPath.startsWith("/")) return srcPath;
  const [pathPart, suffix] = srcPath.split(/(?=[?#])/);
  if (!pathPart) return srcPath;
  const sourceFile = resolve(root, "docs/review/src", pathPart);
  const reworkFile = resolve(root, "docs/review/rework");
  const relativePath = relative(reworkFile, sourceFile).split("\\").join("/");
  return relativePath + (suffix || "");
}

function applyProposal(manifest, ticket) {
  const proposal = ticket.proposal && typeof ticket.proposal === "object" ? ticket.proposal : {};
  if (proposal.nodes && typeof proposal.nodes === "object") {
    for (const [id, node] of Object.entries(proposal.nodes)) {
      if (!node || typeof node !== "object") continue;
      manifest.nodes[id] = { ...(manifest.nodes[id] || {}), ...node };
    }
  }
  if (Array.isArray(proposal.groups) && proposal.groups.length) {
    manifest.groups = proposal.groups;
  }
  if (proposal.screens && typeof proposal.screens === "object") {
    for (const [id, screen] of Object.entries(proposal.screens)) {
      if (typeof screen !== "string" || !screen.trim()) continue;
      const clean = screen.replace(/^\.?\//, "");
      if (!manifest.nodes[id]) {
        manifest.nodes[id] = { label: id, group: "Rework" };
      }
      // Proposal screens live inside the ticket directory; archived legacy screens are
      // not resolvable from the live rework manifest.
      manifest.nodes[id].src = `../tickets/${ticket.id}/${clean}`;
      manifest.nodes[id].reworkTicket = ticket.id;
    }
  }
}

export async function buildTickets(root = process.cwd(), options = {}) {
  const write = options.write !== false;
  const src = await readJson(join(root, SRC_MANIFEST));
  const ticketsDirectory = join(root, TICKETS);
  await mkdir(ticketsDirectory, { recursive: true });
  const entries = await readdir(ticketsDirectory, { withFileTypes: true });
  const tickets = [];
  const warnings = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith("_")) continue;
    const ticketPath = join(ticketsDirectory, entry.name, "ticket.json");
    if (!(await exists(ticketPath))) continue;
    try {
      const ticket = await readJson(ticketPath);
      if (!ticket.id) ticket.id = entry.name;
      if (!TICKET_STATUSES.includes(ticket.status)) {
        warnings.push(`${entry.name}: unknown status ${String(ticket.status)}`);
        continue;
      }
      tickets.push({ ticket, directory: `tickets/${entry.name}` });
    } catch (error) {
      warnings.push(`${entry.name}: ${String(error.message || error)}`);
    }
  }
  tickets.sort((a, b) => String(a.ticket.createdAt || "").localeCompare(String(b.ticket.createdAt || "")));

  const rework = {
    ...src,
    title: "Rework space",
    description: "Confirmed changes only. Unconfirmed tickets are not reflected here.",
    updatedAt: isoNow(),
    confirmedTickets: [],
  };
  rework.nodes = JSON.parse(JSON.stringify(src.nodes || {}));
  for (const node of Object.values(rework.nodes)) {
    if (node && typeof node.src === "string") node.src = reworkRelativeSrc(node.src, root);
  }
  rework.groups = JSON.parse(JSON.stringify(src.groups || []));

  for (const { ticket } of tickets) {
    if (ticket.status !== "confirmed" && ticket.status !== "implemented") continue;
    applyProposal(rework, ticket);
    rework.confirmedTickets.push(ticket.id);
  }

  // Guarantee that every node carrying a group appears in the tree, even when a
  // ticket only supplies proposal.nodes without replacing the whole groups array.
  for (const [id, node] of Object.entries(rework.nodes || {})) {
    if (!node || typeof node !== "object" || !node.group) continue;
    let group = rework.groups.find((candidate) => candidate.label === node.group);
    if (!group) {
      group = { label: node.group, nodes: [] };
      rework.groups.push(group);
    }
    if (!group.nodes.includes(id)) group.nodes.push(id);
  }

  const index = tickets.map(({ ticket, directory }) => ticketSummary(ticket, directory));
  // Deterministic output: no generated timestamp, so two builds compare byte-for-byte
  // and `--check` can prove the committed artifacts are current.
  rework.updatedAt = src.updatedAt ?? null;
  const files = new Map([
    [TICKET_INDEX, JSON.stringify({ tickets: index }, null, 2) + "\n"],
    [REWORK_MANIFEST, JSON.stringify(rework, null, 2) + "\n"],
  ]);
  if (write) {
    for (const [path, content] of files) await writeFile(join(root, path), content);
  }
  return { tickets: index, rework, warnings, files };
}

/** Fail when the committed generated artifacts differ from a fresh in-memory build. */
export async function checkTickets(root = process.cwd()) {
  const { files } = await buildTickets(root, { write: false });
  const stale = [];
  for (const [path, content] of files) {
    let current = "";
    try {
      current = await readFile(join(root, path), "utf8");
    } catch {
      stale.push(path);
      continue;
    }
    if (current !== content) stale.push(path);
  }
  return stale;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes("--check")) {
    const stale = await checkTickets(process.cwd());
    if (stale.length > 0) {
      console.error(`Review ticket artifacts are stale: ${stale.join(", ")}. Run npm run review:build-tickets.`);
      process.exit(1);
    }
    console.log("Review ticket artifacts are current.");
  } else {
    const result = await buildTickets(process.cwd());
    console.log(`tickets: ${result.tickets.length}`);
    console.log(`confirmed in rework: ${result.rework.confirmedTickets.join(", ") || "none"}`);
    result.warnings.forEach((warning) => console.warn(`warning: ${warning}`));
  }
}
