import { NextResponse } from "next/server";
import {
  countAttempts,
  deleteQuestion,
  deleteQuestionForce,
  getFunctionById,
  getQuestionByKey,
  updateQuestion,
} from "@/lib/repository";
import { parseQuestionBody } from "@/lib/question-input";
import { requireAdmin } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export async function PATCH(request: Request, context: { params: Promise<{ key: string }> }) {
  const guarded = await requireAdmin(request);
  if (!guarded.ok) return guarded.response;
  const organizationId = guarded.identity.organizationId;
  try {
    const { key } = await context.params;
    const existing = await getQuestionByKey(organizationId, key);
    if (!existing) return NextResponse.json({ ok: false, error: "Question not found." }, { status: 404 });
    const body = (await request.json()) as Record<string, unknown>;
    const parsed = parseQuestionBody(body, existing);
    if (!parsed.ok) return NextResponse.json({ ok: false, error: parsed.error }, { status: 400 });
    if (!(await getFunctionById(organizationId, parsed.value.functionId))) {
      return NextResponse.json({ ok: false, error: "Function not found." }, { status: 400 });
    }
    // Only replace answer options when the caller actually edits them: recreating
    // the rows would allocate new ids and break stored Attempt selections.
    const updated = await updateQuestion(organizationId, key, {
      functionId: parsed.value.functionId,
      title: parsed.value.title,
      type: parsed.value.type,
      statement: parsed.value.statement,
      materials: parsed.value.materials,
      desiredAnswer: parsed.value.desiredAnswer,
      timeLimitSeconds: parsed.value.timeLimitSeconds,
      nRuns: parsed.value.nRuns,
      dimensionWeights: parsed.value.dimensionWeights,
      capabilities: parsed.value.capabilities,
      maxAttempts: parsed.value.maxAttempts,
      attemptAggregation: parsed.value.attemptAggregation,
      fields: parsed.value.fields.map((field, index) => ({ ...field, sortOrder: index })),
      ...(body.options !== undefined ? { options: parsed.value.options } : {}),
      archived: parsed.value.archived,
    });
    return NextResponse.json({ ok: true, key: updated.key });
  } catch (error) {
    return NextResponse.json({ ok: false, error: (error as Error).message }, { status: 500 });
  }
}

export async function DELETE(request: Request, context: { params: Promise<{ key: string }> }) {
  const guarded = await requireAdmin(request);
  if (!guarded.ok) return guarded.response;
  const organizationId = guarded.identity.organizationId;
  try {
    const { key } = await context.params;
    const existing = await getQuestionByKey(organizationId, key);
    if (!existing) return NextResponse.json({ ok: false, error: "Question not found." }, { status: 404 });
    const force = new URL(request.url).searchParams.get("force") === "1";
    const attempts = await countAttempts(organizationId, existing.id);
    if (attempts > 0 && !force) {
      return NextResponse.json(
        {
          ok: false,
          error: `This question has ${attempts} recorded attempt(s). Archive it, or retry with force=1 to delete it and its attempts permanently.`,
        },
        { status: 409 },
      );
    }
    if (force) {
      const result = await deleteQuestionForce(organizationId, key);
      if (!result.deleted) {
        return NextResponse.json({ ok: false, error: result.reason ?? "Could not delete." }, { status: 409 });
      }
      return NextResponse.json({ ok: true, deletedAttempts: result.deletedAttempts, deletedSessions: result.deletedSessions });
    }
    const result = await deleteQuestion(organizationId, key);
    if (!result.deleted) {
      return NextResponse.json({ ok: false, error: result.reason ?? "Could not delete." }, { status: 409 });
    }
    return NextResponse.json({ ok: true, deletedAttempts: 0 });
  } catch (error) {
    return NextResponse.json({ ok: false, error: (error as Error).message }, { status: 500 });
  }
}
