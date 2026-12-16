import { AppTopbar } from "@/components/AppTopbar";
import { PrimaryNav } from "@/components/NavLinks";
import { requireAdminIdentity } from "@/lib/auth/server";
import "../styles/admin.css";
import "../styles/report.css";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  // Role check at the layout boundary: an employee never renders an admin page.
  const identity = await requireAdminIdentity();
  return (
    <div className="shell">
      <AppTopbar
        identity={identity}
        homeHref="/admin/dashboard"
        nav={<PrimaryNav />}
      />

      <main className="wrap">{children}</main>
    </div>
  );
}
