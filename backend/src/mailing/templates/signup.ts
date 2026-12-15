import type { Mail } from "../mailer.ts";

/** To the team, not the user: someone new has an account. */
export function signupEmail(to: string, user: { email: string; createdAt: Date }): Mail {
  const when = user.createdAt.toLocaleString("en-GB", { timeZone: "Europe/Madrid", dateStyle: "medium", timeStyle: "short" });
  return {
    to,
    subject: `New asert signup: ${user.email}`,
    text: `${user.email} just signed up.\n\n${when} (Madrid)`,
  };
}
