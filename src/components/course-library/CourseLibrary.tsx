import { Fragment } from "react";
import Link from "next/link";
import { EmployeeTopbar } from "@/components/EmployeeTopbar";
import type { AuthIdentity } from "@/lib/auth/identity";
import {
  COURSE_CATEGORIES,
  COURSE_CATALOGUE,
  coursesInCategory,
} from "@/lib/classification-taxonomy";
import { CourseLibraryAnchor } from "./CourseLibraryAnchor";
import styles from "./CourseLibrary.module.css";

/**
 * The employee **Course Library** (ticket T-20261214-008; settled decision 17;
 * three learning categories settled on T-20261214-005 / T-20261214-008, ticket
 * #365).
 *
 * Variant A of the approved T-20261214-008 proposal: the shared 52px employee
 * header, the white hero band over the issuer-supplied orange art, and the
 * ten-course AI-fluency catalogue as a table grouped by the three learning
 * categories (Foundational AI Skills, Using AI Skills, Building AI Skills).
 * Each group header row carries the category name and its course count; the
 * columns are Course · Length · Behaviour, with no Level column. Rows are inert
 * — there is no per-course detail page — but each row carries its stable
 * fragment anchor (`#<slug>`) so an Assessment report's recommended-course link
 * opens the matching row, flashed with the selection wash and scrolled into
 * view.
 *
 * The catalogue is the real approved `COURSE_CATALOGUE`; the empty guard is
 * honest when that list has no entries. Sizes match the design at its own
 * base scale — this surface is not a dashboard and uses no T-005 scaling.
 */
export function CourseLibrary({ identity }: { identity: AuthIdentity }) {
  const courses = COURSE_CATALOGUE;
  const hasCourses = courses.length > 0;
  const groups = COURSE_CATEGORIES.map((category) => ({
    category,
    courses: coursesInCategory(category),
  })).filter((group) => group.courses.length > 0);

  return (
    <div className={styles.shell}>
      <EmployeeTopbar identity={identity} active="course-library" />
      <CourseLibraryAnchor />

      <div className={styles.hero}>
        <div className={styles.heroImg} aria-hidden="true" />
        <div className={styles.heroInner}>
          <div className={styles.heroMain}>
            <h1 className={styles.title}>Course Library</h1>
            <p className={styles.sub}>The ten-course AI-fluency catalogue.</p>
          </div>
          <div className={styles.heroActions}>
            <Link href="/employee" className="btn btn-secondary">
              Back to home
            </Link>
          </div>
        </div>
      </div>

      <main className={styles.main}>
        {hasCourses ? (
          <>
            <div className={styles.head}>
              <div className={styles.headMain}>
                <h2 className={styles.h2}>All courses</h2>
                <p className={styles.lede}>
                  The ten-course AI-fluency catalogue, grouped into three learning
                  categories. Each course shows its category, length and the behaviour it
                  builds. A recommended course in your Assessment report opens the matching
                  row on this page.
                </p>
              </div>
              <div className={styles.count} role="status">
                {courses.length} courses · {COURSE_CATEGORIES.length} categories
              </div>
            </div>
            <hr className={styles.rule} />

            <section aria-label="Course Library — grouped by category">
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <caption className={styles.srOnly}>
                    AI-fluency courses grouped by learning category
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Course</th>
                      <th scope="col">Length</th>
                      <th scope="col">Behaviour</th>
                    </tr>
                  </thead>
                  <tbody>
                    {groups.map((group) => (
                      <Fragment key={group.category}>
                        <tr className={styles.groupRow}>
                          <th
                            colSpan={3}
                            scope="colgroup"
                            aria-label={`${group.category} ${group.courses.length} courses`}
                          >
                            {group.category}<span className={styles.groupCount}>
                              {group.courses.length} courses
                            </span>
                          </th>
                        </tr>
                        {group.courses.map((course) => {
                          const position =
                            courses.findIndex((entry) => entry.slug === course.slug) + 1;
                          return (
                            <tr
                              key={course.slug}
                              id={course.slug}
                              className={styles.row}
                              data-course-slug={course.slug}
                              tabIndex={-1}
                              aria-labelledby={`${course.slug}-name`}
                            >
                              <td>
                                <span className={styles.nameNum} aria-hidden="true">
                                  {String(position).padStart(2, "0")}
                                </span>
                                <span
                                  className={styles.name}
                                  id={`${course.slug}-name`}
                                >
                                  {course.name}
                                </span>
                              </td>
                              <td
                                className={`${styles.nowrap} ${styles.num}`}
                                data-course-length
                              >
                                {course.lengthMinutes} min
                              </td>
                              <td data-course-behaviour>
                                <span className={`${styles.tag} ${styles.behaviourTag}`}>
                                  {course.behaviour}
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className={styles.inertHint}>
                Course names are a library reference: they are not links yet and there
                is no per-course page. A link is added when the course opens in the
                catalogue.
              </p>
            </section>
          </>
        ) : (
          <section aria-label="Course Library unavailable">
            <div className={styles.emptyPanel}>
              <span className={styles.emptyMark} aria-hidden="true">
                <i />
                <i />
                <i />
                <i />
              </span>
              <h2 className={styles.emptyTitle}>Course Library is not available right now</h2>
              <p className={styles.emptyCopy}>
                The course catalogue could not be loaded. Your Assessments and Assessment
                reports are not affected. Try again later, or contact your administrator if
                it stays unavailable.
              </p>
              <div className={styles.emptyActions}>
                <Link href="/employee" className="btn btn-secondary">
                  Back to home
                </Link>
                <Link href="/employee/assessments" className="btn btn-secondary">
                  Open Assessments
                </Link>
              </div>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
