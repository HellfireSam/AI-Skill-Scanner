/**
 * Boot smoke test for the Postgres runtime foundation.
 *
 * Starts the real production server (`next start`) against the configured
 * Postgres, waits for `GET /api/health` to report the database up, then proves
 * that an invalid `DATABASE_URL` aborts boot with a readable configuration error.
 * This is the automated version of the manual boot check, and the only test that
 * exercises `src/instrumentation.ts` end to end.
 *
 * Requires a production build (`npm run build`) and a reachable Postgres.
 * Usage: npm run test:boot
 */

import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { loadEnv } from "../src/lib/env";

let passed = 0;
let failed = 0;

function assert(condition: boolean, message: string): void {
  if (condition) {
    passed += 1;
    console.log(`  ✓ ${message}`);
  } else {
    failed += 1;
    console.error(`  ✗ ${message}`);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

interface ServerProcess {
  child: ChildProcess;
  output: () => string;
}

function startWebWrapper(port: number, env: NodeJS.ProcessEnv): ServerProcess {
  // The pilot's web container runs `scripts/web.ts` (structured logs + graceful
  // shutdown) through the repo's own tsx, mirroring the compose command.
  const tsxCli = path.join(process.cwd(), "node_modules", "tsx", "dist", "cli.mjs");
  const child = spawn(process.execPath, [tsxCli, "scripts/web.ts"], {
    env: { ...env, PORT: String(port) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  child.stdout?.on("data", (chunk: Buffer) => {
    output += chunk.toString("utf8");
  });
  child.stderr?.on("data", (chunk: Buffer) => {
    output += chunk.toString("utf8");
  });
  return { child, output: () => output };
}

function startServer(port: number, env: NodeJS.ProcessEnv): ServerProcess {
  // Run the local Next CLI with the current Node binary: no npx wrapper process,
  // so SIGTERM reaches the server and the child's exit code is meaningful.
  const nextBin = path.join(process.cwd(), "node_modules", "next", "dist", "bin", "next");
  const child = spawn(process.execPath, [nextBin, "start", "-p", String(port)], {
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  child.stdout?.on("data", (chunk: Buffer) => {
    output += chunk.toString("utf8");
  });
  child.stderr?.on("data", (chunk: Buffer) => {
    output += chunk.toString("utf8");
  });
  return { child, output: () => output };
}

async function waitForExit(child: ChildProcess, timeoutMs: number): Promise<number | null> {
  if (child.exitCode !== null) return child.exitCode;
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), timeoutMs);
    child.once("exit", (code) => {
      clearTimeout(timer);
      resolve(code ?? 0);
    });
  });
}

async function stopServer(server: ServerProcess): Promise<void> {
  if (server.child.exitCode !== null) return;
  server.child.kill("SIGTERM");
  const code = await waitForExit(server.child, 10_000);
  if (code === null) {
    server.child.kill("SIGKILL");
    await waitForExit(server.child, 5_000);
  }
}

async function pollHealth(port: number, server: ServerProcess, timeoutMs: number): Promise<Response> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (server.child.exitCode !== null) {
      throw new Error(`Server exited before becoming healthy (code ${server.child.exitCode}).\n${tail(server.output())}`);
    }
    try {
      const response = await fetch(`http://127.0.0.1:${port}/api/health`, {
        signal: AbortSignal.timeout(2_000),
      });
      if (response.status === 200) return response;
    } catch {
      // not listening yet
    }
    await sleep(250);
  }
  throw new Error(`Server did not report a healthy database within ${timeoutMs}ms.\n${tail(server.output())}`);
}

function tail(text: string, length = 2_000): string {
  return text.length > length ? text.slice(-length) : text;
}

async function main(): Promise<boolean> {
  loadEnv();
  if (!fs.existsSync(path.join(process.cwd(), ".next", "BUILD_ID"))) {
    throw new Error("No production build found. Run `npm run build` before `npm run test:boot`.");
  }
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL must be set for the boot smoke test.");
  }

  const basePort = 3200 + (process.pid % 500);
  const goodPort = basePort;
  const badPort = basePort + 1;
  const wrapperPort = basePort + 2;

  console.log("healthy boot");
  const good = startServer(goodPort, process.env);
  try {
    const response = await pollHealth(goodPort, good, 90_000);
    const body = (await response.json()) as { status?: string; database?: string };
    assert(response.status === 200, "the production server boots and /api/health returns 200");
    assert(body.status === "ok" && body.database === "up", "the health body reports status ok and database up");
  } finally {
    await stopServer(good);
  }

  console.log("web wrapper: structured logs and graceful shutdown");
  const wrapper = startWebWrapper(wrapperPort, process.env);
  try {
    const response = await pollHealth(wrapperPort, wrapper, 90_000);
    assert(response.status === 200, "the web wrapper serves /api/health");
    wrapper.child.kill("SIGTERM");
    const exitCode = await waitForExit(wrapper.child, 20_000);
    assert(exitCode === 0, "the web wrapper exits 0 on SIGTERM");
    assert(/web stopped/.test(wrapper.output()), "the web wrapper logs a structured shutdown line");
    assert(/"level":"info"/.test(wrapper.output()), "web lifecycle logs are structured JSON");
  } finally {
    await stopServer(wrapper);
  }

  console.log("invalid configuration aborts boot");
  const bad = startServer(badPort, { ...process.env, DATABASE_URL: "" });
  const badCode = await waitForExit(bad.child, 60_000);
  await stopServer(bad);
  assert(badCode !== null, "the server exits instead of running with an invalid DATABASE_URL");
  assert(
    /Invalid server configuration/.test(bad.output()) && /DATABASE_URL/.test(bad.output()),
    "the boot failure names the invalid configuration without echoing a secret",
  );

  console.log(`\n${passed} passed, ${failed} failed`);
  return failed === 0;
}

main()
  .then((ok) => process.exit(ok ? 0 : 1))
  .catch((error) => {
    console.error(`\n✗ ${error instanceof Error ? error.message : error}`);
    process.exit(1);
  });
