/**
 * Static server for the review artifacts. No dependency, no build step:
 *
 *   npm run review:serve   ->  http://127.0.0.1:4175/docs/review/
 *
 * Review material only; not part of the application.
 */
import { createServer } from "node:http";
import { createReadStream, existsSync, statSync } from "node:fs";
import { basename, extname, join, normalize, resolve } from "node:path";

const ROOT = resolve(process.cwd());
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

const server = createServer((request, response) => {
  try {
    const url = new URL(request.url ?? "/", `http://127.0.0.1:${PORT}`);
    let pathname = decodeURIComponent(url.pathname);
    if (pathname.endsWith("/")) pathname += "index.html";
    const filePath = normalize(join(ROOT, pathname));
    // A directory without its trailing slash must redirect before the browser
    // resolves relative review links against the wrong parent. The Location is
    // deliberately relative so it survives the code-server path proxy prefix.
    if (existsSync(filePath) && statSync(filePath).isDirectory()) {
      const location = `${basename(pathname)}/${url.search}`;
      response.writeHead(302, { location });
      response.end();
      return;
    }
    if (!filePath.startsWith(ROOT) || !existsSync(filePath) || !statSync(filePath).isFile()) {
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
  console.log(`Review home: http://127.0.0.1:${PORT}/docs/review/`);
  console.log(`Flow:         http://127.0.0.1:${PORT}/docs/review/flow/`);
  console.log(`Under the code-server proxy: http://127.0.0.1:8080/proxy/${PORT}/docs/review/`);
});
