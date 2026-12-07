import { NextResponse } from "next/server";
import { apiError, internalError } from "@/lib/api-error";
import { isSettingsPagesEnabled } from "@/lib/operator-console";
import { requireAdmin } from "@/lib/auth/session";
import { createLogger } from "@/lib/logging";
import { buildCostReport } from "@/lib/cost-report";

export const dynamic = "force-dynamic";

const logger = createLogger({ component: "web", route: "admin-cost" });

/**
 * Read-only usage/cost report API (ADR-0034, ticket #38). Reporting only: no
 * caps, alerts or gateway enforcement are exposed or enforced.
 */
export async function GET(request: Request) {
  if (!isSettingsPagesEnabled()) return apiError("NOT_FOUND", "Not found.", 404);
  const guarded = await requireAdmin(request);
  if (!guarded.ok) return guarded.response;
  try {
    return NextResponse.json({ ok: true, report: await buildCostReport(guarded.identity.organizationId) });
  } catch (error) {
    logger.error("cost report failed", { error });
    return internalError();
  }
}
