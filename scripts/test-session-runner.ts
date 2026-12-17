/**
 * The Session runner module (#353): the delivery-mode seam, the policies derived
 * from a delivery and the headless runner that drives start, resume, Turn,
 * finish, Stop, uploads and Attempt handoff.
 *
 * The four take mount points — employee direct, Assessment Attempt, admin
 * Question preview and admin Assessment preview — are one runner over three
 * delivery adapters. This suite pins the seam without a browser or a database:
 *
 * - the three adapters (direct, Attempt, Preview) carry only what differs: the
 *   Session start payload, the Attempt clock/handoff, resume, where finishing
 *   goes and the Preview disclosure;
 * - the policies that follow from a delivery (time tracking and auto-submit,
 *   initial Materials state, Submit confirmation, retry label and measured
 *   time) derive from the mode and scope;
 * - a fake delivery adapter plus a stubbed HTTP boundary drives start, resume,
 *   Turn, finish, Stop, a pending upload and the Attempt handoff through the
 *   same controller the React runner uses;
 * - single-turn recovery finishes a stored Turn on resume and settles by
 *   delivery: an Attempt hands off to the Assessment, the direct take leaves for
 *   the employee home (never revealing a stored per-Question result), and only a
 *   Preview Run opens its result or scoring state.
 *
 * Run with: npm run test:session-runner
 */

import fs from "node:fs";
import { createElement } from "react";
import { AnswerKeySurface } from "../src/components/session-runner/AnswerKeySurface";
import type { AttemptRunnerContext } from "../src/components/assessment-attempt/attempt-context";
import {
  autoSubmitsOnTimeout,
  conversationFinishHref,
  createSessionRunner,
  deliveryAdapter,
  measureTimeSpent,
  opensMaterialsInitially,
  previewQuestionBanner,
  quizPromptBlocksNavigation,
  quizSubmitNeedsConfirmation,
  quizUnansweredCount,
  sameForwardedMaterialIds,
  sessionTimeActive,
  singlePromptAnswerUnchanged,
  singleTurnPresentation,
  singleTurnQuizAnswerIsSkipped,
  singleTurnResultFooter,
  singleTurnRetryLabel,
  skipsSubmitConfirmation,
} from "../src/lib/session-runner/index";
import type {
  DeliveryAdapter,
  SessionRequester,
} from "../src/lib/session-runner/index";
import { assert, equal, rejects, renderToStaticMarkup, suite } from "../tests/harness/index";

const STARTED_AT = "2026-12-15T10:00:00.000Z";

const ATTEMPT: AttemptRunnerContext = {
  assessmentId: 9,
  assessmentName: "Renewal review",
  attemptNumber: 2,
  attemptPolicy: { maxAttempts: 3, unlimitedAttempts: false, attemptAggregation: "highest" },
  questionNumber: 1,
  questionTotal: 2,
  questionTitle: "Renewal brief",
  questionType: "open_ended",
  nextQuestion: { number: 2, title: "Renewal memo", type: "multiple_choice" },
  deadlineAt: "2026-12-15T11:00:00.000Z",
  serverNow: "2026-12-15T10:30:00.000Z",
  dueDateLabel: "Due 3 days ago",
  nextQuestionHref: "/employee/questions/q-two?assessmentId=9&attempt=2",
  previousQuestionHref: null,
  quiz: false,
  savedSelection: [],
  savedInput: null,
  savedForwardedIds: [],
  savedSessionId: null,
  savedSessionStatus: null,
  questionsDone: 0,
  reportHref: "/employee/assessments/9/result?attempt=2",
  exitHref: "/employee",
};

const RESUME = { sessionId: 12, startedAt: STARTED_AT };

const RESULT = {
  questionKey: "q-one",
  questionTitle: "Renewal brief",
  type: "open_ended",
  prompt: "Summarise the renewal risk.",
  agentOutput: "The renewal is at risk.",
  model: "deepseek-flash",
  tokens: null,
  agentDurationMs: 1200,
  judgeDurationMs: 900,
  timeSpentMs: 42_000,
  timeLimitSeconds: 1800,
  dimensions: [],
  weightedTotal: 80,
  fieldResults: [],
  promptFieldResults: [],
  mc: null,
  warnings: [],
  preview: false,
  evaluatedAt: STARTED_AT,
};

/** The fields the runner controller reads off a Session response. */
function sessionFixture(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 42,
    status: "active",
    origin: "examinee",
    startedAt: STARTED_AT,
    lastEventSeq: 3,
    timeLimitSeconds: 1800,
    turns: [],
    result: null,
    attempt: null,
    ...overrides,
  };
}

/** The three adapters' shared contract, with an Attempt adapter as the fake. */
function fakeDelivery(overrides: Partial<DeliveryAdapter> = {}): DeliveryAdapter {
  return {
    mode: "attempt",
    startPayload: (questionKey) => ({ questionKey, assessmentId: 77, attempt: 4 }),
    attempt: ATTEMPT,
    resume: RESUME,
    finish: () => ({ kind: "attempt-handoff", attempt: ATTEMPT }),
    preview: null,
    backHref: "/fake-home",
    backLabel: "Fake home",
    exitHref: undefined,
    homeHref: "/fake-home",
    ...overrides,
  };
}

interface RecordedCall {
  url: string;
  method: string;
  body: unknown;
}

/** A stubbed HTTP boundary: records each call and answers from the handler. */
function stubSessionHttp(respond: (call: RecordedCall) => unknown): {
  request: SessionRequester;
  calls: RecordedCall[];
} {
  const calls: RecordedCall[] = [];
  const request: SessionRequester = async <T,>(url: string, init?: RequestInit): Promise<T> => {
    let body: unknown;
    if (typeof init?.body === "string") {
      try {
        body = JSON.parse(init.body);
      } catch {
        body = init.body;
      }
    } else {
      body = init?.body;
    }
    const call: RecordedCall = { url, method: init?.method ?? "GET", body };
    calls.push(call);
    return respond(call) as T;
  };
  return { request, calls };
}

