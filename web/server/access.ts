import { createHmac, timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { readJson } from "./edit.ts";

const COOKIE = "asert_access";
const MAX_AGE = 60 * 60 * 24 * 30;
const MAX_FAILS = 8;
const LOCKOUT_MS = 15 * 60 * 1000;

type Next = () => void;

/**
 * Access code for the editor and its AI routes. The cookie holds an HMAC of the code, not the code: changing
 * ACCESS_CODE signs everyone out. With no code configured everything stays open.
 */
export function createAccess(code: string | undefined) {
  const token = code ? createHmac("sha256", code).update("asert-access").digest("base64url") : "";
  const fails = new Map<string, { count: number; since: number }>();

  const granted = (req: IncomingMessage) => !code || same(readCookie(req, COOKIE) ?? "", token);

  /** In front of every route that spends API credit. */
  const guard = (req: IncomingMessage, res: ServerResponse, next: Next) => {
    if (granted(req)) return next();
    res.statusCode = 401;
    res.end("Tu acceso ha caducado: recarga la página e introduce el código.");
  };

  /** GET says whether this browser is in; POST { code } lets it in. */
  const handler = async (req: IncomingMessage, res: ServerResponse) => {
    if (req.method === "GET") return json(res, 200, { open: granted(req) });
    if (req.method !== "POST") return json(res, 405, { open: false });
    if (!code) return json(res, 200, { open: true });

    const ip = req.socket.remoteAddress ?? "";
    const now = Date.now();
    const f = fails.get(ip);
    if (f && now - f.since > LOCKOUT_MS) fails.delete(ip);
    if ((fails.get(ip)?.count ?? 0) >= MAX_FAILS) {
      return json(res, 429, { open: false, error: "Demasiados intentos. Prueba de nuevo en unos minutos." });
    }

    let body: unknown;
    try {
      body = await readJson(req);
    } catch {
      return json(res, 400, { open: false, error: "Petición no válida." });
    }
    const given = typeof (body as { code?: unknown })?.code === "string" ? (body as { code: string }).code.trim() : "";
    if (!same(given, code)) {
      const prev = fails.get(ip);
      fails.set(ip, { count: (prev?.count ?? 0) + 1, since: prev?.since ?? now });
      return json(res, 401, { open: false, error: "Código incorrecto." });
    }

    fails.delete(ip);
    const secure = (req.headers["x-forwarded-proto"] ?? "").toString().startsWith("https") || "encrypted" in req.socket;
    res.setHeader(
      "Set-Cookie",
      `${COOKIE}=${token}; Path=/; Max-Age=${MAX_AGE}; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`,
    );
    return json(res, 200, { open: true });
  };

  return { guard, handler };
}

/** Constant-time on equal-length digests, so neither the code's length nor its prefix leaks through timing. */
function same(a: string, b: string): boolean {
  const ha = createHmac("sha256", "asert-compare").update(a).digest();
  const hb = createHmac("sha256", "asert-compare").update(b).digest();
  return timingSafeEqual(ha, hb);
}

function readCookie(req: IncomingMessage, name: string): string | undefined {
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=");
  }
  return undefined;
}

function json(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(body));
}
