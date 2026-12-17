import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/** The old New assessment form is retired; New assessment creates a draft from the list (#424). */
export default function NewAssessmentPage() {
  redirect("/admin/assessments");
}
