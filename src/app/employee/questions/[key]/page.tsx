import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AppTopbar } from "@/components/AppTopbar";
import { AttemptQuestionComplete } from "@/components/assessment-attempt/AttemptQuestionComplete";
import { AttemptShellBar } from "@/components/assessment-attempt/AttemptShellBar";
import type { AttemptRunnerContext } from "@/components/assessment-attempt/attempt-context";
import { ConversationRunner } from "@/components/examinee/ConversationRunner";
import { ExamineeRunner } from "@/components/examinee/ExamineeRunner";
import { PageHeader } from "@/components/ui";
import { requireEmployeeIdentity } from "@/lib/auth/server";
import type { AuthIdentity } from "@/lib/auth/identity";
import {
  buildEmployeeAttemptTakeView,
  parsePositiveInteger,
} from "@/lib/employee-assessment-attempt";
import { getEmployeeQuestionAccess } from "@/lib/employee-workspace";
import { getSession } from "@/lib/engine";
import { examineeMaterials, isMultiSelect, materialItemsOrFallback } from "@/lib/examinee-view";

export const dynamic = "force-dynamic";

type RouteIdentity = Awaited<ReturnType<typeof requireEmployeeIdentity>>;

/**
 * The Employee View take surface (ticket #24, #336, Attempt journey #343).
 *
 * It is deliberately the same Examinee View an admin previews: the same runners,
 * the same engine endpoints, the same evidence. Two delivery paths share it:
 *
 * - a **direct** Question (`/employee/questions/<key>`) keeps the pre-Assessment
 *   behaviour — only a Ready Question in this employee's Function is takeable;
 * - a **delivered** Question (`/employee/questions/<key>?assessmentId=<id>&attempt=<n>`)
 *   is the Attempt journey: the pinned Attempt's ordered Questions gate what may
 *   open, an in-progress Attempt resumes the current Question (and a live Session
 *   is resumed even if the Question has since dropped out of Ready), and finishing
 *   a Question offers the next Question or Submit assessment instead of a
 *   per-Question report. The Assessment shell bar owns the one Assessment clock.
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
    const assessmentId = parsePositiveInteger(query.assessmentId);
    if (assessmentId === null) notFound();
    const attemptNumber = query.attempt === undefined ? null : parsePositiveInteger(query.attempt);
    if (query.attempt !== undefined && attemptNumber === null) notFound();
    return (
      <DeliveredAssessmentTakePage
        identity={identity}
        assessmentId={assessmentId}
        questionKey={key}
        attemptNumber={attemptNumber}
      />
    );
  }
  return <DirectQuestionTakePage identity={identity} questionKey={key} />;
}

async function DeliveredAssessmentTakePage({
  identity,
  assessmentId,
  questionKey,
  attemptNumber,
}: {
  identity: RouteIdentity;
  assessmentId: number;
  questionKey: string;
  attemptNumber: number | null;
}) {
  const view = await buildEmployeeAttemptTakeView({
    identity,
    assessmentId,
    questionKey,
    attemptNumber,
  });
  if (view.kind === "not_found") notFound();
  if (view.kind === "redirect") redirect(view.href);

  if (view.kind === "unavailable") {
    return (
      <AttemptPlate
        identity={identity}
        context={view.context}
        title={view.questionTitle ?? "Question"}
        heading={view.heading}
        body={view.body}
      />
    );
  }

  if (view.kind === "submit") {
    return (
      <div className="shell">
        <AppTopbar identity={identity} homeHref="/employee" />
        <AttemptShellBar context={view.context} />
        <main className="wrap">
          <nav className="breadcrumb" aria-label="Breadcrumb">
            <Link href="/employee">Employee home</Link>
            <span>/</span>
            <Link href={view.context.overviewHref}>{view.context.assessmentName}</Link>
            <span>/</span>
            <span>Submit assessment</span>
          </nav>
          <PageHeader
            kicker="Assessment"
            title="Submit assessment"
            subtitle={`All ${view.questionsTotal} Questions in ${view.context.assessmentName} are complete. Submit the Assessment to open its report.`}
          />
          <div className="plate">
            <div className="plate-body space-y-4">
              <p className="helper muted">
                Submitting completes this Attempt and opens its Assessment report.
              </p>
              <div className="flex flex-wrap items-start gap-3">
                <AttemptQuestionComplete attempt={view.context} />
                <Link href={view.context.overviewHref} className="btn btn-secondary">
                  Assessment overview
                </Link>
              </div>
            </div>
          </div>
        </main>
        <footer className="footer">
          <div className="footer-inner">
            <span>Employee view</span>
            <span>Attempt {view.context.attemptNumber}</span>
          </div>
        </footer>
      </div>
    );
  }

  const { context, question, materialItems, activeSession, multiSelect } = view;
  const overviewHref = context.overviewHref;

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
        backHref={overviewHref}
        backLabel="Assessment overview"
        assessmentId={assessmentId}
        attempt={context}
      />
    );
  }

  return (
    <ExamineeRunner
      question={{
        key: question.key,
        title: question.title,
        type: question.type,
        statement: question.statement,
        desiredAnswer: question.desiredAnswer,
        timeLimitSeconds: question.timeLimitSeconds,
        options: question.options,
      }}
      materialItems={materialItems}
      multiSelect={multiSelect}
      resumeSession={activeSession}
      homeHref={overviewHref}
      backHref={overviewHref}
      backLabel="Assessment overview"
      assessmentId={assessmentId}
      attempt={context}
    />
  );
}

/** The "not available yet" plate for a Question that dropped out of Ready. */
function AttemptPlate({
  identity,
  context,
  title,
  heading,
  body,
}: {
  identity: AuthIdentity;
  context: AttemptRunnerContext;
  title: string;
  heading: string;
  body: string;
}) {
  return (
    <div className="shell">
      <AppTopbar identity={identity} homeHref="/employee" />
      <AttemptShellBar context={context} />
      <main className="wrap">
        <nav className="breadcrumb" aria-label="Breadcrumb">
          <Link href="/employee">Employee home</Link>
          <span>/</span>
          <Link href={context.overviewHref}>{context.assessmentName}</Link>
          <span>/</span>
          <span>{title}</span>
        </nav>
        <PageHeader kicker="Assessment" title={heading} subtitle={body} />
        <div className="plate">
          <div className="plate-body flex flex-wrap items-center gap-3">
            <Link href={context.overviewHref} className="btn btn-primary">
              Assessment overview
            </Link>
            <Link href="/employee" className="btn btn-secondary">
              Employee home
            </Link>
          </div>
        </div>
      </main>
      <footer className="footer">
        <div className="footer-inner">
          <span>Employee view</span>
          <span>Attempt in progress</span>
        </div>
      </footer>
    </div>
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
        body={`This Question allows ${unlimitedAttempts ? "unlimited finished attempts" : `${maxAttempts} finished attempt${maxAttempts === 1 ? "" : "s"}`}, and ${attemptsUsed} ${attemptsUsed === 1 ? "has" : "have"} been recorded. Your Assessments and their reports are available from your home page.`}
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

/** A direct take-page gate failure: what happened, and the one place to go next. */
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
