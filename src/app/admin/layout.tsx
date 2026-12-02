import Link from "next/link";
import { NavLinks } from "@/components/NavLinks";

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-ink-50">
      <header className="sticky top-0 z-30 border-b border-ink-800/60 bg-ink-950">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-6 px-5">
          <Link href="/admin/dashboard" className="flex items-center gap-2.5">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-accent-500 text-[13px] font-black text-white">
              PF
            </span>
            <span className="text-sm font-semibold tracking-tight text-white">
              Prompting Fluency <span className="font-normal text-white/45">/ Admin</span>
            </span>
          </Link>
          <NavLinks />
          <div className="flex items-center gap-2.5">
            <span className="hidden text-xs text-white/40 sm:block">Northstar Group</span>
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-white/10 text-[11px] font-semibold text-white">
              AD
            </span>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-5 py-7">{children}</main>
      <footer className="mx-auto max-w-7xl px-5 pb-8 pt-2 text-[11px] text-ink-400">
        MVP demo · seeded data · evaluations use a live DeepSeek model behind a cached adapter
      </footer>
    </div>
  );
}
