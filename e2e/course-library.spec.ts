import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import {
  COURSE_CATALOGUE,
  COURSE_LIBRARY_PATH,
  courseLibraryHref,
} from "../src/lib/course-catalogue";

/**
 * Browser coverage for the employee **Course Library** (ticket T-20261214-008;
 * settled decision 17).
 *
 * Against the seeded pilot stack:
 * 1. an admin invites a fresh employee, who redeems the one-time link and signs
 *    in (the same provisioning path every employee journey uses);
 * 2. `/employee/course-library` renders the approved ten-course catalogue —
 *    name, level, length and behaviour tag — as inert rows with stable fragment
 *    anchors and no per-course detail link;
 * 3. `/employee/course-library#<slug>` (the report-ready anchor shape) lands on
 *    the matching row;
 * 4. navigation and back paths return to the employee home, and Insights is
 *    absent from the employee nav;
 * 5. the layout stays usable at 1440 and at the app's mobile breakpoint
 *    (639px and below), with no horizontal overflow;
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

test("Course Library: all ten courses, report-ready anchors, navigation and responsive layout", async ({
  browser,
}) => {
  test.setTimeout(300_000);
  const baseURL = test.info().project.use.baseURL;
  const adminContext = await browser.newContext({ baseURL });
  const admin = await adminContext.newPage();
  const employeeContext = await browser.newContext({ baseURL });
  const employee = await employeeContext.newPage();
  const employeeEmail = `course-library.${Date.now()}.${Math.random().toString(16).slice(2, 8)}@hk.pwc.com`;

  // The approved catalogue really is the ten-course list with unique anchors.
  expect(COURSE_CATALOGUE).toHaveLength(10);
  expect(new Set(COURSE_CATALOGUE.map((course) => course.slug)).size).toBe(COURSE_CATALOGUE.length);
  expect(new Set(COURSE_CATALOGUE.map((course) => course.name)).size).toBe(COURSE_CATALOGUE.length);
  for (const course of COURSE_CATALOGUE) {
    expect(course.slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    expect(course.level).toMatch(/^(Foundation|Core|Advanced)$/);
    expect(course.lengthMinutes).toBeGreaterThan(0);
    expect(course.behaviour.length).toBeGreaterThan(0);
  }

  try {
    await test.step("an admin invites a fresh employee who signs in to the employee home", async () => {
      await signIn(admin, ADMIN_EMAIL, ADMIN_PASSWORD, /\/admin\/dashboard$/);
      await admin.goto("/admin/people");
      await admin.getByLabel("Name").fill(EMPLOYEE_NAME);
      await admin.getByLabel("Email").fill(employeeEmail);
      await admin.getByLabel("Job title").fill(EMPLOYEE_JOB_TITLE);
      await admin.getByLabel("Function").selectOption({ label: EMPLOYEE_FUNCTION });
      await admin.getByLabel("Department").selectOption({ label: EMPLOYEE_DEPARTMENT });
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

    await test.step("the Course Library lists all ten courses with name, level, length and behaviour tag", async () => {
      await employee.goto(COURSE_LIBRARY_PATH);
      await expect(
        employee.getByRole("heading", { name: "Course Library", level: 1 }),
      ).toBeVisible();
      await expect(employee.getByText("10 courses", { exact: true })).toBeVisible();

      const rows = employee.locator("[data-course-slug]");
      await expect(rows).toHaveCount(COURSE_CATALOGUE.length);
      for (const label of ["Course", "Level", "Length", "Behaviour"]) {
        await expect(
          employee.getByRole("columnheader", { name: label, exact: true }),
        ).toBeVisible();
      }

      for (const course of COURSE_CATALOGUE) {
        const row = employee.locator(`#${course.slug}`);
        await expect(row).toHaveCount(1);
        await expect(row.getByText(course.name, { exact: true })).toBeVisible();
        await expect(row.locator("[data-course-level]")).toContainText(course.level);
        await expect(row.locator("[data-course-length]")).toContainText(`${course.lengthMinutes} min`);
        await expect(row.locator("[data-course-behaviour]")).toContainText(course.behaviour);
      }

      // Rows are inert: no per-course detail route or link ships with the list.
      await expect(employee.locator(`a[href^="${COURSE_LIBRARY_PATH}/"]`)).toHaveCount(0);
      await expect(employee.locator("[data-course-slug] a")).toHaveCount(0);

      const pageText = await employee.locator("body").innerText();
      expect(pageText).not.toMatch(/\bdemo\b/i);
      expect(pageText).not.toContain("Assessment result");
    });

    await test.step("every report-ready anchor resolves to its row and is scrolled into view", async () => {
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
      }
    });

    await test.step("the employee nav and back paths return to the dashboard; Insights is absent", async () => {
      await employee.goto(COURSE_LIBRARY_PATH);
      const primary = employee.getByRole("navigation", { name: "Primary" });
      await expect(primary.getByRole("link", { name: "Dashboard", exact: true })).toHaveAttribute(
        "href",
        "/employee",
      );
      await expect(
        primary.getByRole("link", { name: "Course Library", exact: true }),
      ).toHaveAttribute("aria-current", "page");
      await expect(primary.getByText("Insights", { exact: true })).toHaveCount(0);

      await employee
        .getByRole("navigation", { name: "Breadcrumb" })
        .getByRole("link", { name: "Employee home" })
        .click();
      await expect(employee).toHaveURL(/\/employee$/);

      await employee.goto(COURSE_LIBRARY_PATH);
      await employee.getByRole("link", { name: "Back to home" }).click();
      await expect(employee).toHaveURL(/\/employee$/);

      await employee.goto(COURSE_LIBRARY_PATH);
      await primary.getByRole("link", { name: "Dashboard", exact: true }).click();
      await expect(employee).toHaveURL(/\/employee$/);
    });

    await test.step("the layout is usable at 1440 and at the mobile breakpoint without overflow", async () => {
      await employee.goto(COURSE_LIBRARY_PATH);
      await expectNoHorizontalOverflow(employee);

      await employee.setViewportSize({ width: 390, height: 844 });
      await employee.goto(COURSE_LIBRARY_PATH);
      await expect(
        employee.getByRole("heading", { name: "Course Library", level: 1 }),
      ).toBeVisible();
      await expect(employee.locator("[data-course-slug]")).toHaveCount(COURSE_CATALOGUE.length);
      await expect(employee.locator("[data-course-slug]").last()).toBeVisible();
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
