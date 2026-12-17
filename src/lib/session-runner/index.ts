/**
 * The Session runner module's public interface (#353).
 *
 * Everything the take surface and its tests cross: the delivery-mode seam, the
 * policies derived from a delivery, the finish routing helpers and the headless
 * controller that drives start, resume, Turn and finish against the Session API.
 */

export {
  autoSubmitsOnTimeout,
  conversationFinishHref,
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
  singleTurnQuizAnswerIsSkipped,
  singleTurnResultFooter,
  singleTurnRetryLabel,
  skipsSubmitConfirmation,
} from "./delivery";
export type {
  DeliveryAdapter,
  DeliveryMode,
  FinishOutcome,
  PreviewDisclosure,
  PreviewScope,
  ResumeSession,
  SessionDelivery,
  SessionStartPayload,
  SingleTurnResultFooter,
} from "./delivery";
export { createSessionRunner, newTurnClientRequestId } from "./controller";
export { singleTurnPresentation } from "./presentation";
export type { SingleTurnLayout, SingleTurnPresentation } from "./presentation";
export type {
  CreateSessionRunnerOptions,
  RecoverSingleTurnOptions,
  SessionRequester,
  SessionRunnerController,
  SingleTurnRecovery,
  TurnRequest,
  TurnResult,
  UploadedTurnInput,
} from "./controller";
