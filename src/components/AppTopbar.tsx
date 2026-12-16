import Link from "next/link";
import { AccountMenu } from "@/components/AccountMenu";
import { PwCLogo } from "@/components/icons";
import type { AuthIdentity } from "@/lib/auth/identity";

/**
 * The application chrome shared by the admin, employee and report surfaces:
 * the site header row (56px at desktop, wrapping its navigation on narrow
 * viewports) with the wordmark, primary navigation and the account menu.
 * Role is stated only inside the account menu (#398).
 */
export function AppTopbar({
  identity,
  homeHref,
  nav,
  settings,
}: {
  identity: AuthIdentity;
  /** Where the wordmark links: the signed-in role's home surface. */
  homeHref: string;
  /** Primary navigation (admin only); employee surfaces pass none. */
  nav?: React.ReactNode;
  /** Operator-console settings menu, rendered only when the console is enabled. */
  settings?: React.ReactNode;
}) {
  return (
    <>
      <header className="site-header">
        <div className="site-header-inner">
          <Link href={homeHref} className="brand">
            <PwCLogo />
            <span className="brand-divider" aria-hidden="true" />
            <span className="brand-word">AI Skill Scanner</span>
          </Link>
          {nav}
          <div className="header-utils">
            {settings}
            <AccountMenu identity={identity} />
          </div>
        </div>
      </header>
    </>
  );
}
