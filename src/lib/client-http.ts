/**
 * Browser-side JSON request helper.
 *
 * The examinee surfaces speak one error contract: a non-2xx response, or a body
 * whose `ok` is not `true`, rejects with the server's human-readable message and
 * its machine-readable code attached. JSON bodies get the JSON content type;
 * `FormData` uploads keep the browser-generated multipart boundary.
 */

export interface ClientHttpError extends Error {
  code?: string;
}

export async function requestJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body !== undefined && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const response = await fetch(url, { ...init, headers });
  const data = (await response.json().catch(() => ({}))) as {
    ok?: boolean;
    code?: string;
    error?: string;
  } & Record<string, unknown>;
  if (!response.ok || data.ok !== true) {
    const failure = new Error(typeof data.error === "string" ? data.error : "The request failed.") as ClientHttpError;
    failure.code = typeof data.code === "string" ? data.code : undefined;
    throw failure;
  }
  return data as T;
}
