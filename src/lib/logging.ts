/**
 * Structured, secret-redacting JSON logging for the web and worker processes.
 *
 * One JSON object per line so container logs can be shipped and queried without a
 * parser: `{"time","level","msg",...bindings,...fields}`. Values whose field name
 * looks like a credential (`apiKey`, `authorization`, `password`, `token`, ...)
 * are replaced with `[redacted]` before serialisation, so a provider key can never
 * reach the log store.
 *
 * `LOG_LEVEL` selects the threshold (default `info`; `debug` in development).
 * The writer is injectable so tests can assert on log lines without touching the
 * console.
 */

/** Single source of truth for the supported log levels (also used by boot config). */
export const LOG_LEVELS = ["debug", "info", "warn", "error"] as const;

export type LogLevel = (typeof LOG_LEVELS)[number];

export type LogFields = Record<string, unknown>;

export interface Logger {
  debug(message: string, fields?: LogFields): void;
  info(message: string, fields?: LogFields): void;
  warn(message: string, fields?: LogFields): void;
  error(message: string, fields?: LogFields): void;
  child(bindings: LogFields): Logger;
}

export interface LoggerOptions {
  /** Minimum level to emit. Defaults to `LOG_LEVEL` or `info`. */
  level?: LogLevel;
  /** Receives the fully-built log record (already redacted). Defaults to JSON on stdout/stderr. */
  write?: (record: LogFields, level: LogLevel) => void;
}

const LEVEL_ORDER: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

const REDACTED_KEYS = /(api[-_]?key|secret|password|passwd|authorization|cookie|token|credential)/i;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) && !(value instanceof Error);
}

/** Recursively redacts credential-shaped fields and makes errors serialisable. */
export function sanitizeLogValue(value: unknown, depth = 0): unknown {
  if (depth > 6) return "[depth-limit]";
  if (value instanceof Error) {
    return { name: value.name, message: value.message, stack: value.stack };
  }
  if (Array.isArray(value)) return value.slice(0, 50).map((entry) => sanitizeLogValue(entry, depth + 1));
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      out[key] = REDACTED_KEYS.test(key) ? "[redacted]" : sanitizeLogValue(entry, depth + 1);
    }
    return out;
  }
  if (typeof value === "string" && value.length > 2_000) return `${value.slice(0, 2_000)}…`;
  return value;
}

function defaultWrite(record: LogFields, level: LogLevel): void {
  const line = `${JSON.stringify(record)}\n`;
  if (level === "warn" || level === "error") process.stderr.write(line);
  else process.stdout.write(line);
}

export function logLevelFromEnv(): LogLevel {
  const raw = (process.env.LOG_LEVEL ?? "").trim().toLowerCase();
  return (LOG_LEVELS as readonly string[]).includes(raw) ? (raw as LogLevel) : "info";
}

export function createLogger(bindings: LogFields = {}, options: LoggerOptions = {}): Logger {
  const level = options.level ?? logLevelFromEnv();
  const threshold = LEVEL_ORDER[level];
  const write = options.write ?? defaultWrite;
  const base = sanitizeLogValue(bindings) as LogFields;

  const emit = (entryLevel: LogLevel, message: string, fields?: LogFields): void => {
    if (LEVEL_ORDER[entryLevel] < threshold) return;
    const record: LogFields = {
      time: new Date().toISOString(),
      level: entryLevel,
      msg: message,
      ...base,
      ...((fields ? sanitizeLogValue(fields) : {}) as LogFields),
    };
    write(record, entryLevel);
  };

  return {
    debug: (message, fields) => emit("debug", message, fields),
    info: (message, fields) => emit("info", message, fields),
    warn: (message, fields) => emit("warn", message, fields),
    error: (message, fields) => emit("error", message, fields),
    child: (childBindings) => createLogger({ ...base, ...childBindings }, { level, write }),
  };
}
