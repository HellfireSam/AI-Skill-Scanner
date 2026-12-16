import type { Metadata } from "next";
import { CourseLibrary } from "@/components/course-library/CourseLibrary";
import { requireEmployeeIdentity } from "@/lib/auth/server";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Course Library" };

/**
 * The employee Course Library (ticket T-20261214-008; settled decision 17).
 *
 * Only the signed-in Employee reaches this page; the shared auth guard sends
 * other roles to their own home. The catalogue is static and lives in
 * `src/lib/course-catalogue.ts`, so no database read is needed here.
 */
export default async function CourseLibraryPage() {
  const identity = await requireEmployeeIdentity();
  return <CourseLibrary identity={identity} />;
}
