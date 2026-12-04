import { pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

// RLS on with no policies: Supabase's public Data API gets nothing, while the backend's owner role bypasses it.
export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}).enableRLS();
