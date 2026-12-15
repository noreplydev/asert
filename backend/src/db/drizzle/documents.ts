import { and, asc, count, eq, sql } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import type { Document, DocumentRepository } from "../storage.ts";
import { documents, users } from "./schema.ts";

// Postgres rejects a malformed uuid with an error; to callers it is just an id that matches nothing.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const summary = {
  id: documents.id,
  folderId: documents.folderId,
  title: documents.title,
  createdAt: documents.createdAt,
  updatedAt: documents.updatedAt,
};

const toDocument = (row: typeof documents.$inferSelect): Document => ({
  id: row.id,
  folderId: row.folderId,
  title: row.title,
  content: row.content,
  margins: row.margins,
  suggestions: row.suggestions,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
});

export function createDocumentRepository(db: PgDatabase<PgQueryResultHKT, Record<string, unknown>>): DocumentRepository {
  const own = (userId: string, id: string) => and(eq(documents.id, id), eq(documents.userId, userId));

  return {
    list: (userId) => db.select(summary).from(documents).where(eq(documents.userId, userId)).orderBy(asc(documents.createdAt)),

    async get(userId, id) {
      if (!UUID.test(id)) return null;
      const [row] = await db.select().from(documents).where(own(userId, id));
      return row ? toDocument(row) : null;
    },

    create: (userId, limit, init = {}) =>
      db.transaction(async (tx) => {
        if (limit !== null) {
          // Locking the owner serialises their creates, so two at once can't both take the last slot.
          await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for("update");
          const [{ n }] = await tx.select({ n: count() }).from(documents).where(eq(documents.userId, userId));
          if (n >= limit) return null;
        }
        const [row] = await tx
          .insert(documents)
          .values({ userId, ...init })
          .returning();
        return toDocument(row!);
      }),

    async update(userId, id, patch) {
      if (!UUID.test(id)) return null;
      const [row] = await db
        .update(documents)
        .set({ ...patch, updatedAt: sql`now()` })
        .where(own(userId, id))
        .returning({ updatedAt: documents.updatedAt });
      return row?.updatedAt ?? null;
    },

    async remove(userId, id) {
      if (!UUID.test(id)) return false;
      const rows = await db.delete(documents).where(own(userId, id)).returning({ id: documents.id });
      return rows.length > 0;
    },
  };
}
