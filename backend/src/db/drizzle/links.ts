import { randomBytes } from "node:crypto";
import { and, eq } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import type { LinkRepository } from "../storage.ts";
import { documentLinks, documents } from "./schema.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The token is the only lock on the document: 128 random bits, unguessable and unrelated to its id. */
const newToken = () => randomBytes(16).toString("base64url");

export function createLinkRepository(db: PgDatabase<PgQueryResultHKT, Record<string, unknown>>): LinkRepository {
  const owns = async (userId: string, documentId: string) => {
    if (!UUID.test(documentId)) return false;
    const [row] = await db
      .select({ id: documents.id })
      .from(documents)
      .where(and(eq(documents.id, documentId), eq(documents.userId, userId)));
    return !!row;
  };
  const tokenOf = async (documentId: string) => {
    const [row] = await db.select({ token: documentLinks.token }).from(documentLinks).where(eq(documentLinks.documentId, documentId));
    return row?.token ?? null;
  };

  return {
    async create(userId, documentId) {
      if (!(await owns(userId, documentId))) return null;
      // Two opens at once: the second insert is skipped and both read the one token that won.
      await db.insert(documentLinks).values({ token: newToken(), documentId }).onConflictDoNothing({ target: documentLinks.documentId });
      return tokenOf(documentId);
    },

    async resolve(token) {
      const [row] = await db
        .select({ title: documents.title, content: documents.content })
        .from(documentLinks)
        .innerJoin(documents, eq(documents.id, documentLinks.documentId))
        .where(eq(documentLinks.token, token));
      return row ?? null;
    },
  };
}
