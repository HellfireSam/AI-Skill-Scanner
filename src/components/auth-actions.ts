"use server";

import { getAuth } from "@/auth";

/** The one sign-out action shared by every account menu. */
export async function signOutAction(): Promise<void> {
  await getAuth().signOut({ redirectTo: "/login" });
}
