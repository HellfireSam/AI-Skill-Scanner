/**
 * Committed paths for the G2 parity artefacts.
 *
 * Kept in a dependency-free module so the offline check can import it before
 * installing its no-network / no-database / no-Python guards. Importing the
 * oracle builder itself pulls in the scoring modules, so it must happen only
 * after those guards are active.
 */

import path from "node:path";

export const ORACLE_RELATIVE_PATH = "data/parity/oracle.json";
export const CASES_RELATIVE_PATH = "data/parity/repeat-count-cases.json";
export const MULTIPLE_CHOICE_CASES_RELATIVE_PATH = "data/parity/multiple-choice-cases.json";

export function repoPath(relativePath: string): string {
  return path.join(process.cwd(), relativePath);
}
