import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import {
  COURSE_CATALOGUE,
  COURSE_CATEGORIES,
  COURSE_LIBRARY_PATH,
  courseCategoryCount,
  courseLibraryHref,
  coursesInCategory,
} from "../src/lib/classification-taxonomy";

/**
 * Browser coverage for the employee **Course Library** (ticket T-20261214-008;
 * settled decision 17; three learning categories settled on T-20261214-005 /
 * T-20261214-008, tickets #365/#368).
 *
 * Against the seeded pilot stack:
 * 1. an admin invites a fresh employee, who redeems the one-time link and signs
 *    in (the same provisioning path every employee journey uses);
 * 2. `/employee/course-library` renders the approved ten-course catalogue as
 *    the T-008 variant-A grouped table — the shared 56px white employee header,
 *    the white hero band over the issuer-supplied art, the "All courses" head,
 *    the three learning-category group rows (Foundational AI Skills 3 courses,
 *    Using AI Skills 5 courses, Building AI Skills 2 courses) and one row per
 *    course (name, length, behaviour tag; no Level column) — with inert rows
 *    and stable fragment anchors and no per-course detail link;
 * 3. `/employee/course-library#<slug>` (the report-ready anchor shape) lands on
 *    the matching row, which is scrolled into view and receives focus;
 * 4. navigation and back paths return to the employee home, and Insights is
 *    absent from the employee nav;
 * 5. the design holds its base sizes at 1440 and 1920 and stays usable at the
 *    app's mobile breakpoint (639px and below), with no horizontal overflow;
 * 6. the page carries no client-facing "demo" wording, and signed-out/admin
 *    visitors are sent to their own surfaces by the employee auth guard.
 *
 * The catalogue is imported from its one source module rather than copied here.
 */

const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL?.trim() || "admin@hk.pwc.com";
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD || "admin";

const EMPLOYEE_NAME = "Course Library Examiner";
const EMPLOYEE_PASSWORD = "course-library-employee-password";
const EMPLOYEE_JOB_TITLE = "Senior Consultant";
const EMPLOYEE_FUNCTION = "Business";
const EMPLOYEE_DEPARTMENT = "Finance";

test.use({ viewport: { width: 1440, height: 950 } });

async function signIn(page: Page, email: string, password: string, landing: RegExp): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(landing, { timeout: 120_000 });
}

async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, "the page must not scroll horizontally").toBeLessThanOrEqual(1);
}

/** The shared header row's rendered height. */
async function headerInnerHeight(page: Page): Promise<number> {
  return page
    .getByRole("banner")
    .locator(":scope > div")
    .first()
    .evaluate((element) => element.getBoundingClientRect().height);
}

/**
 * The shared admin header chrome: a 56px white bar on desktop. The employee bar
 * is the same component, so its height must equal the admin bar's at every
 * viewport (the shared header wraps below 1024px, #398).
 */
async function expectEmployeeTopbar(page: Page, expectedHeight: number): Promise<void> {
  const banner = page.getByRole("banner");
  await expect(banner).toBeVisible();
  await expect(banner).toHaveCSS("background-color", "rgb(255, 255, 255)");
  const innerHeight = await headerInnerHeight(page);
  expect(innerHeight, `the employee header row matches the shared admin header at ${expectedHeight}px`).toBe(
    expectedHeight,
  );
}

