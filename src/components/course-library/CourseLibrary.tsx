import Link from "next/link";
import { AppTopbar } from "@/components/AppTopbar";
import { PageHeader, SectionHeading } from "@/components/ui";
import type { AuthIdentity } from "@/lib/auth/identity";
import { COURSE_CATALOGUE, COURSE_LIBRARY_PATH } from "@/lib/course-catalogue";
import styles from "./CourseLibrary.module.css";

/**
 * The employee **Course Library** (ticket T-20261214-008; settled decision 17).
 *
 * The approved ten-course AI-fluency catalogue as a simple list: each row shows
 * the course name, level, length and behaviour tag, with no long description and
 * no per-course detail page. Rows are inert; each carries its stable fragment
 * anchor so an Assessment report can link straight to the recommended course
 * (`/employee/course-library#<slug>`).
 *
 * Uses the shared flat data-table language (2px rule, hairlines, stacked labelled
 * rows on narrow screens) and the role-based type scale; the refined list follows
 * the confirmed T-20261214-008 design on the same route and data module.
 */
export function CourseLibrary({ identity }: { identity: AuthIdentity }) {
  return (
    <div className="shell">
      <AppTopbar identity={identity} homeHref="/employee" nav={<CourseLibraryNav />} />

      <main className="wrap">
        <nav className="breadcrumb" aria-label="Breadcrumb">
          <Link href="/employee">Employee home</Link>
          <span aria-hidden="true">/</span>
          <span>Course Library</span>
        </nav>

        <PageHeader
          title="Course Library"
          subtitle="The ten-course AI-fluency catalogue. Each course shows its level, length and the behaviour it builds; a recommended course in your Assessment report opens the matching row below."
          actions={
            <Link href="/employee" className="btn btn-secondary">
              Back to home
            </Link>
          }
        />

        <section className={styles.section} aria-label="All courses">
          <SectionHeading
            title="All courses"
            aside={<span className="helper">{COURSE_CATALOGUE.length} courses</span>}
          />

          <div className="table-wrap">
            <table className={`data table-stack ${styles.table}`}>
              <caption className="sr-only">AI-fluency courses</caption>
              <thead>
                <tr>
                  <th scope="col">Course</th>
                  <th scope="col">Level</th>
                  <th scope="col">Length</th>
                  <th scope="col">Behaviour</th>
                </tr>
              </thead>
              <tbody>
                {COURSE_CATALOGUE.map((course) => (
                  <tr
                    key={course.slug}
                    id={course.slug}
                    className={styles.row}
                    data-course-slug={course.slug}
                  >
                    <td data-label="Course">
                      <span className="row-title">{course.name}</span>
                    </td>
                    <td data-label="Level" data-course-level className={styles.nowrap}>
                      {course.level}
                    </td>
                    <td data-label="Length" data-course-length className={`num ${styles.nowrap}`}>
                      {course.lengthMinutes} min
                    </td>
                    <td data-label="Behaviour" data-course-behaviour>
                      {course.behaviour}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </main>

      <footer className="footer">
        <div className="footer-inner">
          <span>Employee view</span>
          <span>Course Library</span>
        </div>
      </footer>
    </div>
  );
}

/**
 * Employee primary navigation, aligned to the settled model: Dashboard,
 * Assessments and Course Library, with Insights removed in v1. The Assessments
 * list has no route until its own ticket ships, so it stays a labelled,
 * non-interactive item rather than a dead link. The shared employee nav (home
 * and report included) lands with the Employee home ticket.
 */
function CourseLibraryNav() {
  return (
    <nav className="nav" aria-label="Primary">
      <Link href="/employee" className="nav-link">
        Dashboard
      </Link>
      <span className={styles.navItem} aria-disabled="true">
        Assessments
      </span>
      <Link href={COURSE_LIBRARY_PATH} aria-current="page" className="nav-link">
        Course Library
      </Link>
    </nav>
  );
}
