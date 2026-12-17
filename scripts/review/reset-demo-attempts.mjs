/**
 * Shared, review-only reset of the dedicated review employees' Sessions and
 * assessment Attempts. Used by the guarded `review:reset-src-demo` command and by
 * `review:capture-src -- --reset-demo` before starting fresh delivered Attempts
 * for the employee session captures.
 */
import { Client } from "pg";

export const REVIEW_EMAIL_ENV = {
  employee: "REVIEW_EMPLOYEE_EMAIL",
  "employee-it": "REVIEW_IT_EMPLOYEE_EMAIL",
};

/**
 * Deletes the employee's Sessions and Assessment Attempts, optionally only for
 * one named Assessment. Session-record `attempts` cascade from `sessions`.
 */
export async function resetReviewAttempts({ connectionString, email, assessmentName }) {
  if (!connectionString) throw new Error("DATABASE_URL is required to reset review demo attempts");
  const client = new Client({ connectionString });
  await client.connect();
  try {
    const employee = await client.query(
      "select id from employees where lower(email) = lower($1) order by id limit 1",
      [email],
    );
    if (!employee.rows.length) {
      console.warn(`no employee for ${email}`);
      return { sessions: 0, assessmentAttempts: 0 };
    }
    const employeeId = employee.rows[0].id;
    let assessmentId = null;
    if (assessmentName) {
      const assessment = await client.query(
        "select id from assessments where name = $1 order by id desc limit 1",
        [assessmentName],
      );
      if (!assessment.rows.length) throw new Error(`No Assessment named ${assessmentName}`);
      assessmentId = assessment.rows[0].id;
    }
    const sessionResult = assessmentId
      ? await client.query("delete from sessions where employee_id = $1 and assessment_id = $2", [employeeId, assessmentId])
      : await client.query("delete from sessions where employee_id = $1", [employeeId]);
    const attemptResult = assessmentId
      ? await client.query("delete from assessment_attempts where employee_id = $1 and assessment_id = $2", [employeeId, assessmentId])
      : await client.query("delete from assessment_attempts where employee_id = $1", [employeeId]);
    return { sessions: sessionResult.rowCount ?? 0, assessmentAttempts: attemptResult.rowCount ?? 0 };
  } finally {
    await client.end();
  }
}