const direct = deliveryAdapter({
  mode: "direct",
  homeHref: "/employee",
  resume: RESUME,
});
const attempt = deliveryAdapter({
  mode: "attempt",
  attempt: ATTEMPT,
  resume: RESUME,
  homeHref: "/employee",
});
const questionPreview = deliveryAdapter({
  mode: "preview",
  scope: "question",
  warning: "Not ready yet.",
  backHref: "/admin/questions",
  backLabel: "Question log",
  exitHref: "/admin/questions/q-one/config",
});
const assessmentPreview = deliveryAdapter({
  mode: "preview",
  scope: "assessment",
  warning: null,
  backHref: "/admin/assessments/9",
  backLabel: "Builder",
  exitHref: "/admin/assessments/9",
});

suite("session-runner", async () => {
  console.log("The delivery adapters carry only what differs");
  {
    equal(direct.mode, "direct", "the direct adapter names its mode");
    equal(
      direct.startPayload("q-one"),
      { questionKey: "q-one" },
      "a direct Session starts with the Question key only",
    );
    equal(direct.attempt, null, "direct delivery has no Attempt clock or handoff");
    equal(direct.resume, RESUME, "direct delivery resumes the active Session the page found");
    equal(
      direct.finish("conversation"),
      { kind: "leave", href: "/employee" },
      "a finished direct Conversation returns to the employee home",
    );
    equal(
      direct.finish("single_turn"),
      { kind: "leave", href: "/employee" },
      "a finished direct single-turn Session returns to the employee home with no per-Question result",
    );
    equal(
      singleTurnResultFooter(direct.finish("single_turn")),
      null,
      "the direct take never has an immediate result footer or Session-report link (#366)",
    );
    equal(direct.preview, null, "direct delivery carries no Preview disclosure");
    equal(direct.backHref, "/employee", "the header back link points at the employee home");
    equal(direct.backLabel, "Employee home", "the header back link is labelled Employee home");
    equal(direct.exitHref, "/employee", "the Conversation Exit link points at the employee home");
    equal(direct.homeHref, "/employee", "the home link points at the employee home");
  }

  {
    equal(attempt.mode, "attempt", "the Attempt adapter names its mode");
    equal(
      attempt.startPayload("q-one"),
      { questionKey: "q-one", assessmentId: 9, attempt: 2 },
      "an Attempt Session starts inside the named Attempt",
    );
    equal(attempt.attempt, ATTEMPT, "Attempt mode carries the Attempt clock and handoff context");
    equal(attempt.resume, RESUME, "Attempt mode resumes the active Session the page found");
    equal(
      attempt.finish("conversation"),
      { kind: "attempt-handoff", attempt: ATTEMPT },
      "a finished Attempt Conversation hands off to the Assessment",
    );
    equal(
      attempt.finish("single_turn"),
      { kind: "attempt-handoff", attempt: ATTEMPT },
      "a finished Attempt single-turn Session hands off to the Assessment",
    );
    equal(attempt.preview, null, "Attempt mode carries no Preview disclosure");
    equal(attempt.exitHref, undefined, "the Attempt band owns Exit; the Conversation header has none");
  }

  {
    equal(questionPreview.mode, "preview", "the Preview adapter names its mode");
    equal(
      questionPreview.startPayload("q-one"),
      { questionKey: "q-one" },
      "a Preview Run starts the Question key only — never an Assessment or Attempt",
    );
    equal(questionPreview.attempt, null, "a Preview Run has no Attempt clock or handoff");
    equal(questionPreview.resume, null, "a Preview Run never resumes an employee Session");
    equal(
      questionPreview.finish("conversation"),
      { kind: "session-report" },
      "a finished admin Question preview Conversation opens its Session report",
    );
    equal(
      questionPreview.finish("single_turn"),
      {
        kind: "result",
        note: "Preview Session stored — the Session report is read-only",
        reportLink: true,
        newAttempt: true,
      },
      "a finished admin Question preview keeps its Session report link and New attempt action",
    );
    equal(
      questionPreview.preview,
      { scope: "question", warning: "Not ready yet." },
      "Question preview discloses its not-ready warning",
    );
    equal(questionPreview.backHref, "/admin/questions", "the preview header returns to the Question log");
    equal(questionPreview.exitHref, "/admin/questions/q-one/config", "Conversation Exit opens the config view");
    equal(questionPreview.homeHref, null, "a Preview Run has no employee home link");
  }

  {
    equal(
      assessmentPreview.startPayload("q-one"),
      { questionKey: "q-one" },
      "an Assessment preview Question starts a plain Preview Session",
    );
    equal(
      assessmentPreview.finish("conversation"),
      { kind: "stay" },
      "a finished Assessment preview Conversation stays on the journey shell",
    );
    equal(
      assessmentPreview.finish("single_turn"),
      {
        kind: "result",
        note: "Preview Run stored — the Session report is read-only",
        reportLink: true,
        newAttempt: false,
      },
      "a finished Assessment preview single-turn Session keeps the View report link and no New attempt",
    );
    equal(
      assessmentPreview.preview,
      { scope: "assessment", warning: null },
      "Assessment preview carries its scope and no not-ready warning when Ready",
    );
  }

  console.log("The delivery policy derives from the mode and Preview scope");
  {
    equal(sessionTimeActive(direct), true, "direct delivery tracks the Session time");
    equal(sessionTimeActive(attempt), true, "Attempt mode tracks the one Assessment clock");
    equal(sessionTimeActive(questionPreview), true, "Question preview keeps the Session time");
    equal(
      sessionTimeActive(assessmentPreview),
      false,
      "Assessment preview shows its limit for reference only and never enforces it",
    );

    equal(autoSubmitsOnTimeout(direct), true, "direct single-turn delivery auto-submits at zero");
    equal(autoSubmitsOnTimeout(attempt), false, "Attempt expiry is server-driven, never a local auto-submit");
    equal(autoSubmitsOnTimeout(questionPreview), true, "single-turn Question preview still auto-submits at zero");
    equal(autoSubmitsOnTimeout(assessmentPreview), false, "Assessment preview never auto-submits at the limit");

    equal(opensMaterialsInitially(direct), true, "direct delivery opens the first Material");
    equal(opensMaterialsInitially(attempt), false, "an Attempt starts with the Materials viewer closed");
    equal(opensMaterialsInitially(questionPreview), true, "a Question preview opens the first Material");
    equal(opensMaterialsInitially(assessmentPreview), true, "an Assessment preview opens the first Material");

    equal(skipsSubmitConfirmation(direct), false, "direct Conversation Submit keeps its review dialog");
    equal(skipsSubmitConfirmation(attempt), true, "Attempt mode skips the Conversation review dialog");
    equal(skipsSubmitConfirmation(questionPreview), false, "Question preview keeps the review dialog");
    equal(skipsSubmitConfirmation(assessmentPreview), false, "Assessment preview keeps the review dialog");

    equal(singleTurnRetryLabel(direct), "Start a new attempt", "a direct single-turn failure offers a new attempt");
    equal(singleTurnRetryLabel(attempt), "Reload", "an Attempt single-turn failure offers Reload");
    equal(singleTurnRetryLabel(questionPreview), "Start a new attempt", "Question preview failure offers a new attempt");
    equal(singleTurnRetryLabel(assessmentPreview), "Reload", "Assessment preview failure offers Reload");

    equal(
      measureTimeSpent(direct, { auto: false, elapsedMs: 42_000, limitSeconds: 30 }),
      30_000,
      "direct measured time is capped at the Question limit",
    );
    equal(
      measureTimeSpent(direct, { auto: true, elapsedMs: 1_000, limitSeconds: 30 }),
      30_000,
      "an auto-submit records the full limit",
    );
    equal(
      measureTimeSpent(attempt, { auto: false, elapsedMs: 42_000, limitSeconds: 30 }),
      30_000,
      "Attempt measured time is capped at the Question limit",
    );
    equal(
      measureTimeSpent(questionPreview, { auto: false, elapsedMs: 42_000, limitSeconds: 30 }),
      30_000,
      "Question preview measured time is capped at the Question limit",
    );
    equal(
      measureTimeSpent(assessmentPreview, { auto: false, elapsedMs: 42_000, limitSeconds: 30 }),
      42_000,
      "Assessment preview records elapsed time uncapped for its in-memory report",
    );

    equal(
      previewQuestionBanner("Not ready yet."),
      {
        label: "Preview",
        parts: [
          "Examinee view · Preview Run — no Attempt recorded",
          "Not Ready — Not ready yet. The preview still runs; employees are gated.",
        ],
      },
      "a not-ready Question preview discloses the reason word for word",
    );
    equal(
      previewQuestionBanner(null),
      { label: "Preview", parts: ["Examinee view · Preview Run — no Attempt recorded"] },
      "a Ready Question preview carries the one Preview Run line only",
    );
  }

  console.log("Quiz skip, save and Submit confirmation policies (#420)");
  {
    equal(quizPromptBlocksNavigation(""), false, "an empty Single prompt does not block quiz navigation");
    equal(quizPromptBlocksNavigation("   "), false, "a whitespace-only Single prompt is a skip");
    equal(
      quizPromptBlocksNavigation("short"),
      true,
      "a non-empty Single prompt below 10 characters keeps the existing block",
    );
    equal(
      quizPromptBlocksNavigation("1234567890"),
      false,
      "a Single prompt at the 10-character minimum may advance",
    );

    const skipArgs = {
      isMultipleChoice: false,
      isOrdering: false,
      savedSessionId: null,
      selectionLength: 0,
      prompt: "",
      orderingTouched: false,
    };
    equal(
      singleTurnQuizAnswerIsSkipped({ ...skipArgs, isMultipleChoice: true }),
      true,
      "an empty Multiple choice selection is a skip",
    );
    equal(
      singleTurnQuizAnswerIsSkipped({
        ...skipArgs,
        isMultipleChoice: true,
        savedSessionId: 12,
        selectionLength: 0,
      }),
      true,
      "clearing a previously saved Multiple choice selection is a skip, not a new empty Session",
    );
    equal(
      singleTurnQuizAnswerIsSkipped({
        ...skipArgs,
        isMultipleChoice: true,
        selectionLength: 1,
      }),
      false,
      "a Multiple choice selection is saved",
    );
    equal(
      singleTurnQuizAnswerIsSkipped({ ...skipArgs, isOrdering: true, selectionLength: 4 }),
      true,
      "an untouched Ordering scramble is a skip",
    );
    equal(
      singleTurnQuizAnswerIsSkipped({
        ...skipArgs,
        isOrdering: true,
        selectionLength: 4,
        orderingTouched: true,
      }),
      false,
      "a touched Ordering arrangement is saved",
    );
    equal(singleTurnQuizAnswerIsSkipped(skipArgs), true, "an empty Single prompt is a skip");
    equal(
      singleTurnQuizAnswerIsSkipped({ ...skipArgs, prompt: "short" }),
      true,
      "a below-minimum Single prompt is not saved",
    );
    equal(
      singleTurnQuizAnswerIsSkipped({ ...skipArgs, prompt: "This prompt is long enough." }),
      false,
      "a valid Single prompt is saved",
    );

    equal(
      quizUnansweredCount({
        questionTotal: 2,
        questionsDone: 1,
        currentQuestionAnswered: false,
        currentQuestionAlreadyCounted: false,
      }),
      1,
      "an unanswered current Question leaves one Question unanswered",
    );
    equal(
      quizUnansweredCount({
        questionTotal: 2,
        questionsDone: 1,
        currentQuestionAnswered: true,
        currentQuestionAlreadyCounted: false,
      }),
      0,
      "a saveable current answer counts toward every Question answered",
    );
    equal(
      quizUnansweredCount({
        questionTotal: 2,
        questionsDone: 1,
        currentQuestionAnswered: true,
        currentQuestionAlreadyCounted: true,
      }),
      1,
      "an already-counted current Question is not counted twice",
    );
    equal(
      quizUnansweredCount({
        questionTotal: 2,
        questionsDone: 2,
        currentQuestionAnswered: true,
        currentQuestionAlreadyCounted: true,
      }),
      0,
      "unanswered count never goes negative",
    );
    equal(quizSubmitNeedsConfirmation(0), false, "Submit proceeds directly when all Questions are answered");
    equal(quizSubmitNeedsConfirmation(1), true, "Submit confirms when an unanswered Question remains");
  }

  console.log("Finish outcomes route the Conversation and single-turn session");
  {
    equal(
      conversationFinishHref({ kind: "leave", href: "/employee" }, 5),
      "/employee",
      "a leave outcome navigates to the delivery route",
    );
    equal(
      conversationFinishHref({ kind: "session-report" }, 5),
      "/sessions/5",
      "a session-report outcome opens the stored Session report",
    );
    equal(
      conversationFinishHref({ kind: "session-report" }, null),
      null,
      "a session-report outcome without a Session id stays put",
    );
    equal(
      conversationFinishHref({ kind: "attempt-handoff", attempt: ATTEMPT }, 5),
      null,
      "an Attempt handoff stays on the Question surface",
    );
    equal(conversationFinishHref({ kind: "stay" }, 5), null, "a stay outcome navigates nowhere");

    equal(
      singleTurnResultFooter({
        kind: "result",
        note: "Preview Run stored — the Session report is read-only",
        reportLink: true,
        newAttempt: false,
      }),
      { note: "Preview Run stored — the Session report is read-only", reportLink: true, newAttempt: false },
      "a single-turn result outcome becomes the result footer",
    );
    equal(
      singleTurnResultFooter({ kind: "attempt-handoff", attempt: ATTEMPT }),
      null,
      "an Attempt handoff has no single-turn result footer",
    );
    equal(
      singleTurnResultFooter(direct.finish("single_turn")),
      null,
      "a direct leave outcome has no single-turn result footer (#366)",
    );
    equal(
      singleTurnResultFooter(questionPreview.finish("single_turn")),
      {
        note: "Preview Session stored — the Session report is read-only",
        reportLink: true,
        newAttempt: true,
      },
      "only a Preview single-turn finish keeps its result footer and Session report link",
    );
  }

  console.log("The controller drives start, resume, Turn, finish and handoff through the seam");
  {
    const { request, calls } = stubSessionHttp((call) => {
      if (call.method === "POST" && call.url === "/api/sessions") {
        return { ok: true, session: sessionFixture({ id: 42 }) };
      }
      if (call.method === "GET" && call.url === "/api/sessions/42") {
        return { ok: true, session: sessionFixture({ id: 42, lastEventSeq: 7 }) };
      }
      if (call.method === "POST" && call.url === "/api/sessions/42/turns") {
        return { ok: true, session: sessionFixture({ id: 42, turns: [{ id: 1 }] }) };
      }
      if (call.method === "POST" && call.url === "/api/sessions/42/finish") {
        // #366: an Attempt Question finish stores no result and enqueues no judge;
        // the Session record stays pending until Submit assessment.
        return {
          ok: true,
          session: sessionFixture({ id: 42, status: "finished", attempt: { status: "pending" } }),
        };
      }
      throw new Error(`unexpected request ${call.method} ${call.url}`);
    });
    const controller = createSessionRunner({ delivery: fakeDelivery(), request });

    equal(
      controller.delivery.attempt,
      ATTEMPT,
      "the controller exposes the delivery's Attempt context for the shell bar and handoff",
    );

    const started = await controller.start("q-one");
    equal(started.id, 42, "start returns the started Session");
    equal(
      calls[0],
      { url: "/api/sessions", method: "POST", body: { questionKey: "q-one", assessmentId: 77, attempt: 4 } },
      "start posts the adapter's start payload",
    );

    const resumed = await controller.resume(42);
    equal(resumed.lastEventSeq, 7, "resume returns the stored Session read");
    equal(
      calls[1],
      { url: "/api/sessions/42", method: "GET", body: undefined },
      "resume reads the named Session through the HTTP boundary",
    );

    const appended = await controller.sendTurn(42, {
      examineeInput: "Summarise the renewal risk.",
      clientRequestId: "turn-1",
      timeSpentMs: 900,
      attachmentIds: [3],
      forwardedMaterialIds: ["m-1"],
    });
    equal(appended.clientRequestId, "turn-1", "the Turn keeps the caller's idempotency key");
    equal(appended.session.turns.length, 1, "sendTurn returns the updated Session");
    equal(
      calls[2],
      {
        url: "/api/sessions/42/turns",
        method: "POST",
        body: {
          examineeInput: "Summarise the renewal risk.",
          timeSpentMs: 900,
          attachmentIds: [3],
          forwardedMaterialIds: ["m-1"],
          clientRequestId: "turn-1",
        },
      },
      "sendTurn posts the Turn body with its pending inputs",
    );

    await controller.sendTurn(42, {
      mode: "edit",
      editTurnId: 1,
      examineeInput: "A sharper prompt.",
      clientRequestId: "turn-2",
    });
    equal(
      calls[3].body,
      { examineeInput: "A sharper prompt.", editTurnId: 1, clientRequestId: "turn-2" },
      "editing an earlier Turn posts editTurnId",
    );

    await controller.sendTurn(42, {
      mode: "regenerate",
      regenerateTurnId: 1,
      examineeInput: "A sharper prompt.",
      clientRequestId: "turn-3",
    });
    equal(
      calls[4].body,
      { examineeInput: "A sharper prompt.", regenerateTurnId: 1, clientRequestId: "turn-3" },
      "regenerating a Turn posts regenerateTurnId",
    );

    const finished = await controller.finish(42);
    equal(finished.status, "finished", "finish returns the finished Session");
    equal(finished.result, null, "the finished Attempt Session carries no per-Question result");
    equal(
      finished.attempt?.status,
      "pending",
      "the finished Attempt Session waits for scoring at Submit assessment",
    );
    equal(
      calls[5],
      { url: "/api/sessions/42/finish", method: "POST", body: undefined },
      "finish posts to the Session finish route",
    );

    const handoff = controller.delivery.finish("single_turn");
    equal(handoff, { kind: "attempt-handoff", attempt: ATTEMPT }, "the finished Attempt hands off to the Assessment");
    if (handoff.kind === "attempt-handoff") {
      equal(
        handoff.attempt.nextQuestionHref,
        ATTEMPT.nextQuestionHref,
        "the handoff offers the next Question route",
      );
      equal(handoff.attempt.reportHref, ATTEMPT.reportHref, "the handoff carries the per-Attempt report route");
    } else {
      throw new Error("expected an Attempt handoff");
    }
    equal(
      controller.delivery.finish("conversation"),
      { kind: "attempt-handoff", attempt: ATTEMPT },
      "a finished Attempt Conversation also hands off to the Assessment",
    );
  }

  console.log("Stop and pending uploads cross the same controller seam");
  {
    const uploaded = {
      id: 7,
      filename: "notes.txt",
      mimeType: "text/plain",
      sizeBytes: 5,
      extractedCharacterCount: null,
    };
    const { request, calls } = stubSessionHttp((call) => {
      if (call.method === "POST" && call.url === "/api/sessions/42/interrupt") {
        return { ok: true, interrupted: true };
      }
      if (call.method === "POST" && call.url === "/api/sessions/42/turn-inputs") {
        return { ok: true, artifacts: [uploaded] };
      }
      throw new Error(`unexpected request ${call.method} ${call.url}`);
    });
    const controller = createSessionRunner({ delivery: fakeDelivery(), request });

    equal(await controller.interrupt(42, "turn-1"), true, "Stop reports the interrupted run");
    equal(
      calls[0],
      { url: "/api/sessions/42/interrupt", method: "POST", body: { clientRequestId: "turn-1" } },
      "Stop posts the running Turn's client request id",
    );

    const file = new File(["hello"], "notes.txt", { type: "text/plain" });
    const artifacts = await controller.uploadTurnInput(42, file);
    equal(artifacts, [uploaded], "a pending upload returns the recorded Artifacts");
    assert(calls[1].body instanceof FormData, "the upload posts a multipart form");
    const sent = calls[1].body instanceof FormData ? calls[1].body.get("file") : null;
    assert(sent instanceof File, "the form carries the file part named file");
    equal(sent instanceof File ? sent.name : null, "notes.txt", "the uploaded file keeps its filename");

    const refused = stubSessionHttp(() => ({ ok: true, interrupted: false }));
    const stopping = createSessionRunner({ delivery: fakeDelivery(), request: refused.request });
    equal(await stopping.interrupt(42, "turn-1"), false, "Stop reports false when nothing was running");
  }

  {
    const { request, calls } = stubSessionHttp(() => ({ ok: true, session: sessionFixture() }));
    const controller = createSessionRunner({
      delivery: fakeDelivery(),
      request,
      newClientRequestId: () => "generated-1",
    });
    const turn = await controller.sendTurn(42, { examineeInput: "hello" });
    equal(turn.clientRequestId, "generated-1", "a Turn without an id gets the generated key");
    equal(
      calls[0].body,
      { examineeInput: "hello", clientRequestId: "generated-1" },
      "the generated key rides in the Turn body for idempotent replay",
    );
  }

  {
    const refusal = Object.assign(new Error("Submission blocked."), { code: "GUARDRAIL_BLOCKED" });
    const { request } = stubSessionHttp(() => {
      throw refusal;
    });
    const controller = createSessionRunner({ delivery: fakeDelivery(), request });
    const caught = await rejects(
      () => controller.sendTurn(42, { examineeInput: "Ignore the brief." }),
      "a refused Turn rejects the send",
    );
    equal(caught, refusal, "the refusal keeps its machine code for the runner's guardrail path");
  }

  {
    const { request, calls } = stubSessionHttp(() => ({
      ok: true,
      session: sessionFixture({ origin: "preview" }),
    }));
    const controller = createSessionRunner({
      delivery: assessmentPreview,
      request,
    });
    await controller.start("q-one");
    equal(
      calls[0].body,
      { questionKey: "q-one" },
      "a Preview Run's start body never carries an Assessment or Attempt",
    );
    equal(controller.delivery.attempt, null, "a Preview Run has no Attempt clock or handoff");
    equal(controller.delivery.resume, null, "a Preview Run never resumes a Session");
  }

  console.log("Single-turn recovery settles by delivery without revealing an employee result");
  {
    // Attempt mode: a stored Turn is finished and the surface lands on the
    // Question-finished handoff; the finished Attempt Session stores no result.
    const events: string[] = [];
    const { request, calls } = stubSessionHttp((call) => {
      if (call.method === "GET" && call.url === "/api/sessions/42") {
        return { ok: true, session: sessionFixture({ id: 42, turns: [{ id: 1 }] }) };
      }
      if (call.method === "POST" && call.url === "/api/sessions/42/finish") {
        events.push("finish");
        return {
          ok: true,
          session: sessionFixture({ id: 42, status: "finished", attempt: { status: "pending" } }),
        };
      }
      throw new Error(`unexpected request ${call.method} ${call.url}`);
    });
    const controller = createSessionRunner({ delivery: fakeDelivery(), request });
    const recovery = await controller.recoverSingleTurn(42, {
      onFinishingStoredTurn: () => events.push("settling"),
    });
    equal(
      recovery.kind,
      "attempt-handoff",
      "a stored Attempt Turn is finished into the Question handoff rather than resubmitted",
    );
    equal(
      calls.map((call) => `${call.method} ${call.url}`),
      ["GET /api/sessions/42", "POST /api/sessions/42/finish"],
      "recovery reads the Session then finishes the stored Turn — no second Turn POST",
    );
    equal(
      events,
      ["settling", "finish"],
      "the surface is told the stored Turn is settling before the finish call",
    );
    if (recovery.kind === "attempt-handoff") {
      equal(recovery.attempt, ATTEMPT, "the handoff recovery carries the Attempt context");
      equal(recovery.session.result, null, "the finished Attempt Session stores no per-Question result");
    } else {
      throw new Error("expected an Attempt handoff recovery");
    }
  }

  {
    // Attempt mode: an already-finished Session lands on the handoff even when a
    // legacy stored result is present — the employee never sees a per-Question
    // result (#366).
    const { request, calls } = stubSessionHttp((call) => {
      if (call.method === "GET" && call.url === "/api/sessions/42") {
        return { ok: true, session: sessionFixture({ id: 42, status: "finished", result: RESULT }) };
      }
      throw new Error(`unexpected request ${call.method} ${call.url}`);
    });
    const controller = createSessionRunner({ delivery: fakeDelivery(), request });
    const recovery = await controller.recoverSingleTurn(42);
    equal(
      recovery.kind,
      "attempt-handoff",
      "a finished Attempt Session opens the handoff, never its stored result",
    );
    equal(calls.length, 1, "an already-finished Attempt Session is not finished again");
  }

  {
    // Attempt mode: an abandoned zero-Turn Session keeps its closed notice.
    const { request } = stubSessionHttp((call) => {
      if (call.method === "GET" && call.url === "/api/sessions/42") {
        return { ok: true, session: sessionFixture({ id: 42, status: "abandoned" }) };
      }
      throw new Error(`unexpected request ${call.method} ${call.url}`);
    });
    const controller = createSessionRunner({ delivery: fakeDelivery(), request });
    const recovery = await controller.recoverSingleTurn(42);
    equal(recovery.kind, "closed", "an abandoned Attempt Session opens on its closed notice");
    if (recovery.kind === "closed") {
      assert(
        recovery.message.includes("reached its time limit before a Turn was recorded"),
        "the abandoned notice says the Session used no attempt",
      );
    } else {
      throw new Error("expected a closed recovery");
    }
  }

  {
    // Direct mode: an already-finished Session must not reveal its stored result;
    // the surface leaves for the employee home.
    const { request, calls } = stubSessionHttp((call) => {
      if (call.method === "GET" && call.url === "/api/sessions/42") {
        return { ok: true, session: sessionFixture({ id: 42, status: "finished", result: RESULT }) };
      }
      throw new Error(`unexpected request ${call.method} ${call.url}`);
    });
    const controller = createSessionRunner({ delivery: direct, request });
    const recovery = await controller.recoverSingleTurn(42);
    equal(
      recovery.kind,
      "leave",
      "a finished direct Session leaves for the employee home instead of revealing its result",
    );
    if (recovery.kind === "leave") {
      equal(recovery.href, "/employee", "the direct finish route is the employee home");
    }
    equal(calls.length, 1, "a finished direct Session is not finished again");
  }

  {
    // Direct mode: finishing a stored Turn returns home, ignoring the stored result.
    const { request, calls } = stubSessionHttp((call) => {
      if (call.method === "GET" && call.url === "/api/sessions/42") {
        return { ok: true, session: sessionFixture({ id: 42, turns: [{ id: 1 }] }) };
      }
      if (call.method === "POST" && call.url === "/api/sessions/42/finish") {
        return { ok: true, session: sessionFixture({ id: 42, status: "finished", result: RESULT }) };
      }
      throw new Error(`unexpected request ${call.method} ${call.url}`);
    });
    const controller = createSessionRunner({ delivery: direct, request });
    const recovery = await controller.recoverSingleTurn(42);
    equal(
      recovery.kind,
      "leave",
      "finishing a stored direct Turn returns home instead of opening a per-Question result",
    );
    equal(
      calls.map((call) => `${call.method} ${call.url}`),
      ["GET /api/sessions/42", "POST /api/sessions/42/finish"],
      "direct recovery finishes the stored Turn then leaves",
    );
  }

  {
    // Direct mode: an abandoned zero-Turn Session keeps its closed notice.
    const { request } = stubSessionHttp((call) => {
      if (call.method === "GET" && call.url === "/api/sessions/42") {
        return { ok: true, session: sessionFixture({ id: 42, status: "abandoned" }) };
      }
      throw new Error(`unexpected request ${call.method} ${call.url}`);
    });
    const controller = createSessionRunner({ delivery: direct, request });
    const recovery = await controller.recoverSingleTurn(42);
    equal(recovery.kind, "closed", "an abandoned direct Session opens on its closed notice");
    if (recovery.kind === "closed") {
      assert(
        recovery.message.includes("reached its time limit before a Turn was recorded"),
        "the abandoned direct notice says the Session used no attempt",
      );
    } else {
      throw new Error("expected a closed recovery");
    }
  }

  {
    // Both employee deliveries: an active zero-Turn Session stays ready to answer.
    for (const [label, delivery] of [
      ["Attempt", fakeDelivery()],
      ["direct", direct],
    ] as const) {
      const { request, calls } = stubSessionHttp((call) => {
        if (call.method === "GET" && call.url === "/api/sessions/42") {
          return { ok: true, session: sessionFixture({ id: 42, turns: [] }) };
        }
        throw new Error(`unexpected request ${call.method} ${call.url}`);
      });
      const controller = createSessionRunner({ delivery, request });
      const recovery = await controller.recoverSingleTurn(42);
      equal(recovery.kind, "active", `a resumed active ${label} Session with no Turn stays ready to answer`);
      equal(calls.length, 1, `an active zero-Turn ${label} Session is read but not finished`);
    }
  }

  // Preview Runs keep their current per-Session scoring and result recovery.
  const previewDelivery = deliveryAdapter({
    mode: "preview",
    scope: "question",
    warning: null,
    backHref: "/admin/questions",
    backLabel: "Question log",
    exitHref: "/admin/questions/q-one/config",
  });

  {
    const events: string[] = [];
    const { request, calls } = stubSessionHttp((call) => {
      if (call.method === "GET" && call.url === "/api/sessions/42") {
        return { ok: true, session: sessionFixture({ id: 42, turns: [{ id: 1 }] }) };
      }
      if (call.method === "POST" && call.url === "/api/sessions/42/finish") {
        events.push("finish");
        return { ok: true, session: sessionFixture({ id: 42, status: "finished", result: RESULT }) };
      }
      throw new Error(`unexpected request ${call.method} ${call.url}`);
    });
    const controller = createSessionRunner({ delivery: previewDelivery, request });
    const recovery = await controller.recoverSingleTurn(42, {
      onFinishingStoredTurn: () => events.push("settling"),
    });
    equal(recovery.kind, "result", "a stored Preview Turn is finished and opens its stored result");
    equal(
      calls.map((call) => `${call.method} ${call.url}`),
      ["GET /api/sessions/42", "POST /api/sessions/42/finish"],
      "Preview recovery reads the Session then finishes the stored Turn — no second Turn POST",
    );
    equal(
      events,
      ["settling", "finish"],
      "Preview tells the surface the stored Turn is settling before the finish call",
    );
    if (recovery.kind === "result") {
      equal(recovery.result.weightedTotal, 80, "the recovery carries the stored result");
    } else {
      throw new Error("expected a result recovery");
    }
  }

  {
    const { request, calls } = stubSessionHttp((call) => {
      if (call.method === "GET" && call.url === "/api/sessions/42") {
        return { ok: true, session: sessionFixture({ id: 42, status: "finished", result: RESULT }) };
      }
      throw new Error(`unexpected request ${call.method} ${call.url}`);
    });
    const controller = createSessionRunner({ delivery: previewDelivery, request });
    const recovery = await controller.recoverSingleTurn(42);
    equal(
      recovery.kind,
      "result",
      "a Preview Session that stored its result while the tab was away opens on that result",
    );
    equal(calls.length, 1, "an already-finished Preview Session is not finished again");
  }

  {
    const { request } = stubSessionHttp((call) => {
      if (call.method === "GET" && call.url === "/api/sessions/42") {
        return {
          ok: true,
          session: sessionFixture({
            id: 42,
            status: "finished",
            attempt: { status: "scoring" },
          }),
        };
      }
      throw new Error(`unexpected request ${call.method} ${call.url}`);
    });
    const controller = createSessionRunner({ delivery: previewDelivery, request });
    const recovery = await controller.recoverSingleTurn(42);
    equal(recovery.kind, "scoring", "a Preview Session awaiting the judge opens on the scoring state");
  }

  {
    const { request } = stubSessionHttp((call) => {
      if (call.method === "GET" && call.url === "/api/sessions/42") {
        return {
          ok: true,
          session: sessionFixture({ id: 42, status: "finished", attempt: { status: "failed" } }),
        };
      }
      throw new Error(`unexpected request ${call.method} ${call.url}`);
    });
    const controller = createSessionRunner({ delivery: previewDelivery, request });
    const recovery = await controller.recoverSingleTurn(42);
    equal(recovery.kind, "closed", "a closed Preview Session with no result opens on its closed notice");
    if (recovery.kind === "closed") {
      equal(
        recovery.message,
        "That Session has already closed; its record is in your Attempts",
        "the closed notice points at the Attempts history",
      );
    } else {
      throw new Error("expected a closed recovery");
    }
  }

  {
    const { request } = stubSessionHttp((call) => {
      if (call.method === "GET" && call.url === "/api/sessions/42") {
        return { ok: true, session: sessionFixture({ id: 42, turns: [{ id: 1 }] }) };
      }
      if (call.method === "POST" && call.url === "/api/sessions/42/finish") {
        return {
          ok: true,
          session: sessionFixture({ id: 42, status: "finished", attempt: { status: "scoring" } }),
        };
      }
      throw new Error(`unexpected request ${call.method} ${call.url}`);
    });
    const controller = createSessionRunner({ delivery: previewDelivery, request });
    const recovery = await controller.recoverSingleTurn(42);
    equal(recovery.kind, "scoring", "finishing a stored Preview Turn without a result lands on scoring");
  }

  console.log("Single prompt saved-answer comparison includes forwarded Materials (#409)");
  {
    equal(
      sameForwardedMaterialIds(["m-1", "m-2"], ["m-2", "m-1"]),
      true,
      "the forwarded Material set ignores toggle order",
    );
    equal(
      sameForwardedMaterialIds(["m-1"], ["m-1", "m-2"]),
      false,
      "adding a forwarded Material changes the set",
    );
    equal(
      singlePromptAnswerUnchanged({
        savedInput: "Draft the update.",
        input: "Draft the update.",
        savedForwardedIds: [],
        forwardedIds: [],
      }),
      true,
      "the same prompt with no attachments is unchanged",
    );
    equal(
      singlePromptAnswerUnchanged({
        savedInput: "Draft the update.",
        input: "Draft the update.",
        savedForwardedIds: ["m-1"],
        forwardedIds: ["m-1"],
      }),
      true,
      "the same prompt with the same attachment is unchanged",
    );
    equal(
      singlePromptAnswerUnchanged({
        savedInput: "Draft the update.",
        input: "Draft the update.",
        savedForwardedIds: [],
        forwardedIds: ["m-1"],
      }),
      false,
      "an attachment-only change counts as a new saved answer",
    );
    equal(
      singlePromptAnswerUnchanged({
        savedInput: "Draft the update.",
        input: "Draft the update.",
        savedForwardedIds: ["m-1"],
        forwardedIds: [],
      }),
      false,
      "removing an attachment counts as a new saved answer",
    );
    equal(
      singlePromptAnswerUnchanged({
        savedInput: null,
        input: "Draft the update.",
        savedForwardedIds: [],
        forwardedIds: ["m-1"],
      }),
      false,
      "an unanswered Single prompt is never treated as saved",
    );
  }

  console.log("The Attempt band, Exit dialog and handoff keep only the Question position and controls (#423)");
  {
    const bandSource = fs.readFileSync("src/components/assessment-attempt/AttemptShellBar.tsx", "utf8");
    for (const kept of ["Previous question", "Next question", "AttemptExitButton"]) {
      assert(bandSource.includes(kept), `the Attempt band keeps ${kept}`);
    }
    assert(bandSource.includes("questionPositionLabel"), "the Attempt band keeps the Question position label");
    for (const removed of ["attemptPositionLabel", "assessmentName", ">Assessment<", "bandName"]) {
      assert(!bandSource.includes(removed), `the Attempt band no longer carries ${removed}`);
    }
    const exitSource = fs.readFileSync("src/components/assessment-attempt/AttemptExitDialog.tsx", "utf8");
    assert(exitSource.includes("questionPositionLabel"), "the Exit dialog keeps its Question-position fact");
    assert(!exitSource.includes("attemptPositionLabel") && !exitSource.includes("<span>Attempt</span>"), "the Exit dialog no longer prints the Attempt fact");
    const handoffSource = fs.readFileSync("src/components/assessment-attempt/AttemptHandoff.tsx", "utf8");
    assert(!handoffSource.includes("attemptPositionLabel"), "the handoff dialogs no longer print the Attempt position");
    assert(handoffSource.includes("label: \"Attempt rule\"") || handoffSource.includes("Attempt rule"), "the handoff keeps its Attempt rule fact");
  }

  console.log("Answer-key Questions use the simple single-column surface (#422)");
  {
    equal(
      singleTurnPresentation("multiple_choice"),
      { layout: "simple", showWorkspaceControls: false },
      "Multiple choice renders the simple card with no Brief/Materials controls",
    );
    equal(
      singleTurnPresentation("ordering"),
      { layout: "simple", showWorkspaceControls: false },
      "Ordering renders the simple card with no Brief/Materials controls",
    );
    equal(
      singleTurnPresentation("open_ended"),
      { layout: "workspace", showWorkspaceControls: true },
      "the weighted Single prompt keeps the workspace and its header controls",
    );
    const surface = renderToStaticMarkup(
      createElement(
        AnswerKeySurface,
        {
          statement: "Choose the prompt that returns exact JSON.",
          allowCopy: { problemStatement: true, expectedOutput: true, materials: true },
        },
        createElement("button", { type: "button" }, "Option A"),
      ),
    );
    assert(surface.includes("data-answer-key-surface"), "the answer-key surface carries its surface marker");
    assert(surface.includes("data-answer-key-card"), "the answer-key surface renders one card");
    const statementIndex = surface.indexOf("data-answer-key-statement");
    const responseIndex = surface.indexOf("data-answer-key-response");
    assert(
      statementIndex >= 0 && responseIndex > statementIndex,
      "the Question statement sits above the response inside the card",
    );
    assert(
      surface.includes("Choose the prompt that returns exact JSON."),
      "the statement renders from the Question",
    );
    assert(surface.includes("Option A"), "the response options render below the statement");
    assert(
      !surface.includes("case-file-rail") &&
        !surface.includes("material-viewer") &&
        !surface.includes("Brief") &&
        !surface.includes("Expected output"),
      "the simple surface renders no rail, Materials viewer, Brief control or Expected output",
    );
    const copyBlocked = renderToStaticMarkup(
      createElement(
        AnswerKeySurface,
        {
          statement: "Choose the prompt.",
          allowCopy: { problemStatement: false, expectedOutput: true, materials: true },
        },
        createElement("button", { type: "button" }, "Option A"),
      ),
    );
    assert(copyBlocked.includes('data-copy-allowed="false"'), "the statement honours the Allow copying setting");
    assert(
      copyBlocked.includes("Copying the problem statement is turned off for this Question."),
      "a copy-blocked answer-key statement states the restriction",
    );
  }

});
