/**
 * G4 — HTTP-boundary isolation and abuse resistance (ticket #25).
 *
 * Invokes the real route handlers in-process over real Postgres with real signed
 * Auth.js session cookies and proves, route by route:
 *
 * - **CSRF** — every state-changing route refuses a cross-site Origin and a
 *   missing Origin with `403 CSRF_FAILED`, accepts the configured same-origin
 *   Origin, and trusts the browser's `Sec-Fetch-Site` signal; GET routes are
 *   unaffected.
 * - **Rate limiting** — a per-user sliding window returns `429 RATE_LIMITED` with
 *   a `Retry-After` once the limit is exceeded, other users are unaffected, and
 *   safe (GET) requests are never counted.
 * - **Authentication and roles** — every session, upload, evidence and admin
 *   route returns `401 UNAUTHENTICATED` without a cookie and `403 FORBIDDEN` for
 *   the wrong role; an employee cannot act on a colleague's Session or start a
 *   Preview Session.
 * - **Organization scope** — another tenant's Session, Question or Artifact is a
 *   `404` indistinguishable from a missing record on reads, writes, uploads and
 *   validation triggers.
 * - **One error contract** — every failure is `{ ok: false, code, error }` with a
 *   consistent code→status mapping (`INVALID_INPUT`, `NOT_READY`, `SESSION_ACTIVE`,
 *   `ATTEMPT_LIMIT_REACHED`, `GUARDRAIL_BLOCKED`, `RATE_LIMITED`, `*_NOT_FOUND`,
 *   `CSRF_FAILED`, `UNAUTHENTICATED`, `FORBIDDEN`).
 *
 * The database is reset with `DROP SCHEMA public CASCADE`, so the target database
 * name must end in `_test`. No provider key, network, Python or sleeping is used.
 *
 * Run with: npm run test:security
 */
import { eq } from "drizzle-orm";
import fs from "node:fs";
import path from "node:path";
import { closeDb, getDb } from "../src/lib/db/client";
import { functions, organizations } from "../src/lib/db/schema";
import * as engine from "../src/lib/engine";
import { getSessionAccess, getSessionReport, startSession } from "../src/lib/engine";
import { SessionEngineError } from "../src/lib/engine/types";
import { canReadSession, sessionErrorResponse } from "../src/lib/engine/http";
import { POST as startSessionRoute } from "../src/app/api/sessions/route";
import { GET as readSessionRoute } from "../src/app/api/sessions/[id]/route";
import { POST as submitTurnRoute } from "../src/app/api/sessions/[id]/turns/route";
import { POST as finishSessionRoute } from "../src/app/api/sessions/[id]/finish/route";
import { POST as interruptSessionRoute } from "../src/app/api/sessions/[id]/interrupt/route";
import { GET as listArtifactsRoute, POST as uploadRoute } from "../src/app/api/sessions/[id]/artifacts/route";
import { POST as turnInputUploadRoute } from "../src/app/api/sessions/[id]/turn-inputs/route";
import { GET as readEventsRoute } from "../src/app/api/sessions/[id]/events/route";
import { GET as downloadRoute } from "../src/app/api/artifacts/[id]/download/route";
import { POST as createQuestionRoute } from "../src/app/api/questions/route";
import { PATCH as patchQuestionRoute, DELETE as deleteQuestionRoute } from "../src/app/api/questions/[key]/route";
import { POST as validateRoute, GET as validationStatusRoute } from "../src/app/api/questions/[key]/validate/route";
import { POST as createEmployeeRoute } from "../src/app/api/admin/employees/route";
import { POST as exchangeInviteRoute } from "../src/app/api/invite/[token]/route";
import { GET as configurationRegisterRoute } from "../src/app/api/admin/configuration/route";
import { GET as platformRecordRoute } from "../src/app/api/admin/platform/route";
import { PUT as saveConfigurationRoute } from "../src/app/api/admin/questions/[key]/configuration/route";
import { POST as rollbackConfigurationRoute } from "../src/app/api/admin/questions/[key]/configuration/rollback/route";
import { GET as sessionRoute } from "../src/app/api/session/route";
import { createArtifactDownloadUrl } from "../src/lib/artifact-url";
import {
  authenticateUser,
  createEmployeeAccount,
  exchangeInvite,
  listEmployeeAccountStatuses,
  type AuthIdentity,
} from "../src/lib/auth/identity";
import { createSessionCookie } from "../src/lib/auth/session";
import { resetRateLimitBuckets } from "../src/lib/rate-limit";
import {
  createQuestion,
  getQuestionByKey,
  insertDepartment,
  insertEmployee,
  listDepartments,
  listEmployees,
  listFunctions,
} from "../src/lib/repository";
import { defaultWeights } from "../src/lib/question-config";
import { DEFAULT_SEED_ADMIN_EMAIL, DEFAULT_SEED_ADMIN_PASSWORD } from "../src/lib/seed";
import { suite, assert, equal, database } from "../tests/harness/index";
import { EMPLOYEE_ACCOUNT_ACTIONS } from "../src/components/config/employee-account-actions";
import { runAuthTenancyScenario } from "../tests/scenarios/auth-tenancy";

