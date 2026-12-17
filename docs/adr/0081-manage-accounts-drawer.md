# ADR-0081: Manage Accounts — the directory-led page and add-account drawer

**Status:** accepted (17 December 2026; ticket T-20261214-004). Design of record:
T-20261214-004 (`docs/review/tickets/T-20261214-004/`).

## Context

Manage Accounts put the **Employee access** create-account form (Name, Email, Job
title, Function, Department, Create account & invite) above the Directory. With
66 employees the page was dominated by the form, and the issuer asked to hide
the add-account workflow behind a button so the Directory leads. T-20261214-004
proposed three placements and recommended a right-hand drawer. The page also had
no search or filters over the Directory.

## Decision

1. **The Directory leads the page.** The page head carries **Manage Accounts**,
   its subtitle and one **New account** action. The Employee access workflow is
   not rendered in the default page flow.
2. **New account opens a right-hand drawer** (the ticket's recommended variant A),
   rendered as a right-hand panel of the shared `Dialog` primitive. The shared
   primitive carries the dimmed backdrop, focus-on-open, the Tab trap,
   Escape/backdrop close and the page scroll lock; the caller returns focus to
   **New account**. The header uses the shared dialog header treatment with a
   secondary **Close** button (icon plus label, never an icon-only X). The
   drawer carries the current shipped **Employee access** copy — "Create a new
   account and its invite link in one step. To invite someone already in the
   directory below, use the Account column. … No email is sent by the platform —
   copy the link and send it to the employee yourself" — the field labels and
   **Create account & invite** action; this keeps the ticket's "keep the real
   copy" intent while retaining the newer shipped Account-column guidance (the
   captured page predates it). Form fields and the shipped validation/error
   behaviour are preserved, including retaining typed values on a failed submit.
3. **The invite-link result is a state of the page.** A successful create shows
   the invite-link result inside the drawer with **Copy link**, **Done** and
   **Create another account**. **Done** closes the drawer and leaves the link in
   the persistent **Invite links to pass on out of band** band above the
   Directory; the created account appears in the Directory with its **Invite
   pending** state and Reissue link action. Existing Directory Invite/Reissue
   actions keep their semantics and use the same band.
4. **The Directory carries the Question log's flat filters.** Function and
   Department filter buttons using the shared `.filter-link` treatment, a Keyword
   search over name, email, job title, Function and Department, a live
   `Showing … people` status and an honest empty state. Filtering is client-side
   over the loaded Directory so a newly created account is included before a
   reload.
5. **No backend, API or account-semantics change.** The existing employees API,
   Function → Department narrowing, account-state mapping, invite/reissue rules
   and the shipped invite-link result are unchanged. Invite links remain in page
   state for the session (their persistence across reloads is a separate
   provisioning concern, not part of this ticket).

## Consequences

- Employee-creation browser flows open **New account** before filling the form;
  the admin-accounts browser spec covers the shared Dialog's focus trap, Escape
  / Close / Cancel / backdrop dismissal and focus return, the Copy link and
  Create another account actions, the invite result, filters and Account state.
- The page is a client-rendered header plus Directory; the route stays
  `/admin/people`, and the no-account-count assumptions of other admin pages are
  unchanged.
