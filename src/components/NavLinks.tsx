"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/admin/dashboard", label: "Dashboard" },
  { href: "/admin/questions", label: "Question Log" },
  { href: "/employee", label: "Employee View" },
];

export function NavLinks() {
  const pathname = usePathname();
  return (
    <nav className="flex items-center gap-1">
      {LINKS.map((link) => {
        const active = pathname === link.href || pathname.startsWith(`${link.href}/`);
        return (
          <Link
            key={link.href}
            href={link.href}
            className={[
              "rounded-lg px-3 py-1.5 text-sm font-medium transition",
              active ? "bg-white/12 text-white" : "text-white/65 hover:bg-white/8 hover:text-white",
            ].join(" ")}
          >
            {link.label}
            {link.href === "/employee" ? (
              <span className="ml-2 rounded-full bg-white/10 px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-white/60">
                Soon
              </span>
            ) : null}
          </Link>
        );
      })}
    </nav>
  );
}
