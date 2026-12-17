/**
 * Reset the dedicated review employees' Sessions and Attempts so a source-tree
 * refresh can capture the three Employee session pages again.
 *
 * This is destructive to those two demo employees only and is review-only.
 *
 *   npm run review:reset-src-demo -- --yes
 */
import { readFileSync } from "node:fs";
import { resetReviewAttempts } from "./reset-demo-attempts.mjs";

if (!process.argv.includes("--yes")) {
  console.error("Refusing to delete demo Sessions/Attempts without --yes");
  process.exit(1);
}

const env = Object.fromEntries(
  readFileSync(".env.local", "utf8")
    .split("\n")
    .filter((line) => line.includes("=") && !line.trim().startsWith("#"))
    .map((line) => {
      const index = line.indexOf("=");
      return [line.slice(0, index), line.slice(index + 1).replace(/^["']|["']$/g, "")];
    }),
);
const emails = [env.REVIEW_EMPLOYEE_EMAIL, env.REVIEW_IT_EMPLOYEE_EMAIL].filter(Boolean);
for (const email of emails) {
  const removed = await resetReviewAttempts({ connectionString: env.DATABASE_URL, email });
  console.log(
    `${email}: removed ${removed.assessmentAttempts} Attempt(s), ${removed.sessions} Session(s)`,
  );
}
