# Single Next.js application with embedded SQLite

**Status:** Partially superseded by ADR-0009 (persistence moves from embedded SQLite to managed Postgres and object storage). The single Next.js application and Tailwind UI decisions stand.

The MVP needs an admin dashboard plus working exam flows, all server-rendered and executing developer-owned pipelines, built fast in an empty repo. We considered a separate SPA plus API server (two processes, more plumbing) and a Python/FastAPI backend with a React frontend (slower to build, adds a second runtime for the web layer). We chose one Next.js 15 App Router project in TypeScript, with Tailwind for UI and Node's built-in `node:sqlite` for a seeded file database. Consequences: Node 24+ is required for `node:sqlite`; persistence is raw SQL rather than an ORM; the future Employee View can be added inside the same app.
