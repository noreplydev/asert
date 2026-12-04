import { date, integer, pgEnum, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { PLAN_NAMES } from "../../plans.ts";

export const plan = pgEnum("plan", PLAN_NAMES);

// RLS on with no policies: Supabase's public Data API gets nothing, while the backend's owner role bypasses it.
export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  plan: plan("plan").notNull().default("free"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}).enableRLS();

// One row per user and month: the quota check is a single upsert, not a count over every edit.
export const monthlyUsage = pgTable(
  "monthly_usage",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    month: date("month").notNull(),
    edits: integer("edits").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.userId, t.month] })],
).enableRLS();
