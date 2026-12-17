import Link from "next/link";
import type { ButtonHTMLAttributes, ComponentProps } from "react";
import { DIMENSION_LABELS, QUESTION_TYPE_LABELS, type QuestionType } from "@/lib/types";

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
      <span className="helper" title={title}>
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
  return <span className="helper">{label}</span>;
}

export function StatusStamp({ status, reason }: { status: "ready" | "not_ready"; reason?: string }) {
  const ready = status === "ready";
  return (
    <span className={`status ${ready ? "status-ready" : "status-pending"}`} title={reason}>
      {ready ? "Ready" : "Not ready"}
    </span>
  );
}

export function PageHeader({
  kicker,
  title,
  subtitle,
  actions,
  meta,
}: {
  /** A quiet line above the title (type chip, page name). */
  kicker?: React.ReactNode;
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  meta?: React.ReactNode;
}) {
  return (
    <>
      <div className="page-head">
        <div className="min-w-0">
          {kicker ? <div className="page-kicker">{kicker}</div> : null}
          <h1 className="page-title">{title}</h1>
          {subtitle ? <p className="page-lede">{subtitle}</p> : null}
          {meta ? <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 helper">{meta}</div> : null}
        </div>
        {actions ? <div className="page-actions">{actions}</div> : null}
      </div>
      <hr className="rule-orange" />
    </>
  );
}

/**
 * The shared icon-only row action: a 32px square control whose accessible name
 * and tooltip both come from `label` (#414). The caller passes the icon as its
 * only content; row-action icons are Eye (Preview), Bin (Delete), Edit (Config),
 * List (Sessions) and Document (Reports). Primary actions and form/dialog
 * buttons stay text.
 */
export function IconActionButton({
  label,
  icon,
  className = "",
  type = "button",
  ...props
}: {
  label: string;
  icon: React.ReactNode;
  className?: string;
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "aria-label" | "title" | "children">) {
  return (
    <button
      {...props}
      type={type}
      className={className === "" ? "icon-btn" : `icon-btn ${className}`}
      title={label}
      aria-label={label}
    >
      {icon}
    </button>
  );
}

/** The link form of the shared icon-only row action. */
export function IconActionLink({
  label,
  icon,
  className = "",
  ...props
}: {
  label: string;
  icon: React.ReactNode;
  className?: string;
} & Omit<ComponentProps<typeof Link>, "aria-label" | "title" | "children">) {
  return (
    <Link
      {...props}
      className={className === "" ? "icon-btn" : `icon-btn ${className}`}
      title={label}
      aria-label={label}
    >
      {icon}
    </Link>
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
  /** The multi-cell readout used by the dashboard's scored/awaiting splits. */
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
  title,
  subtitle,
  aside,
}: {
  title: string;
  subtitle?: string;
  aside?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
      <div>
        <h2 className="section-title">{title}</h2>
        {subtitle ? <p className="section-sub">{subtitle}</p> : null}
      </div>
      {aside ? <div className="shrink-0">{aside}</div> : null}
    </div>
  );
}

export function DimensionLabel({ dimension }: { dimension: keyof typeof DIMENSION_LABELS }) {
  return <span className="helper">{DIMENSION_LABELS[dimension]}</span>;
}

export function EmptyState({ title, body }: { title: string; body: string }) {
  return (
    <div className="empty">
      <div className="empty-title">{title}</div>
      <div className="empty-body">{body}</div>
    </div>
  );
}

