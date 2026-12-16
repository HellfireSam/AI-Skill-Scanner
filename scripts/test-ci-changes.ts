/**
 * Heavy CI job gating (#362): pure path classification for the container image
 * and browser acceptance jobs.
 *
 * No database, browser or network: this pins which repository changes force the
 * shared Docker image build, the container stack health check and the fixture-mode
 * Playwright acceptance journey.
 *
 * Run with: npm run test:ci-changes
 */

import { case as testCase, equal, suite } from "../tests/harness/index";
import { classifyChangedPaths } from "./ci-changes.mjs";

suite("ci-changes", () => {
  testCase("Documentation and harness changes stay cheap; e2e runs acceptance", () => {
    for (const path of [
      "README.md",
      "docs/testing.md",
      "tests/registry.ts",
      "scripts/test-workspace.ts",
      "e2e/pilot.spec.ts",
      "playwright.config.ts",
    ]) {
      const classified = classifyChangedPaths([path]);
      equal(classified.containers, false, `${path} does not rebuild the container image`);
    }
    equal(classifyChangedPaths(["README.md"]).acceptance, false, "a docs-only change skips acceptance");
    equal(classifyChangedPaths(["tests/registry.ts"]).acceptance, false, "a harness-only change skips acceptance");
    equal(classifyChangedPaths(["scripts/test-workspace.ts"]).acceptance, false, "a test-script change skips acceptance");
    equal(classifyChangedPaths(["e2e/pilot.spec.ts"]).acceptance, true, "an e2e change runs acceptance");
    equal(
      classifyChangedPaths(["playwright.config.ts"]).acceptance,
      true,
      "a Playwright config change runs acceptance",
    );
  });

  testCase("App, container and acceptance inputs rebuild and run the heavy jobs", () => {
    for (const path of [
      "src/lib/env.ts",
      "public/fonts/README.md",
      "workers/judge/main.py",
      "scripts/web.ts",
      "data/provider-fixtures/acceptance.json",
      "questions/operations-fix-prioritisation-evidence/rubric.json",
      "drizzle/0001-anything.sql",
      "infra/Dockerfile",
      "infra/compose.yml",
      "package.json",
      "package-lock.json",
      "next.config.ts",
      "tailwind.config.ts",
      "postcss.config.js",
      "tsconfig.json",
      ".github/workflows/ci.yml",
    ]) {
      const classified = classifyChangedPaths([path]);
      equal(classified.containers, true, `${path} rebuilds the container image`);
      equal(classified.acceptance, true, `${path} runs acceptance`);
    }
  });

  testCase("Paths normalise and an empty change set skips both", () => {
    equal(classifyChangedPaths([]).containers, false, "an empty change set skips the image build");
    equal(classifyChangedPaths([]).acceptance, false, "an empty change set skips acceptance");
    const dotRelative = classifyChangedPaths(["./src/lib/env.ts"]);
    equal(dotRelative.containers, true, "a ./-prefixed source path still counts");
    equal(dotRelative.acceptance, true, "a ./-prefixed source path still counts for acceptance");
  });
});
