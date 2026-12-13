import Link from "next/link";
import { PageHeader } from "@/components/ui";
import { requireAdminIdentity } from "@/lib/auth/server";
import { createAssessmentAction } from "../actions";

export const dynamic = "force-dynamic";

/**
 * New assessment (T-R1-242): name the Assessment before it exists, then open the
 * builder on Details. The empty draft is created only on submit, so abandoning
 * this page writes nothing.
 */
export default async function NewAssessmentPage() {
  // The admin guard lives here too, so a direct link cannot skip the layout check.
  await requireAdminIdentity();
  return (
    <div>
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link href="/admin/assessments">Assessments</Link>
        <span>/</span>
        <span>New assessment</span>
      </nav>
      <PageHeader
        title="New assessment"
        subtitle="Name the Assessment and create the draft. Questions, scoring, Examinees and the Attempt policy are configured in the builder."
      />

      <form action={createAssessmentAction} className="max-w-[640px] space-y-5 pt-7">
        <div>
          <label className="label" htmlFor="assessment-new-name">
            Name
          </label>
          <input
            id="assessment-new-name"
            name="name"
            className="input"
            placeholder="e.g. Q2 prompting foundations"
            autoFocus
            required
          />
        </div>
        <div>
          <label className="label" htmlFor="assessment-new-description">
            Description
          </label>
          <textarea
            id="assessment-new-description"
            name="description"
            className="textarea min-h-[110px]"
            placeholder="What this Assessment covers and who it is for."
          />
        </div>
        <div className="flex items-center gap-3 pt-1">
          <button type="submit" className="btn btn-primary">
            Create assessment
          </button>
          <Link href="/admin/assessments" className="btn btn-quiet">
            Cancel
          </Link>
        </div>
      </form>
    </div>
  );
}
