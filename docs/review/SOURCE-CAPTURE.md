# Source tree capture

The source tree is a **static, interactive copy of the shipped application**, captured from the real
rendered pages with seeded dummy data. No database, API, Next.js server or login is needed to review
it. The application and its seeded database are only needed when refreshing the capture.

## What gets captured

- The real page DOM after hydration, including the product header, tabs, forms and inline SVG icons.
- The real compiled application CSS and self-hosted fonts.
- The seeded dummy data visible on each page.
- Tab variants for pages with tabs, so the static page can switch tabs without React.

The captured pages live under `docs/review/src/pages/`. The generated manifest is
`docs/review/src/manifest.json`. Do not hand-edit the generated pages or manifest; rerun the capture.

## Refresh the source tree

1. Start the seeded application. The current source-tree inventory still captures
   the frozen `legacy-pilot` fixture catalogue (the shipped `npm run seed` now
   creates the supplied nine-Question seed pack, which the review inventory has
   not yet been migrated to), so seed that fixture first:

   ```bash
   npm run seed -- --profile=legacy-pilot
   npm run dev
   ```

2. Make sure `.env.local` contains `DATABASE_URL` and the capture credentials:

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

3. Run the capture:

   ```bash
   npm run review:capture-src -- --reset-demo
   ```

   The command signs in once, captures every page in `scripts/review/src-pages.mjs`, writes the
   pages and CSS, and regenerates the source manifest. Employee session pages are delivered Attempt
   Questions, so `--reset-demo` first removes each dedicated review employee's Sessions and
   Assessment Attempts for the named pilot Assessment, then starts a fresh Attempt and captures its
   Question. Without `--reset-demo` those captures refuse rather than delete demo history. Run the
   admin/static pages with plain `npm run review:capture-src` (or select page ids as arguments). The
   reset touches only the two dedicated review employees; `npm run review:reset-src-demo -- --yes`
   still resets all their demo Attempts when you want a clean demo state.

4. Check the result:

   ```bash
   npm run review:serve
   npm run review:test-src
   ```

5. Commit the updated pages, CSS, fonts, manifest and any changed test expectations.

## Admin and Employee

The tree has two top-level branches:

- **Admin · …** — dashboard, the three Question config pages, the three Examinee previews,
  question-session reports, session reports, the Assessments list and Assessment builder, Manage
  accounts, operator pages and sign-in. The retired global Question log and New question routes
  redirect to Assessments and are not captured.
- **Employee · …** — employee home, the Assessments list, the Assessment report and the four real
  delivered Question sessions (Multiple choice, Ordering, Single prompt and Conversation).

Authenticated employee pages are captured once with the employee credentials above. Reviewers do not
need those credentials; they see the saved pages.

## Template settings

Question-configuration template settings are **not** part of the current source tree. The reviewed
template pages were design-only and were archived with the round-1 flow; they are not in the live
rework space. See [`ARCHIVE.md`](ARCHIVE.md).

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
