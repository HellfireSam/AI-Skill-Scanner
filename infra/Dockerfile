# syntax=docker/dockerfile:1
#
# One image, two processes: the same build serves as the `web` (Next.js) and
# `worker` (pg-boss) container. Both commands are supplied by compose
# (`./node_modules/.bin/tsx scripts/worker.ts`), so TypeScript tooling stays in
# the image — a deliberate pilot trade-off over a second compile step.
#
# Build:  docker build -f infra/Dockerfile -t prompting-fluency-evaluation .
# Run:    see infra/compose.yml and docs/deployment.md

FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:24-alpine AS builder
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM node:24-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3100 \
    WORKER_HEALTH_PORT=3101

RUN addgroup --system --gid 1001 nodejs \
    && adduser --system --uid 1001 nextjs \
    && mkdir -p /app/.cache/llm /app/.store \
    && chown -R nextjs:nodejs /app/.cache /app/.store

COPY --from=deps /app/node_modules ./node_modules
COPY --from=builder /app/.next ./.next
COPY --from=builder /app/public ./public
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/next.config.ts ./next.config.ts
COPY --from=builder /app/tsconfig.json ./tsconfig.json
COPY --from=builder /app/src ./src
COPY --from=builder /app/scripts ./scripts
COPY --from=builder /app/drizzle ./drizzle
COPY --from=builder /app/drizzle.config.ts ./drizzle.config.ts
COPY --from=builder /app/data ./data
COPY --from=builder /app/questions ./questions
COPY --from=builder /app/workers ./workers

USER nextjs
EXPOSE 3100 3101

CMD ["./node_modules/.bin/tsx", "scripts/web.ts"]
