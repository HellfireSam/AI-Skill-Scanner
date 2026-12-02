import fs from "node:fs";
import path from "node:path";
import { getFixturesDir } from "./env";
import type { AttemptRunResult, ValidationCaseResult } from "./types";

export interface AttemptFixture {
  questionKey: string;
  variantId: string;
  label: string;
  prompt: string;
  testCaseId: string;
  response: AttemptRunResult;
  baseTimeSpentMs: number;
}

export interface ValidationFixture {
  questionKey: string;
  passed: boolean;
  results: ValidationCaseResult[];
}

export interface FixtureBundle {
  generatedAt: string;
  model: string;
  attempts: AttemptFixture[];
  validations: ValidationFixture[];
}

export function fixturesPath(): string {
  return path.join(getFixturesDir(), "fixtures.json");
}

export function loadFixtures(): FixtureBundle | null {
  const file = fixturesPath();
  if (!fs.existsSync(file)) return null;
  const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as FixtureBundle;
  return {
    generatedAt: parsed.generatedAt,
    model: parsed.model,
    attempts: parsed.attempts ?? [],
    validations: parsed.validations ?? [],
  };
}

export function saveFixtures(bundle: FixtureBundle): void {
  const file = fixturesPath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(bundle, null, 2)}\n`, "utf8");
}
