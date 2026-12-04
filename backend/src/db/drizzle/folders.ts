import { and, asc, eq } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import type { FolderRepository } from "../storage.ts";
import { documents, folders } from "./schema.ts";

// Postgres rejects a malformed uuid with an error; to callers it is just an id that matches nothing.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const columns = { id: folders.id, parentId: folders.parentId, name: folders.name };

export function createFolderRepository(db: PgDatabase<PgQueryResultHKT, Record<string, unknown>>): FolderRepository {
  const own = (userId: string, id: string) => and(eq(folders.id, id), eq(folders.userId, userId));

  return {
    list: (userId) => db.select(columns).from(folders).where(eq(folders.userId, userId)).orderBy(asc(folders.name)),

    async get(userId, id) {
      if (!UUID.test(id)) return null;
      const [row] = await db.select(columns).from(folders).where(own(userId, id));
      return row ?? null;
    },

    async create(userId, name, parentId) {
      const [row] = await db.insert(folders).values({ userId, name, parentId }).returning(columns);
      return row!;
    },

    async update(userId, id, patch) {
      if (!UUID.test(id)) return "not-found";
      if (patch.parentId) {
        // Walk up from the new parent: meeting the folder itself means it would end up inside its own subtree.
        const all = await db.select(columns).from(folders).where(eq(folders.userId, userId));
        const parentOf = new Map(all.map((f) => [f.id, f.parentId]));
        for (let at: string | null | undefined = patch.parentId; at; at = parentOf.get(at)) {
          if (at === id) return "cycle";
        }
      }
      const rows = await db.update(folders).set(patch).where(own(userId, id)).returning({ id: folders.id });
      return rows.length ? "ok" : "not-found";
    },

    async remove(userId, id) {
      if (!UUID.test(id)) return false;
      return db.transaction(async (tx) => {
        const [folder] = await tx.select(columns).from(folders).where(own(userId, id));
        if (!folder) return false;
        await tx.update(folders).set({ parentId: folder.parentId }).where(eq(folders.parentId, id));
        await tx.update(documents).set({ folderId: folder.parentId }).where(eq(documents.folderId, id));
        await tx.delete(folders).where(eq(folders.id, id));
        return true;
      });
    },
  };
}
