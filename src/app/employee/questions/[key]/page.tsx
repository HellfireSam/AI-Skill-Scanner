import Link from "next/link";
import { notFound } from "next/navigation";
import { AppTopbar } from "@/components/AppTopbar";
import { ConversationRunner } from "@/components/examinee/ConversationRunner";
import { ExamineeRunner } from "@/components/examinee/ExamineeRunner";
import { examineeMaterials, isMultiSelect, materialItemsOrFallback } from "@/lib/examinee-view";
import { getEmployeeQuestionAccess } from "@/lib/employee-workspace";
import { getSession } from "@/lib/engine";
import { requireEmployeeIdentity } from "@/lib/auth/server";
import { PageHeader, Stamp, TypeMark } from "@/components/ui";

export const dynamic = "force-dynamic";

/**
 * The Employee View take surface (ticket #24).
 *
 * It is deliberately the same Examinee View an admin previews: the same runners,
 * the same engine endpoints, the same evidence. The difference is the gate in
 * front of it — only a Ready Question in this employee's Function is takeable,
 * only while its Attempt Policy allows, and a live Session is resumed rather than
 * duplicated. A Question that is not Ready, or not this employee's, renders as
 * not-found or as an unavailable plate; it never leaks another Function's work.
 */
export default async function TakeAssessmentPage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const identity = await requireEmployeeIdentity();
  const access = await getEmployeeQuestionAccess(identity, key);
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

  return (
    <div className="shell">
      <AppTopbar identity={identity} homeHref="/employee" />

      <main className="wrap">
        <nav className="breadcrumb" aria-label="Breadcrumb">
          <Link href="/employee">Employee home</Link>
          <span>/</span>
          <span>{question.title}</span>
        </nav>

        <PageHeader
          title={question.title}
          subtitle={
            resuming
              ? "Windows closed, networks dropped or a deployment happened — this Session is resumed in place. The transcript and the Event stream continue from the last recorded Event, and any recorded Turns are preserved."
              : question.type === "open_ended"
                ? "One prompt, scored asynchronously by the judge. Your Turn is recorded immediately; the score appears when judging lands."
                : "One answer-key selection, scored synchronously and deterministically."
          }
          meta={
            <>
              <TypeMark type={question.type} multiSelect={multiSelect} />
              <Stamp tone={resuming ? "pending" : "measure"}>
                {resuming
                  ? "Resuming Session"
                  : unlimitedAttempts
                    ? `Attempt ${attemptNumber}`
                    : `Attempt ${attemptNumber} of ${maxAttempts}`}
              </Stamp>
              <Stamp tone="neutral">{unlimitedAttempts ? "Unlimited attempts" : `${remainingAttempts} left`}</Stamp>
              <Stamp tone="neutral">
                {Math.max(1, Math.round(question.timeLimitSeconds / 60))}-minute limit
              </Stamp>
            </>
          }
          actions={
            <Link href="/employee" className="btn btn-secondary">
              Back to Ready Questions
            </Link>
          }
        />

        <ExamineeRunner
          question={{
            key: question.key,
            title: question.title,
            type: question.type,
            statement: question.statement,
            desiredAnswer: question.desiredAnswer,
            timeLimitSeconds: question.timeLimitSeconds,
            rationale: question.rationale ?? "",
            options: question.options.map((option) => ({ id: option.id, label: option.label, text: option.text })),
          }}
          materialItems={materialItems}
          multiSelect={multiSelect}
          resumeSession={
            activeSession ? { sessionId: activeSession.sessionId, startedAt: activeSession.startedAt } : null
          }
          homeHref="/employee"
        />
      </main>

      <footer className="footer">
        <div className="footer-inner">
          <span>Examinee View · same surface an admin previews</span>
          <span>Session reports are frozen at finish; nothing here rewrites a stored score</span>
        </div>
      </footer>
    </div>
  );
}

/** A take-page gate failure: what happened, and the one place to go next. */
function UnavailablePlate({
  identity,
  title,
  heading,
  body,
}: {
  identity: Awaited<ReturnType<typeof requireEmployeeIdentity>>;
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
              Back to Ready Questions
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
