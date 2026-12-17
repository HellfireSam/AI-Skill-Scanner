import { NextResponse } from "next/server";
import { internalError, invalidInput } from "@/lib/api-error";
import { requireAdmin } from "@/lib/auth/session";
import { importAssessmentConfigFile } from "@/lib/assessment-config-import";
import { parseAssessmentConfigFile } from "@/lib/assessment-config-file";
import { createLogger } from "@/lib/logging";

export const dynamic = "force-dynamic";

const logger = createLogger({ component: "web", route: "admin-assessment-configuration-import" });

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Imports a `pfe-assessment-config/1` file as a new draft Assessment with its
 * ordered Questions and embedded Assets (#427, ADR-0084).
 *
 * Admin auth, Organization scoping, Origin/Sec-Fetch-Site checks (via
 * `requireAdmin`), JSON parsing and `422 INVALID_INPUT` refusals follow the other
 * admin configuration routes. An existing Assessment is never overwritten and
 * named Examinees are never imported.
 */
export async function POST(request: Request): Promise<Response> {
  const guarded = await requireAdmin(request);
  if (!guarded.ok) return guarded.response;
  try {
    const body = (await request.json().catch(() => null)) as unknown;
    if (!isRecord(body)) return invalidInput("Choose an Assessment configuration file to import.");
    const text = typeof body.text === "string" ? body.text : "";
    if (text.trim() === "") return invalidInput("Choose an Assessment configuration file to import.");
    const parsed = parseAssessmentConfigFile(text, {
      byteLength: typeof body.byteLength === "number" ? body.byteLength : undefined,
    });
    if (!parsed.ok) return invalidInput(parsed.error);
    const result = await importAssessmentConfigFile({
      organizationId: guarded.identity.organizationId,
      file: parsed.file,
      actor: { userId: guarded.identity.userId, name: guarded.identity.name },
    });
    if (!result.ok) return invalidInput(result.error);
    return NextResponse.json({
      ok: true,
      assessmentId: result.assessment.id,
      assessment: result.assessment,
      questionKeys: result.questionKeys,
    });
  } catch (error) {
    logger.error("assessment configuration import failed", { error });
    return internalError();
  }
}
