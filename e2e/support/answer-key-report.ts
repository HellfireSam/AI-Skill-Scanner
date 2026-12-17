import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { LEARNER_LABEL_BANDS } from "../../src/lib/learner-labels";

/** The three Foundational AI Skills ("AI foundation") courses in Next steps. */
export const ANSWER_KEY_NEXT_STEPS = [
  {
    slug: "prompting-foundations",
    title: "Prompting Foundations: Role, Task and Context",
    meta: "Foundational AI Skills · 25 min",
  },
  {
    slug: "structuring-ai-output",
    title: "Structuring AI Output: Formats and Sections",
    meta: "Foundational AI Skills · 20 min",
  },
  {
    slug: "defining-your-audience",
    title: "Defining Your Audience in AI Prompts",
    meta: "Foundational AI Skills · 20 min",
  },
] as const;

/**
 * The completed answer-key-only report (Multiple choice and/or Ordering):
 * one card with the score wheel and peer comparison, the learner label with
 * all four definitions, and the three Foundational AI Skills Next steps. No
 * dimension rows, feedback cards or no-info notes.
 *
 * Works for the employee report and the Preview Run report frame.
 */
export async function expectAnswerKeyReport(page: Page, labelName: string): Promise<void> {
  await expect(page.locator('[data-makeup="answer-key"]')).toBeVisible();
  await expect(page.locator('[data-fit="card"]')).toHaveCount(1);
  await expect(page.getByText("Overall score", { exact: true })).toBeVisible();
  await expect(page.getByText("Your learner label", { exact: true })).toBeVisible();
  await expect(page.locator('[aria-current="true"]').filter({ hasText: labelName })).toHaveCount(1);
  for (const band of LEARNER_LABEL_BANDS) {
    await expect(page.getByText(band.name, { exact: true }).first()).toBeVisible();
    await expect(page.getByText(band.range, { exact: true })).toBeVisible();
    await expect(page.getByText(band.copy, { exact: true })).toBeVisible();
  }
  await expect(page.getByRole("heading", { name: "Next steps", exact: true })).toBeVisible();
  for (const course of ANSWER_KEY_NEXT_STEPS) {
    const link = page.getByRole("link", { name: course.title, exact: true });
    await expect(link).toHaveAttribute("href", `/employee/course-library#${course.slug}`);
    const item = link.locator("xpath=ancestor::li");
    await expect(item).toContainText(course.meta);
    expect(await item.getAttribute("data-course-slug")).toBe(course.slug);
  }
  await expect(page.getByRole("link", { name: "Open Course Library" })).toHaveAttribute(
    "href",
    "/employee/course-library",
  );
  const bodyText = await page.locator("body").innerText();
  for (const removed of [
    "No learner label for this Assessment",
    "Answer-key-only Assessment",
    "Multiple choice-only Assessment",
    "Result breakdown",
    "What you did well",
    "What to work on",
    "No recommended next steps for this Attempt.",
    "Choosing the Right Prompt: Evidence over Folklore",
    "counted as 0",
    "This Attempt's result",
    "Recommended courses",
    "Attempt context",
  ]) {
    expect(bodyText).not.toContain(removed);
  }
}
