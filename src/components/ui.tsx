import { DIMENSION_LABELS, QUESTION_TYPE_LABELS, type ProficiencyBand, type QuestionType } from "@/lib/types";

export function Stamp({
  tone = "neutral",
  title,
  children,
}: {
  tone?: "neutral" | "ready" | "pending" | "danger" | "measure";
  title?: string;
  children: React.ReactNode;
}) {
  return (
    <span className={`stamp stamp-${tone}`} title={title}>
      {children}
    </span>
  );
}

export function TypeMark({ type, multiSelect }: { type: QuestionType; multiSelect?: boolean }) {
  const label =
    type === "multiple_choice"
      ? multiSelect
        ? "MC · multi-select"
        : "MC · single-select"
      : QUESTION_TYPE_LABELS[type];
  return <span className="stamp stamp-neutral">{label}</span>;
}

export function StatusStamp({ status, reason }: { status: "ready" | "not_ready"; reason?: string }) {
  const ready = status === "ready";
  return (
    <span className={`stamp ${ready ? "stamp-ready" : "stamp-pending"}`} title={reason}>
      <span className="status-square" />
      {ready ? "Ready" : "Not ready"}
    </span>
  );
}

export function BandStamp({ band }: { band: ProficiencyBand | null }) {
  if (!band) return <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-faint">—</span>;
  const tone = band === "Advanced" ? "ready" : band === "Proficient" ? "measure" : "pending";
  return (
    <span className={`stamp stamp-${tone}`} title={`Proficiency band: ${band}`}>
      {band}
    </span>
  );
}

export function PageHeader({
  title,
  subtitle,
  actions,
  meta,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  meta?: React.ReactNode;
}) {
  return (
    <div className="page-head">
      <div className="min-w-0">
        <h1 className="page-title">{title}</h1>
        {subtitle ? <p className="page-lede">{subtitle}</p> : null}
        {meta ? <div className="mt-3 flex flex-wrap items-center gap-2">{meta}</div> : null}
      </div>
      {actions ? <div className="page-actions">{actions}</div> : null}
    </div>
  );
}

export function MeasureStrip({
  children,
  variant = "four",
}: {
  children: React.ReactNode;
  /** The five-cell readout used by the pilot dashboard's scored/awaiting split. */
  variant?: "four" | "five";
}) {
  return <div className={variant === "five" ? "measure-strip-5" : "measure-strip"}>{children}</div>;
}

export function MeasureCell({
  label,
  value,
  unit,
  hint,
}: {
  label: string;
  value: React.ReactNode;
  unit?: string;
  hint?: React.ReactNode;
}) {
  return (
    <div className="measure-cell">
      <div className="measure-label">{label}</div>
      <div className="measure-value">
        {value}
        {unit ? <span className="measure-unit">{unit}</span> : null}
      </div>
      {hint ? <div className="measure-note">{hint}</div> : null}
    </div>
  );
}

export function SectionHeading({
  figure,
  title,
  subtitle,
  aside,
}: {
  figure?: string;
  title: string;
  subtitle?: string;
  aside?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
      <div>
        {figure ? <span className="figure-ref">{figure}</span> : null}
        <h2 className="section-title">{title}</h2>
        {subtitle ? <p className="section-sub">{subtitle}</p> : null}
      </div>
      {aside ? <div className="shrink-0">{aside}</div> : null}
    </div>
  );
}

export function DimensionLabel({ dimension }: { dimension: keyof typeof DIMENSION_LABELS }) {
  return <span className="text-[13px] font-medium text-ink">{DIMENSION_LABELS[dimension]}</span>;
}

export function EmptyState({ title, body }: { title: string; body: string }) {
  return (
    <div className="empty">
      <div className="empty-title">{title}</div>
      <div className="empty-body">{body}</div>
    </div>
  );
}

export function formatScore(score: number | null): string {
  if (score === null) return "—";
  return Number.isInteger(score) ? String(score) : score.toFixed(1);
}
