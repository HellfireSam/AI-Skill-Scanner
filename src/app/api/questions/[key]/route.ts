import { NextResponse } from "next/server";
import { getFunctionById, getQuestionByKey, updateQuestion, deleteQuestion, countAttempts } from "@/lib/repository";
import { parseQuestionBody } from "@/lib/question-input";

export const dynamic = "force-dynamic";

export async function PATCH(request: Request, context: { params: Promise<{ key: string }> }) {
  try {
    const { key } = await context.params;
    const existing = getQuestionByKey(key);
    if (!existing) return NextResponse.json({ ok: false, error: "Question not found." }, { status: 404 });
    const body = (await request.json()) as Record<string, unknown>;
    const parsed = parseQuestionBody(body, existing);
    if (!parsed.ok) return NextResponse.json({ ok: false, error: parsed.error }, { status: 400 });
    if (parsed.value.type !== existing.type) {
      return NextResponse.json(
        { ok: false, error: "Question type cannot be changed after creation." },
        { status: 400 },
      );
    }
    if (!getFunctionById(parsed.value.functionId)) {
      return NextResponse.json({ ok: false, error: "Function not found." }, { status: 400 });
    }
    const updated = updateQuestion(key, {
      functionId: parsed.value.functionId,
      title: parsed.value.title,
      type: parsed.value.type,
      statement: parsed.value.statement,
      desiredAnswer: parsed.value.desiredAnswer,
      timeLimitSeconds: parsed.value.timeLimitSeconds,
      nRuns: parsed.value.nRuns,
      dimensionWeights: parsed.value.dimensionWeights,
      fields: parsed.value.fields.map((field, index) => ({ ...field, sortOrder: index })),
      options: parsed.value.options,
      archived: parsed.value.archived,
    });
    return NextResponse.json({ ok: true, key: updated.key });
  } catch (error) {
    return NextResponse.json({ ok: false, error: (error as Error).message }, { status: 500 });
  }
}

export async function DELETE(_request: Request, context: { params: Promise<{ key: string }> }) {
  try {
    const { key } = await context.params;
    const existing = getQuestionByKey(key);
    if (!existing) return NextResponse.json({ ok: false, error: "Question not found." }, { status: 404 });
    const attempts = countAttempts(existing.id);
    if (attempts > 0) {
      return NextResponse.json(
        { ok: false, error: "This question has recorded attempts; archive it instead of deleting." },
        { status: 409 },
      );
    }
    const result = deleteQuestion(key);
    if (!result.deleted) {
      return NextResponse.json({ ok: false, error: result.reason ?? "Could not delete." }, { status: 409 });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json({ ok: false, error: (error as Error).message }, { status: 500 });
  }
}
