import { redirect } from "next/navigation";
import { currentIdentity, homePathFor } from "@/lib/auth/server";

export default async function HomePage() {
  const identity = await currentIdentity();
  if (!identity) redirect("/login");
  redirect(homePathFor(identity.role));
}
