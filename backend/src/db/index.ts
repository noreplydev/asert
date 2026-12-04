import { createDrizzleStorage } from "./drizzle/storage.ts";
import type { Storage } from "./storage.ts";

export type { Storage };

/** The one place that picks the storage implementation. */
export function createStorage(databaseUrl: string): Storage {
  return createDrizzleStorage(databaseUrl);
}
