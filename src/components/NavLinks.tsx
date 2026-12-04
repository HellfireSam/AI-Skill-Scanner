"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/admin/dashboard", label: "Dashboard" },
  { href: "/admin/questions", label: "Question log" },
  { href: "/admin/employees", label: "Employees" },
  { href: "/admin/cost", label: "Cost" },
];

/** Operator-only entries: rendered only when the deployment enables the console. */
const OPERATOR_LINKS = [
  { href: "/admin/configuration", label: "Configuration" },
  { href: "/admin/platform", label: "Platform" },
];

export function NavLinks({ operatorConsole = false }: { operatorConsole?: boolean }) {
  const pathname = usePathname();
  const links = operatorConsole ? [...LINKS, ...OPERATOR_LINKS] : LINKS;
  return (
    <nav className="nav" aria-label="Admin sections">
      {links.map((link) => {
        const active = pathname === link.href || pathname.startsWith(`${link.href}/`);
        return (
          <Link
            key={link.href}
            href={link.href}
            aria-current={active ? "page" : undefined}
            className={["nav-link", active ? "nav-link-active" : ""].join(" ")}
          >
            {link.label}
          </Link>
        );
      })}
    </nav>
  );
}
