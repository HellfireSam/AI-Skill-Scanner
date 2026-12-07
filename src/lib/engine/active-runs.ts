/**
 * In-flight Turn registry (#108).
 *
 * The examinee's Stop control must cancel the model run that is generating the
 * current Turn. That run is a promise inside the web process, so the registry is
 * an in-process map from Session to its one active run and its AbortController.
 * A Stop request fires the controller; the provider adapter surfaces a
 * `cancelled` error and the engine records the interrupted attempt.
 *
 * Like the process-local rate limiter, this is single-process state: behind more
 * than one web replica a Stop would reach only the replica serving the request.
 * The deployment is a single web container at the pilot (see docs/deployment.md).
 */

export interface ActiveTurnRun {
  sessionId: number;
  clientRequestId: string | null;
  controller: AbortController;
}

const activeRuns = new Map<number, ActiveTurnRun>();

/**
 * Registers the run generating a Session's current Turn. A superseded concurrent
 * run is not aborted: a Stop is an explicit examinee action, so the latest run is
 * the one the Stop targets and an older one must never be recorded as stopped.
 */
export function registerActiveTurnRun(sessionId: number, clientRequestId: string | null): ActiveTurnRun {
  const run: ActiveTurnRun = { sessionId, clientRequestId, controller: new AbortController() };
  activeRuns.set(sessionId, run);
  return run;
}

/** Removes a run once it has finished, failed or been interrupted. */
export function finishActiveTurnRun(run: ActiveTurnRun): void {
  if (activeRuns.get(run.sessionId) === run) activeRuns.delete(run.sessionId);
}

/**
 * Fires the abort for a Session's running Turn. A `clientRequestId` narrows the
 * match so a Stop aimed at one request cannot cancel a newer Turn; returning false
 * means there was nothing to stop (already finished, failed or not started).
 */
export function interruptActiveTurnRun(sessionId: number, clientRequestId: string | null): boolean {
  const run = activeRuns.get(sessionId);
  if (!run) return false;
  if (clientRequestId !== null && run.clientRequestId !== null && run.clientRequestId !== clientRequestId) {
    return false;
  }
  run.controller.abort();
  return true;
}
