import { type AnyPgColumn, boolean, date, index, integer, jsonb, pgEnum, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { PLAN_NAMES } from "../../plans.ts";
import type { Margins } from "../storage.ts";

export const plan = pgEnum("plan", PLAN_NAMES);

// RLS on with no policies: Supabase's public Data API gets nothing, while the backend's owner role bypasses it.
export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  // Written by the Stripe sync alone, from the subscription below; everything else reads it.
  plan: plan("plan").notNull().default("free"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  stripeCustomerId: text("stripe_customer_id").unique(),
  // The customer's Pro subscription as billing.ts last synced it, paid up or with a failing payment; null once it ends.
  subscriptionId: text("subscription_id"),
  subscriptionStatus: text("subscription_status"),
  billingAnchor: timestamp("billing_anchor", { withTimezone: true }),
  periodEnd: timestamp("period_end", { withTimezone: true }),
  cancelAtPeriodEnd: boolean("cancel_at_period_end").notNull().default(false),
}).enableRLS();

// One row per user and month: the quota check is a single upsert, not a count over every edit.
export const monthlyUsage = pgTable(
  "monthly_usage",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // Start of the allowance period (quota.ts allowancePeriod), not necessarily the 1st: renaming the column would drop its data.
    month: date("month").notNull(),
    edits: integer("edits").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.userId, t.month] })],
).enableRLS();

export const folders = pgTable(
  "folders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Null: at the top of the tree. */
    parentId: uuid("parent_id").references((): AnyPgColumn => folders.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("folders_user_id_idx").on(t.userId)],
).enableRLS();

export const documents = pgTable(
  "documents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    folderId: uuid("folder_id").references(() => folders.id, { onDelete: "set null" }),
    title: text("title").notNull().default(""),
    content: text("content").notNull().default("<p></p>"),
    margins: jsonb("margins").$type<Margins>(),
    // Opaque to the backend: the editor's unreviewed AI suggestions, restored when the document reopens.
    suggestions: jsonb("suggestions").$type<unknown[]>().notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("documents_user_id_idx").on(t.userId, t.createdAt)],
).enableRLS();

// Its own table, not a column on documents: code still reading documents with select() keeps working before
// and after db:push. One link per document, for as long as the document lasts.
export const documentLinks = pgTable("document_links", {
  token: text("token").primaryKey(),
  documentId: uuid("document_id")
    .notNull()
    .unique()
    .references(() => documents.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}).enableRLS();
