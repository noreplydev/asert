import express, { type NextFunction, type Request, type Response } from "express";
import { readCookie, setCookie } from "../cookies.ts";
import type { User, UserRepository } from "../db/storage.ts";
import type { LoginChallenge } from "./challenge.ts";
import { createSessions, SESSION_COOKIE, SESSION_MAX_AGE } from "./session.ts";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const publicUser = (user: User) => ({ id: user.id, email: user.email, plan: user.plan });

function readEmail(req: Request): string | null {
  const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
  return EMAIL.test(email) ? email : null;
}

export function createAuth(options: {
  users: UserRepository;
  secret: string;
  challenge: LoginChallenge;
  /** Runs once, on a user's first login; a failure is logged and the login still goes through. */
  onSignup?: (user: User) => Promise<unknown>;
}) {
  const { users, challenge, onSignup } = options;
  const sessions = createSessions(options.secret);

  const currentUser = async (req: Request): Promise<User | null> => {
    const id = sessions.read(readCookie(req, SESSION_COOKIE));
    return id ? users.get(id) : null;
  };

  /** Puts the logged-in user in res.locals.user, or answers 401. */
  const requireUser = async (req: Request, res: Response, next: NextFunction) => {
    const user = await currentUser(req);
    if (!user) {
      res.status(401).json({ error: "Your session has expired: reload the page and log in." });
      return;
    }
    res.locals.user = user;
    next();
  };

  const router = express.Router();
  router.use(express.json());

  router.post("/code", async (req, res) => {
    const email = readEmail(req);
    if (!email) {
      res.status(400).json({ error: "Enter a valid email." });
      return;
    }
    let sent: boolean;
    try {
      sent = await challenge.start(email);
    } catch (err) {
      console.error("login code not sent:", err);
      res.status(502).json({ error: "Couldn't send the code. Try again." });
      return;
    }
    if (!sent) {
      res.status(429).json({ error: "We just sent you a code. Wait a moment before asking again." });
      return;
    }
    res.status(204).end();
  });

  router.post("/login", async (req, res) => {
    const email = readEmail(req);
    const code = typeof req.body?.code === "string" ? req.body.code : undefined;
    if (!email) {
      res.status(400).json({ error: "Enter a valid email." });
      return;
    }
    if (!(await challenge.verify(email, code))) {
      res.status(401).json({ error: "Wrong or expired code." });
      return;
    }
    const { user, created } = await users.findOrCreate(email);
    if (created) await onSignup?.(user).catch((err) => console.error("signup setup failed:", err));
    setCookie(req, res, SESSION_COOKIE, sessions.issue(user.id), SESSION_MAX_AGE);
    res.json({ user: publicUser(user) });
  });

  router.post("/logout", (req, res) => {
    setCookie(req, res, SESSION_COOKIE, "", 0);
    res.status(204).end();
  });

  // Logged out is an answer, not an error: the editor asks on every load.
  router.get("/me", async (req, res) => {
    const user = await currentUser(req);
    res.json({ user: user && publicUser(user) });
  });

  return { router, requireUser };
}
