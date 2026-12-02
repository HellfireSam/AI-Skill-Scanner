import { NextResponse } from "next/server";
import { checkDatabase } from "@/lib/db/client";
import { ConfigError, loadServerConfig } from "@/lib/db/config";

export const dynamic = "force-dynamic";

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
      console.error(`Health check: ${error.message}`);
      return NextResponse.json(
        { status: "error", database: "unknown", message: "Server configuration is invalid." },
        { status: 500 },
      );
    }
    throw error;
  }

  const database = await checkDatabase();
  if (!database.ok) {
    console.error(`Health check: database unreachable (${database.error ?? "unknown error"}).`);
    return NextResponse.json(
      { status: "degraded", database: "down", message: "Database is unreachable." },
      { status: 503 },
    );
  }
  return NextResponse.json({ status: "ok", database: "up", latencyMs: database.latencyMs });
}
