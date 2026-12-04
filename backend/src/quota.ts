import type { Request, Response } from "express";
import type { UsageRepository, User } from "./db/storage.ts";
import { PLANS } from "./plans.ts";

/** Allowances reset on the 1st, UTC. */
export function currentMonth(now = new Date()): string {
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}-01`;
}

export type Reservation = { ok: true; release(): Promise<void> } | { ok: false; error: string };

export type Quota = ReturnType<typeof createQuota>;

export function createQuota(usage: UsageRepository) {
  /**
   * Holds one of the user's edits while the AI runs, so racing requests can't overspend; the caller releases it
   * unless the AI delivered. Released in the month it was taken, even if the clock has moved on.
   */
  const reserve = async (user: User): Promise<Reservation> => {
    const month = currentMonth();
    const limit = PLANS[user.plan].editsPerMonth;
    if ((await usage.consumeEdit(user.id, month, limit)) === null) {
      return { ok: false, error: `You've used your ${limit} AI edits this month. Upgrade to keep going.` };
    }
    return { ok: true, release: () => usage.releaseEdit(user.id, month) };
  };

  /** Expects requireUser in front. */
  const show = async (_req: Request, res: Response) => {
    const user = res.locals.user as User;
    res.json({
      plan: user.plan,
      edits: { used: await usage.edits(user.id, currentMonth()), limit: PLANS[user.plan].editsPerMonth },
      documents: { limit: PLANS[user.plan].documents },
    });
  };

  return { reserve, show };
}
