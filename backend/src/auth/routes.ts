import express, { type NextFunction, type Request, type Response } from "express";
import { readCookie, setCookie } from "../cookies.ts";
import type { User, UserRepository } from "../db/storage.ts";
import type { LoginChallenge } from "./challenge.ts";
import { createSessions, SESSION_COOKIE, SESSION_MAX_AGE } from "./session.ts";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const publicUser = (user: User) => ({ id: user.id, email: user.email });

export function createAuth(options: { users: UserRepository; secret: string; challenge: LoginChallenge }) {
  const { users, challenge } = options;
  const sessions = createSessions(options.secret);

  /** Puts the logged-in user in res.locals.user, or answers 401. */
  const requireUser = async (req: Request, res: Response, next: NextFunction) => {
    const id = sessions.read(readCookie(req, SESSION_COOKIE));
    const user = id ? await users.get(id) : null;
    if (!user) {
      res.status(401).json({ error: "Your session has expired: reload the page and log in." });
      return;
    }
    res.locals.user = user;
    next();
  };

  const router = express.Router();
  router.use(express.json());

  router.post("/login", async (req, res) => {
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const code = typeof req.body?.code === "string" ? req.body.code : undefined;
    if (!EMAIL.test(email)) {
      res.status(400).json({ error: "Enter a valid email." });
      return;
    }
    if (!(await challenge.verify(email, code))) {
      res.status(401).json({ error: "Wrong or expired code." });
      return;
    }
    const user = await users.findOrCreate(email);
    setCookie(req, res, SESSION_COOKIE, sessions.issue(user.id), SESSION_MAX_AGE);
    res.json({ user: publicUser(user) });
  });

  router.post("/logout", (req, res) => {
    setCookie(req, res, SESSION_COOKIE, "", 0);
    res.status(204).end();
  });

  router.get("/me", requireUser, (_req, res) => {
    res.json({ user: publicUser(res.locals.user as User) });
  });

  return { router, requireUser };
}
