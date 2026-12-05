import Link from "next/link";
import { listFunctions } from "@/lib/repository";
import { notFound } from "next/navigation";
import { requireAdminIdentity } from "@/lib/auth/server";
import { isOperatorConsoleEnabled } from "@/lib/operator-console";
import { defaultPromptFields, defaultWeights } from "@/lib/question-config";
import { conversationInstrumentDefaults } from "@/lib/conversation-instrument";
import { NewQuestionForm } from "@/components/config/NewQuestionForm";
import { PageHeader } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function NewQuestionPage() {
  if (!isOperatorConsoleEnabled()) notFound();
  const { organizationId } = await requireAdminIdentity();
  const functions = await listFunctions(organizationId);
  return (
    <div>
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link href="/admin/questions">Question log</Link>
        <span>/</span>
        <span>New question</span>
      </nav>
      <PageHeader
        title="Create a question"
        subtitle="Admins author the design and rubric. The scoring pipeline itself is implemented by developers behind the scenes."
      />
      <NewQuestionForm
        functions={functions.map((fn) => ({ id: fn.id, slug: fn.slug, name: fn.name }))}
        defaultOpenWeights={defaultWeights("open_ended")}
        defaultMcWeights={defaultWeights("multiple_choice")}
        defaultConversationWeights={conversationInstrumentDefaults().dimensionWeights}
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
