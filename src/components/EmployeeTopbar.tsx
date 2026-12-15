import Link from "next/link";
import { AccountMenu } from "@/components/AccountMenu";
import { PwCLogo } from "@/components/icons";
import type { AuthIdentity } from "@/lib/auth/identity";
import styles from "./EmployeeTopbar.module.css";

export type EmployeeNavKey = "dashboard" | "assessments" | "course-library";

const NAV_ITEMS: { key: EmployeeNavKey; label: string; href: string }[] = [
  { key: "dashboard", label: "Dashboard", href: "/employee" },
  { key: "assessments", label: "Assessments", href: "/employee/assessments" },
  { key: "course-library", label: "Course Library", href: "/employee/course-library" },
];

/**
 * The shared employee chrome (T-20261214-006 refined UI).
 *
 * One coherent 52px white navigation bar for every employee surface — home,
 * Assessments, Assessment report and Course Library — with the wordmark, the
 * three primary links (Dashboard · Assessments · Course Library) and the account
 * menu. Insights is deliberately absent from the employee navigation in v1.
 *
 * The employee header is a fixed 52px component at every viewport; it is not
 * scaled by a page's dashboard sizing layer, so moving between surfaces never
 * changes the chrome.
 */
export function EmployeeTopbar({
  identity,
  active,
}: {
  identity: AuthIdentity;
  active: EmployeeNavKey | null;
}) {
  return (
    <header className={styles.topbar}>
      <div className={styles.inner}>
        <Link href="/employee" className={styles.brand}>
          <PwCLogo className={styles.logo} />
          <span className={styles.brandWord}>AI Skill Scanner</span>
        </Link>
        <nav className={styles.nav} aria-label="Primary">
          {NAV_ITEMS.map((item) => (
            <Link
              key={item.key}
              href={item.href}
              className={`${styles.link} ${active === item.key ? styles.active : ""}`}
              aria-current={active === item.key ? "page" : undefined}
            >
              {item.label}
            </Link>
          ))}
        </nav>
        <div className={styles.utils}>
          <AccountMenu identity={identity} />
        </div>
      </div>
    </header>
  );
}
