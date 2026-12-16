/**
 * The approved ten-course AI-fluency catalogue (ticket T-20261214-008; settled
 * decision 17; three learning categories settled on T-20261214-005 and
 * T-20261214-008, ticket #365).
 *
 * This is the one source for the Course Library page, the employee home's
 * learning journey and the Assessment report's Next steps. Rows show the course
 * **name, category, length and behaviour tag** — no long description and no
 * per-course detail page (settled: rows are inert or a library anchor until a
 * catalogue URL exists).
 *
 * The ten courses are grouped 3 / 5 / 2 under the three learning categories:
 *
 * - **Foundational AI Skills** (3): Prompting Foundations: Role, Task and
 *   Context; Structuring AI Output: Formats and Sections; Defining Your Audience
 *   in AI Prompts.
 * - **Using AI Skills** (5): Validating AI-Generated Output; Grounding AI Output
 *   in Source Material; Prompting for Evidence: Figures, Quotes and Citations;
 *   Token Efficiency: Doing More with Fewer Tokens; Iterating with AI: Challenge
 *   and Regenerate.
 * - **Building AI Skills** (2): Working with AI Agents: Materials, Tools and
 *   Boundaries; Choosing the Right Prompt: Evidence over Folklore.
 *
 * Each course carries a stable anchor `slug`: the report links to
 * `/employee/course-library#<slug>`, and the Course Library renders the matching
 * row with `id="<slug>"`. Keep a slug stable once it ships.
 *
 * Pure data and helpers only — safe to import from server and client modules.
 */

export type CourseCategory = "Foundational AI Skills" | "Using AI Skills" | "Building AI Skills";

/** The three learning categories in journey order. */
export const COURSE_CATEGORIES: readonly CourseCategory[] = [
  "Foundational AI Skills",
  "Using AI Skills",
  "Building AI Skills",
];

export interface CourseCatalogueEntry {
  /** Stable fragment anchor and report link target (`#<slug>`). */
  slug: string;
  /** The approved catalogue name; the Assessment report uses the same string. */
  name: string;
  /** The learning category the course belongs to (replaces the old level). */
  category: CourseCategory;
  lengthMinutes: number;
  /** The AI-fluency behaviour the course builds. */
  behaviour: string;
}

/** The canonical employee Course Library route. */
export const COURSE_LIBRARY_PATH = "/employee/course-library";

/**
 * The ten approved courses, in catalogue order. The order is the grouped
 * category order (Foundational AI Skills, Using AI Skills, Building AI Skills)
 * so the Course Library, the home journey and the report share one list.
 * Names, categories, lengths and behaviour tags match the mock AI-fluency
 * catalogue supplied in T-20261214-002's notes and the three-category pass.
 */
export const COURSE_CATALOGUE: readonly CourseCatalogueEntry[] = [
  {
    slug: "prompting-foundations",
    name: "Prompting Foundations: Role, Task and Context",
    category: "Foundational AI Skills",
    lengthMinutes: 25,
    behaviour: "Prompt structure",
  },
  {
    slug: "structuring-ai-output",
    name: "Structuring AI Output: Formats and Sections",
    category: "Foundational AI Skills",
    lengthMinutes: 20,
    behaviour: "Prompt structure",
  },
  {
    slug: "defining-your-audience",
    name: "Defining Your Audience in AI Prompts",
    category: "Foundational AI Skills",
    lengthMinutes: 20,
    behaviour: "Audience and purpose",
  },
  {
    slug: "validating-ai-output",
    name: "Validating AI-Generated Output",
    category: "Using AI Skills",
    lengthMinutes: 30,
    behaviour: "AI output validation",
  },
  {
    slug: "grounding-in-source-material",
    name: "Grounding AI Output in Source Material",
    category: "Using AI Skills",
    lengthMinutes: 30,
    behaviour: "Evidence discipline",
  },
  {
    slug: "prompting-for-evidence",
    name: "Prompting for Evidence: Figures, Quotes and Citations",
    category: "Using AI Skills",
    lengthMinutes: 25,
    behaviour: "Evidence discipline",
  },
  {
    slug: "token-efficiency",
    name: "Token Efficiency: Doing More with Fewer Tokens",
    category: "Using AI Skills",
    lengthMinutes: 20,
    behaviour: "Token efficiency",
  },
  {
    slug: "iterating-with-ai",
    name: "Iterating with AI: Challenge and Regenerate",
    category: "Using AI Skills",
    lengthMinutes: 25,
    behaviour: "Validation / ambiguity",
  },
  {
    slug: "working-with-ai-agents",
    name: "Working with AI Agents: Materials, Tools and Boundaries",
    category: "Building AI Skills",
    lengthMinutes: 35,
    behaviour: "Ambiguity / materials",
  },
  {
    slug: "choosing-the-right-prompt",
    name: "Choosing the Right Prompt: Evidence over Folklore",
    category: "Building AI Skills",
    lengthMinutes: 30,
    behaviour: "MCQ concept knowledge",
  },
];

/** The catalogue entries for one learning category, in catalogue order. */
export function coursesInCategory(category: CourseCategory): readonly CourseCatalogueEntry[] {
  return COURSE_CATALOGUE.filter((entry) => entry.category === category);
}

/** The catalogue total for one learning category (3 / 5 / 2). */
export function courseCategoryCount(category: CourseCategory): number {
  return coursesInCategory(category).length;
}

/** The report-ready Course Library link for one course anchor. */
export function courseLibraryHref(slug: string): string {
  return `${COURSE_LIBRARY_PATH}#${slug}`;
}
