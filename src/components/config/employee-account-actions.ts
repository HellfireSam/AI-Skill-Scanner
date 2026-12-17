/**
 * The Manage Accounts account-state vocabulary and the one mapping from a state
 * to its Directory label, marker tone and allowed invite action (T-20261214-004).
 *
 * Kept in a CSS-free module so pure consumers (the security suite, the page
 * data mapping) can import it without pulling the client component and its
 * stylesheet into a Node test process.
 */

/** Whether an Employee can be invited, already has a pending invite, or is active. */
export type EmployeeAccountState = "none" | "invited" | "active";

export interface EmployeeAccountAction {
  /** Client-facing state label shown in the Account column. */
  label: string;
  /** Dot/tone of the state marker. */
  tone: "neutral" | "pending" | "ready";
  /** The only invite action the state allows; null once the account is active. */
  action: "invite" | "reissue" | null;
  actionLabel: string | null;
}

/** The one mapping from account state to its label, marker tone and allowed action. */
export const EMPLOYEE_ACCOUNT_ACTIONS: Record<EmployeeAccountState, EmployeeAccountAction> = {
  none: { label: "Not invited", tone: "neutral", action: "invite", actionLabel: "Invite" },
  invited: { label: "Invite pending", tone: "pending", action: "reissue", actionLabel: "Reissue link" },
  active: { label: "Active", tone: "ready", action: null, actionLabel: null },
};
