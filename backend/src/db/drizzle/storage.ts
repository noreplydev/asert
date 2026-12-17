import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import type { Storage } from "../storage.ts";
import { createDocumentRepository } from "./documents.ts";
import { createFolderRepository } from "./folders.ts";
import { createLinkRepository } from "./links.ts";
import { createUsageRepository } from "./usage.ts";
import { createUserRepository } from "./users.ts";

export interface DrizzleStorage extends Storage {
  /** For repositories inside src/db/drizzle only. */
  readonly db: ReturnType<typeof drizzle>;
}

export function createDrizzleStorage(url: string): DrizzleStorage {
  // prepare: false lets the URL point at Supabase's transaction pooler, which can't keep prepared statements.
  const client = postgres(url, { prepare: false });
  const db = drizzle(client);
  return {
    db,
    users: createUserRepository(db),
    usage: createUsageRepository(db),
    documents: createDocumentRepository(db),
    folders: createFolderRepository(db),
    links: createLinkRepository(db),
    // postgres-js connects lazily; a round trip is what proves the URL works.
    connect: async () => {
      await db.execute(sql`select 1`);
    },
    close: () => client.end(),
  };
}
