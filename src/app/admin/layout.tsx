import Link from "next/link";
import { NavLinks } from "@/components/NavLinks";
import { getAuth } from "@/auth";
import { requireAdminIdentity } from "@/lib/auth/server";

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

async function signOutAction(): Promise<void> {
  "use server";
  await getAuth().signOut({ redirectTo: "/login" });
}

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  // Role check at the layout boundary: an employee never renders an admin page.
  const identity = await requireAdminIdentity();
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
            <span className="topbar-note">{identity.organizationName}</span>
            <span className="stamp stamp-neutral">Admin · {identity.name}</span>
            <form action={signOutAction}>
              <button type="submit" className="btn btn-ghost btn-sm">
                Sign out
              </button>
            </form>
          </div>
        </div>
      </header>

      <main className="wrap">{children}</main>

      <footer className="footer">
        <div className="footer-inner">
          <span>Seeded demo dataset · evaluations use a live DeepSeek model behind a cached adapter</span>
          <span>Preview Sessions are stored but never become Attempts</span>
        </div>
      </footer>
    </div>
  );
}
