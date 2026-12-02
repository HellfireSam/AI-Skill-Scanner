import { NextResponse } from "next/server";
import { getQuestionByKey } from "@/lib/repository";
import { getActiveOrganizationId } from "@/lib/tenancy";
import { validateQuestionPipeline, ValidationError } from "@/lib/validation";

export const dynamic = "force-dynamic";
export const maxDuration = 180;

export async function POST(_request: Request, context: { params: Promise<{ key: string }> }) {
  try {
    const { key } = await context.params;
    const organizationId = await getActiveOrganizationId();
    const question = await getQuestionByKey(organizationId, key);
    if (!question) return NextResponse.json({ ok: false, error: "Question not found." }, { status: 404 });
    if (question.type !== "open_ended") {
      return NextResponse.json(
        { ok: false, error: "Multiple choice questions are scored by answer key and need no pipeline validation." },
        { status: 400 },
      );
    }
    const validation = await validateQuestionPipeline(organizationId, question);
    return NextResponse.json({ ok: true, validation });
  } catch (error) {
    const status = error instanceof ValidationError ? 400 : 502;
    return NextResponse.json({ ok: false, error: (error as Error).message }, { status });
  }
}
