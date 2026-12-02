import { NextResponse } from "next/server";
import { getQuestionByKey } from "@/lib/repository";
import { requireAdmin } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

/**
 * Validation moves to the queued worker with ticket #14. Until then this route
 * deliberately refuses instead of running Python in the request path (#12).
 */
export async function POST(request: Request, context: { params: Promise<{ key: string }> }) {
  const guarded = await requireAdmin(request);
  if (!guarded.ok) return guarded.response;
  const organizationId = guarded.identity.organizationId;
  const { key } = await context.params;
  const question = await getQuestionByKey(organizationId, key);
  if (!question) return NextResponse.json({ ok: false, error: "Question not found." }, { status: 404 });
  if (question.type !== "open_ended") {
    return NextResponse.json(
      { ok: false, error: "Multiple choice questions are scored by answer key and need no pipeline validation." },
      { status: 400 },
    );
  }
  return NextResponse.json(
    {
      ok: false,
      code: "VALIDATION_QUEUED",
      error:
        "Validation runs as a queued worker job in the next release (#14). It no longer runs Python inside a request.",
    },
    { status: 409 },
  );
}
