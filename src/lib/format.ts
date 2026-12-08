/**
 * Small display formatters shared by the evidence and Submission surfaces.
 *
 * They are pure and client-safe: byte sizes and UTC timestamps are printed the
 * same way wherever a record is shown, so an attachment or a finished time does
 * not change format between the examinee surface and the Session report.
 */

/** Human-readable byte size: `512 B`, `1.5 KB`, `2.0 MB`. */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** An ISO instant printed as `YYYY-MM-DD HH:MM UTC` (`:SS` when requested). */
export function formatUtcTimestamp(value: string | null | undefined, options: { seconds?: boolean } = {}): string {
  if (!value) return "—";
  const iso = new Date(value).toISOString();
  const time = options.seconds ? iso.slice(11, 19) : iso.slice(11, 16);
  return `${iso.slice(0, 10)} ${time} UTC`;
}

/**
 * One score formatter for every surface: an integer prints as-is, anything else
 * to one decimal place, and a missing score as an em dash. Keeping this in the
 * pure formatter module lets the scoring explanation and the React primitives
 * format the same number identically.
 */
export function formatScore(score: number | null): string {
  if (score === null) return "—";
  return Number.isInteger(score) ? String(score) : score.toFixed(1);
}
