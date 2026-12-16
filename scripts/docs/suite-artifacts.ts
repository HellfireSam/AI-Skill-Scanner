/**
 * Paths and markers owned by the suite-registry generator.
 *
 * Kept outside the generator so the registry self-test observes the same
 * package.json and testing-doc contract the generator writes, without importing
 * a script that runs on import.
 */

export const PACKAGE_JSON_PATH = "package.json";
export const TESTING_DOC_PATH = "docs/testing.md";
export const LANE_TABLE_START = "<!-- suite-lanes:start -->";
export const LANE_TABLE_END = "<!-- suite-lanes:end -->";
