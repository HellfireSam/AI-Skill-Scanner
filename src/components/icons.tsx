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
 * The PwC logo lockup that brands the platform (#219). The colour blocks and the
 * black `pwc` letterforms are the published PwC geometry, rendered inline so the
 * chrome, the signed-out surfaces and the favicon share one asset with no network
 * request. It is `aria-hidden` because the adjacent product wordmark is the link's
 * accessible name; the logo is brand decoration, not content.
 */
const PWC_COLOUR_BLOCKS = [
  { d: "m 1000,325.90288 -363.73536,0 0,-93.09988 363.73536,0 0,93.09988 z", fill: "#e669a2" },
  { d: "m 952.75557,325.90288 -316.49093,0 0,-232.851606 316.49093,0 0,232.851606 z", fill: "#f3be26" },
  { d: "m 821.99817,325.90288 -185.73353,0 0,-325.902841 185.73353,0 0,325.902841 z", fill: "#ee9c34" },
  { d: "m 858.53875,325.90288 -222.27411,0 0,-289.537091 222.27411,0 0,289.537091 z", fill: "#f3bc87" },
  { d: "m 636.21316,36.420649 0,289.452701 185.76453,0 0,-289.452701 -185.76453,0 z", fill: "#e3721c" },
  { d: "m 450.0164,325.90296 186.24824,0 0,46.55479 -186.24824,0 0,-46.55479 z", fill: "#ad1b02" },
  { d: "m 636.21316,92.99991 0,232.87344 222.43178,0 0,-232.87344 -222.43178,0 z", fill: "#e88d14" },
  { d: "m 636.21316,92.99991 0,232.87344 185.76453,0 0,-232.87344 -185.76453,0 z", fill: "#d85604" },
  { d: "m 752.41366,325.90288 -116.14902,0 0,-139.76144 116.14902,0 0,139.76144 z", fill: "#c14303" },
  { d: "m 636.21316,232.86967 0,93.00368 316.6496,0 0,-93.00368 -316.6496,0 z", fill: "#db4e18" },
  { d: "m 636.21316,232.86967 0,93.00368 222.43178,0 0,-93.00368 -222.43178,0 z", fill: "#d1390d" },
  { d: "m 636.21316,232.86967 0,93.00368 185.76453,0 0,-93.00368 -185.76453,0 z", fill: "#c22303" },
  { d: "m 636.21316,232.86967 0,93.00368 116.31531,0 0,-93.00368 -116.31531,0 z", fill: "#ad1b02" },
] as const;

const PWC_LETTERFORMS = [
  "m 805.25948,177.45637 c -31.69014,5.6338 -48.59155,29.57747 -48.59155,71.12676 0,42.25352 22.53522,70.42254 55.63381,70.42254 16.19718,0 30.28169,-5.63381 59.85915,-20.42254 0,34.50704 0,34.50704 0,34.50704 -35.91549,16.90141 -57.04225,21.12676 -85.21127,21.12676 -31.69014,0 -54.22535,-7.74647 -71.83098,-26.76056 -18.30986,-18.30986 -28.16902,-42.25352 -28.16902,-69.71831 0,-59.85915 45.07043,-101.40845 110.56338,-101.40845 42.95775,0 73.23944,20.42254 73.23944,49.29578 0,19.01408 -14.08451,32.39436 -34.50704,32.39436 -10.56338,0 -19.01409,-3.52113 -30.98592,-9.85915",
  "m 646.80878,257.73806 c 28.87324,-35.91549 39.43662,-50.70422 39.43662,-68.30986 0,-17.60563 -14.08451,-33.09859 -33.80282,-33.09859 -11.2676,0 -21.83098,6.33803 -26.76056,11.97183 0,73.94366 0,73.94366 0,73.94366 -47.1831,63.38029 -47.1831,63.38029 -47.1831,63.38029 0,-143.66198 0,-143.66198 0,-143.66198 -45.07042,0 -45.07042,0 -45.07042,0 -74.64789,123.23944 -74.64789,123.23944 -74.64789,123.23944 0,-123.23944 0,-123.23944 0,-123.23944 -25.35211,0 -25.35211,0 -25.35211,0 -68.30986,15.49296 -68.30986,15.49296 -68.30986,15.49296 0,17.60563 0,17.60563 0,17.60563 37.32394,3.52113 37.32394,3.52113 37.32394,3.52113 0,152.8169 0,152.8169 0,152.8169 47.1831,0 47.1831,0 47.1831,0 71.83099,-118.30986 71.83099,-118.30986 71.83099,-118.30986 0,118.30986 0,118.30986 0,118.30986 52.8169,0 52.8169,0 52.8169,0",
  "m 222.16089,327.45637 c 5.6338,0 7.04226,0 10.56338,0 38.02817,0 59.15493,-23.23944 59.15493,-69.71831 0,-38.73239 -16.90141,-59.85915 -48.59155,-59.85915 -4.22535,0 -10.56338,0.70422 -21.12676,2.8169 l 0,126.76056 z m 0,83.09859 c 30.98592,7.04226 30.98592,7.04226 30.98592,7.04226 0,17.60563 0,17.60563 0,17.60563 -121.83099,0 -121.83099,0 -121.83099,0 0,-17.60563 0,-17.60563 0,-17.60563 28.16902,-7.04226 28.16902,-7.04226 28.16902,-7.04226 0,-212.67605 0,-212.67605 0,-212.67605 -30.98592,0 -30.98592,0 -30.98592,0 0,-17.60564 0,-17.60564 0,-17.60564 73.94366,-22.53521 73.94366,-22.53521 73.94366,-22.53521 19.71831,0 19.71831,0 19.71831,0 0,25.35211 0,25.35211 0,25.35211 34.50704,-21.12676 46.47888,-24.64788 64.78873,-24.64788 40.84507,0 71.83099,38.02817 71.83099,90.84507 0,60.56338 -41.5493,102.11267 -104.92958,102.11267 -7.04225,0 -19.01408,-0.70422 -31.69014,-1.40845",
] as const;

export function PwCLogo({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 1000 759"
      aria-hidden="true"
      focusable="false"
      className={className ?? "brand-logo"}
    >
      <g fillRule="nonzero" stroke="none">
        {PWC_COLOUR_BLOCKS.map((block) => (
          <path key={block.d} d={block.d} fill={block.fill} />
        ))}
        <g transform="translate(-128.49892,323.79178)">
          {PWC_LETTERFORMS.map((d) => (
            <path key={d} d={d} fill="#000000" />
          ))}
        </g>
      </g>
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
