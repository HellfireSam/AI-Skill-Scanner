/**
 * Typed server configuration, validated at boot.
 *
 * Boot validation is deliberate: a missing or malformed `DATABASE_URL` must fail
 * loudly at startup instead of surfacing as a confusing 500 on the first request,
 * and must never log a secret value.
 */

import { z } from "zod";
import { loadEnv } from "../env";

export class ConfigError extends Error {
  readonly issues: string[];
  constructor(message: string, issues: string[] = []) {
    super(message);
    this.name = "ConfigError";
    this.issues = issues;
  }
}

const postgresUrl = z.string().trim().refine((value) => /^postgres(ql)?:\/\//.test(value), {
  message: "DATABASE_URL must be set to a postgres:// or postgresql:// connection string.",
});

const serverConfigSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: postgresUrl,
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
});

export interface ServerConfig {
  nodeEnv: "development" | "test" | "production";
  databaseUrl: string;
  databasePoolMax: number;
}

export function loadServerConfig(): ServerConfig {
  loadEnv();
  const parsed = serverConfigSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => `${issue.path.join(".") || "config"}: ${issue.message}`);
    throw new ConfigError(`Invalid server configuration:\n- ${issues.join("\n- ")}`, issues);
  }
  return {
    nodeEnv: parsed.data.NODE_ENV,
    databaseUrl: parsed.data.DATABASE_URL,
    databasePoolMax: parsed.data.DATABASE_POOL_MAX,
  };
}

/** The database name from a Postgres connection string; used by safety checks. */
export function databaseNameFromUrl(databaseUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(databaseUrl);
  } catch {
    throw new ConfigError("DATABASE_URL is not a valid URL.");
  }
  const name = parsed.pathname.replace(/^\//, "");
  if (!name) throw new ConfigError("DATABASE_URL must include a database name.");
  return name;
}
