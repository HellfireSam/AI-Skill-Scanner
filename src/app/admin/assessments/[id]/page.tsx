import { notFound } from "next/navigation";
import { AssessmentBuilder } from "@/components/assessments/AssessmentBuilder";
import { getAssessment } from "@/lib/assessment-repository";
import { loadAssessmentPreviewGate } from "@/lib/assessment-preview-server";
import { requireAdminIdentity } from "@/lib/auth/server";
import { checkReadiness, previewMaterialValid } from "@/lib/readiness";
import { getLatestValidations, listEmployees, listFunctions, listQuestions } from "@/lib/repository";

export const dynamic = "force-dynamic";

/**
 * The Assessment builder page (T-R1-242). The server loads the Organization's
 * draft, its directory and the Question bank's readiness once; the client shell
 * owns the open section and the save/publish seams. Readiness is computed here so
 * the publish gate and the "N Questions not ready" bar report the same truth.
 */
export default async function AssessmentBuilderPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const query = await searchParams;
  const initialSection = typeof query.section === "string" ? query.section : undefined;
  const assessmentId = Number(id);
  if (!Number.isInteger(assessmentId) || assessmentId <= 0) notFound();
  const { organizationId } = await requireAdminIdentity();
  const assessment = await getAssessment(organizationId, assessmentId);
  if (!assessment) notFound();

  const [functions, employees, questions] = await Promise.all([
    listFunctions(organizationId),
    listEmployees(organizationId),
    listQuestions(organizationId),
  ]);
  const [validations, previewGate] = await Promise.all([
    getLatestValidations(
      organizationId,
      questions.map((question) => question.id),
    ),
    // The builder bar's Preview gate uses the same material-valid rule as the
    // Assessments list and the preview page; Ready gates employees only.
    loadAssessmentPreviewGate(organizationId, assessmentId),
  ]);
  const questionOptions = questions.map((question) => {
    const readiness = checkReadiness(question, validations.get(question.id) ?? null);
    const preview = previewMaterialValid(question);
    return {
      id: question.id,
      key: question.key,
      title: question.title,
      type: question.type,
      functionName: question.functionName ?? "Unassigned",
      functionSlug: question.functionSlug ?? "unassigned",
      ready: readiness.status === "ready",
      readyReason: readiness.reason,
      materialValid: preview.ok,
      materialReason: preview.reason,
    };
  });
  const functionOptions = functions.map((fn) => ({
    id: fn.id,
    name: fn.name,
    slug: fn.slug,
    employeeCount: employees.filter((employee) => employee.functionId === fn.id).length,
  }));
  const employeeOptions = employees.map((employee) => ({
    id: employee.id,
    name: employee.name,
    email: employee.email,
    functionId: employee.functionId,
    functionName: employee.functionName,
    departmentName: employee.departmentName,
    jobTitle: employee.jobTitle,
  }));

  return (
    <>
      <AssessmentBuilder
        initialAssessment={assessment}
        initialSection={initialSection}
        questionOptions={questionOptions}
        functionOptions={functionOptions}
        employeeOptions={employeeOptions}
        previewGate={previewGate}
      />
    </>
  );
}
