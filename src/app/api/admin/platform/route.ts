import { NextResponse } from "next/server";
import { apiError, internalError } from "@/lib/api-error";
import { requireAdmin } from "@/lib/auth/session";
import { createLogger } from "@/lib/logging";
import { isOperatorConsoleEnabled, isSettingsPagesEnabled } from "@/lib/operator-console";
import { buildPlatformRecord } from "@/lib/platform-record";

export const dynamic = "force-dynamic";

const logger = createLogger({ component: "web", route: "admin-platform" });

/**
 * Read-only Platform record API (ADR-0027, Phase 1).
 *
 * The response is the masked record: secrets appear only as configured/not
 * configured. Disabled entirely when the operator flag is off.
 */
export async function GET(request: Request) {
  if (!isOperatorConsoleEnabled() || !isSettingsPagesEnabled()) return apiError("NOT_FOUND", "Not found.", 404);
  const guarded = await requireAdmin(request);
  if (!guarded.ok) return guarded.response;
  try {
    return NextResponse.json({ ok: true, platform: buildPlatformRecord() });
  } catch (error) {
    logger.error("platform record failed", { error });
    return internalError();
  }
}
