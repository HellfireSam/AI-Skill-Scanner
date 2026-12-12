# Source tree capture

The source tree is a **static, interactive copy of the shipped application**, captured from the real
rendered pages with seeded dummy data. No database, API, Next.js server or login is needed to review
it. The application is only needed when refreshing the capture.

## What gets captured

- The real page DOM after hydration, including the product header, tabs, forms and inline SVG icons.
- The real compiled application CSS and self-hosted fonts.
- The seeded dummy data visible on each page.
- Tab variants for pages with tabs, so the static page can switch tabs without React.

The captured pages live under `docs/review/src/pages/`. The generated manifest is
`docs/review/src/manifest.json`. Do not hand-edit the generated pages or manifest; rerun the capture.

## Refresh the source tree

1. Start the seeded application:

   ```bash
   npm run dev
   ```

2. Make sure `.env.local` contains the capture credentials:

   ```dotenv
   # admin
   SEED_ADMIN_EMAIL=...
   SEED_ADMIN_PASSWORD=...

   # employee captures (create these accounts once through Manage Accounts)
   REVIEW_EMPLOYEE_EMAIL=...
   REVIEW_EMPLOYEE_PASSWORD=...
   REVIEW_IT_EMPLOYEE_EMAIL=...
   REVIEW_IT_EMPLOYEE_PASSWORD=...
   ```

   `REVIEW_APP_URL` can point the capture at another app origin; it defaults to
   `http://127.0.0.1:3100`.

3. Run:

   ```bash
   npm run review:capture-src
   ```

   The command signs in once, captures every page in `scripts/review/src-pages.mjs`, writes the
   pages and CSS, and regenerates the source manifest.

4. If the Employee session pages show "You have used every attempt", reset the two
   dedicated review employees' demo Sessions/Attempts, then rerun the capture:

   ```bash
   npm run review:reset-src-demo -- --yes
   npm run review:capture-src
   ```

   The reset is destructive to those two demo employees only.

5. Check the result:

   ```bash
   npm run review:serve
   npm run review:test-src
   ```

6. Commit the updated pages, CSS, fonts, manifest and any changed test expectations.

## Admin and Employee

The tree has two top-level branches:

- **Admin · …** — dashboard, question log, new question, the three Question config pages, the three
  Examinee previews, question-session reports, session reports, Manage accounts, operator pages and
  sign-in.
- **Employee · …** — employee home and the three real examinee sessions.

Authenticated employee pages are captured once with the employee credentials above. Reviewers do not
need those credentials; they see the saved pages.

## Template settings

Question-configuration template settings have no shipped source page yet. They are **not** in the
source tree. The three reviewed template pages live in the rework space under
**Template settings · design only (not shipped)** until they are implemented in `src/`.

## Interactions

`docs/review/src/assets/mock.js` provides the static interaction layer:

- tab buttons swap the pre-captured tab states;
- native `<select>`, checkbox, radio and `<details>` interactions work;
- tooltips that use CSS hover/focus work from the captured DOM;
- internal links post a `source:navigate` message to the tree shell, which opens the matching captured
  page.

Forms are intentionally prevented from submitting: there is no backend behind the snapshot.

## What this is not

This is a visual/interaction reference of the current shipped UI, not a second implementation. When
the shipped UI changes, rerun capture. The source tree still does not accept proposals; rework changes
belong in tickets and the rework space.
