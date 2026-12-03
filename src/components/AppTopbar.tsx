import Link from "next/link";
import { getAuth } from "@/auth";
import type { AuthIdentity } from "@/lib/auth/identity";

/**
 * The shell top bar shared by the admin, employee and evidence surfaces.
 *
 * The brand always links to the signed-in role's home, the section word names the
 * surface, an optional nav slot carries admin links, and the meta block prints the
 * Organization, the role and the sign-out action. Keeping it in one component is
 * what makes the read-only Evidence Plate feel like the same instrument as the
 * rest of the app rather than a separate report page.
 */

async function signOutAction(): Promise<void> {
  "use server";
  await getAuth().signOut({ redirectTo: "/login" });
}

export function BrandMark() {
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

export function AppTopbar({
  identity,
  homeHref,
  section,
  nav,
  note,
}: {
  identity: AuthIdentity;
  /** Where the brand links: the signed-in role's home surface. */
  homeHref: string;
  /** The surface word after the brand, e.g. Admin, Employee, Evidence. */
  section: string;
  /** Optional navigation rendered between the brand and the meta block. */
  nav?: React.ReactNode;
  /** Overrides the Organization note in the meta block. */
  note?: string;
}) {
  return (
    <header className="topbar">
      <div className="topbar-inner">
        <Link href={homeHref} className="brand">
          <BrandMark />
          <span className="wordmark">Prompting Fluency</span>
          <span className="wordmark-sub">{section}</span>
        </Link>
        {nav}
        <div className="topbar-meta">
          <span className="topbar-note">{note ?? identity.organizationName}</span>
          <span className="stamp stamp-neutral">
            {identity.role === "admin" ? "Admin" : "Employee"} · {identity.name}
          </span>
          <form action={signOutAction}>
            <button type="submit" className="btn btn-ghost btn-sm">
              Sign out
            </button>
          </form>
        </div>
      </div>
    </header>
  );
}
