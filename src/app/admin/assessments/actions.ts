"use server";

import { redirect } from "next/navigation";
import { createAssessment } from "@/lib/assessment-repository";
import { isAssessmentType, type AssessmentType } from "@/lib/classification-taxonomy";
import { requireAdminIdentity } from "@/lib/auth/server";

/**
 * The New assessment action (T-R1-242).
 *
 * A new Assessment is an empty draft with the confirmed defaults (45/45/10, one
 * attempt, a required 30-minute time limit and no due date); the builder opens on
 * Details so the author reviews the name they chose and continues. Creating only
 * on submit (not on the link click) means abandoning the form leaves no orphan
 * draft. When the form carries a time limit or due date they are validated and
 * persisted by the repository.
 */
export async function createAssessmentAction(formData: FormData): Promise<void> {
  const identity = await requireAdminIdentity();
  const rawName = formData.get("name");
  const name = typeof rawName === "string" && rawName.trim() !== "" ? rawName.trim() : "Untitled assessment";
  const rawDescription = formData.get("description");
  const description = typeof rawDescription === "string" ? rawDescription : "";
  const rawType = formData.get("type");
  const type: AssessmentType | undefined = isAssessmentType(rawType) ? rawType : undefined;
  const rawTimeLimit = formData.get("timeLimitSeconds");
  const timeLimitSeconds =
    typeof rawTimeLimit === "string" && rawTimeLimit.trim() !== "" ? Number(rawTimeLimit) : undefined;
  const rawDueDate = formData.get("dueDate");
  const dueDate = typeof rawDueDate === "string" ? rawDueDate : undefined;
  const assessment = await createAssessment(identity.organizationId, {
    name,
    description,
    ...(type !== undefined ? { type } : {}),
    ...(timeLimitSeconds !== undefined ? { timeLimitSeconds } : {}),
    ...(dueDate !== undefined ? { dueDate } : {}),
  });
  redirect(`/admin/assessments/${assessment.id}?section=details`);
}
