import type { Request, Response } from "express";
import type { UsageRepository, User } from "./db/storage.ts";
import { PLANS } from "./plans.ts";

/** `months` after `anchor`; a day the month lacks (the 31st) falls on its last day, as Stripe bills. */
function addMonths(anchor: Date, months: number): Date {
  const y = anchor.getUTCFullYear();
  const m = anchor.getUTCMonth() + months;
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(
    Date.UTC(y, m, Math.min(anchor.getUTCDate(), lastDay), anchor.getUTCHours(), anchor.getUTCMinutes(), anchor.getUTCSeconds()),
  );
}

/** The allowance period holding `now`: a month counted from the anchor's day, so it resets on that day each month. */
export function allowancePeriod(anchor: Date, now = new Date()): { start: Date; end: Date } {
  let months = (now.getUTCFullYear() - anchor.getUTCFullYear()) * 12 + now.getUTCMonth() - anchor.getUTCMonth();
  if (addMonths(anchor, months) > now) months--;
  months = Math.max(0, months);
  return { start: addMonths(anchor, months), end: addMonths(anchor, months + 1) };
}

/**
 * Paid months count from when the user pays; free ones from signup. Anniversaries of the anchor rather than the
 * synced period, so the allowance still renews when a renewal's webhook is late.
 */
const periodOf = (user: User, now = new Date()) =>
  allowancePeriod(user.plan !== "free" && user.subscription ? user.subscription.anchor : user.createdAt, now);

/** The usage row's key: the period's start date, UTC. */
const periodKey = (period: { start: Date }) => period.start.toISOString().slice(0, 10);

export type Reservation = { ok: true; release(): Promise<void> } | { ok: false; error: string };

export type Quota = ReturnType<typeof createQuota>;

export function createQuota(usage: UsageRepository) {
  /**
   * Holds one of the user's edits while the AI runs, so racing requests can't overspend; the caller releases it
   * unless the AI delivered. Released in the period it was taken, even if the clock has moved on.
   */
  const reserve = async (user: User): Promise<Reservation> => {
    const key = periodKey(periodOf(user));
    const limit = PLANS[user.plan].editsPerMonth;
    if ((await usage.consumeEdit(user.id, key, limit)) === null) {
      return {
        ok: false,
        error:
          user.plan !== "free"
            ? `You've used your ${limit} AI edits this month. They renew on your billing date.`
            : user.subscription
              ? `You've used your ${limit} AI edits this month. Your last payment didn't go through: update it to get Pro back.`
              : `You've used your ${limit} AI edits this month. Upgrade to keep going.`,
      };
    }
    return { ok: true, release: () => usage.releaseEdit(user.id, key) };
  };

  /** Expects requireUser in front. */
  const show = async (_req: Request, res: Response) => {
    const user = res.locals.user as User;
    const period = periodOf(user);
    const sub = user.subscription;
    res.json({
      plan: user.plan,
      edits: {
        used: await usage.edits(user.id, periodKey(period)),
        limit: PLANS[user.plan].editsPerMonth,
        resetsAt: period.end,
      },
      documents: { limit: PLANS[user.plan].documents },
      subscription: sub && { status: sub.status, periodEnd: sub.periodEnd, cancelAtPeriodEnd: sub.cancelAtPeriodEnd },
    });
  };

  return { reserve, show };
}
