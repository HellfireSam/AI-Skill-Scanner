"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronRightIcon, SlidersIcon } from "@/components/icons";
import { Menu } from "@/components/Menu";

/** Primary navigation: four places, no operator corners in the top level. */
const LINKS = [
  { href: "/admin/dashboard", label: "Dashboard" },
  { href: "/admin/questions", label: "Question log" },
  { href: "/admin/assessments", label: "Assessments" },
  { href: "/admin/people", label: "Manage Accounts" },
];

export function PrimaryNav() {
  const pathname = usePathname();
  return (
    <nav className="nav" aria-label="Primary">
      {LINKS.map((link) => {
        const active = pathname === link.href || pathname.startsWith(`${link.href}/`);
        return (
          <Link
            key={link.href}
            href={link.href}
            aria-current={active ? "page" : undefined}
            className="nav-link"
          >
            {link.label}
          </Link>
        );
      })}
    </nav>
  );
}

/**
 * The operator console lives behind Settings rather than in the primary
 * navigation: Usage & cost, Configuration register and Platform record are
 * read-mostly operator views, not daily destinations.
 */
export function SettingsMenu({ enabled }: { enabled: boolean }) {
  if (!enabled) return null;
  return (
    <Menu
      label="Operator console"
      triggerLabel="Settings"
      trigger={
        <>
          <SlidersIcon aria-hidden="true" />
          <span>Settings</span>
        </>
      }
    >
      <div className="popover-label">Operator console</div>
      <Link href="/admin/cost">
        Usage &amp; cost
        <ChevronRightIcon className="icon icon-sm" aria-hidden="true" />
      </Link>
      <Link href="/admin/configuration">
        Configuration register
        <ChevronRightIcon className="icon icon-sm" aria-hidden="true" />
      </Link>
      <Link href="/admin/platform">
        Platform record
        <ChevronRightIcon className="icon icon-sm" aria-hidden="true" />
      </Link>
    </Menu>
  );
}
