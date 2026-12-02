import type { NextRequest } from "next/server";
import { getAuth } from "@/auth";

/**
 * Auth.js endpoints (sign-in, sign-out, session, CSRF). The instance is created
 * lazily so this module can be imported during `next build` without runtime
 * secrets; `/login` uses the same instance through a server action.
 */
export async function GET(request: NextRequest) {
  return getAuth().handlers.GET(request);
}

export async function POST(request: NextRequest) {
  return getAuth().handlers.POST(request);
}
