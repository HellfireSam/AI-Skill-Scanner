import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthError } from "next-auth";
import { getAuth } from "@/auth";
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
    <div className="shell">
      <main className="wrap flex min-h-[70vh] items-center justify-center">
        <section className="plate w-full max-w-[420px]" aria-labelledby="login-heading">
          <div className="plate-head">
            <div>
              <p className="figure-ref">Prompting Fluency</p>
              <h1 id="login-heading" className="text-[20px] leading-tight text-ink">
                Sign in
              </h1>
            </div>
          </div>
          <div className="plate-body">
            {invited ? (
              <p className="note mb-4">
                Your password is set. Sign in with your email and the password you just chose.
              </p>
            ) : null}
            {error ? (
              <p role="alert" className="note note-danger mb-4">
                {error}
              </p>
            ) : null}
            <form action={signInAction} className="space-y-4">
              <label className="block">
                <span className="figure-ref">Email</span>
                <input
                  className="input mt-1 w-full"
                  type="email"
                  name="email"
                  autoComplete="username"
                  required
                  autoFocus
                />
              </label>
              <label className="block">
                <span className="figure-ref">Password</span>
                <input
                  className="input mt-1 w-full"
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
            <p className="mt-4 text-[12px] leading-relaxed text-muted">
              Accounts are created by your admin, who sends a one-time invite link. There is no self sign-up and no
              email is sent by the platform.
            </p>
          </div>
          <div className="plate-foot">
            <Link href="/" className="btn-link">
              Back to the start
            </Link>
          </div>
        </section>
      </main>
    </div>
  );
}
