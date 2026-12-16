import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/** The old global New question page is retired; add Questions inside an Assessment (#394/#395). */
export default function NewQuestionPage() {
  redirect("/admin/assessments");
}
