import { NextResponse } from "next/server";
import { checkDatabase } from "@/lib/db/client";
import { CONVERSATION_JUDGE_PROTOCOL_VERSION } from "@/lib/judge/protocol-v4";
import { ConfigError, loadServerConfig } from "@/lib/db/config";
import { createLogger } from "@/lib/logging";

export const dynamic = "force-dynamic";

const logger = createLogger({ component: "web", route: "health" });

/**
 * Readiness endpoint for the web container. It validates boot configuration and
 * round-trips Postgres; it never exposes the connection string or driver error
 * details to the caller.
 */
export async function GET(): Promise<NextResponse> {
  try {
    loadServerConfig();
  } catch (error) {
    if (error instanceof ConfigError) {
      logger.error("health check rejected invalid configuration", { error });
      return NextResponse.json(
        { status: "error", database: "unknown", message: "Server configuration is invalid." },
        { status: 500 },
      );
    }
    throw error;
  }

  const database = await checkDatabase();
  if (!database.ok) {
    logger.error("health check found the database unreachable", { error: database.error });
    return NextResponse.json(
      { status: "degraded", database: "down", message: "Database is unreachable." },
      { status: 503 },
    );
  }
  return NextResponse.json({
    status: "ok",
    database: "up",
    latencyMs: database.latencyMs,
    // The Conversation judge protocol this web image sends (#283/#290). The ship
    // gate compares it with the live worker's reported version so an old worker can
    // never silently receive a payload it cannot read.
    judgeProtocolVersion: CONVERSATION_JUDGE_PROTOCOL_VERSION,
  });
}
