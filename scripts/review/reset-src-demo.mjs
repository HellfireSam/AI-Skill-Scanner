/**
 * Reset the dedicated review employees' Sessions and Attempts so a source-tree
 * refresh can capture the three Employee session pages again.
 *
 * This is destructive to those two demo employees only and is review-only.
 *
 *   npm run review:reset-src-demo -- --yes
 */
import { readFileSync } from "node:fs";
import { Client } from "pg";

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
const client = new Client({ connectionString: env.DATABASE_URL });
await client.connect();
try {
  for (const email of emails) {
    const result = await client.query("select id from employees where email = $1", [email]);
    if (!result.rows.length) {
      console.warn(`no employee for ${email}`);
      continue;
    }
    const id = result.rows[0].id;
    const attempts = await client.query("delete from attempts where employee_id = $1", [id]);
    const sessions = await client.query("delete from sessions where employee_id = $1", [id]);
    console.log(`${email}: removed ${attempts.rowCount} Attempt(s), ${sessions.rowCount} Session(s)`);
  }
} finally {
  await client.end();
}
