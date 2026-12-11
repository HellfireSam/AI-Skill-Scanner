# Tech Stack & Architecture Walkthrough

> A guided tour for someone new to web application development.
>
> This document explains every technology in this repository, what each part does, how the
> parts talk to each other, and which lines of code to read to see the machinery working.
> Line references (for example `src/app/page.tsx:4-8`) are approximate pointers into the
> current working tree — they are not pinned to a commit, so a later refactor may shift them;
> read the file when the exact line matters. Diagrams are written in
> [Mermaid](https://mermaid.js.org/), which renders on GitHub and in most Markdown viewers.
>
> Companion documents: `CONTEXT.md` (domain vocabulary), `README.md` (project overview),
> `docs/architecture-session-engine.md` (the design of record), `docs/pipeline-contract.md`
> (the Python judge contract), `docs/deployment.md` (operations).

---

## Table of contents

1. [The one-paragraph summary](#1-the-one-paragraph-summary)
2. [Mental model: one app, two processes, three kinds of state](#2-mental-model)
3. [The stack at a glance](#3-the-stack-at-a-glance)
4. [Repository and module map](#4-repository-and-module-map)
5. [The frontend: Next.js App Router](#5-the-frontend-nextjs-app-router)
6. [The HTTP boundary: route handlers, auth, tenancy](#6-the-http-boundary-route-handlers-auth-tenancy)
7. [The domain core: the Session Engine](#7-the-domain-core-the-session-engine)
8. [Asynchronous work: pg-boss, the worker, and the Python judge](#8-asynchronous-work)
9. [Talking to the model: the provider adapter and Harness Profile](#9-talking-to-the-model)
10. [The data layer: Postgres, Drizzle, repository](#10-the-data-layer)
11. [Scoring and Attempt Policy](#11-scoring-and-attempt-policy)
12. [Readiness and Validation](#12-readiness-and-validation)
13. [Files and Artifacts](#13-files-and-artifacts)
14. [End-to-end walkthroughs](#14-end-to-end-walkthroughs)
15. [Cross-cutting concerns: config, logging, health, CI, deployment](#15-cross-cutting-concerns)
16. [How the tests work](#16-how-the-tests-work)
17. [Running it locally](#17-running-it-locally)
18. [A suggested reading order](#18-a-suggested-reading-order)
19. [Glossary](#19-glossary)
20. [Appendix: index of the important lines](#20-appendix-index-of-the-important-lines)

---

## 1. The one-paragraph summary

This is a **full-stack TypeScript web application** built on **Next.js 15 (App Router)** and
**React 19**. The browser requests pages and JSON from one server. That server renders pages
on the server with React Server Components, exposes JSON endpoints as App Router *route
handlers*, and reads/writes **PostgreSQL** through **Drizzle ORM**. Authentication is
**Auth.js v5 / next-auth** with invite-only email+password credentials. Long-running work
(LLM judging, answer validation) never runs inside a web request: it is enqueued into
**pg-boss** (a job queue that stores jobs *in Postgres*) and consumed by a **separate worker
process**. That worker shells out to a **Python 3 judge script** over JSON stdin/stdout and
calls an **OpenAI-compatible model API** (DeepSeek by default). File attachments go through a
storage *port* that is either in-memory (local/tests) or **S3-compatible** with a malware
scan. The UI is styled with **Tailwind CSS 3** plus a hand-written design-token layer. Tests
are plain **`tsx` scripts** (no Jest/Vitest), and CI is GitHub Actions with a Postgres service
container.

The most important architectural idea: **a Session Engine** is the single gate through which
all assessment runs pass. It is *event-sourced* — an append-only, hash-chained `events` table
is the source of truth, and the `sessions`, `turns`, `attempts` tables are projections that
can be rebuilt from the event log. That is why "what happened in this attempt" is always
auditable.

---

## 2. Mental model

### 2.1 System context (the widest-scope diagram)

```mermaid
flowchart LR
  subgraph People
    A["Admin<br/>(authors + previews questions)"]
    E["Employee<br/>(takes assessments)"]
  end

  subgraph "AI Skill Scanner"
    WEB["Next.js web process<br/>UI + JSON/SSE routes"]
    WORKER["Node worker process<br/>pg-boss consumers"]
    PY["Python judge worker<br/>(spawned per job)"]
  end

  subgraph "State"
    PG[("PostgreSQL 16<br/>app tables + job queue")]
    S3[("Object storage<br/>(memory or S3)")]
  end

  subgraph "External services"
    LLM["OpenAI-compatible LLM API<br/>(DeepSeek deepseek-flash)"]
    CLAM["ClamAV (production)<br/>or deterministic scanner"]
  end

  A -->|HTTPS| WEB
  E -->|HTTPS| WEB
  WEB -->|SQL via Drizzle| PG
  WEB -->|enqueue judge/validation jobs in a transaction| PG
  WEB -->|PUT/GET object bytes| S3
  WEB -->|POST chat completions| LLM
  WORKER -->|consume jobs| PG
  WORKER -->|spawn + JSON stdin/stdout| PY
  PY -->|HTTPS chat completions| LLM
  WORKER -->|read/write artifacts| S3
  WORKER -->|scan uploads| CLAM
```

The web process also starts a **producer-only** queue client so that a judge job can be
inserted *inside the same Postgres transaction* as the `session_finished` event. See
`src/lib/queue/client.ts:22-37` and `src/lib/queue/judge.ts:127-150`.

### 2.2 Container/process topology (what actually runs)

`infra/compose.yml` defines four containers — `postgres`, a one-shot `migrate`, `web`,
`worker` — built from **one image** (`infra/Dockerfile`) that is run with two different
commands (`scripts/web.ts` and `scripts/worker.ts`). This is a deliberate "one codebase, two
process roles" deployment: serverless platforms are unsuitable because SSE connections and
background queue consumers need a long-lived process.

```mermaid
flowchart TB
  subgraph Docker["docker compose -f infra/compose.yml"]
    MIG["migrate (one-shot)<br/>npm run db:migrate"]
    WEB["web :3100<br/>tsx scripts/web.ts"]
    WORKER["worker :3101<br/>tsx scripts/worker.ts"]
    PG[("postgres :5432<br/>pfe_dev")]
    MIG --> PG
    WEB --> PG
    WORKER --> PG
  end
  BROWSER["Browser"] -->|:3100| WEB
  HOST["Host / platform secrets<br/>LLM_API_KEY, AUTH_SECRET, S3_*"] -.env.-> WEB
  HOST -.env.-> WORKER
```

The web entrypoint (`scripts/web.ts:25-78`) does more than `next start`: it validates boot
config, instantiates Next's programmatic server, and on `SIGTERM` drains the queue client and
the Postgres pool before exiting. The worker entrypoint (`scripts/worker.ts:36-152`) starts a
`/health` probe, registers queue consumers, runs two stale-work sweepers, and shuts down
gracefully.

### 2.3 The three kinds of "state"

| State | Where | Why |
|---|---|---|
| Durable domain state | PostgreSQL (`sessions`, `turns`, `events`, …) | auditability, tenancy, rebuildable projections |
| Ephemeral connection state | Browser React state (`useReducer` in `ConversationRunner`) | fast UI, reconnects from an event sequence number |
| Job state | PostgreSQL schema `pgboss` | queue survives restarts; no Redis to operate |

---

## 3. The stack at a glance

| Layer | Technology | Version | What it does here | Start reading |
|---|---|---|---|---|
| Framework | **Next.js** | 15.5.29 | file-system routing, React Server Components, server actions, route handlers, bundling | `next.config.ts`, `src/app/` |
| UI runtime | **React** | 19.3.1 | component model; `useState`/`useReducer`/`useEffect` on the client | `src/components/` |
| Language | **TypeScript** | 5.9.3 | strict typing across app, scripts and workers | `tsconfig.json` |
| Styling | **Tailwind CSS** + **PostCSS** + **autoprefixer** | 3.4.19 / 8.4.49 | utility classes plus design tokens in `:root` | `tailwind.config.ts`, `src/app/globals.css` |
| Auth | **next-auth (Auth.js) v5 beta** | 5.0.0-beta.32 | JWT session cookie, credentials provider, server actions | `src/auth.ts`, `src/lib/auth/` |
| ORM | **Drizzle ORM** + **pg** | 0.45.4 / 8.23.1 | typed SQL, transactions, migrations | `src/lib/db/` |
| Migrations | **drizzle-kit** + versioned SQL | 0.31.11 | `npm run db:generate`, `npm run db:migrate` | `drizzle/`, `drizzle.config.ts` |
| Queue | **pg-boss** | 12.40.1 | Postgres-backed jobs with retries, backoff, timeout, dead-letter | `src/lib/queue/` |
| Validation library | **zod** | 4.6.7 | parses environment/config at boot | `src/lib/db/config.ts` |
| Judge worker | **Python 3 stdlib** | 3.11+ implied | rubric judging, `urllib.request`, no pip deps | `workers/judge/` |
| Model API | OpenAI-compatible chat completions | DeepSeek `deepseek-flash` default | agent output + LLM-as-judge | `src/lib/provider/`, `workers/judge/llm.py` |
| Object storage | in-memory or S3-compatible (SigV4 hand-written) | — | artifact bytes, never exposed to browser | `src/lib/storage/` |
| Malware scan | deterministic test scanner or ClamAV | — | scan-before-record, fail closed | `src/lib/scanner/` |
| Script runner | **tsx** | 4.23.15 | runs TypeScript CLIs/tests without a compile step | `scripts/` |
| Lint | **ESLint 9** flat config + `eslint-config-next` | 9.39.5 | `next/core-web-vitals` | `eslint.config.mjs` |
| CI | **GitHub Actions** | — | quality gates + Postgres integration tests | `.github/workflows/ci.yml` |
| Runtime | **Node 24** (Alpine image) | — | server + worker + scripts | `infra/Dockerfile` |

**Deliberately absent:** no component library, no CSS-in-JS, no global state library
(Redux/Zustand), no data-fetching library (React Query/SWR), no GraphQL, no Redis, no
Kubernetes, no Jest/Vitest. Each absence is a readability trade-off for a pilot.

---

## 4. Repository and module map

```
/
├── src/
│   ├── app/                    # Next.js App Router = URLs live here
│   │   ├── layout.tsx          # root layout
│   │   ├── page.tsx            # "/" → redirect by role
│   │   ├── login/              # "/login"
│   │   ├── invite/[token]/     # "/invite/:token"
│   │   ├── employee/           # "/employee"
│   │   ├── admin/              # "/admin/*" (guarded by a nested layout)
│   │   │   ├── dashboard/
│   │   │   ├── employees/
│   │   │   └── questions/[key]/{config,examinee}/
│   │   └── api/                # JSON + SSE endpoints
│   ├── components/             # UI: ui.tsx, examinee/, config/, report/
│   ├── lib/
│   │   ├── engine/             # THE domain core (lifecycle, events, projections)
│   │   │   ├── index.ts        # facade: startSession/submitTurn/finishSession/...
│   │   │   ├── event-store.ts  # append-only hash-chained log
│   │   │   ├── projections.ts  # read model + full rebuild from events
│   │   │   ├── strategies/     # one per Question Type
│   │   │   ├── guardrails.ts   # caps and verdicts
│   │   │   ├── conversation.ts # Turn tree → active path, evidence
│   │   │   └── ports.ts        # injectable seams (agent, judge, storage, clock)
│   │   ├── auth/               # login, sessions, invites, password hashing
│   │   ├── db/                 # Drizzle schema, client, boot config, migrations
│   │   ├── queue/              # pg-boss clients + handlers
│   │   ├── judge/              # protocol v2 + Python subprocess client
│   │   ├── provider/           # OpenAI-compatible adapter + fixture adapter
│   │   ├── storage/            # object storage port + memory/S3 adapters
│   │   ├── scanner/            # malware scanning port + adapters
│   │   ├── repository.ts       # organization-scoped queries
│   │   ├── scoring.ts          # three dimensions and the weighted total
│   │   ├── readiness.ts        # derived "Ready" gate
│   │   ├── validation.ts       # golden-answer replay
│   │   └── ...                 # question-config, seed, analytics, logging, ...
│   └── types/next-auth.d.ts    # TypeScript module augmentation
├── questions/<question-key>/   # DEVELOPER-OWNED material (not admin data)
│   ├── manifest.json           # supported fields, budgets, test cases
│   ├── harness.json            # system prompt, model, limits
│   ├── judge.py                # Single prompt judging pipeline (Python)
│   ├── golden-script.json      # Conversation replay script
│   └── cases/                  # input material files
├── workers/judge/              # Python protocol-v2 judge (stdlib only)
├── scripts/                    # seed, migrate, worker/web entrypoints, tests
├── drizzle/                    # versioned SQL migrations (append-only)
├── infra/                      # Dockerfile + compose
├── data/                       # fixtures (provider fixtures, seed data)
└── docs/                       # ADRs, architecture, deployment, this guide
```

### 4.1 Dependency direction (a layering rule worth learning)

```mermaid
flowchart TB
  APP["src/app<br/>pages + route handlers"]
  COMP["src/components<br/>client & server UI"]
  LIB["src/lib<br/>domain + repositories + adapters"]
  DB["src/lib/db<br/>Drizzle schema/client"]
  EXT["External: Postgres, S3, LLM, Python"]
  APP --> COMP
  APP --> LIB
  COMP -->|types only| LIB
  LIB --> DB
  DB --> EXT
  LIB --> EXT
```

The key rule: **route handlers are thin**; domain logic lives in `src/lib`. A route handler
authenticates, validates the request shape, calls one engine/repository function, and maps a
typed error to HTTP. Conversely, the engine never imports Next.js, which lets it run in the
worker and in tests unchanged (see the comments at `src/lib/provider/openai-compatible.ts:9-12`
and `src/lib/engine/index.ts:1-19`).

---

## 5. The frontend: Next.js App Router

This is the part most likely to confuse a beginner, so we start here.

### 5.1 File-system routing in one sentence

In the App Router, **folders are URL segments** and **special filenames are renderers**:

| File name | Meaning |
|---|---|
| `layout.tsx` | shared shell around child routes; does not re-render on navigation |
| `page.tsx` | the renderer for that URL (makes the route public) |
| `route.ts` | a JSON/stream endpoint, not a page |
| `[name]` folder | dynamic segment, delivered as `params.name` |
| `[...name]` folder | catch-all segment |
| `(group)` folder | route group: layout only, not part of the URL (not used here) |
| `not-found.tsx` | renderer for `notFound()` / 404 |

The full route table of this app:

| URL | File | Kind |
|---|---|---|
| `/` | `src/app/page.tsx` | server page → redirect |
| `/login` | `src/app/login/page.tsx` | server page + server action |
| `/invite/[token]` | `src/app/invite/[token]/page.tsx` | dynamic server page + action |
| `/employee` | `src/app/employee/page.tsx` | server page |
| `/admin/dashboard` | `src/app/admin/dashboard/page.tsx` | server page |
| `/admin/employees` | `src/app/admin/employees/page.tsx` | permanent redirect → `/admin/people` (`next.config.ts`) |
| `/admin/people` | `src/app/admin/people/page.tsx` | server page; invite form + directory (spec #63) |
| `/admin/questions` | `src/app/admin/questions/page.tsx` | server page, `?function=` filter |
| `/admin/questions/new` | `src/app/admin/questions/new/page.tsx` | server page |
| `/admin/questions/[key]/config` | `src/app/admin/questions/[key]/config/page.tsx` | dynamic server page |
| `/admin/questions/[key]/examinee` | `src/app/admin/questions/[key]/examinee/page.tsx` | dynamic server page |
| `/api/sessions` | `src/app/api/sessions/route.ts` | `POST` start a Session |
| `/api/sessions/[id]` | `src/app/api/sessions/[id]/route.ts` | `GET` read model |
| `/api/sessions/[id]/turns` | `src/app/api/sessions/[id]/turns/route.ts` | `POST` a Turn |
| `/api/sessions/[id]/finish` | `src/app/api/sessions/[id]/finish/route.ts` | `POST` finish |
| `/api/sessions/[id]/submission` | `src/app/api/sessions/[id]/submission/route.ts` | `PUT` submission draft |
| `/api/sessions/[id]/artifacts` | `src/app/api/sessions/[id]/artifacts/route.ts` | `GET` list / `POST` upload |
| `/api/sessions/[id]/events` | `src/app/api/sessions/[id]/events/route.ts` | `GET` SSE stream |
| `/api/questions` | `src/app/api/questions/route.ts` | `POST` create question |
| `/api/questions/[key]` | `src/app/api/questions/[key]/route.ts` | `PATCH` / `DELETE` |
| `/api/questions/[key]/validate` | `src/app/api/questions/[key]/validate/route.ts` | `POST` queue validation, `GET` poll |
| `/api/admin/employees` | `src/app/api/admin/employees/route.ts` | `POST` invite employee |
| `/api/invite/[token]` | `src/app/api/invite/[token]/route.ts` | `POST` public invite exchange |
| `/api/auth/[...nextauth]` | `src/app/api/auth/[...nextauth]/route.ts` | Auth.js catch-all |
| `/api/session` | `src/app/api/session/route.ts` | `GET` current identity |
| `/api/health` | `src/app/api/health/route.ts` | `GET` readiness probe |
| `/api/artifacts/[id]/download` | `src/app/api/artifacts/[id]/download/route.ts` | `GET` signed download |

There is **no `middleware.ts`** in this app. Authorisation is enforced in three places:
nested layouts/pages (server components), route handlers, and the repository/engine layer.

### 5.2 The root layout and root redirect

`src/app/layout.tsx:12-17` is the only layout every page inherits:

```tsx
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
```

`src/app/page.tsx:4-8` shows the "server component as router decision" pattern:

```tsx
export default async function HomePage() {
  const identity = await currentIdentity();
  if (!identity) redirect("/login");
  redirect(homePathFor(identity.role));
}
```

`homePathFor` is a tiny role→URL mapping at `src/lib/auth/server.ts:14-16`. Because the page
is an `async` React Server Component, it can query the session and Postgres *before* any HTML
is sent.

### 5.3 Nested layout as an authorisation boundary

`src/app/admin/layout.tsx:28-31`:

```tsx
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  // Role check at the layout boundary: an employee never renders an admin page.
  const identity = await requireAdminIdentity();
```

Every `/admin/**` page is wrapped by this layout, so the check runs for all of them. If the
role is wrong, `requireAdminIdentity` redirects (`src/lib/auth/server.ts:27-32`). The layout also renders the shared application chrome (`AppTopbar`, which owns the
synthetic-data utility strip, the wordmark header, the primary-navigation slot, the operator
Settings menu and the account menu) and the provenance footer. The sign-out server action lives in
`src/components/auth-actions.ts` and is passed to the account menu.

### 5.4 Dynamic segments and `params` (Next 15 detail)

In Next.js 15, `params` and `searchParams` are **Promises** and must be awaited. The dynamic
`[key]` route is a perfect example, `src/app/admin/questions/[key]/config/page.tsx:35-39`:

```tsx
export default async function ConfigPage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const { organizationId } = await requireAdminIdentity();
  const question = await getQuestionByKey(organizationId, key);
  if (!question) notFound();
```

URL `/admin/questions/sales-northwind-risk-register/config` ⇒ `params.key ===
"sales-northwind-risk-register"`. The page then loads that question *within the caller's
organization* (tenancy), calls `notFound()` for a miss, and renders the editor components
(`ConfigEditor`, `ValidatePanel`, `HarnessProfilePanel`, …).

Search parameters work the same way, e.g. `/admin/questions?function=sales` at
`src/app/admin/questions/page.tsx:10-21`.

### 5.5 Route handlers: the "API" of a full-stack Next app

A `route.ts` exports one function per HTTP method. Example, starting a Session
(`src/app/api/sessions/route.ts:19-22`):

```ts
export async function POST(request: Request): Promise<NextResponse> {
  const guarded = await requireSession(request);
  if (!guarded.ok) return guarded.response;
  const { identity } = guarded;
```

and the Turn endpoint with a dynamic id and a typed body
(`src/app/api/sessions/[id]/turns/route.ts:21-29`):

```ts
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const guarded = await requireSession(request);
  if (!guarded.ok) return guarded.response;
  const { id } = await context.params;
  const access = await requireSessionAccess(guarded.identity, id, "mutate");
  if (!access.ok) return access.response;
```

Notice the layering: **auth → authorisation → parse/validate → one engine call → map errors**.
The engine call itself is a single line (`:63-70`), and `sessionErrorResponse` converts a
`SessionEngineError` code into the matching status (404/409/422/423/500) at
`src/lib/engine/http.ts:20-32`.

The route also demonstrates **idempotency**: the client may send a `clientRequestId` or an
`Idempotency-Key` header, and the engine returns the existing Session instead of recording a
second Turn (`src/app/api/sessions/[id]/turns/route.ts:51-60`; engine side at
`src/lib/engine/index.ts:547-552` and the unique index at `src/lib/db/schema.ts:377-380`).

### 5.6 Server-Sent Events (the live Conversation feed)

Streaming to the browser without WebSockets is done with **SSE**. The endpoint returns a
`ReadableStream` with `content-type: text/event-stream` and tails the event log:

`src/app/api/sessions/[id]/events/route.ts:16-31` formats one frame:

```ts
return encoder.encode(`id: ${event.seq}\nevent: ${event.kind}\ndata: ${data}\n\n`);
```

`src/app/api/sessions/[id]/events/route.ts:65-105` is the loop: read events after the last
sequence number, enqueue them, stop when the Session is no longer `active`, send a heartbeat
comment every 15 s, and cap one connection at 55 s so a proxy cannot hold it forever. The
`id:` field is the event `seq`, so a browser `EventSource` reconnect automatically sends
`Last-Event-ID`, and the endpoint resumes from exactly there (`:52-57`).

Important nuance: this is **not token-by-token model streaming**. The Turn's model call
completes inside the `POST /turns` request; the event log then contains `user_prompt`,
`model_request`, `model_response` and `usage`, and the SSE stream tails those committed
events. The UI's "streaming" flag means "a Turn request is in flight", not "tokens are
arriving".

### 5.7 Server Components vs Client Components

By default every component is a **Server Component**: it can be `async`, query the database,
and never ships JavaScript to the browser. A component that needs state, effects or browser
APIs must start with `"use client"`. The split in this repo:

| Rendered as Server Components (no directive) | Client Components (`"use client"`) |
|---|---|
| all `page.tsx` / `layout.tsx` | `ConversationRunner`, `ExamineeRunner`, `SubmitConversationCard` |
| `src/components/ui.tsx` | `ConfigEditor`, `NewQuestionForm`, `ValidatePanel`, `DangerZone` |
| `src/components/EvaluationResultView.tsx` (shared) | `NavLinks` (`PrimaryNav`, `SettingsMenu`), `Menu`, `AccountMenu`, `AutoGrowTextarea` |

A module without the directive that is imported by a client component simply joins the
client bundle; the table shows where each component is *primarily* rendered. A client
component can still fetch and mutate. `ConversationRunner` is the most instructive:
`src/components/examinee/ConversationRunner.tsx:1-15` declares `"use client"` and imports the
**pure reducer** `src/lib/conversation-transcript.ts` that turns events into UI state. The
reducer is deliberately framework-free and unit-testable (`:1-11`).

### 5.8 Server Actions: mutations without an API route

Next.js lets a server component define an async function with `"use server"`; the browser
posts to it, and the server runs it and rerenders. Two examples:

- Sign-in: `src/app/login/page.tsx:16-27` calls `getAuth().signIn("credentials", …)` and
  redirects with `?error=invalid` on `AuthError`.
- Sign-out: `src/app/admin/layout.tsx:23-26` is a server action passed to `<form action={…}>`.
- Invite exchange: `src/app/invite/[token]/page.tsx:9-25` calls `exchangeInvite` and handles
  password-policy errors.

This is why the login form has no `onSubmit` handler: it is a plain HTML form whose `action`
is a server function.

### 5.9 Client-side data flow in the examinee experience

`ExamineeRunner` (Multiple Choice and Single prompt) drives the whole lifecycle through three
`fetch` calls per run (`src/components/examinee/ExamineeRunner.tsx:117-160`):

```
POST /api/sessions                 → { session: { id } }
POST /api/sessions/{id}/turns      → records the answer / execute agent
POST /api/sessions/{id}/finish     → scored result, or "scoring" state
```

For Single prompt, the finish response carries no score because judging is asynchronous; the
component enters a `scoring` phase and **polls** `GET /api/sessions/{id}` every 2 s until the
result or a failure appears (`:199-240`).

`ConversationRunner` is the focus-mode chatbot shell (spec #63, Wave 2a): it starts or resumes one
Session, opens an SSE stream, sends Turns optimistically, and joins the session header, case-file
rail, transcript and composer through two pure modules — `src/lib/chat-view-model.ts:256`
(`projectChat`, the Session-state-to-chat-items projection tested by `test:chat-view-model`) and
`src/components/examinee/ChatMarkdown.tsx:20` (the sanitising GFM renderer tested by `test:markdown`).

- start + subscribe: `ConversationRunner.tsx:280` (note the `startedRef` guard explaining React
  Strict Mode's double effect invocation)
- open the stream: `ConversationRunner.tsx:188` (`new EventSource(...?after=<lastSeq>)`); a
  `stream_end` sentinel resumes a planned rotation silently, `onerror` backs off with capped
  exponential delay and only surfaces an inline error notice after three real failures
- send/edit/regenerate a Turn: `ConversationRunner.tsx:352` (the body carries `examineeInput`,
  `clientRequestId`, and optionally `editTurnId` / `regenerateTurnId`)
- countdown and lazy server expiry: `ConversationRunner.tsx:318`
- SSE server contract (`Last-Event-ID` precedence and the `stream_end` sentinel):
  `src/app/api/sessions/[id]/events/route.ts` and `src/lib/engine/sse.ts` (ADR-0020 addendum)

### 5.10 Styling

Tailwind is configured in `tailwind.config.ts` with:

- `content: ["./src/**/*.{ts,tsx}"]` — Tailwind scans source to generate only used classes.
- the PwC-HK-inspired palette (`paper/white`, `band`, `ink`, `text`, `muted`, `faint`, `hairline`, `orange`, `error`, `success`, `pending`, chart `series-1..4`), with legacy names (`paper`, `plate`, `measure`, `signal`, `ready`) kept as aliases for older markup; new work uses the canonical names. The chat surface uses the canonical names only (`.focus-root`, `.session-header`, `.chat-shell`, `.rail`, `.transcript`, `.msg`, `.md`, `.activity`, `.deliverable`, `.system`, `.composer`).
- the type system: **Charis SIL** serif display (400/700) and **Arimo** Arial-metric sans for UI and body; a system mono stack is used only inside code blocks (`.mono-block`), never for labels or provenance; `rounded` is 0 at every step and `boxShadow` is none.
- the same tokens mirrored as CSS variables in `src/app/globals.css` (`:root`) for SVG/inline use.

`src/app/globals.css` starts with the three Tailwind directives (`@tailwind base/components/
utilities`) and then defines `@font-face` rules for the self-hosted **Charis SIL** and **Arimo**
(files in `public/fonts/`, free stand-ins for the PwC-proprietary faces), the token layer, base
typography, the application shell (`.utility`, `.site-header`, `.nav`, `.popover`), page/page-head
and the flat primitives (`.band`, `.panel`, `.plate`, `table.data`, `.status`, `.btn`, `.field`,
`.kv`, `.chart`), plus responsive rules. There is no component CSS framework: the design system
is hand-built. `DESIGN.md` is the design record of the built world (spec #63): tokens, typography,
geometry, chrome, state language, primitives, every Admin/Session report/Examinee/Employee surface, the chat anatomy,
accessibility and copy rules.

### 5.11 Rendering mode: why every page says `force-dynamic`

Pages that read the session cookie or the database export
`export const dynamic = "force-dynamic"` (e.g. `src/app/admin/dashboard/page.tsx:20`). This
tells Next not to statically prerender the route at build time — correct for per-user,
per-request data. The whole admin surface is dynamic; the login page is effectively dynamic
too because it reads the session.

### 5.12 Component inventory

| Group | Files | Role |
|---|---|---|
| Primitive UI | `src/components/ui.tsx` | `Stamp` (state word + marker; plain metadata), `StatusStamp`, `PageHeader` (serif title + orange rule), `MeasureStrip`, `SectionHeading`, `formatScore` |
| Charts and data marks | — | No chart library: the Ledger dashboard draws its proportional bars in plain markup, and the Session report draws its dimension and field bars in plain markup. |
| App chrome | `AppTopbar.tsx`, `NavLinks.tsx` (`PrimaryNav`, `SettingsMenu`), `Menu.tsx`, `AccountMenu.tsx`, `icons.tsx`, `auth-actions.ts` | utility strip + wordmark header, three-link primary nav, operator Settings menu, account menu, one authored 24px icon set |
| Layout/nav | `AutoGrowTextarea.tsx` | auto-growing textarea |
| Examinee | `examinee/ExamineeRunner.tsx`, `ConversationRunner.tsx`, `SubmitConversationCard.tsx` | the real test-taking surface (also used for preview) |
| Results | `EvaluationResultView.tsx` | three dimension scores, evidence, agent output |
| Config | `config/*` | question editor, rubric/weights, harness read-only panel, golden script, validation trigger, danger zone, employee access |

The same `ExamineeRunner`/`ConversationRunner` are used for an employee's real run and for an
admin **Preview Run**; only `origin` differs on the server (`preview` vs `examinee`). This is
why previews are honest.

---

## 6. The HTTP boundary: route handlers, auth, tenancy

### 6.1 Authentication: Auth.js v5 with credentials

`src/auth.ts` builds a **lazily created** Auth.js instance. Laziness matters because Next may
import the module during `next build`, which has no runtime secrets (`:1-12`):

```ts
export function getAuth(): AuthInstance {
  if (instance) return instance;
  const runtime = loadAuthRuntimeConfig();
  instance = NextAuth({
    secret: runtime.secret,
    trustHost: true,
    useSecureCookies: runtime.secureCookies,
    session: { strategy: "jwt", maxAge: runtime.sessionMaxAgeSeconds },
    pages: { signIn: "/login" },
    providers: [
      Credentials({
        ...
        async authorize(credentials) {
          const identity = await authenticateUser(credentials?.email, credentials?.password);
          if (!identity) return null;
          return { id: String(identity.userId), name: identity.name, email: identity.email,
                   organizationId: identity.organizationId, role: identity.role,
                   employeeId: identity.employeeId };
        },
      }),
    ],
    callbacks: {
      jwt({ token, user }) { … token.org = user.organizationId; token.role = user.role; … },
      session({ session, token }) { … session.user.organizationId = Number(token.org); … },
    },
  });
```

`src/auth.ts:23-74` shows all of it. The session strategy is **JWT** (an encrypted cookie),
not database sessions. The custom TypeScript shape is declared in
`src/types/next-auth.d.ts:8-31`.

Passwords are **scrypt** hashes produced with Node's `crypto` (no bcrypt dependency):
`src/lib/auth/passwords.ts:28-40` writes a self-describing
`scrypt$N$r$p$salt$hash` string, and `:43-65` verifies it in constant time
(`timingSafeEqual`). Minimum length 12 (`:25`).

Invites are one-time, expiring credentials. Only a **hash** of the token is stored
(`src/lib/db/schema.ts:122-144`); `exchangeInvite` validates the hash, expiry and unused state,
then sets the password hash and marks the invite used (`src/lib/auth/identity.ts`). The
platform never sends email: the admin copies the link.

### 6.2 The per-request identity resolution (the most important auth idea)

Auth.js validates the cookie, but this app goes one step further. `src/lib/auth/session.ts`
reads the raw `Cookie` header, decodes the Auth.js JWT with `next-auth/jwt`, and then
**re-resolves the membership row from Postgres on every request** (`:71-93`):

```ts
async function readClaims(request: Request): Promise<SessionClaims | null> {
  …
  claims = (await decode({ token: raw, secret: config.secret, salt: cookie.name })) as SessionClaims | null;
  …
}

export async function getSessionFromRequest(request: Request): Promise<AuthIdentity | null> {
  const claims = await readClaims(request);
  …
  return resolveIdentity(userId, claims.org);
}
```

Why: a revoked membership or changed role takes effect **immediately**, even while the
cryptographically valid cookie is still alive. The identity query joins
`memberships → users → organizations → employees → functions`
(`src/lib/auth/identity.ts:97-105`, `:124-129`), so one round-trip yields the organization,
role, employee record and function.

For **pages**, the equivalent helpers live in `src/lib/auth/server.ts`: `currentIdentity()`
reads `getAuth().auth()` and re-resolves the identity (`:19-25`); `requireAdminIdentity` and
`requireEmployeeIdentity` redirect instead of throwing (`:27-39`).

### 6.3 Guards and tenancy

Two reusable guards are exported from `src/lib/auth/session.ts:106-134`:
`requireSession` (any member) and `requireRole`/`requireAdmin`. Every route handler starts
with one of them.

Session ownership is a separate check because an employee must only touch their own run:

```ts
// src/lib/engine/http.ts:46-58
export function canReadSession(identity, session) {
  if (identity.organizationId !== session.organizationId) return false;
  if (identity.role === "admin") return true;
  return session.origin === "examinee" && session.employeeId === identity.employeeId;
}
export function canMutateSession(identity, session) {
  if (identity.organizationId !== session.organizationId) return false;
  if (identity.role === "admin") return session.origin === "preview";
  return session.origin === "examinee" && session.employeeId === identity.employeeId;
}
```

`requireSessionAccess` (`:72-85`) parses the id, loads the Session **within the caller's
organization**, then applies read/mutate. Note that an admin can *read* an employee Session but
can only *mutate* a Preview — a subtle but deliberate rule.

Finally, **tenancy is a data-layer invariant**, not a route convention. Every repository
function takes `organizationId` and filters on it. Example
(`src/lib/repository.ts:113-119`):

```ts
export async function listFunctions(organizationId: number): Promise<FunctionRecord[]> {
  const rows = await getDb()
    .select()
    .from(functions)
    .where(eq(functions.organizationId, organizationId))
    …
}
```

And the Organization is *derived from the session*, never from the request body. See
`src/app/api/sessions/route.ts:14-18` (comment) and `:33-36` (rejecting a caller-supplied
`employeeId`).

### 6.4 Auth request flow

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser
  participant L as /login page
  participant A as Auth.js
  participant ID as auth identity
  participant DB as Postgres

  B->>L: GET /login
  L-->>B: HTML form (server action)
  B->>L: POST form (email, password)
  L->>A: signIn("credentials", …)
  A->>ID: authenticateUser(email, password)
  ID->>DB: SELECT user by email
  ID->>ID: scrypt verify + resolve membership
  alt valid
    A-->>B: Set-Cookie (encrypted JWT) + 303 redirect
  else invalid
    A-->>L: AuthError
    L-->>B: redirect /login?error=invalid
  end
```

On every later request, `requireSession` decodes the cookie and re-reads the membership row,
so a revoked user is cut off even before the JWT expires.

---

## 7. The domain core: the Session Engine

This is the heart of the application and the most valuable part to study.

### 7.1 Why an engine?

An assessment run has complex rules: time limits, attempt limits, guardrails, one active
Session per employee per question, previews that must not count, async judging, event
evidence, rebuildability. If these lived in route handlers, every endpoint would reimplement
them. Instead, **`src/lib/engine/index.ts` is a facade** with a small set of public operations:

| Function | Line | Purpose |
|---|---|---|
| `startSession` | `src/lib/engine/index.ts:387` | create Session, snapshot config/harness, enforce readiness/attempts/one-active |
| `submitTurn` | `:524` | validate + guardrails, run agent outside transaction, append Turn events |
| `finishSession` / `expireIfDue` | `:1034` / `:1010` | finalize into scored / deferred / unscored Attempt |
| `recordArtifact` | `:1108` | validate → scan → store → content-address → event |
| `composeConversationSubmission` | `src/lib/engine/submission.ts` | compose the confirmed Submission from the Active Path at finish (used by the engine, the confirm dialog and evidence) |
| `applyJudgeOutcome` / `applyJudgeFailure` | `:1360` / `:1480` | worker writes the judge result back through the engine |
| `getSession`, `getSessionEventsAfter`, `getSessionAccess` | `:1092`, `:1327`, `:1080` | read side for routes/SSE |

Route handlers call these functions and **never** touch Session rows or append events
directly (`src/lib/engine/index.ts:6-8`).

### 7.2 Strategies: one lifecycle, three Question Types

The lifecycle is shared; the per-type behaviour is a **strategy**. The interface is small
(`src/lib/engine/strategies/types.ts:61-71`):

```ts
export interface QuestionStrategy {
  readonly type: QuestionType;
  start(context): Promise<StrategyStartResult>;
  handleUserTurn(context): Promise<StrategyTurnResult>;
  finalize(context): Promise<StrategyOutcome>;
}
```

There is no `maxTurns`: a Conversation has no Turn cap (ADR-0043) — it runs until its Session
token limit is spent — and Single prompt and Multiple Choice are inherently single-Turn, a
property of the type rather than an authored limit.

Selection is a registry lookup, not an `if` in the engine
(`src/lib/engine/strategies/index.ts:10-26`):

```ts
const STRATEGIES: Partial<Record<QuestionType, QuestionStrategy>> = {
  multiple_choice: multipleChoiceStrategy,
  open_ended: openEndedStrategy,
  conversation: conversationStrategy,
};
export function getStrategy(type: QuestionType): QuestionStrategy { … }
```

| Strategy | Turns | Agent call | Finalize outcome |
|---|---|---|---|
| `multiple-choice.ts` | 1 | none | `{ kind: "scored" }` — deterministic answer key (`:35-43`) |
| `open-ended.ts` | 1 | 1–5 runs (Repeat Count) | `{ kind: "deferred" }` — judge request for the queue (`:58-88`) |
| `conversation.ts` | N (harness limit) | one call per Turn | `{ kind: "unscored" }` — evidence-only Attempt (`:90-95`); the scored path is designed in ADR-0036, not built |

Three shapes of `StrategyOutcome` are defined at `src/lib/engine/types.ts:435-438`. That union
is the whole reason the engine can have one finish path with three scoring behaviours.

### 7.3 The Session state machine

```mermaid
stateDiagram-v2
  [*] --> active: startSession
  active --> active: submitTurn append or branch
  active --> finished: finishSession explicit
  active --> expired: time limit reached lazily
  finished --> [*]
  expired --> [*]
  note right of finished
    examinee + ≥1 Turn → Attempt
    preview → never an Attempt
  end note
  note right of expired
    zero Turns → abandoned
    otherwise → Attempt with the composed Submission
  end note
```

The implementation is `finalizeSession` (`src/lib/engine/index.ts:804-1007`): one locked
transaction that dispatches on the strategy outcome. It is worth reading in full; the three
branches are lines `860-922` (unscored), `924-968` (deferred), `974-1005` (scored).

### 7.4 Event sourcing: the log is the truth

The `events` table is **append-only**, per Session, with a monotonic `seq`, actor, kind,
payload and a **hash chain** (`prevHash` → `hash`). The appending function
(`src/lib/engine/event-store.ts:64-107`) is the only way state changes:

1. Lock the Session row (`lockSessionRow`) so concurrent writers cannot race `seq`.
2. Read the last event's `seq` and `hash`.
3. For each new event: `seq++`, compute `hash = sha256(stableStringify({…event, prevHash}))`,
   push the row.
4. Insert all events, then update `sessions.last_event_seq` **in the same transaction**.

```ts
const hash = eventHash({
  sessionId: input.sessionId, seq, kind: event.kind, actor: input.actor,
  payloadJson, prevHash, createdAt: normaliseTimestamp(input.createdAt),
});
```

This is the core excerpt at `src/lib/engine/event-store.ts:76-100`. `verifyEventChain`
(`:128-154`) recomputes the whole chain and reports any edit, reorder or gap. Event kinds are
a closed union at `src/lib/engine/types.ts:40-57` (`session_started`, `user_prompt`,
`model_request`, `model_response`, `usage`, `guardrail_verdict`, `branch_created`,
`submission_updated`, `judging_*`, `session_finished`, …).

The key schema decision is visible at `src/lib/db/schema.ts:386-410`: the `events` table has
**no foreign key** to `sessions`. The log is the root; projections can be deleted and rebuilt.

### 7.5 Projections: the read model

Pages and route responses need fast, relational reads, so the engine also writes
`sessions`, `turns`, `attempts` rows in the same transaction. These are **projections**:
derived data. `reduceSessionEvents` (`src/lib/engine/projections.ts:134-…) is a pure reducer
that replays the log into a `ProjectionState`; `rebuildSessionProjections`
(`:245-270`) deletes every projection row and replays the log:

```ts
const verification = verifyEventChain(events);
if (!verification.ok) throw new SessionEngineError("EVENT_LOG_CORRUPT", …);
const state = reduceSessionEvents(events);
await db.transaction(async (tx) => {
  await deleteSessionProjections(tx, organizationId, sessionId);
  await deleteSessionRow(tx, organizationId, sessionId);
  await insertSessionProjection(tx, state.session, state.resultJson);
  if (state.attempt) await insertAttempt(tx, { ...state.attempt });
  …
});
```

That is event sourcing in ~30 lines. If you learn one pattern from this repository, learn this
one: **append facts; derive views**.

```mermaid
flowchart LR
  CMD["Command<br/>startSession / submitTurn / finishSession"]
  LOOP["domain rules + strategy + guardrails"]
  EV[("events<br/>append-only, hash-chained")]
  PROJ[("sessions / turns / attempts<br/>projections")]
  READ["GET /api/sessions/:id<br/>pages, dashboards"]
  SSE["GET /api/sessions/:id/events<br/>SSE tail"]
  REBUILD["rebuildSessionProjections<br/>(delete + replay)"]

  CMD --> LOOP -->|"same transaction"| EV
  LOOP -->|"same transaction"| PROJ
  EV --> READ
  PROJ --> READ
  EV --> SSE
  EV --> REBUILD --> PROJ
```

### 7.6 `startSession` step by step

`src/lib/engine/index.ts:387-521`:

1. Resolve the question **within the organization** (`:391-393`); `404` if missing.
2. Choose the strategy by type (`:394`).
3. For an `examinee` Session: require an employee id, verify the employee's **Function matches
   the question's Function**, else `403` (`:398-408`).
4. Compute readiness; if not Ready, allow only an admin preview of a structurally valid
   Conversation (`:413-431`) — otherwise `409 NOT_READY`.
5. Enforce the **Attempt Policy** (`canStartAttempt`) and the **one active Session** rule
   (`:435-459`). Expiry is lazy: an old active Session is expired here so it cannot block a
   restart.
6. Ask the strategy to `start` (returns harness version + model id), then build a **rubric
   snapshot** (`:461-470`) so later judging scores against the configuration the examinee
   actually saw.
7. In one transaction: insert the `sessions` row and append `session_started`, whose payload
   carries a full Session snapshot (`:474-505`). The snapshot is what makes rebuild possible.
8. Return the read model `loadSessionState` (`:521`).

`startSession` does **not** consume an attempt. Only a finished Attempt counts (`CONTEXT.md`
"Attempt", ADR-0017).

### 7.7 `submitTurn`: the transaction-boundary lesson

`submitTurn` is the best example of an important production rule: **never hold a database
transaction open across a network call**.

1. Idempotency check by `clientRequestId` (`:547-552`).
2. Branch resolution for Conversation edit/regenerate: only active-path Turns may branch, the
   new Turn's parent is the target's parent, and a `regenerate` reuses the original input
   (`:556-592`).
3. Pre-call guardrails; a block is recorded as a `guardrail_verdict` event and returned as
   `423` (`:594-621`).
4. **Agent execution happens outside any transaction** (`:622-640`) — the comment says it
   explicitly: provider calls take seconds and must not hold row locks.
5. Open a transaction, **re-lock and re-read** the Session and Turns, check the client request
   id again, and verify the active leaf has not moved. If it has, return `409 TURN_CONFLICT`
   rather than silently branching (`:651-690`).
6. Insert the `turns` row and append events: `user_prompt`, per-run `model_request` /
   `model_response` / `usage`, plus guardrail and branch events (`:700-787`).
7. Return the fresh read model (`:797`).

The race-detection code is the subtle part:

```ts
// src/lib/engine/index.ts:678-690
if (!branch) {
  const currentActiveLeaf = activePathTurns(currentTurns).at(-1)?.id ?? null;
  if (currentActiveLeaf !== parentTurnId) {
    throw new SessionEngineError(
      "TURN_CONFLICT",
      "Another Turn was recorded while this one was being generated; send this Turn again.",
    );
  }
}
```

### 7.8 Conversation branching: a tree with a derived active path

A Conversation is not a flat chat. Each Turn has `parentTurnId`. The active transcript is
derived, not stored: **the newest root wins, and at every level the newest child wins**
(`parentTurnId = NULL` for a root). That means editing the first Turn creates a *new root*.

```mermaid
flowchart TB
  T1["Turn 1 (root)<br/>seq 0"] --> T2["Turn 2<br/>seq 1"]
  T2 --> T3["Turn 3<br/>seq 2"]
  T2 --> T3b["Turn 3' (edited)<br/>seq 4 ← active"]
  T3b --> T4["Turn 4<br/>seq 5 ← active"]
  T1 --> T1b["Turn 1' (edited)<br/>seq 3"]

  classDef active fill:#e4ede6,stroke:#2e6b4a,stroke-width:2px;
  class T1b,T3b,T4 active;
```

Wait — the newest root wins, so if `Turn 1'` (seq 3) exists, the path is `T1' → …`. The
diagram is intentionally simplified to show the idea; the real algorithm is
`activePathTurns` (`src/lib/engine/conversation.ts:30-49`):

```ts
const children = new Map<...>();               // group by parent ("root" for null)
for (const turn of turns) children.get(key)?.push(turn) ?? children.set(key, [turn]);
for (const list of children.values()) list.sort((a, b) => a.seq - b.seq);
let current = children.get("root")?.at(-1) ?? null;   // newest root
while (current && !seen.has(current.id)) { path.push(current); current = children.get(String(current.id))?.at(-1) ?? null; }
```

`pathToTurn` (`:55-68`) walks parent links upward, which is how an edit replays the history
that Turn *actually* saw. Displaced Turns stay in the event log and in the `turns` table, but
leave the active path. The submission's frozen evidence records both
(`conversationTurnSplit`, `:96-106`; `buildConversationEvidence`, `:147-173`).

### 7.9 Guardrails: rules with recorded verdicts

`src/lib/engine/guardrails.ts` defines a rule as a `check(context) → verdict`, with outcomes
`allow | warn | throttle | block` (`:15-34`). The pilot chain is:
`session_active`, `turn_cap`, and — for Conversation only — `session_token_cap`
(`:115-118`). Pre-call (`runGuardrailChain`) and post-call (`outputCapVerdict`,
`turnTokenCapVerdict`, `:129-158`) verdicts are all appended as events, so "why was I
blocked?" is answerable later. The 80 % token warning is shared between the pre-call and
post-Turn paths so the wording and threshold cannot drift (`:100-107`).

### 7.10 Injectable ports: how the engine stays testable

`src/lib/engine/ports.ts` defines the seams: `AgentRunner`, `ConversationAgentRunner`,
`JudgeDispatcher`, plus `EngineOptions` for clock, object storage and malware scanner
(`:19-72`). Production wires real implementations in `src/lib/engine/defaults.ts`; tests wire
recorded agents and a capturing judge dispatcher. This is dependency inversion in practice:
the engine depends on interfaces, not on DeepSeek, S3, ClamAV or the wall clock.

```mermaid
flowchart TB
  ENGINE["Session Engine<br/>(pure orchestration)"]
  PORTS["ports.ts<br/>interfaces"]
  PROD["defaults.ts<br/>real adapters"]
  TEST["test harness<br/>fixtures + injected clock"]
  PROV["provider adapter"]
  JUDGE["judge dispatcher / pg-boss"]
  STORE["object storage"]
  SCAN["malware scanner"]
  ENGINE --> PORTS
  PROD --> PORTS
  TEST --> PORTS
  PROD --> PROV
  PROD --> JUDGE
  PROD --> STORE
  PROD --> SCAN
```

---

## 8. Asynchronous work

### 8.1 Why a queue at all?

Two operations are slow and must never block an HTTP request:

- **Judging** a Single prompt attempt (an LLM call, maybe several with Repeat Count).
- **Validation** (replaying golden answers through the harness and judge).

The web request finishes the Session, commits an Attempt in `scoring`, and enqueues a job. A
separate process consumes it, so a provider outage or slow judge cannot cause an HTTP timeout
or lose evidence.

### 8.2 pg-boss: a queue inside Postgres

[pg-boss](https://github.com/timgit/pg-boss) stores jobs in a Postgres schema (`pgboss`) using
`SKIP LOCKED`. Benefits: no Redis to operate, and — crucially — **a job INSERT can join an
application transaction** via pg-boss's `db` option. Queue construction
(`src/lib/queue/index.ts:39-52`) configures the connection and schema:

```ts
return new PgBoss({
  connectionString: config.databaseUrl,
  schema: options.schema ?? PG_BOSS_SCHEMA,
  application_name: options.applicationName ?? "pfe-worker",
  max: options.max ?? Math.max(2, Math.min(config.databasePoolMax, 5)),
  schedule: false, supervise: true, migrate: true, createSchema: true,
});
```

The judge queue (`src/lib/queue/judge.ts:76-91`) is configured with:

- `policy: "stately"` + a **singleton key** ⇒ one queued/running job per Session/Turn
  (`judgeJobKey`, `:54-63`), so retries cannot duplicate work;
- bounded retries with **exponential backoff** and a hard **timeout** (`expireInSeconds`);
- a **dead-letter queue** (`judge.run.dlq`) so poison jobs stay visible.

The transactional publish is the clever bit (`src/lib/queue/judge.ts:132-150`):

```ts
return boss.send(JUDGE_JOB, { ...data, request: sanitizeJudgeRequest(data.request) }, {
  singletonKey: judgeJobKey(data.metadata),
  db: databaseForTransaction(tx),   // INSERT joins the caller's Drizzle transaction
  …
});
```

`databaseForTransaction` (`:117-125`) adapts a Drizzle transaction's `pg` client into the
pg-boss `IDatabase` seam. Result: either the `session_finished` event/`scoring` Attempt **and**
the job commit, or neither does (ADR-0012).

### 8.3 The worker loop

`scripts/worker.ts:36-96`:

1. Validate boot config (`loadServerConfig`).
2. Start a minimal `/health` HTTP server on `WORKER_HEALTH_PORT` (default 3101), returning 503
   until the queue is ready.
3. Start pg-boss, register three consumers:
   - `demo.echo` — plumbing proof (retry/dead-letter demo);
   - `judge.run` — the real judge, wired to engine callbacks (`onStarted` → `beginJudging`,
     `onOutcome` → `applyJudgeOutcome`, `onTerminalFailure` → `applyJudgeFailure`);
   - `validation.run` — golden-answer/golden-script replay.
4. Start two 60-second **sweepers**: fail Sessions stuck in `scoring` and validation rows
   stuck in `running`, so a hard-killed job cannot strand data (`:98-122`).
5. Graceful shutdown: stop accepting, close the queue, close the pool (`:124-152`).

### 8.4 The Python judge worker

The worker spawns `workers/judge/main.py` as a **subprocess**, writes a JSON request to stdin,
reads one JSON response from stdout (`src/lib/judge/worker.ts:83-120`). The Python side is
**standard-library only** (`json`, `urllib.request`, `hashlib`, …), so the deployment needs no
virtualenv or pip install. `workers/judge/main.py:1-20` documents protocol v2:

- the engine has **already executed** the Agent Under Test and recorded its output(s);
- the worker only judges them against rubric fields;
- failures return `{"protocolVersion":2,"ok":false,"error":…}` with exit 0 so the queue, not
  the Python process, decides retry/dead-letter.

The TypeScript client validates the response (`validateJudgeResponse`,
`src/lib/judge/protocol.ts:85-…`): one judged entry per agent output, every requested field
present, protocol version exact. Missing judgements are warnings, never silently full marks.

The per-question pipeline is `questions/<key>/judge.py`; shared helpers are
`workers/judge/llm.py` and `judge_engine.py`. `llm.py` caches responses under `.cache/llm`
because judging runs at temperature 0 and validation replays should not re-buy tokens.

### 8.5 The judging lifecycle

```mermaid
sequenceDiagram
  autonumber
  participant C as Client
  participant W as web route handler
  participant E as Session Engine
  participant DB as Postgres
  participant Q as pg-boss queue
  participant WK as worker process
  participant PY as python judge
  participant LLM as LLM API

  C->>W: POST /api/sessions/:id/finish
  W->>E: finishSession()
  E->>DB: BEGIN; lock session; insert Attempt(status=scoring)
  E->>Q: INSERT judge.run job (same tx, sanitized: no api key)
  E->>DB: append session_finished; COMMIT
  E-->>W: SessionState { scoring: true }
  W-->>C: 200 { session }

  WK->>Q: consume judge.run
  WK->>E: beginJudging() → append judging_started
  WK->>PY: spawn, stdin = protocol v2 request
  PY->>LLM: judge rubric fields (cached)
  LLM-->>PY: JSON values + evidence
  PY-->>WK: stdout JSON (protocol v2)
  WK->>E: applyJudgeOutcome()
  E->>DB: BEGIN; update Attempt scored; append judging_completed; COMMIT
  C->>W: GET /api/sessions/:id (poll every 2s)
  W-->>C: scored result
```

Failure handling: retryable errors retry with backoff; after the limit, `applyJudgeFailure`
records `failed` + error on both the Attempt and the Session (`src/lib/engine/index.ts:1480`),
and the stale-judging sweep is the final safety net (`:1531`).

---

## 9. Talking to the model

### 9.1 The provider adapter (a clean port/adaptor example)

The engine is provider-neutral. `src/lib/provider/types.ts` defines `ProviderRequest`
(system prompt, messages, model, sampling, tools, max steps) and a **normalised event stream**
(`token`, `tool_call_start`, `tool_call_end`, `tool_result`, `done`, `error`) — see `:33-89`.
`src/lib/provider/openai-compatible.ts` maps those onto `POST {baseUrl}/chat/completions` and
normalises the streamed SSE back into that event union. It also implements:

- **retries with exponential backoff** and `Retry-After` handling (`:502-620`);
- **timeouts** per attempt;
- a **tool loop** with a step cap (`DEFAULT_MAX_STEPS = 8`, hard ceiling 16, `:54-59`);
- structured logging of failures.

Because `fetchImpl`, `sleep` and `logger` are injectable (`:31-52`), contract tests exercise
retries/timeouts without real waiting or network.

Selection is environment-driven (`src/lib/provider/index.ts`): `PFE_PROVIDER_MODE=fixture`
replays recorded bundles from `data/provider-fixtures`, making the demo and tests free and
offline. Otherwise the **Provider/Model catalog** (`src/lib/provider/catalog.ts`, ADR-0030)
resolves the selected catalog Model to its Provider connection — base URL, the credential named
by the Provider's `apiKeyEnv`, optional attribution headers and the Provider's wire model id.
The catalog is declarative data (`PROVIDER_CATALOG_JSON` extends or overrides the built-in
DeepSeek declaration) and is validated at boot, so an OpenRouter-compatible Provider is a
configuration change rather than a second adapter. The same resolution function serves the
judge path and the fixture generator.

### 9.2 The Harness Profile

For each Question Key, `questions/<key>/harness.json` defines the **agent's execution
configuration**: system prompt template, model + sampling, allowed skills, and limits (the one
Session token limit, file bytes, steps, output chars). The Harness Profile authors exactly one
token number — the Session token limit, which caps the whole Session, hidden reasoning included,
and is also the Token Efficiency scoring budget; there is no Turn cap and no per-Turn token block
(ADR-0043). The TypeScript shape is `HarnessProfile` / `HarnessLimits` at `src/lib/types.ts:267-303`.

The harness is **operator-owned**: the workbench's Agent tab edits it in the database, and every
save appends an immutable configuration version with an actor and requires a replay. ADR-0024
and ADR-0026 supersede the original developer-owned boundary (ADR-0013); the repository
`questions/<key>/harness.json` file is only the seed-migration source. The Model field is a
catalog Model id resolved through ADR-0030, and the catalog rejects a saved Capability the Model
cannot support.

The execution seam is `runHarnessAgent` (`src/lib/harness.ts:65-110`):

```ts
const systemPrompt = harness.systemPrompt === null
  ? args.examineePrompt                                   // Single prompt parity
  : renderHarnessSystemPrompt(harness.systemPrompt, {     // Conversation
      ...args.templateVariables,
      questionContext: args.templateVariables?.questionContext ?? "",
      materials: args.templateVariables?.materials ?? args.testCaseInput,
    });

// ADR-0043: the provider completion cap is internal and derived from the one
// Session token limit, never authored — the smaller of the internal allowance
// (4,000) and the Session tokens that remain.
const budgets = resolveCompletionBudgets(args.sessionTokenLimit ?? null, args.sessionTokensUsed ?? 0);

const events = provider.stream({
  systemPrompt,
  messages: [...(args.history ?? []), { role: "user", content: args.testCaseInput }],
  model: harness.model.id,
  temperature: harness.model.temperature,
  topP: harness.model.topP,
  // Its first allowance; a reasoning-only empty reply is retried once at the
  // bounded retry allowance (ADR-0038, preserved by ADR-0043).
  maxTokens: budgets.initial,
  reasoningEffort: harness.model.reasoningEffort,
});
```

Three behaviours worth understanding:

- **Single prompt:** `systemPrompt` is `null`, so the *examinee's prompt becomes the system
  message* — preserving score parity with the legacy system. The harness contributes only
  model/sampling/limits.
- **Conversation:** the harness system prompt is rendered with `{{questionContext}}` and
  `{{materials}}`; the active-path history is replayed as `user`/`assistant` messages
  (`conversationMessages`, `src/lib/engine/strategies/conversation.ts:15-30`).
- **Provider completion allowance (ADR-0043):** the request cap is internal and derived from
  the one Session token limit, never authored: the smaller of the 4,000-token **provider
  completion allowance** and the Session tokens that remain, so a call can never promise more
  than the Session can pay for. Reasoning tokens count against `max_tokens`, so a
  reasoning-only empty reply at the first allowance is retried once at the bounded retry
  allowance (8,000, or the remaining Session budget if smaller); when the remaining budget
  already bounded the first call there is no headroom and the run fails. The failure names the
  internal allowance, the Session token limit and the two levers (reasoning effort, Session
  limit).

---

## 10. The data layer

### 10.1 Postgres + Drizzle

Drizzle is a **typed SQL builder**, not a heavy ORM: you write schema in TypeScript, it gives
you inferred row types and composable query builders. `src/lib/db/schema.ts` is the single
schema file (526 lines, 15 tables). The client creates one lazy pool per process and reuses it
across hot reloads (`src/lib/db/client.ts:23-52`):

```ts
const state: DatabaseState = { url: config.databaseUrl, pool, db };
globalForDb.__pfePostgres = state;
```

The pool is lazy so `next build` never needs a live database (a recurring theme in the
comments). Pool size and connection settings come from validated config (`:41-47`).

### 10.2 Entity–relationship diagram

```mermaid
erDiagram
  ORGANIZATIONS ||--o{ FUNCTIONS : has
  ORGANIZATIONS ||--o{ EMPLOYEES : has
  ORGANIZATIONS ||--o{ MEMBERSHIPS : has
  ORGANIZATIONS ||--o{ QUESTIONS : owns
  ORGANIZATIONS ||--o{ SESSIONS : owns
  ORGANIZATIONS ||--o{ ATTEMPTS : owns
  ORGANIZATIONS ||--o{ ARTIFACTS : owns
  FUNCTIONS ||--o{ EMPLOYEES : groups
  FUNCTIONS ||--o{ QUESTIONS : groups
  USERS ||--o{ MEMBERSHIPS : "logs in as"
  USERS ||--o{ INVITES : receives
  EMPLOYEES ||--o| MEMBERSHIPS : "linked to"
  QUESTIONS ||--o{ MC_OPTIONS : has
  QUESTIONS ||--o{ RUBRIC_FIELDS : has
  QUESTIONS ||--o{ VALIDATIONS : "validated by"
  QUESTIONS ||--o{ SESSIONS : "run as"
  QUESTIONS ||--o{ ATTEMPTS : scores
  SESSIONS ||--o{ TURNS : contains
  SESSIONS ||--o{ ARTIFACTS : owns
  SESSIONS ||--o| ATTEMPTS : produces

  ORGANIZATIONS {
    int id PK
    text slug
    text name
  }
  USERS {
    int id PK
    text email
    text password_hash
  }
  MEMBERSHIPS {
    int id PK
    int organization_id FK
    int user_id FK
    text role
    int employee_id FK
  }
  QUESTIONS {
    int id PK
    int organization_id FK
    int function_id FK
    text key
    text type
    text config_hash
    int max_attempts
    text attempt_aggregation
  }
  SESSIONS {
    int id PK
    int organization_id FK
    int question_id FK
    int employee_id FK
    text origin
    text status
    text rubric_snapshot
    int last_event_seq
  }
  TURNS {
    int id PK
    int session_id FK
    int parent_turn_id
    int seq
    text examinee_input
    text agent_output
  }
  EVENTS {
    int id PK
    int session_id
    int seq
    text kind
    text payload_json
    text prev_hash
    text hash
  }
  ATTEMPTS {
    int id PK
    int session_id FK
    text status
    double weighted_total
    text evidence_json
  }
  ARTIFACTS {
    int id PK
    int session_id FK
    text content_hash
    text storage_key
    text scan_status
  }
```

The `EVENTS` table is drawn without a relationship arrow on purpose — the schema has **no
foreign key** there (`src/lib/db/schema.ts:393-395`). Also note the **partial unique index**
that encodes a domain invariant in the database: at most one active examinee Session per
employee per question (`src/lib/db/schema.ts:327-330`), and at most one in-flight validation
per question (`:261-265`).

### 10.3 Migrations

Migrations are versioned SQL files in `drizzle/` (`0000_init.sql` … `0010_…`), generated by
`drizzle-kit generate` from the schema and applied by a small script using Drizzle's migrator
(`src/lib/db/migrate.ts:11-15`). They are **append-only**: never edit a shipped migration.
`infra/compose.yml` runs them as a one-shot `migrate` service before web/worker start.

### 10.4 The repository: tenancy at the data layer

`src/lib/repository.ts` is ~1,100 lines of organization-scoped queries. Its header states the
rule (`:1-9`): every read/write takes `organizationId`, so a route cannot accidentally leak
another tenant's data. The engine has a second, lower-level repository for transactional
projection writes (`src/lib/engine/repository.ts`), also organization-scoped.

`QuestionRecord` (`src/lib/types.ts:189-214`) is the assembled domain object: row + rubric
fields + options + decoded weights/capabilities. `configHash` is computed from a canonical
payload (`src/lib/repository.ts:411-457`) including capabilities and rubric fields, so a
change invalidates Ready (see §12).

---

## 11. Scoring and Attempt Policy

### 11.1 The three Scoring Dimensions

| Dimension | Label | Applies to | Basis |
|---|---|---|---|
| `output` | Output Scoring | all scored types | rubric fields judged on the agent output / answer key |
| `prompt` | Prompt Scoring | Single prompt and Conversation | rubric fields about the examinee's prompt or Active-Path Turns |
| `token_efficiency` | Token Efficiency | Single prompt and Conversation | tokens used vs the Session token limit |

Time Spent and Execution Time are retired (ADR-0041); session duration and agent latency stay operational evidence.

Which dimensions apply is one small function (`src/lib/scoring.ts:24-29`):

```ts
export function applicableDimensions(type: QuestionType): Dimension[] {
  if (type === "multiple_choice") return ["output"];
  // Single prompt and Conversation score all three (ADR-0036, ADR-0041).
  return ["output", "prompt", "token_efficiency"];
}
```

Each rubric field becomes a 0–100 score via `fieldScore` (`:32-52`):

- `boolean` → 100 or 0;
- `count_at_least` → `clamp(value / target, 0, 1) * 100`;
- `count_at_most` → 100 up to target, then −25 per extra occurrence, floored at 0 (retained for replay only, ADR-0054);
- `zero_at_target` → `clamp(1 - value / target, 0, 1) * 100`: full marks at zero occurrences, zero at the target (target 4 scores 100/75/50/25/0).

Fields are aggregated by weight (`aggregateFields`, `:80-95`), and the **Weighted Total**
renormalises over dimensions that actually apply (`:166-173`):

```ts
export function weightedTotalFrom(dimensions: DimensionScore[]): number | null {
  const applicable = dimensions.filter((d) => d.applicable && d.score !== null);
  if (applicable.length === 0) return null;
  const totalWeight = applicable.reduce((sum, d) => sum + d.weight, 0);
  if (totalWeight <= 0) return null;
  const total = applicable.reduce((sum, d) => sum + (d.score ?? 0) * d.weight, 0) / totalWeight;
  return round(total);
}
```

The Weighted Total is the 0–100 measure. Proficiency Bands are retired for now (ADR-0046).

Configuration is validated: only applicable dimensions count, and they must sum to 100
(`validateWeights`, `:196-213`). The UI shows the default weights (Single prompt 50/35/15; MC 100 Output; Conversation 45/45/10) from `src/lib/types.ts`.

### 11.2 Repeat Count aggregation

**Repeat Count** (`nRuns`, 1–5) runs the agent several times and aggregates quality by
**consensus**, duration by **mean**, tokens by **sum**, and picks the output with the fewest
disagreements. The quirks are frozen to match the legacy Python exactly — including
Python's round-half-to-even (`pythonRound`, `src/lib/repeat-count.ts:56-62`) and median-based
numeric consensus (`:88-123`). `aggregateRuns` (`:141-…`) implements it; the parity test suite
proves it against a committed oracle.

### 11.3 Attempt Policy and Final Score

Per question, an admin sets `maxAttempts` (1–5) and `attemptAggregation`
(`first | latest | highest | average`, default `highest`). Policy:

- `canStartAttempt(policy, finishedAttempts)` — only finished Attempts count; opening or
  abandoning a Session consumes nothing (`src/lib/attempt-policy.ts:26-29`).
- `resolveFinalScore(facts)` derives the Final Score from stored Attempt facts, never rewriting
  stored Attempt scores (`:39-88`). Unscored Conversation Attempts count toward the attempt
  limit but contribute no score.
- The policy in force is snapshotted onto every Attempt row (`maxAttempts`,
  `attemptAggregation` columns) so a later admin change cannot rewrite history (ADR-0023).

---

## 12. Readiness and Validation

**Ready is derived, never stored.** The function is `checkReadiness`
(`src/lib/readiness.ts:97-…`). It layers gates:

```mermaid
flowchart TB
  START["Question"] --> ARCH{"archived?"}
  ARCH -->|yes| NR1["Not Ready: archived"]
  ARCH -->|no| W{"weights valid?"}
  W -->|no| NR2["Not Ready: weights"]
  W -->|yes| T{"type?"}
  T -->|multiple_choice| MC{"answer key valid?<br/>≥2 options, ≥1 correct"}
  MC -->|yes| READY1["Ready (deterministic)"]
  MC -->|no| NR3["Not Ready: answer key"]
  T -->|open_ended / conversation| MATERIAL{"developer material gate<br/>harness + judge.py / golden script<br/>+ fields covered"}
  MATERIAL -->|no| NR4["Not Ready: material reason"]
  MATERIAL -->|yes| VAL{"stored validation settled<br/>and passes for current fingerprint?"}
  VAL -->|no| NR5["Not Ready: validate / stale"]
  VAL -->|yes| READY2["Ready"]
```

The **material gate** (`materialGate`, `:22-95`) checks structural validity: harness exists and
(for Conversation) has a system prompt and a Golden Script; for Single prompt, `judge.py` exists,
the manifest lists every current output rubric field, and every test case has a Golden Answer.

The **certificate** (the `validations` row) stores a fingerprint: `configHash`,
`materialHash`, `harnessVersion`, `modelId` (`src/lib/types.ts:423-431`). `checkReadiness` only
counts a *settled* run whose fingerprint matches the current question — any change to config,
capabilities, harness, developer material or provider model string makes Ready drop with a
reason. That is ADR-0004 ("Ready is stored validation") plus ADR-0013's drift guard.

### 12.1 Validation is queued

`POST /api/questions/[key]/validate` (`src/app/api/questions/[key]/validate/route.ts:33-105`)
does not run anything expensive. It:

1. asserts admin role and material validity;
2. warms the queue client;
3. in one transaction inserts a `queued` validation row and publishes a `validation.run` job
   (pg-boss `db` option again);
4. returns `202` with the run id; a partial unique index prevents two in-flight runs.

The worker consumes the job (`src/lib/queue/validation.ts`), marks it `running`, calls
`evaluateQuestionPipeline` (`src/lib/validation.ts:51-…`), which replays **every Test Case's
Golden Answer** through the same harness and judge as live scoring, requires full marks on
every field, and settles `passed`/`failed` with per-case evidence. Conversation validation is
instead a **Golden Script replay** (`evaluateConversationGoldenScript`): run the scripted turns
to completion within limits, check the derived expectations (required tool calls/artifacts, no
guardrail block) and judge the replay's own final Agent reply plus its generated files exactly
as a live Session's composed Submission is judged.

---

## 13. Files and Artifacts

The flow is a textbook pipeline with two ports:

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser
  participant R as artifacts route
  participant E as engine.recordArtifact
  participant V as artifact-validation
  participant S as malware scanner
  participant O as object storage
  participant DB as Postgres

  B->>R: multipart/form-data (file parts)
  R->>R: authenticate + ownership + active Session
  R->>E: recordArtifact({filename, declaredMimeType, bytes})
  E->>V: extension + MIME + magic bytes + size
  E->>S: scan(bytes)  (clean | infected | error)
  Note over E,S: infected or error → reject, nothing recorded
  E->>O: putObject(org/…/artifacts/…, bytes)
  E->>DB: BEGIN; lock; dedupe by content hash; insert artifact; append artifact_added; COMMIT
  E-->>R: ArtifactSnapshot
  R-->>B: 201 + short-lived signed download URL
```

Key points:

- **Content addressing**: the storage key is `org/<orgId>/artifacts/<sha256>` (`:217-219`), so
  identical bytes are stored once and deduped per Session.
- **Fail closed**: `validateArtifactUpload` accepts only PDF, DOCX, XLSX, CSV, TXT, MD, JSON,
  PNG, JPEG and requires extension, declared MIME and magic bytes to agree
  (`src/lib/artifact-validation.ts:1-8`, `:21-41`). The object is written *before* the row, so
  a recorded Artifact always has bytes (`src/lib/engine/index.ts:1100-1107`).
- **No storage credentials in the browser**: downloads use an **app-signed** URL —
  HMAC over `artifactId:organizationId:expiresAt` (`src/lib/artifact-url.ts:39-51`), verified
  in constant time (`:58-90`), then the app streams the object itself. This intentionally hides
  the bucket endpoint and credentials (ADR-0021).
- The **scanner port** has a deterministic offline implementation (EICAR signature) and a
  ClamAV adapter for production (`src/lib/scanner/index.ts:28-40`). `OBJECT_STORAGE` and
  `MALWARE_SCANNER` choose adapters from env.

Artifact metadata lives in Postgres; bytes live in object storage. Uploads are Conversation-only
in the pilot (`filesIn` capability is off; submission attachments are always allowed within
limits).

---

## 14. End-to-end walkthroughs

### 14.1 A page request (admin dashboard)

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser
  participant N as Next.js server
  participant L as admin/layout.tsx
  participant P as dashboard/page.tsx
  participant A as lib/auth/server
  participant R as lib/repository
  participant DB as Postgres

  B->>N: GET /admin/dashboard?function=sales
  N->>L: render nested layout
  L->>A: requireAdminIdentity()
  A->>A: getAuth().auth() → resolveIdentity()
  A->>DB: membership + user + org + employee + function
  A-->>L: identity (or redirect /login)
  N->>P: render page
  P->>P: await searchParams
  P->>R: listFunctions / buildDashboard / listQuestions
  R->>DB: organization-scoped SELECTs
  DB-->>P: rows
  P-->>B: streamed HTML (RSC) + minimal JS
```

There is **no internal HTTP call** from the page to an API route: server components call the
repository directly. That is the main difference between this "full-stack Next" style and a
separate-backend architecture.

### 14.2 Multiple Choice preview (synchronous scoring)

```
Browser                     web route handlers                 Engine                       Postgres
  │ POST /api/sessions             │                              │                            │
  ├───────────────────────────────>│ startSession(origin=preview) │                            │
  │                               ├─────────────────────────────>│ readiness + attempt policy │
  │                               │                              ├───────────────────────────>│ insert Session + event
  │<── {session:{id}} ────────────┤                              │                            │
  │ POST /turns {selectedOptionIds}│                             │                            │
  ├───────────────────────────────>│ submitTurn                   │                            │
  │                               ├─────────────────────────────>│ validate options           │
  │                               │                              ├───────────────────────────>│ insert Turn + events
  │ POST /finish                   │                              │                            │
  ├───────────────────────────────>│ finishSession                │                            │
  │                               ├─────────────────────────────>│ strategy.finalize → scored │
  │<── {session.result} ──────────┤                              ├───────────────────────────>│ Attempt + resultJson
```

Score is deterministic and synchronous: no model, no judge, no queue (`multiple-choice.ts`).

### 14.3 Single prompt preview (asynchronous judging)

The browser sends start → turn → finish. The turn runs the agent 1–5 times (Repeat Count) via
the provider adapter. The finish transaction creates a `scoring` Attempt and enqueues
`judge.run` (diagram in §8.5). The response has no result, so the UI polls `GET /api/sessions/
{id}` every 2 s until `judgeStatus` becomes `completed` or `failed`
(`src/components/examinee/ExamineeRunner.tsx:199-240`). When the worker finishes,
`applyJudgeOutcome` computes the three dimension scores and the Weighted Total, stores the
`EvaluationResult` JSON, and appends `judging_completed`.

### 14.4 Conversation with branching and SSE

```mermaid
sequenceDiagram
  autonumber
  participant U as Examinee UI
  participant S as SSE endpoint
  participant W as turns route
  participant E as Engine
  participant P as Provider
  participant DB as Postgres

  U->>W: POST /api/sessions {questionKey}
  W->>E: startSession (origin=preview or examinee)
  E-->>U: SessionState (lastEventSeq=1)
  U->>S: GET /events?after=1 (EventSource)
  loop tail every 350ms / heartbeat 15s
    S->>DB: SELECT events after the last seq
    DB-->>S: events
    S-->>U: id/event/data frames
  end
  U->>W: POST /turns {examineeInput, clientRequestId}
  W->>E: submitTurn
  E->>P: stream model (outside transaction)
  P-->>E: output + usage
  E->>DB: tx: insert Turn + user_prompt/model_request/model_response/usage
  E-->>U: SessionState
  U->>S: receives the same events (idempotent by seq)
  U->>W: POST /turns {editTurnId} or {regenerateTurnId}
  E->>DB: tx: branch_created + user_prompt (sibling Turn)
  U->>W: PUT /submission {text, artifactIds}
  U->>W: POST /finish
  E->>DB: unscored Attempt + frozen evidence; append session_finished
  S-->>U: session_finished, then closes
```

The client reducer (`src/lib/conversation-transcript.ts`) applies events by sequence number and
is idempotent, so an SSE reconnect that replays a few frames cannot duplicate turns. The
reducer derives the active path exactly as the server does (`applyEvent`,
`src/lib/conversation-transcript.ts:218-343`; top-level reducer at `:349-428`).

### 14.5 Validation run

```mermaid
sequenceDiagram
  autonumber
  participant A as Admin UI
  participant R as /validate route
  participant Q as pg-boss
  participant WK as worker
  participant V as lib/validation
  participant H as harness/provider
  participant J as python judge

  A->>R: POST /api/questions/:key/validate
  R->>R: gate material + auth
  R->>Q: tx: insert queued validation + validation.run job
  R-->>A: 202 {validationId, status:"queued"}
  loop ValidatePanel polls GET
    A->>R: GET /api/questions/:key/validate
    R-->>A: status queued|running|passed|failed
  end
  Q-->>WK: consume validation.run
  WK->>V: evaluateQuestionPipeline(question)
  V->>H: replay every golden answer
  H-->>V: agent outputs
  V->>J: judge each output
  J-->>V: field values + evidence
  V-->>WK: settled outcome (passed, fingerprints)
  WK->>R: settle validation row
  Note over A,R: Ready now true if passed and fingerprint matches
```

---

## 15. Cross-cutting concerns

### 15.1 Typed boot configuration

`src/lib/db/config.ts` uses **zod** to parse `process.env` into a typed `ServerConfig`
(`:122-150`). It refuses to start in production without `AUTH_SECRET`, without `AUTH_URL`, or
with an insecure non-loopback `AUTH_URL` (`:130-149`). Secrets are never logged. The same
schema is split so `src/auth.ts` can import only the auth subset during `next build`.

It is invoked from **`src/instrumentation.ts:12-28`** — Next's server instrumentation hook —
which runs once at server boot and calls `process.exit(1)` on invalid config. The build phase
is explicitly skipped so `next build` does not need a live database:

```ts
if (process.env.NEXT_RUNTIME === "nodejs") {
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  const { loadServerConfig } = await import("./lib/db/config");
  …
  loadServerConfig();
}
```

This "fail fast at boot" pattern is worth copying: a missing `DATABASE_URL` becomes a clear
startup error instead of a confusing 500 on the first request.

### 15.2 Structured, redacting logs

`src/lib/logging.ts` emits one JSON object per line, with a level threshold and recursive
**redaction** of fields whose names look like secrets (`apiKey`, `secret`, `password`,
`authorization`, `cookie`, `token`, `credential`) — `:39-61`. `createLogger` supports bound
fields and `.child()` (`:74-98`). Both entrypoints log lifecycle events (start/ready/shutdown)
so container logs are queryable.

### 15.3 Health endpoints

- Web: `GET /api/health` validates config and round-trips `SELECT 1`, returning
  `{status:"ok", database:"up", latencyMs}` or `503` (`src/app/api/health/route.ts:15-37`).
- Worker: a tiny HTTP server on port 3101 that returns `503` until the queue has started
  (`scripts/worker.ts:51-69`).

Compose healthchecks call these endpoints (`infra/compose.yml:94-114`).

### 15.4 CI and build guards

`.github/workflows/ci.yml` runs, on every PR: typecheck, lint, a **legacy build guard**, unit
tests, the parity oracle, provider contract tests, a production build, migrations against a
Postgres service container, and the integration suites (DB, engine, conversation, storage,
auth, queue, validation). The `prebuild`/`pretypecheck`/`prelint` npm hooks run
`scripts/guard-legacy.ts`, which scans `src/` and `workers/` for forbidden patterns (SQLite,
the deleted `/api/evaluate`, protocol v1, local-disk storage). This is a "strangler" pattern
made mechanical: the removed architecture cannot silently come back.

### 15.5 Security posture (what is implemented)

- Invite-only credentials; scrypt hashes; one-time hashed invite tokens.
- JWT cookies; membership re-resolution on every request; role redirects.
- Tenancy enforced in the repository and the engine; Organization never taken from the body.
- Ownership checks on every Session route; admins cannot mutate employee Sessions.
- Upload validation (type/size/magic bytes) + malware scan before recording.
- Short-lived app-signed download URLs; no storage credentials in the browser.
- Secret redaction in logs; provider API key never stored in queue payloads
  (`sanitizeJudgeRequest` / `hydrateJudgeRequest`, `src/lib/judge/index.ts:66-75`).
- **Implemented:** every state-changing route passes a CSRF origin check (`Origin` /
  `Sec-Fetch-Site` against the addressed host, or the configured `AUTH_URL`/`APP_BASE_URL`
  origin) and a per-user sliding-window rate limit that returns `429 RATE_LIMITED` with
  `Retry-After` (`src/lib/auth/csrf.ts`, `src/lib/rate-limit.ts`); every non-2xx JSON response
  follows the one `{ ok, code, error }` contract with a consistent code→status mapping
  (`src/lib/api-error.ts`, `src/lib/engine/http.ts`). The G4 suite (`npm run test:security`)
  proves all of it route by route.
- **Not implemented in this pilot:** SSO, per-request budget enforcement at a gateway, and a
  retention/deletion policy (ADR-0018: the pilot is internal only and retains data
  indefinitely). These are documented as deferred in the architecture doc.

---

## 16. How the tests work

There is no Jest/Vitest. `package.json` defines scripts like `test:engine`, `test:conversation`,
`test:storage`, `test:security`, each a `tsx scripts/test-*.ts` program that counts passing/failing
assertions in plain code (some suites also use `node:assert`), a local Postgres
(`TEST_DATABASE_URL`), and the injectable engine ports. This is a
deliberate choice: tests run the *real* code paths, including HTTP route handlers and
transactions, without a test framework's mocking layer.

Two special suites are worth knowing:

- **Parity oracle** (`scripts/parity/`, `npm run test:parity`): freezes the scoring and
  Repeat Count behaviour against committed legacy outputs, so a refactor cannot silently change
  a score.
- **Fixture provider** (`src/lib/provider/fixture.ts`, `PFE_PROVIDER_MODE=fixture`): recorded
  model responses make the entire demo and most tests offline and free. `scripts/seed.ts`
  re-scores seeded Attempts from fixtures, never from a live model.

Useful commands:

```bash
npm run typecheck        # tsc --noEmit
npm run lint             # eslint . (with prelint legacy guard)
npm run build            # next build (with prebuild legacy guard)
npm test                 # scoring + question-input unit tests
npm run test:engine      # engine lifecycle, event chain, rebuild, MC parity
npm run test:conversation# turn tree, branching, guardrails, SSE
npm run test:storage     # upload/scan/dedupe/signed URL
npm run test:provider    # adapter contract against a local stub
npm run test:parity      # frozen legacy oracle
```

---

## 17. Running it locally

Prerequisites: Node 24, Docker (for Postgres), Python 3.11+ (for judging), optionally an LLM
key (fixture mode works without one).

```bash
npm ci
cp .env.example .env.local          # fill DATABASE_URL, AUTH_SECRET, LLM_* as needed
docker compose -f infra/compose.yml up -d postgres
npm run db:migrate
npm run seed                        # pilot demo: 3 Questions, employees, attempts (offline)
npm run seed:full                   # full 19-Question demo catalogue instead
npm run dev                         # http://127.0.0.1:3100
# in another terminal, for async judging/validation:
npm run worker
```

The seeded admin login is printed by `npm run seed` (default
`admin@hk.pwc.com` / `admin`; demo only). For production-like runs use
`docker compose -f infra/compose.yml up -d --build`, which runs migrate → web + worker.

Useful CLIs: `npm run doctor` (environment diagnostics), `npm run fixtures:generate`,
`npm run db:generate` (new migration after a schema edit), `npm run web` (production web
entrypoint), `npm run worker` (worker entrypoint).

---

## 18. A suggested reading order

If you want to *learn* from this codebase, read in this order (each step builds on the last):

1. **Routing** — `src/app/layout.tsx`, `src/app/page.tsx`, `src/app/login/page.tsx`,
   `src/app/admin/layout.tsx`, `src/app/admin/questions/[key]/config/page.tsx`.
2. **A page's data** — `src/app/admin/dashboard/page.tsx` (server component → repository).
3. **An API route** — `src/app/api/sessions/route.ts`, then
   `src/app/api/sessions/[id]/turns/route.ts`.
4. **Auth** — `src/auth.ts`, `src/lib/auth/session.ts`, `src/lib/auth/server.ts`.
5. **The engine facade** — `src/lib/engine/index.ts` (read `startSession` then `submitTurn`).
6. **Event sourcing** — `src/lib/engine/event-store.ts`,
   `src/lib/engine/projections.ts`.
7. **Strategies** — `src/lib/engine/strategies/*.ts` and `types.ts`.
8. **Conversation** — `src/lib/engine/conversation.ts`, then `ConversationRunner.tsx` +
   `conversation-transcript.ts`.
9. **Async** — `src/lib/queue/judge.ts`, `scripts/worker.ts`, `src/lib/judge/worker.ts`,
   `workers/judge/main.py`, `src/lib/engine/index.ts` (`applyJudgeOutcome`).
10. **Model access** — `src/lib/provider/types.ts`,
    `src/lib/provider/openai-compatible.ts`, `src/lib/harness.ts`.
11. **Data** — `src/lib/db/schema.ts`, `src/lib/repository.ts`.
12. **Scoring/Ready** — `src/lib/scoring.ts`, `src/lib/readiness.ts`, `src/lib/validation.ts`.

A one-line mnemonic for the architecture: **pages read projections, routes call the engine,
the engine appends events, the worker judges, and the queue lives in Postgres.**

---

## 19. Glossary

| Term | Meaning in this codebase |
|---|---|
| **Session** | one run at a Question from start to finish; container for Turns, Submission, Artifacts, Events |
| **Turn** | one examinee input plus the agent's response; unit of branching |
| **Attempt** | a finished examinee Session; stores scores/evidence; previews never become Attempts |
| **Preview Session** | an admin's real run through the examinee UI; persisted but never scored into analytics |
| **Event** | immutable, ordered, hash-chained record of something that happened in a Session |
| **Projection** | a relational read model (`sessions`, `turns`, `attempts`) derived from events and rebuildable |
| **Strategy** | per-Question-Type behaviour (`start`, `handleUserTurn`, `finalize`) |
| **Harness Profile** | operator-owned execution config in the database: system prompt, catalog Model, limits; the repo `harness.json` is the seed source (ADR-0024/0026) |
| **Provider/Model catalog** | declarative Providers and Models with capabilities, context window and pricing; one resolution function for Agent/judge/fixtures (ADR-0030) |
| **Document extraction** | local port turning accepted uploads into text with provenance, limits and an explicit needs-OCR failure (ADR-0029) |
| **Judging Pipeline** | developer-owned Python judging code (`judge.py` when present, otherwise the shared generic engine) scoring rubric fields |
| **Validation** | queued replay of golden material proving a Question is Ready |
| **Ready** | derived status: valid material + settled passing Validation for the current fingerprint |
| **Attempt Policy** | per-question `maxAttempts` + aggregation rule producing the Final Score |
| **Final Score** | derived score across an employee's Attempts under the Attempt Policy |
| **Capability** | optional per-question feature flags (`filesIn`, `imagesIn`, `filesOut`, `skills`, `branching`) |
| **Port / adapter** | interface + swappable implementation (provider, storage, scanner, queue) |
| **Fixture mode** | offline provider replay for demo/tests (`PFE_PROVIDER_MODE=fixture`) |

---

## 20. Appendix: index of the important lines

| Topic | File | Lines |
|---|---|---|
| Root layout | `src/app/layout.tsx` | 12-17 |
| Role-based redirect at `/` | `src/app/page.tsx` | 4-8 |
| Admin layout auth boundary | `src/app/admin/layout.tsx` | whole file |
| Sign-out server action | `src/components/auth-actions.ts` | whole file |
| Login server action | `src/app/login/page.tsx` | 16-27 |
| Invite exchange server action | `src/app/invite/[token]/page.tsx` | 9-25 |
| Dynamic segment `[key]` | `src/app/admin/questions/[key]/config/page.tsx` | 35-39 |
| `searchParams` filtering | `src/app/admin/questions/page.tsx` | 10-21 |
| POST /api/sessions | `src/app/api/sessions/route.ts` | 19-64 |
| Turn route + params + idempotency | `src/app/api/sessions/[id]/turns/route.ts` | 21-75 |
| SSE frame format | `src/app/api/sessions/[id]/events/route.ts` | 16-31 |
| SSE tail loop and resume | `src/app/api/sessions/[id]/events/route.ts` | 52-126 |
| Auth.js instance + callbacks | `src/auth.ts` | 23-74 |
| Cookie decode + identity re-resolution | `src/lib/auth/session.ts` | 71-93 |
| Guards (`requireSession`, `requireRole`) | `src/lib/auth/session.ts` | 106-134 |
| Server-component auth redirects | `src/lib/auth/server.ts` | 14-39 |
| Membership identity query | `src/lib/auth/identity.ts` | 97-105, 124-155 |
| scrypt hash/verify | `src/lib/auth/passwords.ts` | 28-65 |
| Session engine facade doc | `src/lib/engine/index.ts` | 1-19 |
| `startSession` | `src/lib/engine/index.ts` | 387-521 |
| `submitTurn` transaction boundaries | `src/lib/engine/index.ts` | 622-797 |
| `TURN_CONFLICT` race check | `src/lib/engine/index.ts` | 678-690 |
| `finalizeSession` three outcomes | `src/lib/engine/index.ts` | 804-1007 |
| Event append + hash chain | `src/lib/engine/event-store.ts` | 41-107 |
| Chain verification | `src/lib/engine/event-store.ts` | 128-154 |
| Projection reduce/rebuild | `src/lib/engine/projections.ts` | 134-270 |
| Active path derivation | `src/lib/engine/conversation.ts` | 30-49 |
| Conversation evidence snapshot | `src/lib/engine/conversation.ts` | 147-173 |
| Strategy contract | `src/lib/engine/strategies/types.ts` | 61-71 |
| Strategy registry | `src/lib/engine/strategies/index.ts` | 10-26 |
| MC scoring finalize | `src/lib/engine/strategies/multiple-choice.ts` | 35-43 |
| Single prompt repeat runs + judge request | `src/lib/engine/strategies/open-ended.ts` | 29-88 |
| Conversation messages + finalize | `src/lib/engine/strategies/conversation.ts` | 15-95 |
| Guardrail chain | `src/lib/engine/guardrails.ts` | 36-126 |
| Injectable ports | `src/lib/engine/ports.ts` | 19-72 |
| Artifact upload pipeline | `src/lib/engine/index.ts` | 1100-1223 |
| Job queue construction | `src/lib/queue/index.ts` | 39-52 |
| Judge queue policy + dead letter | `src/lib/queue/judge.ts` | 54-110 |
| Transactional job publish | `src/lib/queue/judge.ts` | 112-150 |
| Worker entrypoint + consumers | `scripts/worker.ts` | 36-122 |
| Python judge protocol v2 | `workers/judge/main.py` | 1-40 |
| Judge subprocess client | `src/lib/judge/worker.ts` | 83-120 |
| Provider selection | `src/lib/provider/index.ts` | 56-97 |
| Provider retries/backoff | `src/lib/provider/openai-compatible.ts` | 502-620 |
| Harness agent execution | `src/lib/harness.ts` | 65-110 |
| Postgres schema (all tables) | `src/lib/db/schema.ts` | 37-510 |
| Events table has no FK | `src/lib/db/schema.ts` | 386-410 |
| One active Session partial index | `src/lib/db/schema.ts` | 327-330 |
| Lazy DB pool | `src/lib/db/client.ts` | 23-52 |
| Typed boot config + prod checks | `src/lib/db/config.ts` | 49-69, 122-162 |
| Boot instrumentation | `src/instrumentation.ts` | 12-28 |
| Repository tenancy example | `src/lib/repository.ts` | 113-119 |
| Config hash | `src/lib/repository.ts` | 411-467 |
| Applicable dimensions | `src/lib/scoring.ts` | 24-29 |
| Field score rules | `src/lib/scoring.ts` | 32-52 |
| Weighted total | `src/lib/scoring.ts` | `displayWeightedTotal` |
| Attempt policy / Final Score | `src/lib/attempt-policy.ts` | 26-88 |
| Repeat Count aggregation | `src/lib/repeat-count.ts` | 44-46, 141-… |
| Readiness gates | `src/lib/readiness.ts` | 22-95, 97-… |
| Queued validation | `src/lib/queue/validation.ts` | 56-113 |
| Validation replay | `src/lib/validation.ts` | 51-… |
| Artifact validation kinds | `src/lib/artifact-validation.ts` | 21-41 |
| Signed download URL | `src/lib/artifact-url.ts` | 39-90 |
| Storage port + selection | `src/lib/storage/index.ts` | 14-67 |
| S3 SigV4 signing | `src/lib/storage/s3.ts` | 55-95 |
| Scanner port + selection | `src/lib/scanner/index.ts` | 28-45 |
| Structured redacting logs | `src/lib/logging.ts` | 39-98 |
| Client SSE connect | `src/components/examinee/ConversationRunner.tsx` | 108-163 |
| Client start + turn + finish | `src/components/examinee/ExamineeRunner.tsx` | 117-160 |
| Client judge polling | `src/components/examinee/ExamineeRunner.tsx` | 199-240 |
| Transcript reducer | `src/lib/conversation-transcript.ts` | 218-428 |
| Config editor PATCH | `src/components/config/ConfigEditor.tsx` | 217-… |
| Health endpoint | `src/app/api/health/route.ts` | 15-37 |
| Tailwind content + tokens | `tailwind.config.ts` / `src/app/globals.css` | 7-… / 46-… |
| Compose topology | `infra/compose.yml` | 58-116 |
| One image, two commands | `infra/Dockerfile` | 1-9, 49-52 |
