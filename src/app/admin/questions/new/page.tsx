import Link from "next/link";
import { listFunctions } from "@/lib/repository";
import { defaultPromptFields, defaultWeights } from "@/lib/question-config";
import { NewQuestionForm } from "@/components/config/NewQuestionForm";
import { PageHeader } from "@/components/ui";

export const dynamic = "force-dynamic";

export default function NewQuestionPage() {
  const functions = listFunctions();
  return (
    <div>
      <div className="mb-4 text-xs">
        <Link href="/admin/questions" className="text-ink-400 transition hover:text-ink-800">
          ← Question log
        </Link>
      </div>
      <PageHeader
        eyebrow="Question log"
        title="Create a question"
        subtitle="Admins author the design and rubric. The scoring pipeline itself is implemented by developers behind the scenes."
      />
      <NewQuestionForm
        functions={functions.map((fn) => ({ id: fn.id, slug: fn.slug, name: fn.name }))}
        defaultOpenWeights={defaultWeights("open_ended")}
        defaultMcWeights={defaultWeights("multiple_choice")}
        defaultPromptFields={defaultPromptFields().map((field) => ({
          label: field.label,
          description: field.description,
          kind: field.kind,
          target: field.target,
          weight: field.weight,
          dimension: field.dimension,
        }))}
      />
    </div>
  );
}
