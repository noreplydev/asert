import { and, eq, gt, sql } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import type { UsageRepository } from "../storage.ts";
import { monthlyUsage } from "./schema.ts";

export function createUsageRepository(db: PgDatabase<PgQueryResultHKT, Record<string, unknown>>): UsageRepository {
  return {
    async consumeEdit(userId, month, limit) {
      // The insert path skips setWhere, so a zero allowance has to be refused before it.
      if (limit !== null && limit <= 0) return null;
      // One statement, so two edits racing for the last slot can't both get it.
      const [row] = await db
        .insert(monthlyUsage)
        .values({ userId, month, edits: 1 })
        .onConflictDoUpdate({
          target: [monthlyUsage.userId, monthlyUsage.month],
          set: { edits: sql`${monthlyUsage.edits} + 1` },
          setWhere: limit === null ? undefined : sql`${monthlyUsage.edits} < ${limit}`,
        })
        .returning({ edits: monthlyUsage.edits });
      return row ? row.edits : null;
    },

    async releaseEdit(userId, month) {
      await db
        .update(monthlyUsage)
        .set({ edits: sql`${monthlyUsage.edits} - 1` })
        .where(and(eq(monthlyUsage.userId, userId), eq(monthlyUsage.month, month), gt(monthlyUsage.edits, 0)));
    },

    async edits(userId, month) {
      const [row] = await db
        .select({ edits: monthlyUsage.edits })
        .from(monthlyUsage)
        .where(and(eq(monthlyUsage.userId, userId), eq(monthlyUsage.month, month)));
      return row?.edits ?? 0;
    },
  };
}
