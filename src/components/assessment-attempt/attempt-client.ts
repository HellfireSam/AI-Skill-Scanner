/**
 * Browser-side JSON request helper for the Attempt journey (#343).
 *
 * The Attempt API returns the engine error envelope (`{ ok: false, code, error,
 * ...details }`), where `details` is spread onto the body. The journey needs a
 * few of those details (a `reportHref` on deadline expiry, the missing Question
 * keys on an incomplete Submit), so this helper keeps the whole body on the
 * thrown error instead of only the message.
 */

export class AttemptRequestError extends Error {
  readonly code?: string;
  readonly data: Record<string, unknown>;

  constructor(message: string, code: string | undefined, data: Record<string, unknown>) {
    super(message);
    this.name = "AttemptRequestError";
    this.code = code;
    this.data = data;
  }
}

export async function attemptRequest<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body !== undefined && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const response = await fetch(url, { ...init, headers });
  const data = (await response.json().catch(() => ({}))) as {
    ok?: boolean;
    code?: string;
    error?: string;
  } & Record<string, unknown>;
  if (!response.ok || data.ok !== true) {
    throw new AttemptRequestError(
      typeof data.error === "string" ? data.error : "The request failed.",
      typeof data.code === "string" ? data.code : undefined,
      data,
    );
  }
  return data as T;
}

/** The report route carried by a deadline refusal, when the envelope names one. */
export function reportHrefFromError(error: unknown): string | null {
  if (!(error instanceof AttemptRequestError)) return null;
  const href = error.data.reportHref;
  return typeof href === "string" && href.length > 0 ? href : null;
}
