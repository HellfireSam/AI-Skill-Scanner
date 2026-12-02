import { NextResponse } from "next/server";
import { createQuestion, getFunctionById } from "@/lib/repository";
import { parseQuestionBody } from "@/lib/question-input";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const parsed = parseQuestionBody(body);
    if (!parsed.ok) {
      return NextResponse.json({ ok: false, error: parsed.error }, { status: 400 });
    }
    if (!getFunctionById(parsed.value.functionId)) {
      return NextResponse.json({ ok: false, error: "Function not found." }, { status: 400 });
    }
    const question = createQuestion({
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
    });
    return NextResponse.json({ ok: true, key: question.key });
  } catch (error) {
    return NextResponse.json({ ok: false, error: (error as Error).message }, { status: 500 });
  }
}
