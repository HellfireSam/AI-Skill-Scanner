/**
 * Static server for the Wireframe Reworker review artifacts. No dependency, no build step:
 *
 *   npm run review:serve   ->  http://127.0.0.1:4175/docs/review/
 *
 * Review material only; not part of the application.
 */
import { createServer } from "node:http";
import { createReadStream, existsSync, statSync } from "node:fs";
import { basename, extname, join, normalize, resolve, sep } from "node:path";
import { buildTickets, createTicket, setTicketStatus, updateTicket } from "./build-tickets.mjs";

const ROOT = resolve(process.cwd());

/** True when `candidate` is inside `root` (not merely a sibling sharing the prefix). */
function within(root, candidate) {
  return candidate === root || candidate.startsWith(root + sep);
}
// Optional checkout of the repo-archive branch: when set, archived legacy paths
// (round-1, flow, archived tickets) are served from it instead of 404ing.
const ARCHIVE_ROOT = process.env.REVIEW_ARCHIVE_DIR ? resolve(process.env.REVIEW_ARCHIVE_DIR) : null;
const PORT = Number(process.env.REVIEW_PORT || 4175);
// Binds every interface (dual-stack) so code-server's path proxy can reach it
// whether it dials 127.0.0.1 or ::1. `REVIEW_HOST` narrows it if needed.
const HOST = process.env.REVIEW_HOST;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".json": "application/json; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
};

function sendJson(response, status, payload) {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  response.end(JSON.stringify(payload));
}

function readJsonBody(request) {
  return new Promise((resolveBody, rejectBody) => {
    let body = "";
    request.on("data", (chunk) => {
      body += chunk;
      if (body.length > 200_000) {
        rejectBody(new Error("Request body is too large"));
        request.destroy();
      }
    });
    request.on("end", () => {
      try {
        resolveBody(body ? JSON.parse(body) : {});
      } catch {
        rejectBody(new Error("Request body must be JSON"));
      }
    });
    request.on("error", rejectBody);
  });
}

async function handleApi(request, response) {
  const url = new URL(request.url ?? "/", `http://127.0.0.1:${PORT}`);
  const pathname = url.pathname;
  if (request.method === "GET" && pathname === "/health") {
    sendJson(response, 200, { ok: true });
    return true;
  }
  if (request.method === "POST" && pathname === "/api/review/tickets") {
    try {
      const input = await readJsonBody(request);
      const created = await createTicket(ROOT, input);
      sendJson(response, 201, { ok: true, ...created });
    } catch (error) {
      sendJson(response, 400, { ok: false, error: String(error.message || error) });
    }
    return true;
  }
  const statusMatch = pathname.match(/^\/api\/review\/tickets\/([A-Za-z0-9._-]+)\/status$/);
  if (request.method === "POST" && statusMatch) {
    try {
      const input = await readJsonBody(request);
      const ticket = await setTicketStatus(ROOT, statusMatch[1], input.status);
      sendJson(response, 200, { ok: true, ticket });
    } catch (error) {
      sendJson(response, 400, { ok: false, error: String(error.message || error) });
    }
    return true;
  }
  const editMatch = pathname.match(/^\/api\/review\/tickets\/([A-Za-z0-9._-]+)$/);
  if (request.method === "POST" && editMatch) {
    try {
      const input = await readJsonBody(request);
      const ticket = await updateTicket(ROOT, editMatch[1], input);
      sendJson(response, 200, { ok: true, ticket });
    } catch (error) {
      sendJson(response, 400, { ok: false, error: String(error.message || error) });
    }
    return true;
  }
  if (request.method === "POST" && pathname === "/api/review/build") {
    try {
      const result = await buildTickets(ROOT);
      sendJson(response, 200, { ok: true, ticketCount: result.tickets.length, confirmedTickets: result.rework.confirmedTickets, warnings: result.warnings });
    } catch (error) {
      sendJson(response, 500, { ok: false, error: String(error.message || error) });
    }
    return true;
  }
  if (pathname.startsWith("/api/review/")) {
    sendJson(response, 404, { ok: false, error: "Unknown review API endpoint" });
    return true;
  }
  return false;
}

const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url ?? "/", `http://127.0.0.1:${PORT}`);
    if (url.pathname === "/health" || url.pathname.startsWith("/api/review/")) {
      if (await handleApi(request, response)) return;
    }
    let pathname = decodeURIComponent(url.pathname);
    if (pathname.endsWith("/")) pathname += "index.html";
    const roots = ARCHIVE_ROOT ? [ROOT, ARCHIVE_ROOT] : [ROOT];
    const filePath = roots
      .map((root) => normalize(join(root, pathname)))
      .find((candidate) => roots.some((root) => within(root, candidate)) && existsSync(candidate));
    // A directory without its trailing slash must redirect before the browser
    // resolves relative review links against the wrong parent. The Location is
    // deliberately relative so it survives the code-server path proxy prefix.
    if (filePath && statSync(filePath).isDirectory()) {
      const location = `${basename(pathname)}/${url.search}`;
      response.writeHead(302, { location });
      response.end();
      return;
    }
    if (!filePath || !statSync(filePath).isFile()) {
      // Convenience: the artifact root redirects to the review home.
      if (pathname === "/" || pathname === "/index.html") {
        response.writeHead(302, { location: "docs/review/" });
        response.end();
        return;
      }
      response.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      response.end("Not found");
      return;
    }
    response.writeHead(200, {
      "content-type": MIME[extname(filePath)] ?? "application/octet-stream",
      "cache-control": "no-store",
    });
    createReadStream(filePath).pipe(response);
  } catch (error) {
    response.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
    response.end(`Server error: ${String(error)}`);
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Wireframe Reworker review home: http://127.0.0.1:${PORT}/docs/review/`);
  if (ARCHIVE_ROOT) {
    console.log(`Archive mounted at:            ${ARCHIVE_ROOT}`);
    console.log(`Legacy flow:                   http://127.0.0.1:${PORT}/docs/review/flow/`);
    console.log(`Legacy round 1:                http://127.0.0.1:${PORT}/docs/review/round-1/`);
  } else {
    console.log("Archive:                       not mounted (set REVIEW_ARCHIVE_DIR to a repo-archive checkout)");
  }
  console.log(`Under the code-server proxy:    http://127.0.0.1:8080/proxy/${PORT}/docs/review/`);
});
