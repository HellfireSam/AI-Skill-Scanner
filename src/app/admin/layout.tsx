import { AppTopbar } from "@/components/AppTopbar";
import { PrimaryNav, SettingsMenu } from "@/components/NavLinks";
import { requireAdminIdentity } from "@/lib/auth/server";
import { isOperatorConsoleEnabled } from "@/lib/operator-console";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  // Role check at the layout boundary: an employee never renders an admin page.
  const identity = await requireAdminIdentity();
  return (
    <div className="shell">
      <AppTopbar
        identity={identity}
        homeHref="/admin/dashboard"
        nav={<PrimaryNav />}
        settings={<SettingsMenu enabled={isOperatorConsoleEnabled()} />}
      />

      <main className="wrap">{children}</main>
    </div>
  );
}