suite("security", async () => {


const BASE = "http://127.0.0.1:3100";
const APP_ORIGIN = BASE;
const EVIL_ORIGIN = "https://evil.example";

async function body<T = Record<string, unknown>>(response: Response): Promise<T> {
  return (await response.json().catch(() => ({}))) as T;
}

interface ErrorContract {
  ok: false;
  code: string;
  error: string;
}

function isErrorContract(payload: unknown): payload is ErrorContract {
  if (typeof payload !== "object" || payload === null) return false;
  const record = payload as Record<string, unknown>;
  return (
    record.ok === false &&
    typeof record.code === "string" &&
    record.code.length > 0 &&
    typeof record.error === "string" &&
    record.error.length > 0
  );
}

/** The path segment after "/invite/" in a one-time invite URL. */
function inviteTokenOf(url: string): string {
  return new URL(url).pathname.split("/").filter(Boolean).pop() ?? "";
}

interface RouteCase {
  name: string;
  method: string;
  path: string;
  /** True when the route is anonymous (no session cookie needed). */
  anonymous?: boolean;
  invoke: (request: Request) => Promise<Response>;
}

const mutatingRoutes: RouteCase[] = [
  {
    name: "POST /api/sessions",
    method: "POST",
    path: "/api/sessions",
    invoke: (request) => startSessionRoute(request),
  },
  {
    name: "POST /api/sessions/:id/turns",
    method: "POST",
    path: "/api/sessions/1/turns",
    invoke: (request) => submitTurnRoute(request, { params: Promise.resolve({ id: "1" }) }),
  },
  {
    name: "POST /api/sessions/:id/finish",
    method: "POST",
    path: "/api/sessions/1/finish",
    invoke: (request) => finishSessionRoute(request, { params: Promise.resolve({ id: "1" }) }),
  },
  {
    name: "POST /api/sessions/:id/artifacts (upload)",
    method: "POST",
    path: "/api/sessions/1/artifacts",
    invoke: (request) => uploadRoute(request, { params: Promise.resolve({ id: "1" }) }),
  },
  {
    name: "POST /api/sessions/:id/turn-inputs (upload)",
    method: "POST",
    path: "/api/sessions/1/turn-inputs",
    invoke: (request) => turnInputUploadRoute(request, { params: Promise.resolve({ id: "1" }) }),
  },
  {
    name: "POST /api/questions",
    method: "POST",
    path: "/api/questions",
    invoke: (request) => createQuestionRoute(request),
  },
  {
    name: "PATCH /api/questions/:key",
    method: "PATCH",
    path: "/api/questions/security-probe",
    invoke: (request) => patchQuestionRoute(request, { params: Promise.resolve({ key: "security-probe" }) }),
  },
  {
    name: "DELETE /api/questions/:key",
    method: "DELETE",
    path: "/api/questions/security-probe",
    invoke: (request) => deleteQuestionRoute(request, { params: Promise.resolve({ key: "security-probe" }) }),
  },
  {
    name: "POST /api/questions/:key/validate",
    method: "POST",
    path: "/api/questions/security-probe/validate",
    invoke: (request) => validateRoute(request, { params: Promise.resolve({ key: "security-probe" }) }),
  },
  {
    name: "PUT /api/admin/questions/:key/configuration",
    method: "PUT",
    path: "/api/admin/questions/security-probe/configuration",
    invoke: (request) =>
      saveConfigurationRoute(request, { params: Promise.resolve({ key: "security-probe" }) }),
  },
  {
    name: "POST /api/admin/questions/:key/configuration/rollback",
    method: "POST",
    path: "/api/admin/questions/security-probe/configuration/rollback",
    invoke: (request) =>
      rollbackConfigurationRoute(request, { params: Promise.resolve({ key: "security-probe" }) }),
  },
  {
    name: "POST /api/admin/employees",
    method: "POST",
    path: "/api/admin/employees",
    invoke: (request) => createEmployeeRoute(request),
  },
  {
    name: "POST /api/invite/:token",
    method: "POST",
    path: "/api/invite/security-probe",
    anonymous: true,
    invoke: (request) => exchangeInviteRoute(request, { params: Promise.resolve({ token: "security-probe" }) }),
  },
  // Appended after the existing cases so the route indexes the specific
  // ownership assertions use stay stable.
  {
    name: "POST /api/sessions/:id/interrupt",
    method: "POST",
    path: "/api/sessions/1/interrupt",
    invoke: (request) => interruptSessionRoute(request, { params: Promise.resolve({ id: "1" }) }),
  },
];

/** Named lookup so the ownership/contract assertions never depend on array order. */
function routeCase(path: string): RouteCase {
  const route = mutatingRoutes.find((candidate) => candidate.path === path);
  if (!route) throw new Error(`The mutating route table has no ${path} case.`);
  return route;
}

const startSessionCase = routeCase("/api/sessions");
const submitTurnCase = routeCase("/api/sessions/1/turns");
const createQuestionCase = routeCase("/api/questions");
const createEmployeeCase = routeCase("/api/admin/employees");

/** Builds a mutating request with an explicit browser-origin signal (or none). */
function mutationRequest(
  route: RouteCase,
  options: {
    cookie?: string | null;
    origin?: string | null;
    fetchSite?: string | null;
    jsonBody?: unknown;
  } = {},
): Request {
  const headers: Record<string, string> = {};
  if (options.cookie) headers.cookie = options.cookie;
  if (options.origin !== null && options.origin !== undefined) headers.origin = options.origin;
  if (options.fetchSite !== null && options.fetchSite !== undefined) headers["sec-fetch-site"] = options.fetchSite;
  const isUpload = route.path.endsWith("/artifacts") || route.path.endsWith("/turn-inputs");
  const hasBody = route.method !== "DELETE" && !isUpload;
  if (hasBody) headers["content-type"] = "application/json";
  return new Request(`${BASE}${route.path}`, {
    method: route.method,
    headers,
    body: hasBody ? JSON.stringify(options.jsonBody ?? {}) : undefined,
  });
}

function getRequest(cookie: string | null, path: string, origin: string | null = null): Request {
  const headers: Record<string, string> = {};
  if (cookie) headers.cookie = cookie;
  if (origin) headers.origin = origin;
  return new Request(`${BASE}${path}`, { method: "GET", headers });
}

async function createExaminee(
  organizationId: number,
  createdByUserId: number,
  functionId: number,
  name: string,
  email: string,
): Promise<AuthIdentity> {
  const account = await createEmployeeAccount(
    { organizationId, createdByUserId, name, email, functionId, jobTitle: "Consultant" },
    BASE,
    72,
  );
  const exchanged = await exchangeInvite(account.inviteToken, "employee-password-1");
  if (!exchanged.ok) throw new Error(`Could not exchange the invite: ${exchanged.code}`);
  return exchanged.identity;
}

async function main(): Promise<void> {
  console.log("G4 security and isolation test (ticket #25)");
  process.env.OPERATOR_CONSOLE_ENABLED = "true";
  const { databaseName, summary } = await database("legacy");
  console.log(`Test database "${databaseName}"\n`);

  // Keep the default window generous for the bulk of the suite; the rate-limit
  // section lowers it deliberately.
  process.env.RATE_LIMIT_MUTATIONS_PER_MINUTE = "10000";
  process.env.RATE_LIMIT_WINDOW_SECONDS = "60";
  resetRateLimitBuckets();
  const organizationId = summary.organization.id;
  const admin = (await authenticateUser(DEFAULT_SEED_ADMIN_EMAIL, DEFAULT_SEED_ADMIN_PASSWORD)) as AuthIdentity;
  const adminCookie = (await createSessionCookie(admin)).header;
  const functions = await listFunctions(organizationId);
  const itFunctionId = functions.find((entry) => entry.slug === "it")?.id;
  if (!itFunctionId) throw new Error("The seeded IT Function is missing.");
  const mcQuestion = await getQuestionByKey(organizationId, "it-json-incident-extraction");
  if (!mcQuestion) throw new Error("The seeded Multiple Choice Question is missing.");
  const correctOptionIds = mcQuestion.options.filter((option) => option.isCorrect).map((option) => option.id);

  const employee = await createExaminee(
    organizationId,
    admin.userId,
    itFunctionId,
    "Security Employee",
    "security.employee@hk.pwc.com",
  );
  const employeeCookie = (await createSessionCookie(employee)).header;

  console.log("CSRF: every mutating route refuses cross-site and origin-less requests");
  for (const route of mutatingRoutes) {
    const cookie = route.anonymous ? null : adminCookie;
    const crossSite = await route.invoke(mutationRequest(route, { cookie, origin: EVIL_ORIGIN }));
    const crossSiteBody = await body(crossSite);
    assert(
      crossSite.status === 403 && crossSiteBody.code === "CSRF_FAILED",
      `${route.name} refuses a cross-site Origin with 403 CSRF_FAILED`,
    );
    assert(isErrorContract(crossSiteBody), `${route.name} CSRF refusal uses the { ok, code, error } contract`);
    const noOrigin = await route.invoke(mutationRequest(route, { cookie, origin: null }));
    const noOriginBody = await body(noOrigin);
    assert(
      noOrigin.status === 403 && noOriginBody.code === "CSRF_FAILED",
      `${route.name} refuses a missing Origin with 403 CSRF_FAILED`,
    );
    const sameOrigin = await route.invoke(mutationRequest(route, { cookie, origin: APP_ORIGIN }));
    const sameOriginBody = await body(sameOrigin);
    assert(
      (sameOriginBody as { code?: string }).code !== "CSRF_FAILED",
      `${route.name} accepts the configured same-origin Origin`,
    );
  }

  const sessionsCrossSite = await startSessionRoute(
    mutationRequest(startSessionCase, { cookie: adminCookie, fetchSite: "same-origin", origin: null }),
  );
  const sessionsCrossSiteBody = await body(sessionsCrossSite);
  assert(
    (sessionsCrossSiteBody as { code?: string }).code !== "CSRF_FAILED",
    "a browser Sec-Fetch-Site: same-origin signal is trusted without an Origin header",
  );
  const forgedFetchSite = await startSessionRoute(
    mutationRequest(startSessionCase, { cookie: adminCookie, fetchSite: "cross-site", origin: APP_ORIGIN }),
  );
  const forgedFetchSiteBody = await body(forgedFetchSite);
  assert(
    forgedFetchSite.status === 403 && forgedFetchSiteBody.code === "CSRF_FAILED",
    "a Sec-Fetch-Site: cross-site signal is refused even when the Origin looks right",
  );
  const safeRead = await sessionRoute(getRequest(adminCookie, "/api/session"));
  assert(safeRead.status === 200, "a GET request needs no CSRF Origin header");
  const hostOrigin = await startSessionRoute(
    new Request("http://localhost:3100/api/sessions", {
      method: "POST",
      headers: { cookie: adminCookie, origin: "http://localhost:3100", "content-type": "application/json" },
      body: JSON.stringify({}),
    }),
  );
  assert(
    ((await body(hostOrigin)) as { code?: string }).code !== "CSRF_FAILED",
    "an Origin matching the addressed host is same-origin even when AUTH_URL names another loopback host",
  );
  const crossHost = await startSessionRoute(
    new Request("http://localhost:3100/api/sessions", {
      method: "POST",
      headers: { cookie: adminCookie, origin: EVIL_ORIGIN, "content-type": "application/json" },
      body: JSON.stringify({}),
    }),
  );
  assert(
    ((await body(crossHost)) as { code?: string }).code === "CSRF_FAILED",
    "a foreign Origin is still refused when the request host differs from AUTH_URL",
  );

  console.log("Authentication: every protected route is 401 without a cookie");
  const protectedGets = [
    { name: "GET /api/session", path: "/api/session", invoke: () => sessionRoute(getRequest(null, "/api/session")) },
    {
      name: "GET /api/sessions/:id",
      path: "/api/sessions/1",
      invoke: () => readSessionRoute(getRequest(null, "/api/sessions/1"), { params: Promise.resolve({ id: "1" }) }),
    },
    {
      name: "GET /api/sessions/:id/events",
      path: "/api/sessions/1/events",
      invoke: () => readEventsRoute(getRequest(null, "/api/sessions/1/events"), { params: Promise.resolve({ id: "1" }) }),
    },
    {
      name: "GET /api/sessions/:id/artifacts",
      path: "/api/sessions/1/artifacts",
      invoke: () =>
        listArtifactsRoute(getRequest(null, "/api/sessions/1/artifacts"), { params: Promise.resolve({ id: "1" }) }),
    },
    {
      name: "GET /api/questions/:key/validate",
      path: "/api/questions/security-probe/validate",
      invoke: () =>
        validationStatusRoute(getRequest(null, "/api/questions/security-probe/validate"), {
          params: Promise.resolve({ key: "security-probe" }),
        }),
    },
  ];
  for (const route of protectedGets) {
    const response = await route.invoke();
    const payload = await body(response);
    assert(response.status === 401 && payload.code === "UNAUTHENTICATED", `${route.name} is 401 without a cookie`);
  }
  for (const route of mutatingRoutes) {
    if (route.anonymous) continue;
    const response = await route.invoke(mutationRequest(route, { cookie: null, origin: APP_ORIGIN }));
    const payload = await body(response);
    assert(response.status === 401 && payload.code === "UNAUTHENTICATED", `${route.name} is 401 without a cookie`);
  }

  console.log("Roles: an employee cannot perform admin actions or start a Preview");
  const adminOnlyRoutes: RouteCase[] = mutatingRoutes.filter((route) =>
    [
      "/api/questions",
      "/api/questions/security-probe",
      "/api/questions/security-probe/validate",
      "/api/admin/questions/security-probe/configuration",
      "/api/admin/questions/security-probe/configuration/rollback",
      "/api/admin/employees",
    ].some(
      (path) => route.path === path,
    ),
  );
  for (const route of adminOnlyRoutes) {
    const response = await route.invoke(mutationRequest(route, { cookie: employeeCookie, origin: APP_ORIGIN }));
    const payload = await body(response);
    assert(response.status === 403 && payload.code === "FORBIDDEN", `${route.name} is 403 for an employee`);
  }
  const employeeAdminRead = await validationStatusRoute(getRequest(employeeCookie, "/api/questions/x/validate"), {
    params: Promise.resolve({ key: "x" }),
  });
  assert(employeeAdminRead.status === 403, "an employee cannot read the admin Validation status route");
  const employeePreview = await startSessionRoute(
    mutationRequest(startSessionCase, {
      cookie: employeeCookie,
      origin: APP_ORIGIN,
      jsonBody: { questionKey: mcQuestion.key, origin: "preview" },
    }),
  );
  assert(employeePreview.status === 403, "an employee cannot start a Preview Session");

  console.log("Operator console: the deployment flag, admin role and masked Platform record");
  // The read-only Settings pages are hidden behind a default-off flag at the pilot
  // (#120): the retained operator surfaces need both flags explicitly turned on.
  process.env.SETTINGS_PAGES_ENABLED = "true";
  const operatorGets: { name: string; path: string; invoke: () => Promise<Response> }[] = [
    {
      name: "GET /api/admin/configuration",
      path: "/api/admin/configuration",
      invoke: () => configurationRegisterRoute(getRequest(adminCookie, "/api/admin/configuration")),
    },
    {
      name: "GET /api/admin/platform",
      path: "/api/admin/platform",
      invoke: () => platformRecordRoute(getRequest(adminCookie, "/api/admin/platform")),
    },
  ];
  for (const route of operatorGets) {
    const response = await route.invoke();
    assert(response.status === 200, `${route.name} is readable by an admin`);
  }
  for (const route of operatorGets) {
    const response = route.path === "/api/admin/configuration"
      ? await configurationRegisterRoute(getRequest(null, route.path))
      : await platformRecordRoute(getRequest(null, route.path));
    assert(response.status === 401, `${route.name} is 401 without a cookie`);
    const employeeResponse = route.path === "/api/admin/configuration"
      ? await configurationRegisterRoute(getRequest(employeeCookie, route.path))
      : await platformRecordRoute(getRequest(employeeCookie, route.path));
    assert(employeeResponse.status === 403, `${route.name} is 403 for an employee`);
  }
  const platformResponse = await platformRecordRoute(getRequest(adminCookie, "/api/admin/platform"));
  const platformText = JSON.stringify(await body(platformResponse));
  const secretsToMask = [process.env.LLM_API_KEY, process.env.AUTH_SECRET, process.env.S3_SECRET_ACCESS_KEY].filter(
    (value): value is string => typeof value === "string" && value.length >= 8,
  );
  assert(secretsToMask.length > 0, "the test environment has a secret value to prove masking");
  assert(
    secretsToMask.every((secret) => !platformText.includes(secret)),
    "the Platform record API never returns a secret value",
  );
  assert(platformText.includes('"configured"'), "the Platform record reports configured secrets by status only");
  process.env.OPERATOR_CONSOLE_ENABLED = "false";
  const disabledRegister = await configurationRegisterRoute(getRequest(adminCookie, "/api/admin/configuration"));
  const disabledPlatform = await platformRecordRoute(getRequest(adminCookie, "/api/admin/platform"));
  process.env.OPERATOR_CONSOLE_ENABLED = "true";
  assert(disabledRegister.status === 404, "the configuration register 404s when the operator flag is off");
  assert(disabledPlatform.status === 404, "the Platform record 404s when the operator flag is off");

  // The new default-off Settings flag hides the same surfaces even when the
  // operator console itself is enabled (#120).
  delete process.env.SETTINGS_PAGES_ENABLED;
  const hiddenRegister = await configurationRegisterRoute(getRequest(adminCookie, "/api/admin/configuration"));
  const hiddenPlatform = await platformRecordRoute(getRequest(adminCookie, "/api/admin/platform"));
  process.env.SETTINGS_PAGES_ENABLED = "true";
  assert(hiddenRegister.status === 404, "the configuration register 404s when the Settings flag is off");
  assert(hiddenPlatform.status === 404, "the Platform record 404s when the Settings flag is off");

  console.log("Ownership: another employee cannot read or act on a colleague's Session");
  const ownStart = await startSessionRoute(
    mutationRequest(startSessionCase, { cookie: employeeCookie, origin: APP_ORIGIN, jsonBody: { questionKey: mcQuestion.key } }),
  );
  const ownStartBody = await body<{ session: { id: number } }>(ownStart);
  assert(ownStart.status === 201, "the employee starts their own Session");
  const colleague = await createExaminee(
    organizationId,
    admin.userId,
    itFunctionId,
    "Colleague Employee",
    "security.colleague@hk.pwc.com",
  );
  const colleagueCookie = (await createSessionCookie(colleague)).header;
  const colleagueRead = await readSessionRoute(getRequest(colleagueCookie, `/api/sessions/${ownStartBody.session.id}`), {
    params: Promise.resolve({ id: String(ownStartBody.session.id) }),
  });
  assert(colleagueRead.status === 403, "a colleague cannot read the Session");
  const colleagueTurn = await submitTurnRoute(
    mutationRequest(submitTurnCase, {
      cookie: colleagueCookie,
      origin: APP_ORIGIN,
      jsonBody: { selectedOptionIds: correctOptionIds },
    }),
    { params: Promise.resolve({ id: String(ownStartBody.session.id) }) },
  );
  assert(colleagueTurn.status === 403, "a colleague cannot submit a Turn on the Session");
  const colleagueFinish = await finishSessionRoute(
    new Request(`${BASE}/api/sessions/${ownStartBody.session.id}/finish`, {
      method: "POST",
      headers: { cookie: colleagueCookie, origin: APP_ORIGIN },
    }),
    { params: Promise.resolve({ id: String(ownStartBody.session.id) }) },
  );
  assert(colleagueFinish.status === 403, "a colleague cannot finish the Session");
  const colleagueUpload = await uploadRoute(
    new Request(`${BASE}/api/sessions/${ownStartBody.session.id}/artifacts`, {
      method: "POST",
      headers: { cookie: colleagueCookie, origin: APP_ORIGIN },
    }),
    { params: Promise.resolve({ id: String(ownStartBody.session.id) }) },
  );
  assert(colleagueUpload.status === 403, "a colleague cannot upload an Artifact to the Session");
  // A colleague's forbidden response never confirms the Session exists any more
  // than a missing id does.
  const missingRead = await readSessionRoute(getRequest(colleagueCookie, "/api/sessions/999999"), {
    params: Promise.resolve({ id: "999999" }),
  });
  const colleagueReadPayload = await body(colleagueRead);
  const missingReadPayload = await body(missingRead);
  assert(
    colleagueRead.status === 403 && missingRead.status === 404,
    "a colleague's Session and a missing Session are distinguishable to an employee (own-record policy)",
  );
  assert(
    isErrorContract(colleagueReadPayload) && isErrorContract(missingReadPayload),
    "both the ownership and not-found refusals use the error contract",
  );

  console.log("Organization scope: another tenant's records are 404 everywhere");
  const otherOrganizationId = await createOtherTenant();
  const otherFunctionId = await otherTenantFunction(otherOrganizationId);
  const otherQuestion = await createQuestion(otherOrganizationId, {
    key: "security-other-tenant-question",
    functionId: otherFunctionId,
    title: "Other tenant question",
    type: "multiple_choice",
    statement: "x",
    desiredAnswer: "y",
    timeLimitSeconds: 60,
    nRuns: 1,
    dimensionWeights: defaultWeights("multiple_choice"),
    fields: [],
    options: [
      { label: "A", text: "yes", isCorrect: true },
      { label: "B", text: "no", isCorrect: false },
    ],
  });
  const otherSession = await startSession(otherOrganizationId, {
    questionKey: otherQuestion.key,
    origin: "preview",
  });
  const crossRead = await readSessionRoute(getRequest(adminCookie, `/api/sessions/${otherSession.id}`), {
    params: Promise.resolve({ id: String(otherSession.id) }),
  });
  const crossReadBody = await body(crossRead);
  assert(crossRead.status === 404 && crossReadBody.code === "SESSION_NOT_FOUND", "another tenant's Session read is 404");
  const crossEvents = await readEventsRoute(getRequest(adminCookie, `/api/sessions/${otherSession.id}/events`), {
    params: Promise.resolve({ id: String(otherSession.id) }),
  });
  assert(crossEvents.status === 404, "another tenant's Event stream is 404");
  const crossArtifacts = await listArtifactsRoute(
    getRequest(adminCookie, `/api/sessions/${otherSession.id}/artifacts`),
    { params: Promise.resolve({ id: String(otherSession.id) }) },
  );
  assert(crossArtifacts.status === 404, "another tenant's Artifact list is 404");
  const crossUpload = await uploadRoute(
    new Request(`${BASE}/api/sessions/${otherSession.id}/artifacts`, {
      method: "POST",
      headers: { cookie: adminCookie, origin: APP_ORIGIN },
    }),
    { params: Promise.resolve({ id: String(otherSession.id) }) },
  );
  assert(crossUpload.status === 404, "another tenant's Session refuses an upload with 404");
  const crossFinish = await finishSessionRoute(
    new Request(`${BASE}/api/sessions/${otherSession.id}/finish`, {
      method: "POST",
      headers: { cookie: adminCookie, origin: APP_ORIGIN },
    }),
    { params: Promise.resolve({ id: String(otherSession.id) }) },
  );
  assert(crossFinish.status === 404, "another tenant's Session refuses a finish with 404");
  const crossQuestionStart = await startSessionRoute(
    mutationRequest(startSessionCase, {
      cookie: adminCookie,
      origin: APP_ORIGIN,
      jsonBody: { questionKey: otherQuestion.key },
    }),
  );
  const crossQuestionStartBody = await body(crossQuestionStart);
  assert(
    crossQuestionStart.status === 404 && crossQuestionStartBody.code === "QUESTION_NOT_FOUND",
    "another tenant's Question is 404 for a Session start",
  );
  const crossPatch = await patchQuestionRoute(
    new Request(`${BASE}/api/questions/${otherQuestion.key}`, {
      method: "PATCH",
      headers: { cookie: adminCookie, origin: APP_ORIGIN, "content-type": "application/json" },
      body: JSON.stringify({ archived: true }),
    }),
    { params: Promise.resolve({ key: otherQuestion.key }) },
  );
  const crossDelete = await deleteQuestionRoute(
    new Request(`${BASE}/api/questions/${otherQuestion.key}`, {
      method: "DELETE",
      headers: { cookie: adminCookie, origin: APP_ORIGIN },
    }),
    { params: Promise.resolve({ key: otherQuestion.key }) },
  );
  const missingPatch = await patchQuestionRoute(
    new Request(`${BASE}/api/questions/security-missing-question`, {
      method: "PATCH",
      headers: { cookie: adminCookie, origin: APP_ORIGIN, "content-type": "application/json" },
      body: JSON.stringify({ archived: true }),
    }),
    { params: Promise.resolve({ key: "security-missing-question" }) },
  );
  const crossPatchBody = await body(crossPatch);
  const missingPatchBody = await body(missingPatch);
  assert(crossPatch.status === 404 && crossPatchBody.code === "QUESTION_NOT_FOUND", "another tenant's Question PATCH is 404");
  assert(crossDelete.status === 404, "another tenant's Question DELETE is 404");
  equal(crossPatchBody, missingPatchBody, "a cross-tenant Question is byte-identical to a missing Question");
  const crossValidate = await validateRoute(
    new Request(`${BASE}/api/questions/${otherQuestion.key}/validate`, {
      method: "POST",
      headers: { cookie: adminCookie, origin: APP_ORIGIN },
    }),
    { params: Promise.resolve({ key: otherQuestion.key }) },
  );
  assert(crossValidate.status === 404, "another tenant's Question cannot be validated (404)");
  const crossConfiguration = await saveConfigurationRoute(
    new Request(`${BASE}/api/admin/questions/${otherQuestion.key}/configuration`, {
      method: "PUT",
      headers: { cookie: adminCookie, origin: APP_ORIGIN, "content-type": "application/json" },
      body: JSON.stringify({ question: {}, configuration: null }),
    }),
    { params: Promise.resolve({ key: otherQuestion.key }) },
  );
  assert(crossConfiguration.status === 404, "another tenant's Question cannot be configured (404)");
  const crossRollback = await rollbackConfigurationRoute(
    new Request(`${BASE}/api/admin/questions/${otherQuestion.key}/configuration/rollback`, {
      method: "POST",
      headers: { cookie: adminCookie, origin: APP_ORIGIN, "content-type": "application/json" },
      body: JSON.stringify({ version: 1 }),
    }),
    { params: Promise.resolve({ key: otherQuestion.key }) },
  );
  assert(crossRollback.status === 404, "another tenant's Question cannot be rolled back (404)");
  const crossEmployee = await createEmployeeRoute(
    mutationRequest(createEmployeeCase, {
      cookie: adminCookie,
      origin: APP_ORIGIN,
      jsonBody: {
        name: "Cross Tenant",
        email: "cross.tenant@hk.pwc.com",
        functionId: otherFunctionId,
        jobTitle: "Consultant",
      },
    }),
  );
  const missingFunction = await createEmployeeRoute(
    mutationRequest(createEmployeeCase, {
      cookie: adminCookie,
      origin: APP_ORIGIN,
      jsonBody: {
        name: "Cross Tenant",
        email: "cross.tenant.2@hk.pwc.com",
        functionId: 999_999,
        jobTitle: "Consultant",
      },
    }),
  );
  const crossEmployeeBody = await body(crossEmployee);
  const missingFunctionBody = await body(missingFunction);
  assert(crossEmployee.status === 404 && crossEmployeeBody.code === "FUNCTION_NOT_FOUND", "a cross-tenant Function invite is 404");
  equal(crossEmployeeBody, missingFunctionBody, "a cross-tenant Function is byte-identical to a missing Function");

  console.log("Provisioning: invite an existing Employee and reissue a pending link (#339)");
  const itDepartment = (await listDepartments(organizationId)).find(
    (department) => department.functionId === itFunctionId,
  );
  if (!itDepartment) throw new Error("The seeded IT Function has no Department.");
  const provisioningEmail = "provisioning.existing@hk.pwc.com";
  const existingEmployeeId = await insertEmployee(
    organizationId,
    "Existing Unactivated Employee",
    provisioningEmail,
    itFunctionId,
    itDepartment.id,
    "Senior Analyst",
  );
  const statusesBeforeInvite = await listEmployeeAccountStatuses(organizationId);
  assert(!statusesBeforeInvite.has(existingEmployeeId), "an Employee with no login has no account status yet");

  const inviteExisting = await createEmployeeRoute(
    mutationRequest(createEmployeeCase, {
      cookie: adminCookie,
      origin: APP_ORIGIN,
      jsonBody: { employeeId: existingEmployeeId },
    }),
  );
  const inviteExistingBody = await body<{
    ok: boolean;
    invite: { employeeId: number; email: string; name: string; url: string; expiresAt: string; reissued: boolean };
  }>(inviteExisting);
  assert(
    inviteExisting.status === 200 && inviteExistingBody.ok,
    "an admin invites an existing Employee with no login yet",
  );
  assert(inviteExistingBody.invite.employeeId === existingEmployeeId, "the invite names the existing Employee row");
  assert(inviteExistingBody.invite.email === provisioningEmail, "the invite is issued to the Employee's email");
  assert(inviteExistingBody.invite.reissued === false, "the first link is not marked as a reissue");
  const firstToken = inviteTokenOf(inviteExistingBody.invite.url);
  assert(firstToken.length > 0, "the invite response carries a link for the existing Employee");
  assert(
    (await authenticateUser(provisioningEmail, "employee-password-1")) === null,
    "the invited existing Employee cannot log in before setting a password",
  );
  assert(
    (await listEmployeeAccountStatuses(organizationId)).get(existingEmployeeId)?.invited === true,
    "the pending account status is visible after the invite",
  );

  // Non-admin and anonymous callers cannot invite or reissue.
  const employeeInviteAttempt = await createEmployeeRoute(
    mutationRequest(createEmployeeCase, {
      cookie: employeeCookie,
      origin: APP_ORIGIN,
      jsonBody: { employeeId: existingEmployeeId },
    }),
  );
  const employeeInviteAttemptBody = await body(employeeInviteAttempt);
  assert(
    employeeInviteAttempt.status === 403 && employeeInviteAttemptBody.code === "FORBIDDEN",
    "an employee cannot invite or reissue an account",
  );
  const anonymousInviteAttempt = await createEmployeeRoute(
    mutationRequest(createEmployeeCase, {
      cookie: null,
      origin: APP_ORIGIN,
      jsonBody: { employeeId: existingEmployeeId },
    }),
  );
  const anonymousInviteAttemptBody = await body(anonymousInviteAttempt);
  assert(
    anonymousInviteAttempt.status === 401 && anonymousInviteAttemptBody.code === "UNAUTHENTICATED",
    "an anonymous caller cannot invite or reissue an account",
  );

  const reissue = await createEmployeeRoute(
    mutationRequest(createEmployeeCase, {
      cookie: adminCookie,
      origin: APP_ORIGIN,
      jsonBody: { employeeId: existingEmployeeId },
    }),
  );
  const reissueBody = await body<{
    ok: boolean;
    invite: { employeeId: number; url: string; reissued: boolean };
  }>(reissue);
  assert(reissue.status === 200 && reissueBody.ok, "an admin reissues a pending Employee's invite link");
  assert(reissueBody.invite.reissued === true, "a reissue is reported as a fresh link");
  const secondToken = inviteTokenOf(reissueBody.invite.url);
  assert(secondToken !== firstToken, "a reissue issues a different one-time token");

  const oldTokenRedemption = await exchangeInviteRoute(
    new Request(`${BASE}/api/invite/${firstToken}`, {
      method: "POST",
      headers: { origin: APP_ORIGIN, "content-type": "application/json" },
      body: JSON.stringify({ password: "employee-password-1" }),
    }),
    { params: Promise.resolve({ token: firstToken }) },
  );
  const oldTokenRedemptionBody = await body(oldTokenRedemption);
  assert(
    oldTokenRedemption.status === 410 && oldTokenRedemptionBody.code === "USED_INVITE",
    "the superseded pending link no longer redeems after a reissue",
  );

  const newTokenRedemption = await exchangeInviteRoute(
    new Request(`${BASE}/api/invite/${secondToken}`, {
      method: "POST",
      headers: { origin: APP_ORIGIN, "content-type": "application/json" },
      body: JSON.stringify({ password: "employee-password-1" }),
    }),
    { params: Promise.resolve({ token: secondToken }) },
  );
  assert(newTokenRedemption.status === 200, "the reissued link works end to end");
  const provisionedIdentity = await authenticateUser(provisioningEmail, "employee-password-1");
  assert(
    provisionedIdentity?.employeeId === existingEmployeeId &&
      provisionedIdentity.role === "employee" &&
      provisionedIdentity.organizationId === organizationId,
    "the existing Employee sets a password and logs in to their own account",
  );
  const reusedNewToken = await exchangeInviteRoute(
    new Request(`${BASE}/api/invite/${secondToken}`, {
      method: "POST",
      headers: { origin: APP_ORIGIN, "content-type": "application/json" },
      body: JSON.stringify({ password: "employee-password-2" }),
    }),
    { params: Promise.resolve({ token: secondToken }) },
  );
  const reusedNewTokenBody = await body(reusedNewToken);
  assert(
    reusedNewToken.status === 410 && reusedNewTokenBody.code === "USED_INVITE",
    "a consumed invite cannot be reused",
  );
  assert(
    (await listEmployeeAccountStatuses(organizationId)).get(existingEmployeeId)?.invited === false,
    "the status becomes active once the invite is redeemed",
  );
  const activeReissue = await createEmployeeRoute(
    mutationRequest(createEmployeeCase, {
      cookie: adminCookie,
      origin: APP_ORIGIN,
      jsonBody: { employeeId: existingEmployeeId },
    }),
  );
  const activeReissueBody = await body(activeReissue);
  assert(
    activeReissue.status === 409 && activeReissueBody.code === "ACCOUNT_EXISTS",
    "an already active Employee cannot be invited or reissued",
  );

  const lapsedAccount = await createEmployeeAccount(
    {
      organizationId,
      createdByUserId: admin.userId,
      name: "Lapsed Invite Probe",
      email: "lapsed.invite@hk.pwc.com",
      functionId: itFunctionId,
      departmentId: itDepartment.id,
      jobTitle: "Analyst",
    },
    BASE,
    -1,
  );
  const lapsedRedemption = await exchangeInviteRoute(
    new Request(`${BASE}/api/invite/${lapsedAccount.inviteToken}`, {
      method: "POST",
      headers: { origin: APP_ORIGIN, "content-type": "application/json" },
      body: JSON.stringify({ password: "employee-password-1" }),
    }),
    { params: Promise.resolve({ token: lapsedAccount.inviteToken }) },
  );
  const lapsedRedemptionBody = await body(lapsedRedemption);
  assert(
    lapsedRedemption.status === 410 && lapsedRedemptionBody.code === "EXPIRED_INVITE",
    "a lapsed invite cannot be redeemed",
  );
  const reissueLapsed = await createEmployeeRoute(
    mutationRequest(createEmployeeCase, {
      cookie: adminCookie,
      origin: APP_ORIGIN,
      jsonBody: { employeeId: lapsedAccount.employeeId },
    }),
  );
  const reissueLapsedBody = await body<{ ok: boolean; invite: { url: string; reissued: boolean } }>(reissueLapsed);
  assert(
    reissueLapsed.status === 200 && reissueLapsedBody.invite.reissued === true,
    "an admin can issue a fresh link for a lapsed pending invite",
  );
  const freshLapsedToken = inviteTokenOf(reissueLapsedBody.invite.url);
  const freshLapsedRedemption = await exchangeInviteRoute(
    new Request(`${BASE}/api/invite/${freshLapsedToken}`, {
      method: "POST",
      headers: { origin: APP_ORIGIN, "content-type": "application/json" },
      body: JSON.stringify({ password: "employee-password-1" }),
    }),
    { params: Promise.resolve({ token: freshLapsedToken }) },
  );
  assert(freshLapsedRedemption.status === 200, "the fresh link for a lapsed invite works");

  // Cross-Organization scoping: another tenant's Employee id is a 404 that is
  // byte-identical to a missing id, and never creates an account in either tenant.
  const otherDepartmentId = await insertDepartment(
    otherOrganizationId,
    otherFunctionId,
    "other-department",
    "Other Department",
    1,
  );
  const otherEmployeeId = await insertEmployee(
    otherOrganizationId,
    "Other Tenant Employee",
    "other.tenant.employee@other.test",
    otherFunctionId,
    otherDepartmentId,
    "Consultant",
  );
  const crossEmployeeInvite = await createEmployeeRoute(
    mutationRequest(createEmployeeCase, {
      cookie: adminCookie,
      origin: APP_ORIGIN,
      jsonBody: { employeeId: otherEmployeeId },
    }),
  );
  const missingEmployeeInvite = await createEmployeeRoute(
    mutationRequest(createEmployeeCase, {
      cookie: adminCookie,
      origin: APP_ORIGIN,
      jsonBody: { employeeId: 999_999 },
    }),
  );
  const crossEmployeeInviteBody = await body(crossEmployeeInvite);
  const missingEmployeeInviteBody = await body(missingEmployeeInvite);
  assert(
    crossEmployeeInvite.status === 404 && crossEmployeeInviteBody.code === "EMPLOYEE_NOT_FOUND",
    "another Organization's Employee cannot be invited",
  );
  equal(
    crossEmployeeInviteBody,
    missingEmployeeInviteBody,
    "a cross-Organization Employee id is byte-identical to a missing Employee id",
  );
  assert(
    (await listEmployeeAccountStatuses(otherOrganizationId)).size === 0,
    "a refused cross-Organization invite creates no account in the other tenant",
  );

  console.log("Provisioning: failed submits return a clear validation error and create nothing");
  const employeesBeforeInvalid = await listEmployees(organizationId);
  const invalidEmployee = await createEmployeeRoute(
    mutationRequest(createEmployeeCase, {
      cookie: adminCookie,
      origin: APP_ORIGIN,
      jsonBody: {
        name: "Missing Job Title",
        email: "no.job.title@hk.pwc.com",
        functionId: itFunctionId,
      },
    }),
  );
  const invalidEmployeeBody = await body(invalidEmployee);
  assert(
    invalidEmployee.status === 422 && invalidEmployeeBody.code === "INVALID_INPUT",
    "a create-account submit without a job title is refused with 422 INVALID_INPUT",
  );
  assert(
    typeof invalidEmployeeBody.error === "string" &&
      invalidEmployeeBody.error.toLowerCase().includes("job title"),
    "the validation refusal names the missing job title so the form can show a clear error",
  );
  assert(
    (await listEmployees(organizationId)).length === employeesBeforeInvalid.length,
    "a failed create-account submit leaves no Employee row behind",
  );
  const invalidEmployeeId = await createEmployeeRoute(
    mutationRequest(createEmployeeCase, {
      cookie: adminCookie,
      origin: APP_ORIGIN,
      jsonBody: { employeeId: "not-a-number" },
    }),
  );
  const invalidEmployeeIdBody = await body(invalidEmployeeId);
  assert(
    invalidEmployeeId.status === 422 && invalidEmployeeIdBody.code === "INVALID_INPUT",
    "a malformed employeeId is refused with 422 INVALID_INPUT",
  );

  console.log("Manage Accounts: account state drives the offered action");
  assert(
    EMPLOYEE_ACCOUNT_ACTIONS.none.label === "Not invited" &&
      EMPLOYEE_ACCOUNT_ACTIONS.none.action === "invite" &&
      EMPLOYEE_ACCOUNT_ACTIONS.none.actionLabel === "Invite",
    "an Employee with no account is offered Invite only",
  );
  assert(
    EMPLOYEE_ACCOUNT_ACTIONS.invited.label === "Invite pending" &&
      EMPLOYEE_ACCOUNT_ACTIONS.invited.action === "reissue" &&
      EMPLOYEE_ACCOUNT_ACTIONS.invited.actionLabel === "Reissue link",
    "a pending account is offered Reissue link only",
  );
  assert(
    EMPLOYEE_ACCOUNT_ACTIONS.active.label === "Active" &&
      EMPLOYEE_ACCOUNT_ACTIONS.active.action === null &&
      EMPLOYEE_ACCOUNT_ACTIONS.active.actionLabel === null,
    "an active account offers no invite action",
  );
  assert(
    Object.values(EMPLOYEE_ACCOUNT_ACTIONS).every(
      (entry) => !`${entry.label} ${entry.actionLabel ?? ""}`.toLowerCase().includes("demo"),
    ),
    "Manage Accounts account copy carries no demo wording",
  );

  const signedMissing = `${BASE}${createArtifactDownloadUrl(999_999, organizationId).url}`;
  const missingArtifact = await downloadRoute(new Request(signedMissing), {
    params: Promise.resolve({ id: "999999" }),
  });
  const missingArtifactBody = await body(missingArtifact);
  assert(
    missingArtifact.status === 404 && missingArtifactBody.code === "ARTIFACT_NOT_FOUND",
    "a signed link for another tenant's missing Artifact is 404",
  );
  // The Session report (the shared `/sessions/<sessionId>` route and its read
  // model) authorises through the same Session access read as the API.
  let crossReportRead: SessionEngineError | null = null;
  try {
    await getSessionReport(organizationId, otherSession.id);
  } catch (error) {
    if (error instanceof SessionEngineError && error.code === "SESSION_NOT_FOUND") crossReportRead = error;
  }
  assert(crossReportRead !== null, "another tenant's evidence read is SESSION_NOT_FOUND");
  const ownAccess = await getSessionAccess(organizationId, ownStartBody.session.id);
  assert(canReadSession(employee, ownAccess), "an employee may read their own Session evidence");
  assert(!canReadSession(colleague, ownAccess), "a colleague may not read another employee's evidence");
  assert(canReadSession(admin, ownAccess), "an admin may read the Organization's evidence");
  const malformedLink = await downloadRoute(new Request(`${BASE}/api/artifacts/1/download`), {
    params: Promise.resolve({ id: "1" }),
  });
  const malformedLinkBody = await body(malformedLink);
  assert(
    malformedLink.status === 403 && malformedLinkBody.code === "MALFORMED",
    "an unsigned Artifact download link is 403 with a machine-readable code",
  );

  console.log("One error contract across the API");
  const unauthorized = await sessionRoute(getRequest(null, "/api/session"));
  const unauthorizedBody = await body(unauthorized);
  assert(unauthorized.status === 401 && isErrorContract(unauthorizedBody), "401 UNAUTHENTICATED uses the contract");
  const forbidden = await createQuestionRoute(
    mutationRequest(createQuestionCase, { cookie: employeeCookie, origin: APP_ORIGIN }),
  );
  const forbiddenBody = await body(forbidden);
  assert(forbidden.status === 403 && isErrorContract(forbiddenBody), "403 FORBIDDEN uses the contract");
  const invalid = await startSessionRoute(mutationRequest(startSessionCase, { cookie: adminCookie, origin: APP_ORIGIN }));
  const invalidBody = await body(invalid);
  assert(invalid.status === 422 && invalidBody.code === "INVALID_INPUT", "422 INVALID_INPUT uses the contract");
  const notReadyQuestion = await createQuestion(organizationId, {
    key: "security-not-ready-probe",
    functionId: itFunctionId,
    title: "Security not-ready probe",
    type: "open_ended",
    statement: "No developer material exists for this probe.",
    desiredAnswer: "Nothing.",
    timeLimitSeconds: 60,
    nRuns: 1,
    dimensionWeights: defaultWeights("open_ended"),
    fields: [],
  });
  const notReady = await startSessionRoute(
    mutationRequest(startSessionCase, {
      cookie: adminCookie,
      origin: APP_ORIGIN,
      jsonBody: { questionKey: notReadyQuestion.key },
    }),
  );
  const notReadyBody = await body(notReady);
  assert(notReady.status === 409 && notReadyBody.code === "NOT_READY", "409 NOT_READY uses the contract");
  const duplicate = await startSessionRoute(
    mutationRequest(startSessionCase, {
      cookie: employeeCookie,
      origin: APP_ORIGIN,
      jsonBody: { questionKey: mcQuestion.key },
    }),
  );
  const duplicateBody = await body(duplicate);
  assert(duplicate.status === 409 && duplicateBody.code === "SESSION_ACTIVE", "409 SESSION_ACTIVE uses the contract");
  const ownTurn = await submitTurnRoute(
    new Request(`${BASE}/api/sessions/${ownStartBody.session.id}/turns`, {
      method: "POST",
      headers: { cookie: employeeCookie, origin: APP_ORIGIN, "content-type": "application/json" },
      body: JSON.stringify({ selectedOptionIds: correctOptionIds, timeSpentMs: 20_000 }),
    }),
    { params: Promise.resolve({ id: String(ownStartBody.session.id) }) },
  );
  assert(ownTurn.status === 200, "the employee submits their own Turn");
  const ownFinish = await finishSessionRoute(
    new Request(`${BASE}/api/sessions/${ownStartBody.session.id}/finish`, {
      method: "POST",
      headers: { cookie: employeeCookie, origin: APP_ORIGIN },
    }),
    { params: Promise.resolve({ id: String(ownStartBody.session.id) }) },
  );
  assert(ownFinish.status === 200, "the employee finishes their own Session");
  const overLimit = await startSessionRoute(
    mutationRequest(startSessionCase, {
      cookie: employeeCookie,
      origin: APP_ORIGIN,
      jsonBody: { questionKey: mcQuestion.key },
    }),
  );
  const overLimitBody = await body(overLimit);
  assert(
    overLimit.status === 409 && overLimitBody.code === "ATTEMPT_LIMIT_REACHED",
    "409 ATTEMPT_LIMIT_REACHED uses the contract",
  );
  const guardrailMapping = sessionErrorResponse(
    new SessionEngineError("GUARDRAIL_BLOCKED", "The Turn cap for this Session has been reached."),
    "test",
  );
  const guardrailBody = await body(guardrailMapping);
  assert(
    guardrailMapping.status === 423 && guardrailBody.code === "GUARDRAIL_BLOCKED",
    "423 GUARDRAIL_BLOCKED uses the contract",
  );
  const weakInvite = await createEmployeeRoute(
    mutationRequest(createEmployeeCase, {
      cookie: adminCookie,
      origin: APP_ORIGIN,
      jsonBody: {
        name: "Weak Password",
        email: "weak.security@hk.pwc.com",
        functionId: itFunctionId,
        jobTitle: "Consultant",
      },
    }),
  );
  const weakInviteBody = await body<{ invite: { url: string } }>(weakInvite);
  const weakToken = new URL(weakInviteBody.invite.url).pathname.split("/").filter(Boolean).pop() ?? "";
  const weakPassword = await exchangeInviteRoute(
    new Request(`${BASE}/api/invite/${weakToken}`, {
      method: "POST",
      headers: { origin: APP_ORIGIN, "content-type": "application/json" },
      body: JSON.stringify({ password: "short" }),
    }),
    { params: Promise.resolve({ token: weakToken }) },
  );
  const weakPasswordBody = await body(weakPassword);
  assert(
    weakPassword.status === 422 && weakPasswordBody.code === "WEAK_PASSWORD",
    "422 WEAK_PASSWORD uses the contract",
  );

  console.log("The retired Submission write path is gone, not merely unauthorised");
  // #143 deletes the Submission HTTP route and its engine entry point. The route
  // table above therefore has no case for it; assert the app tree and the engine
  // really are gone so a stale endpoint cannot slip back in behind a 401.
  const submissionRouteFile = path.join(process.cwd(), "src/app/api/sessions/[id]/submission/route.ts");
  assert(!fs.existsSync(submissionRouteFile), "the Submission HTTP route file no longer exists");
  const appApiFiles = fs.readdirSync(path.join(process.cwd(), "src/app/api"), { recursive: true }).map(String);
  assert(
    !appApiFiles.some((file) => /(^|[\\/])submission[\\/]route\.(ts|tsx)$/.test(file)),
    "no Submission route survives anywhere under app/api",
  );
  assert(
    !mutatingRoutes.some((route) => route.path.includes("/submission")),
    "no mutating route table entry targets the Submission endpoint",
  );
  assert(!("updateSubmission" in engine), "the engine exports no Submission write entry point");

  console.log("Rate limiting: per user, sliding window, machine-readable 429");
  process.env.RATE_LIMIT_MUTATIONS_PER_MINUTE = "5";
  resetRateLimitBuckets();
  const limited: Response[] = [];
  for (let attempt = 0; attempt < 5; attempt += 1) {
    limited.push(
      await startSessionRoute(
        mutationRequest(startSessionCase, {
          cookie: colleagueCookie,
          origin: APP_ORIGIN,
          jsonBody: {},
        }),
      ),
    );
  }
  const sixth = await startSessionRoute(
    mutationRequest(startSessionCase, { cookie: colleagueCookie, origin: APP_ORIGIN, jsonBody: {} }),
  );
  const sixthBody = await body(sixth);
  assert(limited.every((response) => response.status !== 429), "the first five requests inside the window are allowed");
  assert(sixth.status === 429 && sixthBody.code === "RATE_LIMITED", "the sixth request is 429 RATE_LIMITED");
  assert(isErrorContract(sixthBody), "the rate-limit refusal uses the { ok, code, error } contract");
  assert(Number(sixth.headers.get("retry-after")) >= 1, "the rate-limit response carries a Retry-After header");
  const otherUserStillAllowed = await startSessionRoute(
    mutationRequest(startSessionCase, { cookie: adminCookie, origin: APP_ORIGIN, jsonBody: {} }),
  );
  assert(otherUserStillAllowed.status !== 429, "the limit is per user: another account is unaffected");
  const readDuringLimit = await sessionRoute(getRequest(colleagueCookie, "/api/session"));
  assert(readDuringLimit.status === 200, "safe GET requests are never rate limited");
  process.env.RATE_LIMIT_MUTATIONS_PER_MINUTE = "10000";
  resetRateLimitBuckets();

  console.log("\nAuth and tenancy at the HTTP seam");
  await runAuthTenancyScenario(organizationId);
}

async function createOtherTenant(): Promise<number> {
  const db = getDb();
  const [organization] = await db
    .insert(organizations)
    .values({ slug: "security-other-tenant", name: "Security Other Tenant", createdAt: new Date().toISOString() })
    .returning();
  return organization.id;
}

async function otherTenantFunction(organizationId: number): Promise<number> {
  const db = getDb();
  const [fn] = await db
    .insert(functions)
    .values({ organizationId, slug: "it", name: "IT", sortOrder: 1 })
    .returning({ id: functions.id });
  return fn.id;
}

await main();
});
