import Link from "next/link";
import { PwCLogo } from "@/components/icons";

/**
 * The signed-out chrome: the wordmark-only header, shared by login, invite and
 * the 404 record. Keeps the retired topbar markup out of the signed-out
 * surfaces.
 */
export function PublicShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="shell">
      <header className="site-header">
        <div className="site-header-inner">
          <Link href="/" className="brand">
            <PwCLogo />
            <span className="brand-divider" aria-hidden="true" />
            <span className="brand-word">AI Skill Scanner</span>
          </Link>
        </div>
      </header>
      <main className="flex flex-1 items-start justify-center px-6 py-16 sm:py-24">{children}</main>
    </div>
  );
}
