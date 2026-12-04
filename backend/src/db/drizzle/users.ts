import { eq } from "drizzle-orm";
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
});

export function createUserRepository(db: PgDatabase<PgQueryResultHKT, Record<string, unknown>>): UserRepository {
  return {
    async findOrCreate(email) {
      // The no-op update makes RETURNING yield the existing row too, so first sight and return visits are one query.
      const [row] = await db
        .insert(users)
        .values({ email })
        .onConflictDoUpdate({ target: users.email, set: { email } })
        .returning();
      return toUser(row!);
    },

    async get(id) {
      if (!UUID.test(id)) return null;
      const [row] = await db.select().from(users).where(eq(users.id, id));
      return row ? toUser(row) : null;
    },
  };
}
