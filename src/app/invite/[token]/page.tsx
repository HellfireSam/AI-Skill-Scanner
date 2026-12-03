import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { exchangeInvite } from "@/lib/auth/identity";
import { checkCsrfHeaders } from "@/lib/auth/csrf";
import { MIN_PASSWORD_LENGTH, PasswordPolicyError } from "@/lib/auth/passwords";

export const metadata: Metadata = { title: "Set your password" };

async function exchangeAction(formData: FormData): Promise<void> {
  "use server";
  // Server Actions get Next.js's framework origin check, but this action spends a
  // credential (the one-time invite), so it also runs the application's own G4
  // CSRF check rather than relying on a framework default alone.
  const requestHeaders = await headers();
  const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "";
  const protocol = requestHeaders.get("x-forwarded-proto") ?? "https";
  const csrfFailure = checkCsrfHeaders(requestHeaders, "POST", `${protocol}://${host}/invite/redeem`);
  if (csrfFailure) redirect(`/invite/${encodeURIComponent(String(formData.get("token") ?? ""))}?error=csrf`);
  const token = String(formData.get("token") ?? "");
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirm") ?? "");
  if (password !== confirm) redirect(`/invite/${encodeURIComponent(token)}?error=mismatch`);
  try {
    const result = await exchangeInvite(token, password);
    if (!result.ok) redirect(`/invite/${encodeURIComponent(token)}?error=${result.code.toLowerCase()}`);
    redirect("/login?invited=1");
  } catch (error) {
    if (error instanceof PasswordPolicyError) {
      redirect(`/invite/${encodeURIComponent(token)}?error=weak`);
    }
    throw error;
  }
}

const ERROR_MESSAGES: Record<string, string> = {
  mismatch: "The two passwords do not match.",
  weak: `Choose a password of at least ${MIN_PASSWORD_LENGTH} characters.`,
  invalid_invite: "This invite link is not recognised. Ask your admin for a new one.",
  expired_invite: "This invite link has expired. Ask your admin for a new one.",
  used_invite: "This invite link has already been used. Sign in, or ask your admin for a new link.",
  csrf: "That request did not come from this application. Open the invite link again and retry.",
};

export default async function InvitePage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { token } = await params;
  const query = await searchParams;
  const rawError = Array.isArray(query.error) ? query.error[0] : query.error;
  const error = rawError ? ERROR_MESSAGES[rawError] ?? "That invite could not be redeemed." : null;

  return (
    <div className="shell">
      <main className="wrap flex min-h-[70vh] items-center justify-center">
        <section className="plate w-full max-w-[440px]" aria-labelledby="invite-heading">
          <div className="plate-head">
            <div>
              <p className="figure-ref">Prompting Fluency</p>
              <h1 id="invite-heading" className="text-[20px] leading-tight text-ink">
                Set your password
              </h1>
            </div>
          </div>
          <div className="plate-body">
            {error ? (
              <>
                <p role="alert" className="note note-danger mb-4">
                  {error}
                </p>
                <Link href="/login" className="btn-link">
                  Go to sign in
                </Link>
              </>
            ) : (
              <>
                <p className="mb-4 text-[12.5px] leading-relaxed text-muted">
                  This one-time invite is how your admin created your account. Choose a password now; the link cannot
                  be reused.
                </p>
                <form action={exchangeAction} className="space-y-4">
                  <input type="hidden" name="token" value={token} />
                  <label className="block">
                    <span className="figure-ref">Password</span>
                    <input
                      className="input mt-1 w-full"
                      type="password"
                      name="password"
                      autoComplete="new-password"
                      minLength={MIN_PASSWORD_LENGTH}
                      required
                      autoFocus
                    />
                    <span className="hint">At least {MIN_PASSWORD_LENGTH} characters.</span>
                  </label>
                  <label className="block">
                    <span className="figure-ref">Confirm password</span>
                    <input
                      className="input mt-1 w-full"
                      type="password"
                      name="confirm"
                      autoComplete="new-password"
                      minLength={MIN_PASSWORD_LENGTH}
                      required
                    />
                  </label>
                  <button type="submit" className="btn btn-primary w-full">
                    Set password
                  </button>
                </form>
              </>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
