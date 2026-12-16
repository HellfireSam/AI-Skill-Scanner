import Link from "next/link";
import { AppTopbar } from "@/components/AppTopbar";
import type { AuthIdentity } from "@/lib/auth/identity";

export type EmployeeNavKey = "dashboard" | "assessments" | "course-library";

const NAV_ITEMS: { key: EmployeeNavKey; label: string; href: string }[] = [
  { key: "dashboard", label: "Dashboard", href: "/employee" },
  { key: "assessments", label: "Assessments", href: "/employee/assessments" },
  { key: "course-library", label: "Course Library", href: "/employee/course-library" },
];

/**
 * The employee chrome uses the shared admin header (#398): the same wordmark
 * treatment, height, primary-navigation underline (3px orange active/hover) and
 * account menu. It keeps Dashboard · Assessments · Course Library and never
 * renders the operator Settings menu.
 */
export function EmployeeTopbar({
  identity,
  active,
}: {
  identity: AuthIdentity;
  active: EmployeeNavKey | null;
}) {
  return (
    <AppTopbar
      identity={identity}
      homeHref="/employee"
      nav={
        <nav className="nav" aria-label="Primary">
          {NAV_ITEMS.map((item) => (
            <Link
              key={item.key}
              href={item.href}
              className="nav-link"
              aria-current={active === item.key ? "page" : undefined}
            >
              {item.label}
            </Link>
          ))}
        </nav>
      }
    />
  );
}