test("Course Library: the ten-course table, report-ready anchors, navigation and responsive layout", async ({
  browser,
}) => {
  test.setTimeout(300_000);
  const baseURL = test.info().project.use.baseURL;
  const adminContext = await browser.newContext({ baseURL });
  const admin = await adminContext.newPage();
  const employeeContext = await browser.newContext({ baseURL });
  const employee = await employeeContext.newPage();
  const employeeEmail = `course-library.${Date.now()}.${Math.random().toString(16).slice(2, 8)}@hk.pwc.com`;

  // The approved catalogue really is the ten-course list grouped 3 / 5 / 2 under
  // the three learning categories, with unique anchors and no retired Level.
  expect(COURSE_CATALOGUE).toHaveLength(10);
  expect(new Set(COURSE_CATALOGUE.map((course) => course.slug)).size).toBe(COURSE_CATALOGUE.length);
  expect(new Set(COURSE_CATALOGUE.map((course) => course.name)).size).toBe(COURSE_CATALOGUE.length);
  expect(COURSE_CATEGORIES).toEqual([
    "Foundational AI Skills",
    "Using AI Skills",
    "Building AI Skills",
  ]);
  for (const course of COURSE_CATALOGUE) {
    expect(course.slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    expect(COURSE_CATEGORIES).toContain(course.category);
    expect(course.lengthMinutes).toBeGreaterThan(0);
    expect(course.behaviour.length).toBeGreaterThan(0);
  }
  for (const [category, total] of [
    ["Foundational AI Skills", 3],
    ["Using AI Skills", 5],
    ["Building AI Skills", 2],
  ] as const) {
    expect(coursesInCategory(category)).toHaveLength(total);
    expect(courseCategoryCount(category)).toBe(total);
  }

  try {
    await test.step("an admin invites a fresh employee who signs in to the employee home", async () => {
      await signIn(admin, ADMIN_EMAIL, ADMIN_PASSWORD, /\/admin\/dashboard$/);
      await admin.goto("/admin/people");
      await admin.getByRole("button", { name: "New account", exact: true }).click();
      await admin.getByLabel("Name").fill(EMPLOYEE_NAME);
      await admin.getByLabel("Email").fill(employeeEmail);
      await admin.getByLabel("Job title").fill(EMPLOYEE_JOB_TITLE);
      await admin.locator("#employee-access-drawer").getByLabel("Function").selectOption({ label: EMPLOYEE_FUNCTION });
      await admin.locator("#employee-access-drawer").getByLabel("Department").selectOption({ label: EMPLOYEE_DEPARTMENT });
      await admin.getByRole("button", { name: "Create account & invite" }).click();
      const inviteLink = admin.locator("code").filter({ hasText: "/invite/" }).first();
      await expect(inviteLink).toBeVisible();
      const inviteUrl = (await inviteLink.textContent())?.trim();
      expect(inviteUrl).toBeTruthy();

      await employee.goto(inviteUrl!);
      await employee.locator('input[name="password"]').fill(EMPLOYEE_PASSWORD);
      await employee.locator('input[name="confirm"]').fill(EMPLOYEE_PASSWORD);
      await employee.getByRole("button", { name: "Set password" }).click();
      await expect(employee).toHaveURL(/\/login\?invited=1/);
      await signIn(employee, employeeEmail, EMPLOYEE_PASSWORD, /\/employee$/);
      await expect(employee).toHaveURL(/\/employee$/);
    });

    await test.step("the Course Library shows the T-008 grouped-by-category table of all ten courses", async () => {
      await employee.goto(COURSE_LIBRARY_PATH);
      await expectEmployeeTopbar(employee, 56);
      await expect(
        employee.getByRole("heading", { name: "Course Library", level: 1 }),
      ).toBeVisible();
      await expect(employee.getByText("The ten-course AI-fluency catalogue.", { exact: true })).toBeVisible();
      await expect(employee.getByRole("link", { name: "Back to home" })).toHaveAttribute(
        "href",
        "/employee",
      );

      await expect(
        employee.getByRole("heading", { name: "All courses", level: 2 }),
      ).toBeVisible();
      await expect(
        employee.getByText(
          /The ten-course AI-fluency catalogue, grouped into three learning categories\. Each course shows its category, length and the behaviour it builds\. A recommended course in your Assessment report opens the matching row on this page\./,
        ),
      ).toBeVisible();
      await expect(employee.getByText("10 courses · 3 categories", { exact: true })).toBeVisible();

      // The grouped table's columns: Course, Length and Behaviour — no Level column.
      for (const label of ["Course", "Length", "Behaviour"]) {
        await expect(
          employee.getByRole("columnheader", { name: label, exact: true }),
        ).toBeVisible();
      }
      await expect(
        employee.getByRole("columnheader", { name: "Level", exact: true }),
      ).toHaveCount(0);

      // Three group-header rows carry each category and its course count (3 / 5 / 2).
      const groupHeaders = employee.locator("tbody").getByRole("columnheader");
      await expect(groupHeaders).toHaveCount(3);
      for (const [category, total] of [
        ["Foundational AI Skills", 3],
        ["Using AI Skills", 5],
        ["Building AI Skills", 2],
      ] as const) {
        const groupHeader = employee.getByRole("columnheader", {
          name: `${category} ${total} courses`,
          exact: true,
        });
        await expect(groupHeader).toBeVisible();
        await expect(groupHeader).toContainText(category);
        await expect(groupHeader).toContainText(`${total} courses`);
      }

      const rows = employee.locator("[data-course-slug]");
      await expect(rows).toHaveCount(COURSE_CATALOGUE.length);
      for (const [index, course] of COURSE_CATALOGUE.entries()) {
        const row = employee.locator(`#${course.slug}`);
        await expect(row).toHaveCount(1);
        await expect(row.getByText(course.name, { exact: true })).toBeVisible();
        // Each row is also an accessible anchor whose name includes the course.
        await expect(row).toHaveAccessibleName(course.name);
        // The retired Level column/tag is gone; the category lives on the group row.
        await expect(row.locator("[data-course-level]")).toHaveCount(0);
        await expect(row.locator("[data-course-length]")).toHaveText(
          `${course.lengthMinutes} min`,
        );
        await expect(row.locator("[data-course-behaviour]")).toHaveText(course.behaviour);

        // Proposal tag styling: grey behaviour pill.
        const behaviourTag = row.locator("[data-course-behaviour] span");
        await expect(behaviourTag).toHaveCSS("background-color", "rgb(245, 247, 248)");
        await expect(behaviourTag).toHaveCSS("border-color", "rgba(0, 0, 0, 0)");

        // The row number is the catalogue's two-digit position (01…10).
        await expect(row).toContainText(String(index + 1).padStart(2, "0"));
      }

      // Each group header precedes exactly its own category's rows in catalogue order.
      const tableOrder = await employee.locator("tbody tr").evaluateAll((tableRows) =>
        tableRows.map((tableRow) => tableRow.getAttribute("data-course-slug") ?? "group"),
      );
      expect(tableOrder).toEqual(
        COURSE_CATEGORIES.flatMap((category) => [
          "group",
          ...coursesInCategory(category).map((course) => course.slug),
        ]),
      );

      // Rows are inert: no per-course detail route or link ships with the list.
      await expect(employee.locator(`a[href^="${COURSE_LIBRARY_PATH}/"]`)).toHaveCount(0);
      await expect(employee.locator("[data-course-slug] a")).toHaveCount(0);

      // The old breadcrumb/kicker chrome and the review-only note are gone.
      await expect(employee.getByRole("navigation", { name: "Breadcrumb" })).toHaveCount(0);

      const pageText = await employee.locator("body").innerText();
      expect(pageText).not.toMatch(/\bdemo\b/i);
      expect(pageText).not.toContain("Assessment result");
      expect(pageText).not.toContain("Recommendation");
      // The old Foundation/Core/Advanced Level tags are not on the page.
      expect(pageText).not.toMatch(/\bLevel\b/);
    });

    await test.step("every report-ready anchor resolves to its row, scrolled into view and focused", async () => {
      for (const course of COURSE_CATALOGUE) {
        await expect(employee.locator(`#${course.slug}`)).toHaveCount(1);
      }

      // The first, a middle and the last course exercise the full anchor range.
      const probes = [COURSE_CATALOGUE[0]!, COURSE_CATALOGUE[5]!, COURSE_CATALOGUE[9]!];
      for (const course of probes) {
        await employee.goto(courseLibraryHref(course.slug));
        await expect(employee).toHaveURL(new RegExp(`#${course.slug}$`));
        const target = employee.locator(`#${course.slug}`);
        await expect(target).toBeVisible();
        const inViewport = await target.evaluate((element) => {
          const rect = element.getBoundingClientRect();
          return rect.top >= 0 && rect.top < window.innerHeight;
        });
        expect(inViewport, `#${course.slug} should be scrolled into view`).toBe(true);
        await expect(target).toBeFocused();
        // The :target wash marks the row a report link opened.
        await expect(target.locator("td").first()).toHaveCSS(
          "background-color",
          "rgb(255, 245, 237)",
        );
      }
    });

    await test.step("the employee nav and back paths return to the dashboard; Insights is absent", async () => {
      await employee.goto(COURSE_LIBRARY_PATH);
      const primary = employee.getByRole("navigation", { name: "Primary" });
      await expect(primary.getByRole("link", { name: "Dashboard", exact: true })).toHaveAttribute(
        "href",
        "/employee",
      );
      await expect(primary.getByRole("link", { name: "Assessments", exact: true })).toHaveAttribute(
        "href",
        "/employee/assessments",
      );
      await expect(
        primary.getByRole("link", { name: "Course Library", exact: true }),
      ).toHaveAttribute("href", COURSE_LIBRARY_PATH);
      await expect(
        primary.getByRole("link", { name: "Course Library", exact: true }),
      ).toHaveAttribute("aria-current", "page");
      await expect(primary.getByText("Insights", { exact: true })).toHaveCount(0);

      await employee.getByRole("link", { name: "Back to home" }).click();
      await expect(employee).toHaveURL(/\/employee$/);

      await employee.goto(COURSE_LIBRARY_PATH);
      await primary.getByRole("link", { name: "Dashboard", exact: true }).click();
      await expect(employee).toHaveURL(/\/employee$/);
    });

    await test.step("the design holds its base sizes at 1440 and 1920 and works at the mobile breakpoint", async () => {
      await employee.goto(COURSE_LIBRARY_PATH);
      await expectNoHorizontalOverflow(employee);
      await expect(
        employee.getByRole("heading", { name: "Course Library", level: 1 }),
      ).toHaveCSS("font-size", "40px");
      await expect(
        employee.getByRole("heading", { name: "All courses", level: 2 }),
      ).toHaveCSS("font-size", "26px");

      await employee.setViewportSize({ width: 1920, height: 1080 });
      await employee.goto(COURSE_LIBRARY_PATH);
      await expectEmployeeTopbar(employee, 56);
      await expect(
        employee.getByRole("heading", { name: "Course Library", level: 1 }),
      ).toHaveCSS("font-size", "40px");
      await expect(
        employee.getByRole("heading", { name: "All courses", level: 2 }),
      ).toHaveCSS("font-size", "26px");
      await expectNoHorizontalOverflow(employee);

      await admin.setViewportSize({ width: 390, height: 844 });
      await admin.goto("/admin/dashboard");
      const sharedMobileHeaderHeight = await headerInnerHeight(admin);
      expect(sharedMobileHeaderHeight, "the shared header stays at least its 56px desktop height").toBeGreaterThanOrEqual(
        56,
      );
      await employee.setViewportSize({ width: 390, height: 844 });
      await employee.goto(COURSE_LIBRARY_PATH);
      await expectEmployeeTopbar(employee, sharedMobileHeaderHeight);
      await expect(
        employee.getByRole("heading", { name: "Course Library", level: 1 }),
      ).toBeVisible();
      await expect(employee.locator("[data-course-slug]")).toHaveCount(COURSE_CATALOGUE.length);
      await expect(employee.locator("[data-course-slug]").last()).toBeVisible();
      await expect(employee.locator("table").locator("..")).toHaveCSS("overflow-x", "auto");
      await expectNoHorizontalOverflow(employee);

      await employee.setViewportSize({ width: 1440, height: 950 });
    });

    await test.step("the employee auth guard keeps the surface employee-only", async () => {
      const anonymousContext = await browser.newContext({ baseURL });
      const anonymous = await anonymousContext.newPage();
      await anonymous.goto(COURSE_LIBRARY_PATH);
      await expect(anonymous).toHaveURL(/\/login$/);
      await anonymousContext.close();

      await admin.goto(COURSE_LIBRARY_PATH);
      await expect(admin).toHaveURL(/\/admin\/dashboard$/);
    });
  } finally {
    await employeeContext.close();
    await adminContext.close();
  }
});
