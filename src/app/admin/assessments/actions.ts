"use server";

import { redirect } from "next/navigation";
import { createAssessment } from "@/lib/assessment-repository";
import { requireAdminIdentity } from "@/lib/auth/server";

/**
 * The Assessments list's New-assessment action (T-R1-242).
 *
 * A new Assessment is an empty draft with the confirmed defaults (45/45/10 and
 * one attempt); the builder opens on Details so the author names it first.
 */
export async function createAssessmentAction(): Promise<void> {
  const identity = await requireAdminIdentity();
  const assessment = await createAssessment(identity.organizationId, { name: "Untitled assessment" });
  redirect(`/admin/assessments/${assessment.id}?section=details`);
}
