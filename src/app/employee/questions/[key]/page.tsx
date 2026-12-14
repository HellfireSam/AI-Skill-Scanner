import Link from "next/link";
import { notFound } from "next/navigation";
import { AppTopbar } from "@/components/AppTopbar";
import { ConversationRunner } from "@/components/examinee/ConversationRunner";
import { ExamineeRunner } from "@/components/examinee/ExamineeRunner";
import { PageHeader } from "@/components/ui";
import {
  assessmentContextForSession,
  getDeliveredAssessmentQuestionAccess,
} from "@/lib/assessment-delivery";
import { requireEmployeeIdentity } from "@/lib/auth/server";
import type { AuthIdentity } from "@/lib/auth/identity";
import { deliveredAttemptPolicyLine, deliveredWeightsLine } from "@/lib/delivered-assessment-copy";
import { getEmployeeQuestionAccess } from "@/lib/employee-workspace";
import { getSession } from "@/lib/engine";
import { examineeMaterials, isMultiSelect, materialItemsOrFallback } from "@/lib/examinee-view";

export const dynamic = "force-dynamic";

type RouteIdentity = Awaited<ReturnType<typeof requireEmployeeIdentity>>;

/**
 * The Employee View take surface (ticket #24, #336).
 *
 * It is deliberately the same Examinee View an admin previews: the same runners,
 * the same engine endpoints, the same evidence. Two delivery paths share it:
 *
 * - a **direct** Question (`/employee/questions/<key>`) keeps the pre-Assessment
 *   behaviour — only a Ready Question in this employee's Function is takeable;
 * - a **delivered** Question (`/employee/questions/<key>?assessmentId=<id>`) is
 *   gated by the published Assessment instead: the frozen Examinee snapshot must
 *   assign the employee, the frozen version must contain the Question, and the
 *   published Attempt policy, weights and Function context are what the take
 *   surface shows and the Session start passes.
 *
 * A live Session is resumed on either path even if the Question has since dropped
 * out of Ready: it was started under a snapshotted harness/config and its work
 * must never be lost.
 */
