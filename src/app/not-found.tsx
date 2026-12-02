import Link from "next/link";

export const metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <div className="shell">
      <header className="topbar">
        <div className="topbar-inner">
          <Link href="/admin/dashboard" className="brand">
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
            <span className="wordmark">Prompting Fluency</span>
            <span className="wordmark-sub">Admin</span>
          </Link>
          <div className="topbar-meta">
            <span className="stamp stamp-neutral">Not found</span>
          </div>
        </div>
      </header>

      <main className="wrap">
        <div className="page-head">
          <div>
            <h1 className="page-title">No such record</h1>
            <p className="page-lede">
              The question or page you followed does not exist in this dataset. It may have been deleted, or the
              question key may be mistyped.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/admin/questions" className="btn btn-primary">
            Open the question log
          </Link>
          <Link href="/admin/dashboard" className="btn btn-secondary">
            Back to the dashboard
          </Link>
        </div>
      </main>

      <footer className="footer">
        <div className="footer-inner">
          <span>Seeded demo dataset</span>
          <span>404 · no such record</span>
        </div>
      </footer>
    </div>
  );
}
