import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/**
 * The global Question log is retired (#395): Questions live inside their owning
 * Assessments. Old links land on the Assessments list.
 */
export default function QuestionsPage() {
  redirect("/admin/assessments");
}
