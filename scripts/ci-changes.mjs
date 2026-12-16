#!/usr/bin/env node
/**
 * Classifies changed repository paths for the heavy CI jobs (#362).
 *
 * The quality and integration lanes run on every change. The Docker image build
 * and the fixture-mode browser acceptance journey are slow, so they run only when
 * a change could affect them (or when a pull request carries the matching
 * `run-containers` / `run-acceptance` label; the workflow reads labels directly).
 *
 * Usage:
 *
 *   git diff --name-only origin/main...HEAD | node scripts/ci-changes.mjs
 *
 * The output is `key=true|false` lines suitable for `$GITHUB_OUTPUT`.
 */

import fs from "node:fs";
import { pathToFileURL } from "node:url";

/** Paths that can change what the container image builds or runs. */
const CONTAINER_PATTERNS = [
  /^src\//,
  /^public\//,
  /^workers\//,
  /^scripts\/(?!test-)/,
  /^data\//,
  /^questions\//,
  /^drizzle\//,
  /^infra\//,
  /^\.github\/workflows\/ci\.yml$/,
  /^next\.config\.ts$/,
  /^tailwind\.config\.ts$/,
  /^postcss\.config\.js$/,
  /^tsconfig\.json$/,
  /^package\.json$/,
  /^package-lock\.json$/,
  /^next-env\.d\.ts$/,
  /^drizzle\.config\.ts$/,
  /^\.dockerignore$/,
];

/** Paths that can change the container image or the browser acceptance suite. */
const ACCEPTANCE_PATTERNS = [
  ...CONTAINER_PATTERNS,
  /^e2e\//,
  /^playwright\.config\.ts$/,
];

function normalise(path) {
  return path.replace(/^\.\//, "").trim();
}

function matches(patterns, path) {
  return patterns.some((pattern) => pattern.test(path));
}

/**
 * Returns whether the container and acceptance jobs need to run for a list of
 * repository-relative changed paths.
 */
export function classifyChangedPaths(paths) {
  const changed = paths.map(normalise).filter(Boolean);
  return {
    containers: changed.some((path) => matches(CONTAINER_PATTERNS, path)),
    acceptance: changed.some((path) => matches(ACCEPTANCE_PATTERNS, path)),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const input = fs.readFileSync(0, "utf8");
  const { containers, acceptance } = classifyChangedPaths(input.split("\n"));
  // `containers` gates the container stack health check; the workflow also runs
  // the shared image build when `acceptance` is true, since acceptance loads it.
  console.log(`containers=${containers}`);
  console.log(`acceptance=${acceptance}`);
}
