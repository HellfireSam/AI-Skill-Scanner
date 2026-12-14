# T-20261214-005 — Dashboards — scale Employee home and Admin Organisation overview up to the agreed design size

Raise the two shipped demo dashboards — Employee home (`employee-home`) and Admin Organisation overview (`admin-dashboard`) — to the element sizes of their agreed proposals (T-20261211-001 `proposal/employee-home-reference.html`, T-20261211-002 `proposal/admin-dashboard.html`). The issuer reports the shipped dashboards read smaller than the ticket version and leave a lot of unwanted whitespace.

Where the size gap comes from (measured at the same browser window):
- The ticket view renders a proposal in a capped iframe (~1430 wide x 720-870 tall); the shipped pages are full-bleed to the whole window. At 1920x1080 the admin card is 895x379 in the ticket view but 1218x525 in the app (+36%/+39% area) while its heading only goes 25.67 -> 27px (+5%), because the dashboard type is capped (`clamp(23px, 2.95vh, 27px)` title, `clamp(14.5px, 1.72vh, 15.5px)` card title, 12.5px heat cells) while the 2x2 grid keeps stretching. The result: elements look about a quarter smaller relative to their cards and the page, and the empty space grows.
- Employee home scales from `--ts`/`--vs` with `max-height: 820/780/730px` compression and also has no width cap, so at desktop sizes the grid and cards stretch while the type scale stops, leaving extra whitespace (1440x900 already shows wide cards over a type scale composed for 1440 design density).
- Neither page has a max content width; both stretch to the whole monitor although the references were composed at 1440 (and validated at 1280/1366).

Wanted:
1. At the same window size, the shipped dashboards must read the same size as the approved proposals opened full-tab (1440x900, 1280x800, 1366x768, 1440x1080, 1920x1080): headings, body/helper text, labels, tile numbers, tables, controls and spacing should match the reference's design sizes, and the extra whitespace from capped type over a stretched grid must be removed.
2. Define and implement the wide-screen rule so elements never shrink relative to their cards as the window grows. Proposal variants for that one decision: A - cap the dashboard content at the design width (~1440-1480px, centred; recommended), B - scale the whole composition with width (type and spacing grow together), C - hybrid (cap the content, allow the charts to bleed inside it). Recommend one and show the same 1920 screen in each.
3. Keep the single-screen no-page-scroll contract at the verified sizes (1440x900, 1440x1080, 1280x800, 1366x768) with nothing clipped; the employee home may still compress at short heights but must not leave the large empty regions it has today.
4. Keep all copy, the ticket's static demo data, the shipped chrome, and the working interactions (admin Employees tabs and assigned-work dialog; employee Start/Continue link). This is a sizing/layout change only: no backend, copy or data-model changes. The source tree and review kit are read-only.
5. Review rule to state in the proposal notes: the ticket viewer's iframe is a capped, shorter viewport that compresses vh-based designs, so sizing must be judged by opening the proposal full-tab at the real window size beside the running app. Include a 1440x900 and a 1920x1080 before/after comparison (app vs proposal) and register a screen for both nodes.
6. Deliverable: one sizing spec (which values change and whether they are page-scoped or shared tokens) plus a per-node proposal showing the scaled dashboards with the wide-screen variants; propose the implementation values so this can go to src without a second design round.

## Proposal

_Pending AI proposal._
