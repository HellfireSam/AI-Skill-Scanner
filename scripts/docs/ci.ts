/**
 * Reads the CI workflow as data for the generated status ledger.
 *
 * A deliberately small line parser: the workflow is flat (jobs → steps → name/run)
 * and the point is to state the CI truth from the workflow file itself rather than
 * restating it in prose. Unknown shapes are skipped, not guessed.
 */

import fs from "node:fs";
import path from "node:path";

export interface CiStep {
  name: string;
  /** The single-line command, or the first line of a shell block (with a … marker). */
  command?: string;
}

export interface CiJob {
  id: string;
  name: string;
  steps: CiStep[];
}

/** The commands a job runs, in order (used for the "Runs" column). */
export function jobCommands(job: CiJob): string[] {
  return job.steps.flatMap((step) => (step.command ? [step.command] : []));
}

export function readCiJobs(repositoryRoot = process.cwd()): CiJob[] {
  const file = path.join(repositoryRoot, ".github", "workflows", "ci.yml");
  const lines = fs.readFileSync(file, "utf8").split("\n");
  const jobs: CiJob[] = [];
  let inJobs = false;
  let current: CiJob | null = null;
  let step: CiStep | null = null;
  let block: { step: CiStep; first: string | null } | null = null;
  for (const line of lines) {
    if (/^jobs:\s*$/.test(line)) {
      inJobs = true;
      continue;
    }
    if (inJobs && /^[A-Za-z]/.test(line) && !/^\s/.test(line)) break; // next top-level key
    if (!inJobs) continue;
    const jobMatch = /^ {2}([a-z0-9-]+):\s*$/.exec(line);
    if (jobMatch) {
      current = { id: jobMatch[1], name: jobMatch[1], steps: [] };
      jobs.push(current);
      step = null;
      block = null;
      continue;
    }
    if (!current) continue;
    const nameMatch = /^ {4}name:\s*(.+)$/.exec(line);
    if (nameMatch && !step) {
      current.name = nameMatch[1].trim();
      continue;
    }
    const stepMatch = /^ {6}- name:\s*(.+)$/.exec(line);
    if (stepMatch) {
      step = { name: stepMatch[1].trim() };
      current.steps.push(step);
      block = null;
      continue;
    }
    const runMatch = /^ {8}run:\s*(.*)$/.exec(line);
    if (runMatch && step) {
      const value = runMatch[1].trim();
      if (value === "|" || value === ">") {
        block = { step, first: null };
      } else {
        step.command = value;
      }
      continue;
    }
    if (block) {
      const contentMatch = /^ {10,}(.*)$/.exec(line);
      if (contentMatch) {
        const text = contentMatch[1].trim();
        if (text && block.first === null) block.first = text;
        continue;
      }
      if (block.first !== null) {
        block.step.command = `${block.first} …`;
        block = null;
      }
    }
  }
  return jobs;
}
