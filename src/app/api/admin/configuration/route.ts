import { NextResponse } from "next/server";
import { apiError, internalError } from "@/lib/api-error";
import { requireAdmin } from "@/lib/auth/session";
import { buildConfigurationRegister } from "@/lib/configuration-register";
import { createLogger } from "@/lib/logging";
import { isOperatorConsoleEnabled, isSettingsPagesEnabled } from "@/lib/operator-console";

export const dynamic = "force-dynamic";

const logger = createLogger({ component: "web", route: "admin-configuration" });

function single(value: string | null): string | null {
  return value && value.trim() ? value.trim() : null;
}

/**
 * Read-only configuration register API (ADR-0027, Phase 1).
 *
 * A GET route, so it is exempt from CSRF and the mutation rate limit by the
 * existing boundary; it still requires the Admin role, resolves the Organization
 * from the session and is disabled entirely when the operator flag is off.
 */
export async function GET(request: Request) {
  if (!isOperatorConsoleEnabled() || !isSettingsPagesEnabled()) return apiError("NOT_FOUND", "Not found.", 404);
  const guarded = await requireAdmin(request);
  if (!guarded.ok) return guarded.response;
  try {
    const url = new URL(request.url);
    const functionSlug = single(url.searchParams.get("function"));
    const readinessParam = single(url.searchParams.get("readiness"));
    const readiness = readinessParam === "ready" || readinessParam === "not_ready" ? readinessParam : null;
    const register = await buildConfigurationRegister(guarded.identity.organizationId, { functionSlug, readiness });
    return NextResponse.json({ ok: true, ...register });
  } catch (error) {
    logger.error("configuration register failed", { error });
    return internalError();
  }
}
