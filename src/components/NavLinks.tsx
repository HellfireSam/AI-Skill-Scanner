"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/admin/dashboard", label: "Dashboard" },
  { href: "/admin/questions", label: "Question log" },
  { href: "/employee", label: "Employee View" },
];

export function NavLinks() {
  const pathname = usePathname();
  return (
    <nav className="nav" aria-label="Admin sections">
      {LINKS.map((link) => {
        const active = pathname === link.href || pathname.startsWith(`${link.href}/`);
        return (
          <Link
            key={link.href}
            href={link.href}
            aria-current={active ? "page" : undefined}
            className={["nav-link", active ? "nav-link-active" : ""].join(" ")}
          >
            {link.label}
            {link.href === "/employee" ? <span className="nav-soon">Soon</span> : null}
          </Link>
        );
      })}
    </nav>
  );
}
