/**
 * One colour rule for a 0–100 score, shared by every scoring surface.
 *
 * Colour is never the only signal — the state word always accompanies it — but
 * the same score must not change colour between the result page and the Evidence
 * Plate. Values map onto the product's existing state tokens: ready at 80+,
 * measure at 60+, pending below that.
 */
export function scoreColor(score: number | null): string {
  if (score === null) return "var(--rule-strong)";
  if (score >= 80) return "var(--ready)";
  if (score >= 60) return "var(--measure)";
  return "var(--pending)";
}
