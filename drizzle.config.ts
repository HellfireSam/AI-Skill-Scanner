import { defineConfig } from "drizzle-kit";

/**
 * `drizzle-kit generate` does not connect to a database; only push/migrate/studio
 * do. The app validates DATABASE_URL at boot through `src/lib/db/config.ts`, so
 * this config deliberately does not duplicate the dev credentials: it uses the
 * environment value when present and a clearly fake placeholder otherwise.
 */
const placeholderUrl = "postgres://placeholder:placeholder@127.0.0.1:5432/placeholder";

export default defineConfig({
  schema: "./src/lib/db/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  strict: true,
  verbose: true,
  dbCredentials: {
    url: process.env.DATABASE_URL ?? placeholderUrl,
  },
});
