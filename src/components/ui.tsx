import Link from "next/link";
import { DIMENSION_LABELS, QUESTION_TYPE_LABELS, type ProficiencyBand, type QuestionType } from "@/lib/types";

/**
 * State is a word first. A small square marker accompanies only state that
 * changes and drives a decision; static metadata is plain text. Legacy callers
 * pass a `tone`; the mapping keeps the semantics (ready/passed = green,
 * pending = orange, blocked/error = red) without reintroducing badges.
 */
const TONE_CLASS: Record<"neutral" | "ready" | "pending" | "danger" | "measure", string> = {
  neutral: "",
  ready: "status-ready",
  pending: "status-pending",
  danger: "status-blocked",
  // `measure` used to mean "emphasis" in the retired world: it is static
  // metadata now, so it renders as plain text and never borrows state colour.
  measure: "",
};

export function Stamp({
  tone = "neutral",
  title,
  children,
}: {
  tone?: "neutral" | "ready" | "pending" | "danger" | "measure";
  title?: string;
  children: React.ReactNode;
}) {
  const toneClass = TONE_CLASS[tone];
  if (toneClass === "") {
    return (
      <span className="text-[13px] text-muted" title={title}>
        {children}
      </span>
    );
  }
  return (
    <span className={`status ${toneClass}`} title={title}>
      {children}
    </span>
  );
}

/** Question type is static metadata: plain text, never a stamp. */
export function TypeMark({ type, multiSelect }: { type: QuestionType; multiSelect?: boolean }) {
  const label =
    type === "multiple_choice"
      ? multiSelect
        ? "Multiple choice · multi-select"
        : "Multiple choice · single-select"
      : QUESTION_TYPE_LABELS[type];
  return <span className="text-[13px] text-muted">{label}</span>;
}

export function StatusStamp({ status, reason }: { status: "ready" | "not_ready"; reason?: string }) {
  const ready = status === "ready";
  return (
    <span className={`status ${ready ? "status-ready" : "status-pending"}`} title={reason}>
      {ready ? "Ready" : "Not ready"}
    </span>
  );
}

export function BandStamp({ band }: { band: ProficiencyBand | null }) {
  if (!band) return <span className="text-[13px] text-faint">—</span>;
  return (
    <span className="status status-idle" title={`Proficiency band: ${band}`}>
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
    <>
      <div className="page-head">
        <div className="min-w-0">
          <h1 className="page-title">{title}</h1>
          {subtitle ? <p className="page-lede">{subtitle}</p> : null}
          {meta ? <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-[14px] text-muted">{meta}</div> : null}
        </div>
        {actions ? <div className="page-actions">{actions}</div> : null}
      </div>
      <hr className="rule-orange" />
    </>
  );
}

/** One filter tab in a flat scope/readiness strip (black underline when active). */
export function FilterLink({
  href,
  active,
  children,
}: {
  href: string;
  active: boolean;
  children: React.ReactNode;
}) {
  return (
    <Link href={href} aria-current={active ? "page" : undefined} className={active ? "filter-link filter-link-active" : "filter-link"}>
      {children}
    </Link>
  );
}

/**
 * The single flat summary band a page may put under its title: measured facts
 * with units and n, on one surface — never a KPI-card grid.
 */
export function SummaryBand({
  label,
  children,
  innerClassName = "",
}: {
  /** Accessible name for the band, e.g. "Question log summary". */
  label: string;
  children: React.ReactNode;
  /** Column overrides for the number of cells, e.g. "grid-cols-2 lg:grid-cols-3". */
  innerClassName?: string;
}) {
  return (
    <section className="band bleed" aria-label={label}>
      <div className={innerClassName ? `band-inner ${innerClassName}` : "band-inner"}>{children}</div>
    </section>
  );
}

export function SummaryCell({
  label,
  children,
}: {
  label: string;
  /** The measured value; wrap units/denominators in <small>. */
  children: React.ReactNode;
}) {
  return (
    <div className="band-cell">
      <div className="band-value num">{children}</div>
      <div className="band-label">{label}</div>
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
  return <span className="text-[14px] text-muted">{DIMENSION_LABELS[dimension]}</span>;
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
