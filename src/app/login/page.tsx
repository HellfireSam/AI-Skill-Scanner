import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthError } from "next-auth";
import { getAuth } from "@/auth";
import { PublicShell } from "@/components/PublicShell";
import { currentIdentity, homePathFor } from "@/lib/auth/server";

export const metadata: Metadata = { title: "Sign in" };

const ERROR_MESSAGES: Record<string, string> = {
  invalid: "That email and password combination is not recognised.",
  missing: "Enter both your email and your password.",
  exchange: "That invite is no longer valid. Ask your admin for a new invite link.",
};

async function signInAction(formData: FormData): Promise<void> {
  "use server";
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  if (!email || !password) redirect("/login?error=missing");
  try {
    await getAuth().signIn("credentials", { email, password, redirectTo: "/" });
  } catch (error) {
    if (error instanceof AuthError) redirect("/login?error=invalid");
    throw error;
  }
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const identity = await currentIdentity();
  if (identity) redirect(homePathFor(identity.role));
  const params = await searchParams;
  const rawError = Array.isArray(params.error) ? params.error[0] : params.error;
  const error = rawError ? ERROR_MESSAGES[rawError] ?? "Sign in failed. Try again." : null;
  const invited = params.invited === "1";

  return (
    <PublicShell>
      <section className="w-full max-w-[420px]" aria-labelledby="login-heading">
        <h1 id="login-heading" className="page-title">
          Sign in
        </h1>
        <p className="page-lede">
          Measured assessment of employee AI-prompting fluency. Accounts are created by your admin.
        </p>
        <hr className="rule-orange mt-7" />
        <div className="mt-8">
          {invited ? (
            <p className="note mb-5">Your password is set. Sign in with your email and the password you chose.</p>
          ) : null}
          {error ? (
            <p role="alert" className="note note-danger mb-5">
              {error}
            </p>
          ) : null}
          <form action={signInAction} className="space-y-5">
            <label className="field">
              <span className="label">Email</span>
              <input
                className="input"
                type="email"
                name="email"
                autoComplete="username"
                required
                autoFocus
              />
            </label>
            <label className="field">
              <span className="label">Password</span>
              <input
                className="input"
                type="password"
                name="password"
                autoComplete="current-password"
                required
              />
            </label>
            <button type="submit" className="btn btn-primary w-full">
              Sign in
            </button>
          </form>
          <p className="hint mt-5">
            Your admin sends a one-time invite link. There is no self sign-up and no email is sent by the platform.
          </p>
        </div>
      </section>
    </PublicShell>
  );
}
