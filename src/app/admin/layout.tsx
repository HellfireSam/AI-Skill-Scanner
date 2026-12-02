import Link from "next/link";
import { NavLinks } from "@/components/NavLinks";

function BrandMark() {
  return (
    <svg
      className="brand-mark"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      aria-hidden="true"
    >
      <rect x="1.5" y="1.5" width="21" height="21" />
      <path d="M6.5 17.5V6.5h11" />
      <path d="M6.5 13.5h2M6.5 10h2M14 17.5v-2M17.5 17.5v-2" />
    </svg>
  );
}

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="shell">
      <header className="topbar">
        <div className="topbar-inner">
          <Link href="/admin/dashboard" className="brand">
            <BrandMark />
            <span className="wordmark">Prompting Fluency</span>
            <span className="wordmark-sub">Admin</span>
          </Link>
          <NavLinks />
          <div className="topbar-meta">
            <span className="topbar-note">Synthetic demo data</span>
            <span className="stamp stamp-neutral">Admin</span>
          </div>
        </div>
      </header>

      <main className="wrap">{children}</main>

      <footer className="footer">
        <div className="footer-inner">
          <span>Seeded demo dataset · evaluations use a live DeepSeek model behind a cached adapter</span>
          <span>Preview runs are not recorded</span>
        </div>
      </footer>
    </div>
  );
}
