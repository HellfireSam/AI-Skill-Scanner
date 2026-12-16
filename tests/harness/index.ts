/**
 * The one test harness every suite crosses.
 *
 * A suite file imports its assertions and lifecycle from here, asks for the
 * database it needs, and reads as a scenario rather than as plumbing. The
 * implementation is deliberately split into small internal modules (`assertions`,
 * `lifecycle`, `database`, `env`, `async`, `http`); only this file is the
 * interface a suite should import.
 *
 * The harness sits on Node 24's built-in `node:test`, so filtering, watch mode,
 * per-test timeouts and the reporter come from the runtime, not a dependency.
 * Converted suites declare their scenarios with `case()` (exported under the
 * reserved-word alias, so suites import `case as testCase`); each case is a
 * nested `node:test` subtest with its own name, timeout and failure result.
 */

export { AssertionFailure, assert, close, equal, matches, rejects, throws } from "./assertions";
export {
  registerCase as case,
  suite,
  closeHarnessResources,
  DEFAULT_SUITE_TIMEOUT_MS,
} from "./lifecycle";
export type { CaseOptions, SuiteOptions } from "./lifecycle";
export { database, rebaselineCertificate, resetTestDatabase, resolveTestDatabaseUrl } from "./database";
export type { SeedProfile, TestDatabase } from "./database";
export { withEnv, withEnvAsync } from "./env";
export { makeClock, sleep, waitFor } from "./async";
export type { TestClock, WaitForOptions } from "./async";
export { TEST_BASE_URL, jsonBody, request, sessionCookie } from "./http";
export type { RequestOptions } from "./http";
export { renderToStaticMarkup } from "./render";
export { startStubProvider } from "./stub-provider";
export type { StubProvider, StubProviderOptions, StubProviderReply, StubProviderRequest } from "./stub-provider";
