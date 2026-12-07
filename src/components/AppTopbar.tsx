import Link from "next/link";
import { AccountMenu } from "@/components/AccountMenu";
import { BrandMark } from "@/components/icons";
import type { AuthIdentity } from "@/lib/auth/identity";

/**
 * The application chrome shared by the admin, employee and evidence surfaces:
 * a 72px header with the wordmark, primary navigation and the account menu.
 * Role is stated only inside the account menu.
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
          <Link href={homeHref} className="brand" aria-label="Prompting Fluency home">
            <BrandMark />
            <span className="brand-word">Prompting Fluency</span>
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
