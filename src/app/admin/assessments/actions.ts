"use server";

import { redirect } from "next/navigation";
import { createAssessment } from "@/lib/assessment-repository";
import { defaultAssessmentType } from "@/lib/classification-taxonomy";
import { requireAdminIdentity } from "@/lib/auth/server";

/**
 * The New assessment action (#424).
 *
 * A new Assessment is created as a draft immediately with the placeholder name
 * `Untitled assessment` and the default Assessment type; the builder opens on
 * Details so the author can edit them there. The builder owns every later
 * setting, so any submitted form fields are ignored.
 */
export async function createAssessmentAction(formData?: FormData): Promise<void> {
  void formData;
  const identity = await requireAdminIdentity();
  const assessment = await createAssessment(identity.organizationId, {
    name: "Untitled assessment",
    type: defaultAssessmentType(),
  });
  redirect(`/admin/assessments/${assessment.id}?section=details`);
}
