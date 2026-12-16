/**
 * Auth and tenancy HTTP-seam test.
 *
 * Invokes the real route handlers in-process over a real Postgres database with
 * a real signed Auth.js session cookie (the same encrypted JWT the login flow
 * issues). It proves the Phase 1 exit criterion for ADR-0010:
 *
 * - seeded admin credentials authenticate and reach admin routes;
 * - an admin creates an employee account and gets a one-time invite link; the
 *   employee exchanges it for a password and logs in with no email provider;
 * - every protected route returns 401 without a session;
 * - an employee is denied admin capabilities with 403;
 * - the Organization always comes from the session, so another tenant's records
 *   return 404 and never exist for the caller;
 * - a tampered cookie is rejected, and the invite is single-use.
 *
 * It runs on the caller's already-seeded `_test` database (the security suite owns
 * the lease and reset). No provider key, network or Python is needed.
 *
 * Called by the security suite (the standalone test:auth suite was consolidated into it).
 */

import { eq } from "drizzle-orm";
import { assert, jsonBody, request, sessionCookie } from "../harness/index";
import { getDb } from "../../src/lib/db/client";
import { functions, organizations } from "../../src/lib/db/schema";
import { GET as sessionRoute } from "../../src/app/api/session/route";
import { POST as createQuestionRoute } from "../../src/app/api/questions/route";
import { createAssessment } from "../../src/lib/assessment-repository";
import { DELETE as deleteQuestionRoute, PATCH as patchQuestionRoute } from "../../src/app/api/questions/[key]/route";
import { POST as createEmployeeRoute } from "../../src/app/api/admin/employees/route";
import { POST as exchangeInviteRoute } from "../../src/app/api/invite/[token]/route";
import { POST as validateRoute } from "../../src/app/api/questions/[key]/validate/route";
import { GET as healthRoute } from "../../src/app/api/health/route";
import { authenticateUser, type AuthIdentity } from "../../src/lib/auth/identity";
import { createSessionCookie, getSessionFromRequest } from "../../src/lib/auth/session";
import { sessionCookieName } from "../../src/lib/db/config";
import { defaultPromptFields, defaultWeights } from "../../src/lib/question-config";
import { createQuestion } from "../../src/lib/repository";
import { DEFAULT_SEED_ADMIN_EMAIL, DEFAULT_SEED_ADMIN_PASSWORD } from "../../src/lib/seed";
import { DEMO_ORGANIZATION_SLUG } from "../../src/lib/tenancy";

/** The route-handler adapters treat the path as cosmetic; every call targets one handler. */
function jsonRequest(cookie: string | null, payload: unknown): Request {
  return request("/", { cookie, json: payload });
}

/** The path segment after "/invite/" in a one-time invite URL. */
function inviteTokenOf(url: string): string {
  return new URL(url).pathname.split("/").filter(Boolean).pop() ?? "";
}

function questionBody(functionId: number, title: string, assessmentId: number): Record<string, unknown> {
  return {
    title,
    assessmentId,
    functionId,
    type: "open_ended",
    statement: "Write a prompt.",
    desiredAnswer: "A good prompt.",
    timeLimitSeconds: 600,
    nRuns: 1,
    dimensionWeights: defaultWeights("open_ended"),
    fields: defaultPromptFields().map((field, index) => ({ ...field, sortOrder: index })),
  };
}

/**
 * Auth and tenancy at the HTTP seam (formerly the standalone `test:auth` suite).
 *
 * Runs on the caller's already-seeded database — the security suite owns the
 * lease and calls this after its own scenario, so one seed covers both — and
 * keeps every assertion the standalone suite made.
 */
