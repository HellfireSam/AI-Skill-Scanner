import { NextResponse } from "next/server";
import { getQuestionByKey } from "@/lib/repository";
import { requireAdmin } from "@/lib/auth/session";
import { EvaluationError, evaluateQuestion } from "@/lib/evaluation";
import { createLogger } from "@/lib/logging";

export const dynamic = "force-dynamic";
export const maxDuration = 180;

const logger = createLogger({ component: "web", route: "evaluate" });

interface EvaluateBody {
  questionKey?: unknown;
  prompt?: unknown;
  selectedOptionIds?: unknown;
  timeSpentMs?: unknown;
}

export async function POST(request: Request) {
  const guarded = await requireAdmin(request);
  if (!guarded.ok) return guarded.response;
  try {
    const body = (await request.json()) as EvaluateBody;
    if (typeof body.questionKey !== "string") {
      return NextResponse.json({ ok: false, error: "questionKey is required." }, { status: 400 });
    }
    const organizationId = guarded.identity.organizationId;
    const question = await getQuestionByKey(organizationId, body.questionKey);
    if (!question) return NextResponse.json({ ok: false, error: "Question not found." }, { status: 404 });

    const prompt = typeof body.prompt === "string" ? body.prompt : null;
    const selectedOptionIds = Array.isArray(body.selectedOptionIds)
      ? body.selectedOptionIds.filter((value): value is number => typeof value === "number")
      : null;
    const timeSpentMs = typeof body.timeSpentMs === "number" ? body.timeSpentMs : 0;

    const result = await evaluateQuestion(organizationId, { question, prompt, selectedOptionIds, timeSpentMs });
    return NextResponse.json({ ok: true, result });
  } catch (error) {
    if (error instanceof EvaluationError) {
      const status =
        error.code === "NOT_READY" ? 409 : error.code === "INVALID_INPUT" ? 422 : 502;
      return NextResponse.json({ ok: false, error: error.message, code: error.code }, { status });
    }
    logger.error("evaluation failed", { error });
    return NextResponse.json({ ok: false, error: (error as Error).message }, { status: 500 });
  }
}
