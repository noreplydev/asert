import { createHmac, timingSafeEqual } from "node:crypto";

export const SESSION_COOKIE = "asert_session";
export const SESSION_MAX_AGE = 60 * 60 * 24 * 30;

/**
 * Stateless: the cookie carries the user id and expiry, signed with AUTH_SECRET. Nothing is stored, so a
 * session can't be revoked on its own; rotating AUTH_SECRET signs everyone out.
 */
export function createSessions(secret: string) {
  const sign = (payload: string) => createHmac("sha256", secret).update(payload).digest("base64url");

  return {
    issue(userId: string): string {
      const payload = Buffer.from(JSON.stringify({ sub: userId, exp: Date.now() + SESSION_MAX_AGE * 1000 })).toString("base64url");
      return `${payload}.${sign(payload)}`;
    },

    /** The user id, or null when the token is missing, forged or expired. */
    read(token: string | undefined): string | null {
      const [payload, signature] = (token ?? "").split(".");
      if (!payload || !signature) return null;
      const expected = Buffer.from(sign(payload));
      const given = Buffer.from(signature);
      if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
      try {
        const { sub, exp } = JSON.parse(Buffer.from(payload, "base64url").toString()) as { sub?: unknown; exp?: unknown };
        return typeof sub === "string" && typeof exp === "number" && exp > Date.now() ? sub : null;
      } catch {
        return null;
      }
    },
  };
}
