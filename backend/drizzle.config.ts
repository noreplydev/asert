import { existsSync } from "node:fs";
import { defineConfig } from "drizzle-kit";

// drizzle-kit doesn't read .env; the server gets it from node --env-file instead.
if (existsSync(".env")) process.loadEnvFile(".env");

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/drizzle/schema.ts",
  // push needs a direct or session-pooler URL: the transaction pooler can't run schema changes.
  dbCredentials: { url: process.env.DATABASE_URL ?? "" },
});
