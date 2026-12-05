import Link from "next/link";
import { PublicShell } from "@/components/PublicShell";

export const metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <PublicShell>
      <section className="w-full max-w-[560px]" aria-labelledby="not-found-heading">
        <h1 id="not-found-heading" className="page-title">
          Page not found
        </h1>
        <p className="page-lede">
          The Question or page you followed does not exist in this dataset. It may have been deleted, or the
          Question key may be mistyped.
        </p>
        <hr className="rule-orange mt-7" />
        <div className="mt-8 flex flex-wrap gap-3">
          <Link href="/admin/questions" className="btn btn-primary">
            Open the Question log
          </Link>
          <Link href="/admin/dashboard" className="btn btn-secondary">
            Back to the dashboard
          </Link>
        </div>
      </section>
    </PublicShell>
  );
}
