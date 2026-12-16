import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { EmployeeTopbar } from "@/components/EmployeeTopbar";
import { AttemptShellBar } from "@/components/assessment-attempt/AttemptShellBar";
import {
  AttemptSubmitPlate,
  AttemptUnavailablePlate,
} from "@/components/assessment-attempt/AttemptHandoff";
import { SessionRunner, toSessionRunnerQuestion } from "@/components/session-runner";
import { PageHeader } from "@/components/ui";
import { requireEmployeeIdentity } from "@/lib/auth/server";
import type { AuthIdentity } from "@/lib/auth/identity";
import {
  buildEmployeeAttemptTakeView,
  parsePositiveInteger,
} from "@/lib/employee-assessment-attempt";
import { getEmployeeQuestionAccess } from "@/lib/assessment-attempt-reads";
import { getSession } from "@/lib/engine";
import { examineeMaterials, isMultiSelect, materialItemsOrFallback } from "@/lib/examinee-view";
import "../../../styles/session.css";

export const dynamic = "force-dynamic";

type RouteIdentity = Awaited<ReturnType<typeof requireEmployeeIdentity>>;

/**
 * The Employee View take surface (ticket #24, #336, Attempt journey #343;
 * newest T-20261214-006 UI).
 *
 * It is deliberately the same Examinee View an admin previews: the same runners,
 * the same engine endpoints, the same evidence. The legacy **direct** route
 * (`/employee/questions/<key>` with no `assessmentId`) now redirects to the
 * Assessments list (#395); only the delivered path is served:
 *
 * - a **delivered** Question (`/employee/questions/<key>?assessmentId=<id>&attempt=<n>`)
 *   is **the quiz journey** (#372, extended to every Attempt by #376/#377/#378): the
 *   pinned Attempt's ordering gates what may open, an in-progress Attempt resumes the
 *   current Question (and a live Session is resumed even if the Question has since
 *   dropped out of Ready). The Attempt band carries Previous/Next arrows and the
 *   header's one **Submit assessment** submits the whole Attempt: an answer is saved
 *   when the employee moves away from the Question (Multiple choice selection, the
 *   Single prompt run, or the finished Conversation — a pending Session with no score
 *   or judge) and no Question-finished handoff overlay opens. An answered Question
 *   reopens with its saved answer (Multiple choice and Single prompt
 *   editable/re-answerable; a finished Conversation read-only); a later unanswered
 *   Question still follows the ordered progression. There is no overview page, no
 *   per-Question Submit & evaluate / Submit conversation and no per-Question score,
 *   answer key, feedback, judge-progress view or Session-report link: the Attempt's
 *   Questions are judged together at Submit assessment (#366).
 *
 * A live Session is resumed on either path even if the Question has since dropped
 * out of Ready: it was started under a snapshotted harness/config and its work
 * must never be lost.
 *
 * The legacy **direct** route never shows an immediate per-Question result or a
 * Session-report link either (#366): finishing returns to Employee home. The
 * Session is still stored and scored for the admin Session report.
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
  // #395: the legacy direct-Question route is retired. An employee reaches a
  // Question only inside a delivered Assessment; old direct links land on the
  // Assessments list. Historical direct Sessions stay admin-readable.
  if (query.assessmentId === undefined) redirect("/employee/assessments");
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
      <div className="shell">
        <EmployeeTopbar identity={identity} active="assessments" />
        <AttemptShellBar context={view.context} />
        <AttemptUnavailablePlate
          context={view.context}
          heading={view.heading}
          body={view.body}
        />
      </div>
    );
  }

  if (view.kind === "submit") {
    return (
      <div className="shell">
        <EmployeeTopbar identity={identity} active="assessments" />
        <AttemptShellBar context={view.context} />
        <AttemptSubmitPlate context={view.context} />
      </div>
    );
  }

  const { context, question, materialItems, activeSession, multiSelect } = view;
  const homeHref = "/employee";

  return (
    <SessionRunner
      question={toSessionRunnerQuestion(question)}
      materialItems={materialItems}
      multiSelect={multiSelect}
      delivery={{
        mode: "attempt",
        attempt: context,
        resume: activeSession,
        homeHref,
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

  // The take surface is the focus-mode workspace the Conversation and single-turn
  // sessions share (#353): the app chrome is absent, the session header owns the
  // back link and the one primary action, and the Question's attempt and limit
  // facts ride above the workspace on a single-turn Question. Finishing leaves
  // for Employee home under the direct delivery (#366), so no immediate
  // per-Question result or Session-report link is shown here.
  return (
    <SessionRunner
      question={toSessionRunnerQuestion(question)}
      materialItems={materialItems}
      multiSelect={multiSelect}
      delivery={{
        mode: "direct",
        homeHref: "/employee",
        resume: activeSession
          ? { sessionId: activeSession.sessionId, startedAt: activeSession.startedAt }
          : null,
      }}
      contextBanner={
        question.type === "conversation"
          ? null
          : {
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
                  ? "Prompt judged after submission"
                  : "Answer-key checked on submission",
              ],
            }
      }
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
      <EmployeeTopbar identity={identity} active="assessments" />
      <main className="wrap">
        <nav className="breadcrumb" aria-label="Breadcrumb">
          <Link href="/employee">Employee home</Link>
          <span>/</span>
          <Link href="/employee/assessments">Assessments</Link>
          <span>/</span>
          <span>{title}</span>
        </nav>
        <PageHeader kicker="Assessment" title={heading} subtitle={body} />
        <div className="plate">
          <div className="plate-body">
            <Link href="/employee" className="btn btn-primary">
              Back to home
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
