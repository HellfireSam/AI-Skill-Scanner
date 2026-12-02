/**
 * Active Organization resolution.
 *
 * Tenancy is enforced in the repository layer: every read and write takes an
 * `organizationId`. This module is the single place that decides which
 * Organization the current request belongs to.
 *
 * The pilot has exactly one seeded Organization, so today the resolver reads the
 * oldest Organization row. Ticket #7 replaces the body of `getActiveOrganization`
 * with the authenticated Auth.js session's Organization; the repository API and
 * every caller stay unchanged.
 */

import { asc } from "drizzle-orm";
import { getDb } from "./db/client";
import { organizations } from "./db/schema";

export const DEMO_ORGANIZATION_SLUG = "northstar-demo";
export const DEMO_ORGANIZATION_NAME = "Northstar Demo";

export interface ActiveOrganization {
  id: number;
  slug: string;
  name: string;
}

export async function getActiveOrganization(): Promise<ActiveOrganization> {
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

export async function getActiveOrganizationId(): Promise<number> {
  return (await getActiveOrganization()).id;
}
