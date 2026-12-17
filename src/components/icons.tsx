import type { SVGProps } from "react";

/**
 * The one authored icon set for the app: a 24px grid, 1.75 stroke, drawn paths
 * only. No emoji, no Unicode glyph icons, no icon dependency. Decorative icons
 * are `aria-hidden` by default; pass an explicit `aria-label`/role when an icon
 * is the only content of a control.
 */

type IconProps = SVGProps<SVGSVGElement> & { title?: string };

function Icon({ title, children, ...props }: IconProps & { children: React.ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden={title === undefined ? true : undefined}
      role={title === undefined ? "presentation" : "img"}
      className={props.className ?? "icon"}
      {...props}
    >
      {title === undefined ? null : <title>{title}</title>}
      {children}
    </svg>
  );
}

/**
 * The PwC logo lockup that brands the platform (#219, ADR-0056). It reproduces
 * the 2025 PwC identity — the black `pwc` wordmark beneath the orange chevron
 * pair — from PwC's published logo geometry, rendered inline so the chrome, the
 * signed-out surfaces and the favicon share one asset with no network request.
 * It is `aria-hidden` because the adjacent product wordmark is the link's
 * accessible name; the logo is brand decoration, not content.
 */
const PWC_WORDMARK =
  "M51.7,30.3c-2.5.4-3.7,2.2-3.7,5.4s1.7,5.4,4.2,5.4,2.3-.4,4.6-1.5v2.6c-2.7,1.3-4.3,1.6-6.6,1.6s-4.1-.6-5.4-2c-1.4-1.4-2.1-3.3-2.1-5.3,0-4.6,3.4-7.7,8.4-7.7s5.6,1.5,5.6,3.7-1.1,2.4-2.6,2.4-1.5-.2-2.3-.7v-3.9h0ZM39.6,36.4c2.2-2.8,3-3.9,3-5.3s-1.1-2.5-2.5-2.5-1.7.4-2.1.9v5.7l-3.6,4.8v-11h-3.4l-5.7,9.5v-9.5h-2l-5.2,1.3v1.3l2.8.3v11.6h3.7l5.5-9v9h4l5.6-7.1h-.1ZM7.2,32c.8,0,1.3-.2,1.7-.2,2.4,0,3.7,1.6,3.7,4.6s-1.6,5.4-4.5,5.4-.4,0-.8,0v-9.7h0ZM7.2,43.4c.9,0,1.9,0,2.4,0,4.9,0,8-3.1,8-7.8s-2.3-6.9-5.5-6.9-2.3.3-4.9,1.9v-1.9h-1.5l-5.7,1.7v1.4h2.4v16.2l-2.1.5v1.3h9.3v-1.3l-2.4-.5v-4.7h0Z";

const PWC_CHEVRONS =
  "M49.1,24.8h-15.5l2.6-4.4h15.5l-2.6,4.4ZM69.9,16h-15.5l-2.6,4.4h15.5l2.6-4.4Z";

export function PwCLogo({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 70 53"
      aria-hidden="true"
      focusable="false"
      className={className ?? "brand-logo"}
    >
      <path d={PWC_WORDMARK} fill="#000000" fillRule="nonzero" />
      <path d={PWC_CHEVRONS} fill="#fd5108" fillRule="nonzero" />
    </svg>
  );
}

export function ChevronDownIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M6 9l6 6 6-6" />
    </Icon>
  );
}

export function ChevronRightIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M9 6l6 6-6 6" />
    </Icon>
  );
}

export function ArrowLeftIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M19 12H5" />
      <path d="M11 6l-6 6 6 6" />
    </Icon>
  );
}

export function ArrowRightIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M5 12h14" />
      <path d="M13 6l6 6-6 6" />
    </Icon>
  );
}

export function ArrowUpIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M12 19V5" />
      <path d="M6 11l6-6 6 6" />
    </Icon>
  );
}

export function ArrowDownIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M12 5v14" />
      <path d="M6 13l6 6 6-6" />
    </Icon>
  );
}

export function SlidersIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M4 7h10" />
      <path d="M18 7h2" />
      <path d="M4 17h4" />
      <path d="M12 17h8" />
      <circle cx="16" cy="7" r="2" />
      <circle cx="10" cy="17" r="2" />
    </Icon>
  );
}

