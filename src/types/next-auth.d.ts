import type { DefaultSession } from "next-auth";

/**
 * Fields Auth.js carries for an Organization-scoped login (ADR-0010). The
 * Organization and role are set from the membership row by the credentials
 * provider and surfaced on the session for server components.
 */
declare module "next-auth" {
  interface User {
    organizationId: number;
    role: "admin" | "employee";
    employeeId: number | null;
  }

  interface Session {
    user: {
      id: string;
      organizationId: number;
      role: "admin" | "employee";
      employeeId: number | null;
    } & DefaultSession["user"];
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    org?: number;
    role?: "admin" | "employee";
    employeeId?: number | null;
  }
}
