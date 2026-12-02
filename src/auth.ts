/**
 * Self-hosted Auth.js (next-auth v5) configuration.
 *
 * The instance is created lazily so importing this module never needs a live
 * database or a production secret (the same module is imported during
 * `next build`). Sessions use the JWT strategy: the cookie carries the login
 * identity and Organization, while `src/lib/auth/session.ts` re-resolves the
 * membership row per request so a revoked role takes effect immediately.
 *
 * There are no OAuth providers and no outbound email: the only provider is
 * invite-based credentials, per ADR-0010.
 */

import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { authenticateUser } from "./lib/auth/identity";
import { loadAuthRuntimeConfig } from "./lib/auth/runtime";

type AuthInstance = ReturnType<typeof NextAuth>;

let instance: AuthInstance | null = null;

export function getAuth(): AuthInstance {
  if (instance) return instance;
  const runtime = loadAuthRuntimeConfig();
  instance = NextAuth({
    secret: runtime.secret,
    trustHost: true,
    useSecureCookies: runtime.secureCookies,
    session: { strategy: "jwt", maxAge: runtime.sessionMaxAgeSeconds },
    pages: { signIn: "/login" },
    providers: [
      Credentials({
        name: "Invite credentials",
        credentials: {
          email: { label: "Email", type: "email" },
          password: { label: "Password", type: "password" },
        },
        async authorize(credentials) {
          const identity = await authenticateUser(credentials?.email, credentials?.password);
          if (!identity) return null;
          return {
            id: String(identity.userId),
            name: identity.name,
            email: identity.email,
            organizationId: identity.organizationId,
            role: identity.role,
            employeeId: identity.employeeId,
          };
        },
      }),
    ],
    callbacks: {
      jwt({ token, user }) {
        if (user) {
          token.org = user.organizationId;
          token.role = user.role;
          token.employeeId = user.employeeId;
        }
        return token;
      },
      session({ session, token }) {
        if (session.user) {
          session.user.id = token.sub ?? "";
          session.user.organizationId = Number(token.org);
          session.user.role = token.role === "admin" ? "admin" : "employee";
          session.user.employeeId = typeof token.employeeId === "number" ? token.employeeId : null;
        }
        return session;
      },
    },
  });
  return instance;
}

/** Route handlers mounted at `/api/auth/[...nextauth]`. */
export async function authHandlers(): Promise<AuthInstance["handlers"]> {
  return getAuth().handlers;
}
