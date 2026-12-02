/** Default judge dispatcher: enqueue inside the engine's transaction. */

import type { JudgeDispatcher } from "../engine/ports";
import { getQueueClient } from "./client";
import { sendJudgeJobInTransaction } from "./judge";

export const defaultJudgeDispatcher: JudgeDispatcher = {
  async warm() {
    // Start the producer-side client (and migrate the queue schema) before the
    // finish transaction opens, so the transactional INSERT stays fast.
    await getQueueClient();
  },
  async enqueue(tx, data) {
    const boss = await getQueueClient();
    await sendJudgeJobInTransaction(boss, tx, data);
  },
};