export function SettingsIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M12 15.5a3.5 3.5 0 100-7 3.5 3.5 0 000 7z" />
      <path d="M19.4 15a1.7 1.7 0 00.34 1.87l.06.06a2 2 0 11-2.83 2.83l-.06-.06a1.7 1.7 0 00-1.87-.34 1.7 1.7 0 00-1 1.55V21a2 2 0 11-4 0v-.09a1.7 1.7 0 00-1.11-1.55 1.7 1.7 0 00-1.87.34l-.06.06a2 2 0 11-2.83-2.83l.06-.06A1.7 1.7 0 004.6 15a1.7 1.7 0 00-1.55-1H3a2 2 0 110-4h.09A1.7 1.7 0 004.6 8.9a1.7 1.7 0 00-.34-1.87l-.06-.06a2 2 0 112.83-2.83l.06.06A1.7 1.7 0 009 4.6a1.7 1.7 0 001-1.55V3a2 2 0 114 0v.09a1.7 1.7 0 001 1.55 1.7 1.7 0 001.87-.34l.06-.06a2 2 0 112.83 2.83l-.06.06A1.7 1.7 0 0019.4 9c.24.59.82 1 1.51 1H21a2 2 0 110 4h-.09a1.7 1.7 0 00-1.51 1z" />
    </Icon>
  );
}

export function CopyIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="9" y="9" width="11" height="11" />
      <path d="M5 15H4V4h11v1" />
    </Icon>
  );
}

export function EditIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M4 20h4l10-10-4-4L4 16v4z" />
      <path d="M13 7l4 4" />
    </Icon>
  );
}

/** Eye — Preview / Open examinee view. */
export function EyeIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M2.5 12s3.6-6 9.5-6 9.5 6 9.5 6-3.6 6-9.5 6-9.5-6-9.5-6z" />
      <circle cx="12" cy="12" r="3" />
    </Icon>
  );
}

/** Bin — Delete. The destructive action keeps its confirmation. */
export function BinIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M4 7h16" />
      <path d="M9 7V4h6v3" />
      <path d="M6 7l1 13h10l1-13" />
      <path d="M10 11v6" />
      <path d="M14 11v6" />
    </Icon>
  );
}

/** List — Sessions / registers. */
export function ListIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M8 6h12" />
      <path d="M8 12h12" />
      <path d="M8 18h12" />
      <circle cx="4" cy="6" r="1" />
      <circle cx="4" cy="12" r="1" />
      <circle cx="4" cy="18" r="1" />
    </Icon>
  );
}

/** Document — Reports. */
export function DocumentIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M6 3h8l4 4v14H6V3z" />
      <path d="M14 3v5h4" />
      <path d="M9 13h6" />
      <path d="M9 17h6" />
    </Icon>
  );
}

export function RefreshIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M20 11a8 8 0 10-2.3 5.7" />
      <path d="M20 4v7h-7" />
    </Icon>
  );
}

export function PaperclipIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M20 11l-8.5 8.5a5 5 0 01-7-7L13 4a3.5 3.5 0 015 5l-8.5 8.5a2 2 0 01-2.8-2.8L14 7.5" />
    </Icon>
  );
}

export function DownloadIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M12 4v11" />
      <path d="M7 10l5 5 5-5" />
      <path d="M4 20h16" />
    </Icon>
  );
}

export function FileIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M6 3h8l4 4v14H6V3z" />
      <path d="M14 3v5h4" />
    </Icon>
  );
}

export function CheckIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M4 12.5l5 5L20 6.5" />
    </Icon>
  );
}

export function AlertIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M12 3l9 17H3L12 3z" />
      <path d="M12 9v5" />
      <path d="M12 17.5v.01" />
    </Icon>
  );
}

export function InfoIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5" />
      <path d="M12 8v.01" />
    </Icon>
  );
}

export function CloseIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M5 5l14 14" />
      <path d="M19 5L5 19" />
    </Icon>
  );
}

export function ClockIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </Icon>
  );
}

export function PlusIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M12 5v14" />
      <path d="M5 12h14" />
    </Icon>
  );
}

export function ExternalIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M14 4h6v6" />
      <path d="M20 4l-9 9" />
      <path d="M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5" />
    </Icon>
  );
}

export function TerminalIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="3" y="4" width="18" height="16" />
      <path d="M7 9l3 3-3 3" />
      <path d="M13 15h4" />
    </Icon>
  );
}

export function AgentIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="5" y="8" width="14" height="11" />
      <path d="M12 8V4" />
      <path d="M9 4h6" />
      <path d="M9.5 13v1.5" />
      <path d="M14.5 13v1.5" />
      <path d="M2 13v3" />
      <path d="M22 13v3" />
    </Icon>
  );
}

export function SignOutIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M15 4h4a1 1 0 011 1v14a1 1 0 01-1 1h-4" />
      <path d="M10 12h10" />
      <path d="M14 8l-4 4 4 4" />
    </Icon>
  );
}

export function MenuIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M4 7h16" />
      <path d="M4 12h16" />
      <path d="M4 17h16" />
    </Icon>
  );
}
