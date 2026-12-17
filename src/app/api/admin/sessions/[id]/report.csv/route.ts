import { apiError, internalError, invalidInput } from "@/lib/api-error";
import { requireAdmin } from "@/lib/auth/session";
import { attachmentResponse } from "@/lib/download-response";
import { getSessionReportView } from "@/lib/engine";
import { parseSessionId } from "@/lib/engine/http";
import { SessionEngineError } from "@/lib/engine/types";
import { createLogger } from "@/lib/logging";
import { buildSessionReportCsv } from "@/lib/session-report-csv";

export const dynamic = "force-dynamic";

const logger = createLogger({ component: "web", route: "admin-session-report-csv" });

/**
 * Downloads one admin Session report as CSV (#418).
 *
 * Admin-only and Organization-scoped through the same guards as every admin
 * route and the same Session report read model the page renders; another
 * Organization's Session is a 404 indistinguishable from a missing one. The
 * export is a read, so a GET needs no Origin/Sec-Fetch-Site check, and no
 * transcript, Deliverable or Material content is written into the file.
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const guarded = await requireAdmin(request);
  if (!guarded.ok) return guarded.response;
  const { id } = await context.params;
  const sessionId = parseSessionId(id);
  if (sessionId === null) return invalidInput("The Session id is invalid.");
  try {
    const view = await getSessionReportView(guarded.identity.organizationId, sessionId);
    return attachmentResponse({
      body: buildSessionReportCsv(view.report, view.rubricFields),
      filename: `session-${sessionId}-report.csv`,
      contentType: "text/csv; charset=utf-8",
      // The report is a per-Session read: never cache it behind a shared proxy.
      cacheControl: "private, no-store",
    });
  } catch (error) {
    if (error instanceof SessionEngineError) {
      return apiError(error.code, error.message, error.status);
    }
    logger.error("session report CSV export failed", { error });
    return internalError();
  }
}
