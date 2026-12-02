import { DIMENSION_LABELS, type ProficiencyBand, type QuestionType } from "@/lib/types";

export function TypeBadge({ type, multiSelect }: { type: QuestionType; multiSelect?: boolean }) {
  const label =
    type === "open_ended"
      ? "Open-ended prompt"
      : multiSelect
        ? "Multiple choice · multi-select"
        : "Multiple choice";
  return <span className="badge bg-ink-100 text-ink-700">{label}</span>;
}

export function StatusBadge({ status, reason }: { status: "ready" | "not_ready"; reason?: string }) {
  const ready = status === "ready";
  return (
    <span
      title={reason}
      className={
        ready
          ? "badge-ready"
          : "badge-not-ready"
      }
    >
      <span className={`h-1.5 w-1.5 rounded-full ${ready ? "bg-mint-500" : "bg-amber-500"}`} />
      {ready ? "Ready" : "Not Ready"}
    </span>
  );
}

export function BandChip({ band }: { band: ProficiencyBand | null }) {
  if (!band) return <span className="text-xs text-ink-400">—</span>;
  const styles: Record<ProficiencyBand, string> = {
    Advanced: "bg-mint-100 text-mint-500",
    Proficient: "bg-accent-100 text-accent-600",
    Developing: "bg-amber-100 text-amber-500",
  };
  return <span className={`badge ${styles[band]}`}>{band}</span>;
}

export function PageHeader({
  eyebrow,
  title,
  subtitle,
  actions,
}: {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        {eyebrow ? (
          <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-accent-500">{eyebrow}</div>
        ) : null}
        <h1 className="text-2xl font-bold tracking-tight text-ink-950">{title}</h1>
        {subtitle ? <p className="mt-1 max-w-2xl text-sm text-ink-500">{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function KpiCard({
  label,
  value,
  hint,
  accent,
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  accent?: string;
}) {
  return (
    <div className="card-pad">
      <div className="text-[11px] font-semibold uppercase tracking-wider text-ink-400">{label}</div>
      <div className="mt-2 flex items-baseline gap-2">
        <div className={`text-2xl font-bold tracking-tight ${accent ?? "text-ink-950"}`}>{value}</div>
        {hint ? <div className="text-xs text-ink-400">{hint}</div> : null}
      </div>
    </div>
  );
}

export function DimensionLabel({ dimension }: { dimension: keyof typeof DIMENSION_LABELS }) {
  return <span className="text-sm font-medium text-ink-800">{DIMENSION_LABELS[dimension]}</span>;
}

export function EmptyState({ title, body }: { title: string; body: string }) {
  return (
    <div className="rounded-xl border border-dashed border-ink-200 bg-ink-50/60 p-6 text-center">
      <div className="text-sm font-semibold text-ink-700">{title}</div>
      <div className="mt-1 text-xs text-ink-400">{body}</div>
    </div>
  );
}

export function formatScore(score: number | null): string {
  if (score === null) return "—";
  return Number.isInteger(score) ? String(score) : score.toFixed(1);
}
