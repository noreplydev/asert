import type { IncomingMessage, ServerResponse } from "node:http";

export function readCookie(req: IncomingMessage, name: string): string | undefined {
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=");
  }
  return undefined;
}

/** HttpOnly and SameSite=Lax always; Secure whenever the visitor came over https, even through the proxies. */
export function setCookie(req: IncomingMessage, res: ServerResponse, name: string, value: string, maxAge: number) {
  const secure = (req.headers["x-forwarded-proto"] ?? "").toString().startsWith("https") || "encrypted" in req.socket;
  res.appendHeader(
    "Set-Cookie",
    `${name}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`,
  );
}
