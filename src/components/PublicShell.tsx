import Link from "next/link";
import { BrandMark } from "@/components/icons";

/**
 * The signed-out chrome: the wordmark-only header and the synthetic-data
 * footer, shared by login, invite and the 404 record. Keeps the retired topbar
 * markup out of the signed-out surfaces.
 */
export function PublicShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="shell">
      <header className="site-header">
        <div className="site-header-inner">
          <Link href="/" className="brand" aria-label="Prompting Fluency home">
            <BrandMark />
            <span className="brand-word">Prompting Fluency</span>
          </Link>
        </div>
      </header>
      <main className="flex flex-1 items-start justify-center px-6 py-16 sm:py-24">{children}</main>
      <footer className="footer">
        <div className="footer-inner">
          <span>Synthetic demo dataset</span>
          <span>Not a live customer deployment</span>
        </div>
      </footer>
    </div>
  );
}
