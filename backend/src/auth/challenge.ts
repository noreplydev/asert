import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { loginCodeEmail, type Mailer } from "../mailing/index.ts";

/** Proves the person logging in owns the email, before any user exists for it. */
export interface LoginChallenge {
  /** False when a code went out too recently. */
  start(email: string): Promise<boolean>;
  verify(email: string, code: string | undefined): Promise<boolean>;
}

const TTL_MS = 10 * 60 * 1000;
const RESEND_AFTER_MS = 30 * 1000;
const MAX_ATTEMPTS = 5;

type Pending = { hash: Buffer; expires: number; sentAt: number; attempts: number };

/**
 * Six-digit code by email. Pending codes live in memory: a restart only means asking for a new one, and the
 * backend runs as a single process.
 */
export function createEmailOtp(options: { mailer: Mailer; secret: string }): LoginChallenge {
  const pending = new Map<string, Pending>();
  const hash = (email: string, code: string) => createHmac("sha256", options.secret).update(`otp:${email}:${code}`).digest();

  const prune = (now: number) => {
    for (const [email, p] of pending) if (p.expires <= now) pending.delete(email);
  };

  return {
    async start(email) {
      const now = Date.now();
      prune(now);
      if (now - (pending.get(email)?.sentAt ?? 0) < RESEND_AFTER_MS) return false;

      const code = randomInt(0, 1_000_000).toString().padStart(6, "0");
      await options.mailer.send(loginCodeEmail(email, code, TTL_MS / 60_000));
      pending.set(email, { hash: hash(email, code), expires: now + TTL_MS, sentAt: now, attempts: 0 });
      return true;
    },

    async verify(email, code) {
      const p = pending.get(email);
      if (!p || !code) return false;
      if (p.expires <= Date.now() || ++p.attempts > MAX_ATTEMPTS) {
        pending.delete(email);
        return false;
      }
      if (!timingSafeEqual(hash(email, code.trim()), p.hash)) return false;
      pending.delete(email);
      return true;
    },
  };
}
