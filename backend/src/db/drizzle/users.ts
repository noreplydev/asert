import { and, eq, getTableColumns, isNull, sql } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import type { User, UserRepository } from "../storage.ts";
import { users } from "./schema.ts";

// Postgres rejects a malformed uuid with an error; to callers it is just an id that matches nothing.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const toUser = (row: typeof users.$inferSelect): User => ({
  id: row.id,
  email: row.email,
  plan: row.plan,
  createdAt: row.createdAt,
  stripeCustomerId: row.stripeCustomerId,
  subscription:
    row.subscriptionId && row.subscriptionStatus && row.billingAnchor && row.periodEnd
      ? {
          id: row.subscriptionId,
          status: row.subscriptionStatus,
          anchor: row.billingAnchor,
          periodEnd: row.periodEnd,
          cancelAtPeriodEnd: row.cancelAtPeriodEnd,
        }
      : null,
});

export function createUserRepository(db: PgDatabase<PgQueryResultHKT, Record<string, unknown>>): UserRepository {
  return {
    async findOrCreate(email) {
      // The no-op update makes RETURNING yield the existing row too, so first sight and return visits are one query.
      // xmax is 0 only on a row this statement inserted, so of two racing first logins exactly one is `created`.
      const [row] = await db
        .insert(users)
        .values({ email })
        .onConflictDoUpdate({ target: users.email, set: { email } })
        .returning({ ...getTableColumns(users), created: sql<boolean>`(xmax = 0)` });
      const { created, ...user } = row!;
      return { user: toUser(user), created };
    },

    async get(id) {
      if (!UUID.test(id)) return null;
      const [row] = await db.select().from(users).where(eq(users.id, id));
      return row ? toUser(row) : null;
    },

    async byStripeCustomer(customerId) {
      const [row] = await db.select().from(users).where(eq(users.stripeCustomerId, customerId));
      return row ? toUser(row) : null;
    },

    async claimStripeCustomer(userId, customerId) {
      // Conditional, so of two checkouts racing to create a customer only one is linked; the other is left unused.
      await db
        .update(users)
        .set({ stripeCustomerId: customerId })
        .where(and(eq(users.id, userId), isNull(users.stripeCustomerId)));
      const [row] = await db.select({ id: users.stripeCustomerId }).from(users).where(eq(users.id, userId));
      return row?.id ?? customerId;
    },

    async setSubscription(userId, plan, subscription) {
      await db
        .update(users)
        .set({
          plan,
          subscriptionId: subscription?.id ?? null,
          subscriptionStatus: subscription?.status ?? null,
          billingAnchor: subscription?.anchor ?? null,
          periodEnd: subscription?.periodEnd ?? null,
          cancelAtPeriodEnd: subscription?.cancelAtPeriodEnd ?? false,
        })
        .where(eq(users.id, userId));
    },
  };
}