export async function runAuthTenancyScenario(organizationId: number): Promise<void> {

  console.log("seeded credentials and session cookie");
  const adminIdentity = await authenticateUser(DEFAULT_SEED_ADMIN_EMAIL, DEFAULT_SEED_ADMIN_PASSWORD);
  assert(adminIdentity?.role === "admin", "the seeded admin authenticates with the documented credentials");
  assert(adminIdentity?.organizationId === organizationId, "the admin identity resolves the seeded Organization");
  assert((await authenticateUser(DEFAULT_SEED_ADMIN_EMAIL, "wrong-password")) === null, "a wrong password is rejected");
  assert((await authenticateUser("nobody@example.com", "whatever")) === null, "an unknown email is rejected");
  const admin = await sessionCookie(adminIdentity as AuthIdentity);
  assert(sessionCookieName(false) === "authjs.session-token", "http deployments use the non-secure session cookie name");
  assert(
    sessionCookieName(true) === "__Secure-authjs.session-token",
    "https deployments use the `__Secure-` session cookie name",
  );
  const previousAuthUrl = process.env.AUTH_URL;
  try {
    process.env.AUTH_URL = "https://pilot.example.com";
    const secureCookie = await createSessionCookie(adminIdentity as AuthIdentity);
    assert(
      secureCookie.name === "__Secure-authjs.session-token",
      "with an https AUTH_URL the app mints the `__Secure-` session cookie (Secure flag)",
    );
    const resolved = await getSessionFromRequest(
      request("/api/session", { cookie: secureCookie.header }),
    );
    assert(resolved?.role === "admin", "the secure cookie name is used for both minting and verification");
  } finally {
    if (previousAuthUrl === undefined) delete process.env.AUTH_URL;
    else process.env.AUTH_URL = previousAuthUrl;
  }

  console.log("unauthenticated requests are 401");
  const anonymousSession = await sessionRoute(request("/api/session"));
  assert(anonymousSession.status === 401, "GET /api/session without a cookie is 401");
  assert((await jsonBody(anonymousSession)).code === "UNAUTHENTICATED", "the 401 carries the UNAUTHENTICATED code");
  const anonymousCreate = await createQuestionRoute(jsonRequest(null, questionBody(1, "Nope", 1)));
  assert(anonymousCreate.status === 401, "creating a question without a cookie is 401");
  const anonymousEmployee = await createEmployeeRoute(jsonRequest(null, { name: "X", email: "x@y.z", functionId: 1 }));
  assert(anonymousEmployee.status === 401, "creating an employee without a cookie is 401");
  const anonymousDelete = await deleteQuestionRoute(request("/api/questions/x", { method: "DELETE" }), {
    params: Promise.resolve({ key: "x" }),
  });
  assert(anonymousDelete.status === 401, "deleting a question without a cookie is 401");
  const anonymousValidate = await validateRoute(request("/api/questions/x/validate", { method: "POST" }), {
    params: Promise.resolve({ key: "x" }),
  });
  assert(anonymousValidate.status === 401, "triggering validation without a cookie is 401");

  console.log("admin creates an employee invite and the employee exchanges it");
  const createEmployee = await createEmployeeRoute(
    jsonRequest(admin, {
      name: "Test Employee",
      email: "test.employee@hk.pwc.com",
      functionId: await businessFunctionId(organizationId),
      jobTitle: "Consultant",
    }),
  );
  const created = await jsonBody<{ ok: boolean; invite: { url: string; email: string; employeeId: number } }>(createEmployee);
  assert(createEmployee.status === 200 && created.ok === true, "the admin creates an employee account");
  assert(created.invite.url.includes("/invite/"), "the response contains a one-time invite link");
  assert(
    (await authenticateUser("test.employee@hk.pwc.com", "not-set-yet")) === null,
    "the invited employee cannot log in before setting a password",
  );
  const inviteToken = inviteTokenOf(created.invite.url);

  const exchange = await exchangeInviteRoute(jsonRequest(null, { password: "employee-password-1" }), {
    params: Promise.resolve({ token: inviteToken }),
  });
  assert(exchange.status === 200, "the employee redeems the invite for a password");
  const reused = await exchangeInviteRoute(jsonRequest(null, { password: "employee-password-2" }), {
    params: Promise.resolve({ token: inviteToken }),
  });
  assert(reused.status === 410, "the invite cannot be redeemed twice");
  assert((await jsonBody(reused)).code === "USED_INVITE", "the reuse error carries a machine-readable code");

  // A concurrent redemption of the same invite must not create two successes.
  const raced = await createEmployeeRoute(
    jsonRequest(admin, {
      name: "Raced Employee",
      email: "raced.employee@hk.pwc.com",
      functionId: await businessFunctionId(organizationId),
      jobTitle: "Consultant",
    }),
  );
  const racedInvite = await jsonBody<{ invite: { url: string } }>(raced);
  const racedToken = inviteTokenOf(racedInvite.invite.url);
  const [firstExchange, secondExchange] = await Promise.all([
    exchangeInviteRoute(jsonRequest(null, { password: "raced-password-1" }), {
      params: Promise.resolve({ token: racedToken }),
    }),
    exchangeInviteRoute(jsonRequest(null, { password: "raced-password-2" }), {
      params: Promise.resolve({ token: racedToken }),
    }),
  ]);
  const racedStatuses = [firstExchange.status, secondExchange.status].sort((a, b) => a - b);
  assert(
    racedStatuses[0] === 200 && racedStatuses[1] === 410,
    "concurrent invite redemptions are atomic: exactly one succeeds and the other is 410",
  );
  const weak = await createEmployeeRoute(
    jsonRequest(admin, {
      name: "Weak Password",
      email: "weak@hk.pwc.com",
      functionId: await businessFunctionId(organizationId),
      jobTitle: "Consultant",
    }),
  );
  const weakInvite = await jsonBody<{ invite: { url: string } }>(weak);
  const weakToken = inviteTokenOf(weakInvite.invite.url);
  const weakExchange = await exchangeInviteRoute(jsonRequest(null, { password: "short" }), {
    params: Promise.resolve({ token: weakToken }),
  });
  assert(weakExchange.status === 422, "a password below the policy minimum is rejected");

  const employeeIdentity = await authenticateUser("test.employee@hk.pwc.com", "employee-password-1");
  assert(employeeIdentity?.role === "employee", "the employee logs in after setting the password");
  assert(employeeIdentity?.employeeId === created.invite.employeeId, "the employee session carries the Employee row");
  assert(employeeIdentity?.organizationId === organizationId, "the employee is scoped to the Organization");
  const employee = await sessionCookie(employeeIdentity as AuthIdentity);

  console.log("role enforcement at the route boundary");
  const employeeSession = await sessionRoute(
    request("/api/session", { cookie: employee }),
  );
  const sessionPayload = await jsonBody<{ identity: { role: string } }>(employeeSession);
  assert(employeeSession.status === 200 && sessionPayload.identity.role === "employee", "the employee session reads");
  const employeeCreate = await createQuestionRoute(
    jsonRequest(employee, questionBody(await businessFunctionId(organizationId), "Nope", 1)),
  );
  assert(employeeCreate.status === 403, "an employee cannot create a question");
  assert((await jsonBody(employeeCreate)).code === "FORBIDDEN", "the role denial carries the FORBIDDEN code");
  const employeePatch = await patchQuestionRoute(
    request("/api/questions/sales-northwind-risk-register", { method: "PATCH", cookie: employee, json: {} }),
    { params: Promise.resolve({ key: "sales-northwind-risk-register" }) },
  );
  assert(employeePatch.status === 403, "an employee cannot edit a question");
  const employeeDelete = await deleteQuestionRoute(
    request("/api/questions/sales-northwind-risk-register", { method: "DELETE", cookie: employee }),
    { params: Promise.resolve({ key: "sales-northwind-risk-register" }) },
  );
  assert(employeeDelete.status === 403, "an employee cannot delete a question");
  const employeeValidate = await validateRoute(
    request("/api/questions/sales-northwind-risk-register/validate", { method: "POST", cookie: employee }),
    { params: Promise.resolve({ key: "sales-northwind-risk-register" }) },
  );
  assert(employeeValidate.status === 403, "an employee cannot trigger validation");
  const employeeCreateEmployee = await createEmployeeRoute(
    jsonRequest(employee, { name: "X", email: "x@y.z", functionId: 1 }),
  );
  assert(employeeCreateEmployee.status === 403, "an employee cannot create another employee");

  console.log("admin actions and Organization-derived scope");
  const adminSession = await sessionRoute(request("/api/session", { cookie: admin }));
  assert(adminSession.status === 200, "the admin session reads through the same route");
  const authProbeAssessment = await createAssessment(organizationId, { name: "Auth probe assessment" });
  const createdQuestion = await createQuestionRoute(
    jsonRequest(admin, questionBody(await businessFunctionId(organizationId), "Auth probe question", authProbeAssessment.id)),
  );
  const createdQuestionBody = await jsonBody<{ ok: boolean; key: string }>(createdQuestion);
  assert(createdQuestion.status === 200 && createdQuestionBody.ok === true, "the admin creates a question");

  console.log("cross-tenant records are not found, never leaked");
  const otherOrganizationId = await createOtherTenant();
  const otherFunctionId = await otherTenantFunction(otherOrganizationId);
  await createQuestion(otherOrganizationId, {
    key: "other-org-question",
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
  const crossTenantPatch = await patchQuestionRoute(
    request("/api/questions/other-org-question", { method: "PATCH", cookie: admin, json: { archived: true } }),
    { params: Promise.resolve({ key: "other-org-question" }) },
  );
  assert(crossTenantPatch.status === 404, "another Organization's question is 404 for the demo admin");
  const otherTenantAssessment = await createAssessment(otherOrganizationId, { name: "Other org assessment" });
  const crossTenantCreate = await createQuestionRoute(
    jsonRequest(admin, questionBody(otherFunctionId, "Cross tenant write", otherTenantAssessment.id)),
  );
  assert(crossTenantCreate.status === 422, "an admin cannot create a question in another Organization's Function");
  const crossTenantOwnerCreate = await createQuestionRoute(
    jsonRequest(
      admin,
      questionBody(await businessFunctionId(organizationId), "Cross tenant owner write", otherTenantAssessment.id),
    ),
  );
  assert(
    crossTenantOwnerCreate.status === 404 &&
      (await jsonBody(crossTenantOwnerCreate)).code === "ASSESSMENT_NOT_FOUND",
    "an admin cannot create a question inside another Organization's Assessment",
  );
  const missingFunctionCreate = await createQuestionRoute(
    jsonRequest(admin, questionBody(999_999, "Missing function write", authProbeAssessment.id)),
  );
  assert(
    crossTenantCreate.status === missingFunctionCreate.status &&
      JSON.stringify(await jsonBody(crossTenantCreate)) === JSON.stringify(await jsonBody(missingFunctionCreate)),
    "a cross-tenant Function is indistinguishable from a missing Function (no existence leak)",
  );

  console.log("tampering and operational endpoints");
  // Flip a character in the middle of the token: the last base64url character of
  // a JWT can carry only padding bits, so changing it is not guaranteed to
  // change the decoded signature (a flaky tamper test).
  const tamperAt = Math.floor(admin.length / 2);
  const tampered =
    admin.slice(0, tamperAt) + (admin[tamperAt] === "a" ? "b" : "a") + admin.slice(tamperAt + 1);
  const tamperedSession = await sessionRoute(request("/api/session", { cookie: tampered }));
  assert(tamperedSession.status === 401, "a tampered session cookie is rejected");
  const health = await healthRoute();
  assert(health.status === 200, "the operational health probe stays public for orchestrators");

}

async function businessFunctionId(organizationId: number): Promise<number> {
  const rows = await getDb()
    .select({ id: functions.id })
    .from(functions)
    .where(eq(functions.slug, "business"))
    .limit(1);
  if (!rows[0]) throw new Error(`No Business Function in Organization ${organizationId}`);
  return rows[0].id;
}

async function createOtherTenant(): Promise<number> {
  const db = getDb();
  const [organization] = await db
    .insert(organizations)
    .values({ slug: "other-tenant", name: "Other Tenant", createdAt: new Date().toISOString() })
    .returning();
  return organization.id;
}

async function otherTenantFunction(organizationId: number): Promise<number> {
  const db = getDb();
  const [fn] = await db
    .insert(functions)
    .values({ organizationId, slug: "other-function", name: "Other Function", sortOrder: 1 })
    .returning();
  return fn.id;
}