export default async function TakeAssessmentPage({
  params,
  searchParams,
}: {
  params: Promise<{ key: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { key } = await params;
  const query = await searchParams;
  const identity = await requireEmployeeIdentity();
  if (query.assessmentId !== undefined) {
    const assessmentId = parseAssessmentId(query.assessmentId);
    if (assessmentId === null) notFound();
    return <DeliveredAssessmentTakePage identity={identity} assessmentId={assessmentId} questionKey={key} />;
  }
  return <DirectQuestionTakePage identity={identity} questionKey={key} />;
}

/** A positive whole Assessment id, or null when the query value is malformed. */
function parseAssessmentId(raw: string | string[] | undefined): number | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (typeof value !== "string" || !/^\d+$/.test(value.trim())) return null;
  const parsed = Number(value.trim());
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

/** The delivered-Question context one Assessment take page shows. */
interface DeliveryContextView {
  name: string;
  version: number;
  attemptPolicy: Parameters<typeof deliveredAttemptPolicyLine>[0];
  weights: Parameters<typeof deliveredWeightsLine>[0];
}

function deliveryContextLine(context: DeliveryContextView): string {
  return [
    context.name,
    `version ${context.version}`,
    deliveredAttemptPolicyLine(context.attemptPolicy),
    deliveredWeightsLine(context.weights),
  ].join(" · ");
}

async function DeliveredAssessmentTakePage({
  identity,
  assessmentId,
  questionKey,
}: {
  identity: RouteIdentity;
  assessmentId: number;
  questionKey: string;
}) {
  if (identity.employeeId === null) notFound();
  const access = await getDeliveredAssessmentQuestionAccess({
    organizationId: identity.organizationId,
    employeeId: identity.employeeId,
    assessmentId,
    questionKey,
  });
  if (!access) notFound();

  const resuming = access.activeSession !== null;
  // A resumed Session keeps the Assessment it was started under, even if the page
  // was reached from another Assessment that also delivers the Question.
  const session = access.activeSession ? await getSession(identity.organizationId, access.activeSession.sessionId) : null;
  const sessionContext = session ? await assessmentContextForSession(identity.organizationId, session) : null;
  const delivery: DeliveryContextView = sessionContext
    ? {
        name: sessionContext.assessment.name,
        version: sessionContext.version.version,
        attemptPolicy: sessionContext.attemptPolicy,
        weights: sessionContext.weights,
      }
    : {
        name: access.assessment.name,
        version: access.version.version,
        attemptPolicy: access.attemptPolicy,
        weights: access.weights,
      };

  if (!resuming && access.readiness.status !== "ready") {
    return (
      <UnavailablePlate
        identity={identity}
        title={access.question.title}
        heading="This Question is not available yet"
        body={`It is part of ${delivery.name}, but its developer material or Validation is being updated. Ask your admin to check the Config View; nothing is wrong with your account.`}
      />
    );
  }
  if (!resuming && access.remainingAttempts === 0) {
    return (
      <UnavailablePlate
        identity={identity}
        title={access.question.title}
        heading="You have used every attempt for this Question in this Assessment"
        body={`${delivery.name} allows ${access.unlimitedAttempts ? "unlimited finished attempts" : `${access.maxAttempts} finished attempt${access.maxAttempts === 1 ? "" : "s"} per Question`}, and ${access.attemptsUsed} ${access.attemptsUsed === 1 ? "has" : "have"} been recorded under it. Your Attempts and their evidence are available from your home page.`}
      />
    );
  }

  const question = access.question;
  // A resumed Session renders the pinned configuration version's Materials, not
  // the latest edit: the screen and the Agent must never disagree (ADR-0028).
  const materialItems = session
    ? session.materials
    : materialItemsOrFallback(examineeMaterials(question, identity.organizationId), access.readiness.material);
  const multiSelect = isMultiSelect(question);
  const attemptNumber = access.attemptsUsed + 1;
  const attemptLabel = resuming
    ? "Resuming Session"
    : access.unlimitedAttempts
      ? `Attempt ${attemptNumber}`
      : `Attempt ${attemptNumber} of ${access.maxAttempts}`;
  const contextLine = deliveryContextLine(delivery);

  // The Conversation take surface is the chatbot Examinee View in focus mode: the
  // app chrome is absent and the session header owns back/exit (spec #63). The
  // Assessment context rides above the workspace so the Examinee knows the
  // instrument and the Attempt policy they are working under.
  if (question.type === "conversation") {
    return (
      <ConversationRunner
        question={{
          key: question.key,
          title: question.title,
          statement: question.statement,
          desiredAnswer: question.desiredAnswer,
          timeLimitSeconds: question.timeLimitSeconds,
        }}
        materialItems={materialItems}
        resumeSessionId={access.activeSession?.sessionId ?? null}
        backHref="/employee"
        backLabel="Employee home"
        exitHref="/employee"
        assessmentId={assessmentId}
        deliveryContext={contextLine}
      />
    );
  }

  // The single-turn take surface is the same focus-mode workspace the Conversation
  // session uses (T-R1-271): the app chrome is absent, the session header owns the
  // back link and the one primary action, and the Assessment context rides above
  // the three columns so the Examinee knows the instrument and the Attempt policy
  // they are working under.
  return (
    <ExamineeRunner
      question={{
        key: question.key,
        title: question.title,
        type: question.type,
        statement: question.statement,
        desiredAnswer: question.desiredAnswer,
        timeLimitSeconds: question.timeLimitSeconds,
        options: question.options.map((option) => ({ id: option.id, label: option.label, text: option.text })),
      }}
      materialItems={materialItems}
      multiSelect={multiSelect}
      resumeSession={
        access.activeSession
          ? { sessionId: access.activeSession.sessionId, startedAt: access.activeSession.startedAt }
          : null
      }
      homeHref="/employee"
      backHref="/employee"
      backLabel="Employee home"
      assessmentId={assessmentId}
      contextBanner={{
        label: "Assessment",
        parts: [
          delivery.name,
          `Published · version ${delivery.version}`,
          deliveredAttemptPolicyLine(delivery.attemptPolicy),
          deliveredWeightsLine(delivery.weights),
          attemptLabel,
          `${Math.max(1, Math.round(question.timeLimitSeconds / 60))}-minute limit`,
        ],
      }}
    />
  );
}

async function DirectQuestionTakePage({ identity, questionKey }: { identity: RouteIdentity; questionKey: string }) {
  const access = await getEmployeeQuestionAccess(identity, questionKey);
  if (!access) notFound();

  const { question, readiness, attemptsUsed, maxAttempts, unlimitedAttempts, remainingAttempts, activeSession } = access;
  // An active Session is resumed even if the Question has since dropped out of
  // Ready: it was started under a snapshotted harness/config and its work must
  // never be lost. Only new Sessions are gated by the current readiness state.
  const resuming = activeSession !== null;
  if (!resuming && readiness.status !== "ready") {
    return (
      <UnavailablePlate
        identity={identity}
        title={question.title}
        heading="This Question is not available yet"
        body="A Question appears here only when its developer material and Validation are current. Ask your admin to check the Config View; nothing is wrong with your account."
      />
    );
  }
  if (!resuming && remainingAttempts === 0) {
    return (
      <UnavailablePlate
        identity={identity}
        title={question.title}
        heading="You have used every attempt for this Question"
        body={`This Question allows ${unlimitedAttempts ? "unlimited finished attempts" : `${maxAttempts} finished attempt${maxAttempts === 1 ? "" : "s"}`}, and ${attemptsUsed} ${attemptsUsed === 1 ? "has" : "have"} been recorded. Your Attempts and their evidence are available from your home page.`}
      />
    );
  }

  // A resumed Session renders the pinned configuration version's Materials, not
  // the latest edit: the screen and the Agent must never disagree (ADR-0028).
  const materialItems = activeSession
    ? (await getSession(identity.organizationId, activeSession.sessionId)).materials
    : materialItemsOrFallback(examineeMaterials(question, identity.organizationId), readiness.material);
  const multiSelect = isMultiSelect(question);
  const attemptNumber = attemptsUsed + 1;

  // The Conversation take surface is the chatbot Examinee View in focus mode:
  // the app chrome is absent and the session header owns back/exit (spec #63).
  if (question.type === "conversation") {
    return (
      <ConversationRunner
        question={{
          key: question.key,
          title: question.title,
          statement: question.statement,
          desiredAnswer: question.desiredAnswer,
          timeLimitSeconds: question.timeLimitSeconds,
        }}
        materialItems={materialItems}
        resumeSessionId={activeSession?.sessionId ?? null}
        backHref="/employee"
        backLabel="Employee home"
        exitHref="/employee"
      />
    );
  }

  // The single-turn take surface is the same focus-mode workspace the Conversation
  // session uses (T-R1-271): the app chrome is absent, the session header owns the
  // back link and the one primary action, and the Question's attempt and limit
  // facts ride above the three columns.
  return (
    <ExamineeRunner
      question={{
        key: question.key,
        title: question.title,
        type: question.type,
        statement: question.statement,
        desiredAnswer: question.desiredAnswer,
        timeLimitSeconds: question.timeLimitSeconds,
        options: question.options.map((option) => ({ id: option.id, label: option.label, text: option.text })),
      }}
      materialItems={materialItems}
      multiSelect={multiSelect}
      resumeSession={
        activeSession ? { sessionId: activeSession.sessionId, startedAt: activeSession.startedAt } : null
      }
      homeHref="/employee"
      backHref="/employee"
      backLabel="Employee home"
      contextBanner={{
        label: "Session",
        parts: [
          resuming
            ? "Resuming Session"
            : unlimitedAttempts
              ? `Attempt ${attemptNumber}`
              : `Attempt ${attemptNumber} of ${maxAttempts}`,
          unlimitedAttempts ? "Unlimited attempts" : `${remainingAttempts} left`,
          `${Math.max(1, Math.round(question.timeLimitSeconds / 60))}-minute limit`,
          question.type === "open_ended"
            ? "Prompt scored asynchronously by the judge"
            : "Answer-key scored synchronously",
        ],
      }}
    />
  );
}

/** A take-page gate failure: what happened, and the one place to go next. */
function UnavailablePlate({
  identity,
  title,
  heading,
  body,
}: {
  identity: AuthIdentity;
  title: string;
  heading: string;
  body: string;
}) {
  return (
    <div className="shell">
      <AppTopbar identity={identity} homeHref="/employee" />
      <main className="wrap">
        <nav className="breadcrumb" aria-label="Breadcrumb">
          <Link href="/employee">Employee home</Link>
          <span>/</span>
          <span>{title}</span>
        </nav>
        <PageHeader title={heading} subtitle={body} />
        <div className="plate">
          <div className="plate-body">
            <Link href="/employee" className="btn btn-primary">
              Back to Employee home
            </Link>
          </div>
        </div>
      </main>
      <footer className="footer">
        <div className="footer-inner">
          <span>Employee view</span>
          <span>Ready Questions only</span>
        </div>
      </footer>
    </div>
  );
}
