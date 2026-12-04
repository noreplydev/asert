import type { Mailer } from "./mailer.ts";

/** Dev only: the mail lands in the backend log. */
export const consoleMailer: Mailer = {
  async send({ to, subject, text }) {
    console.log(`[mail] to ${to}: ${subject}\n${text}`);
  },
};
