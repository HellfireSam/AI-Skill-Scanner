/**
 * The approved ten-course AI-fluency catalogue (ticket T-20261214-008; settled
 * decision 17).
 *
 * This is the one source for the Course Library page and for the Assessment
 * report's recommended-course links. Rows show the course **name, level, length
 * and behaviour tag** — no long description and no per-course detail page
 * (settled: rows are inert or a library anchor until a catalogue URL exists).
 *
 * Each course carries a stable anchor `slug`: the report links to
 * `/employee/course-library#<slug>`, and the Course Library renders the matching
 * row with `id="<slug>"`. Keep a slug stable once it ships.
 *
 * Pure data and helpers only — safe to import from server and client modules.
 */

export type CourseLevel = "Foundation" | "Core" | "Advanced";

export interface CourseCatalogueEntry {
  /** Stable fragment anchor and report link target (`#<slug>`). */
  slug: string;
  /** The approved catalogue name; the Assessment report uses the same string. */
  name: string;
  level: CourseLevel;
  lengthMinutes: number;
  /** The AI-fluency behaviour the course builds. */
  behaviour: string;
}

/** The canonical employee Course Library route. */
export const COURSE_LIBRARY_PATH = "/employee/course-library";

/**
 * The ten approved courses, in catalogue order. Names, levels, lengths and
 * behaviour tags match the mock AI-fluency catalogue supplied in
 * T-20261214-002's notes.
 */
export const COURSE_CATALOGUE: readonly CourseCatalogueEntry[] = [
  {
    slug: "prompting-foundations",
    name: "Prompting Foundations: Role, Task and Context",
    level: "Foundation",
    lengthMinutes: 25,
    behaviour: "Prompt structure",
  },
  {
    slug: "structuring-ai-output",
    name: "Structuring AI Output: Formats and Sections",
    level: "Foundation",
    lengthMinutes: 20,
    behaviour: "Prompt structure",
  },
  {
    slug: "validating-ai-output",
    name: "Validating AI-Generated Output",
    level: "Core",
    lengthMinutes: 30,
    behaviour: "AI output validation",
  },
  {
    slug: "grounding-in-source-material",
    name: "Grounding AI Output in Source Material",
    level: "Core",
    lengthMinutes: 30,
    behaviour: "Evidence discipline",
  },
  {
    slug: "prompting-for-evidence",
    name: "Prompting for Evidence: Figures, Quotes and Citations",
    level: "Core",
    lengthMinutes: 25,
    behaviour: "Evidence discipline",
  },
  {
    slug: "defining-your-audience",
    name: "Defining Your Audience in AI Prompts",
    level: "Foundation",
    lengthMinutes: 20,
    behaviour: "Audience and purpose",
  },
  {
    slug: "token-efficiency",
    name: "Token Efficiency: Doing More with Fewer Tokens",
    level: "Core",
    lengthMinutes: 20,
    behaviour: "Token efficiency",
  },
  {
    slug: "iterating-with-ai",
    name: "Iterating with AI: Challenge and Regenerate",
    level: "Core",
    lengthMinutes: 25,
    behaviour: "Validation / ambiguity",
  },
  {
    slug: "working-with-ai-agents",
    name: "Working with AI Agents: Materials, Tools and Boundaries",
    level: "Advanced",
    lengthMinutes: 35,
    behaviour: "Ambiguity / materials",
  },
  {
    slug: "choosing-the-right-prompt",
    name: "Choosing the Right Prompt: Evidence over Folklore",
    level: "Advanced",
    lengthMinutes: 30,
    behaviour: "MCQ concept knowledge",
  },
];

/** The report-ready Course Library link for one course anchor. */
export function courseLibraryHref(slug: string): string {
  return `${COURSE_LIBRARY_PATH}#${slug}`;
}
