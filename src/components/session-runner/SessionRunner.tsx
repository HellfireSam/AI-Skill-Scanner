"use client";

import { useMemo } from "react";
import { createSessionRunner, deliveryAdapter } from "@/lib/session-runner";
import { ConversationSurface } from "./ConversationSurface";
import { SingleTurnSurface } from "./SingleTurnSurface";
import type { SessionRunnerProps } from "./types";

/**
 * The shared Session runner (#353).
 *
 * One take surface for the employee's direct Session, the Assessment Attempt
 * journey, the admin Question preview and the admin Assessment preview. A page
 * says which delivery it is mounting; the runner interprets that delivery,
 * builds the headless controller over the Session API and renders the
 * Conversation or single-turn surface the Question type needs.
 */
export function SessionRunner({
  question,
  materialItems,
  multiSelect,
  delivery,
  contextBanner = null,
}: SessionRunnerProps) {
  const adapter = useMemo(() => deliveryAdapter(delivery), [delivery]);
  const controller = useMemo(() => createSessionRunner({ delivery: adapter }), [adapter]);
  if (question.type === "conversation") {
    return (
      <ConversationSurface
        question={question}
        materialItems={materialItems}
        adapter={adapter}
        controller={controller}
        contextBanner={contextBanner}
      />
    );
  }
  return (
    <SingleTurnSurface
      question={question}
      materialItems={materialItems}
      multiSelect={multiSelect}
      adapter={adapter}
      controller={controller}
      contextBanner={contextBanner}
    />
  );
}
