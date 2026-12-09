/**
 * Demo Organization metadata and CLI-only Organization resolution.
 *
 * Tenancy in request paths comes from the authenticated session: every route
 * and page resolves its Organization through `src/lib/auth/` (the membership
 * row) and passes that id into the repository layer, which filters on it
 * (ADR-0010). This module is deliberately **not** used by requests.
 *
 * The helpers here are for offline tooling that has no session: the demo seed,
 * fixture generators and the doctor script. They always resolve the single
 * seeded demo Organization.
 */

import { asc } from "drizzle-orm";
import { getDb } from "./db/client";
import { organizations } from "./db/schema";

export const DEMO_ORGANIZATION_SLUG = "pwc-demo";
export const DEMO_ORGANIZATION_NAME = "PwC Demo";
/** The retired demo slug, kept only so the seed can rename an existing demo Organization. */
export const LEGACY_DEMO_ORGANIZATION_SLUG = "northstar-demo";

export interface ActiveOrganization {
  id: number;
  slug: string;
  name: string;
}

/** CLI/seed-only: the oldest seeded Organization. Requests use the session. */
export async function getDemoOrganization(): Promise<ActiveOrganization> {
  const rows = await getDb()
    .select({ id: organizations.id, slug: organizations.slug, name: organizations.name })
    .from(organizations)
    .orderBy(asc(organizations.id))
    .limit(1);
  const row = rows[0];
  if (!row) {
    throw new Error("No Organization found — run `npm run seed` to build the demo dataset.");
  }
  return row;
}

/** CLI/seed-only organization id; see `getDemoOrganization`. */
export async function getDemoOrganizationId(): Promise<number> {
  return (await getDemoOrganization()).id;
}
