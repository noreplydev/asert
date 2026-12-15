import express from "express";
import Stripe from "stripe";
import { createEmailOtp } from "./auth/challenge.ts";
import { createAuth } from "./auth/routes.ts";
import { billingUnavailable, createBillingRouter } from "./billing.ts";
import { createChatHandler } from "./chat.ts";
import { createStorage } from "./db/index.ts";
import { createDocumentsRouter } from "./documents.ts";
import { createEditHandler } from "./edit.ts";
import { createFigureHandler } from "./figure.ts";
import { createFoldersRouter } from "./folders.ts";
import { fontFile } from "./fonts.ts";
import { consoleMailer, createResendMailer, signupEmail } from "./mailing/index.ts";
import { createApiModel, createCliModel } from "./model.ts";
import { createQuota } from "./quota.ts";

function required(name: string): string {
  const value = process.env[name];
  if (value) return value;
  console.error(`${name} is missing from backend/.env; the backend won't start without it.`);
  process.exit(1);
}

/** Hears about every new account. */
const SIGNUP_INBOX = "asert@creators.industries";

const port = Number(process.env.PORT ?? 12347);
const databaseUrl = required("DATABASE_URL");
const authSecret = required("AUTH_SECRET");

const storage = createStorage(databaseUrl);
await storage.connect().catch((err: unknown) => {
  console.error(`Can't reach the database at DATABASE_URL: ${err instanceof Error ? (err.cause ?? err).toString() : err}`);
  process.exit(1);
});

const resendKey = process.env.RESEND_API_KEY;
if (!resendKey) console.warn("RESEND_API_KEY is not set: login codes go to this log instead of an inbox.");
const mailer = resendKey ? createResendMailer(resendKey, required("EMAIL_FROM")) : consoleMailer;

const challenge = createEmailOtp({ mailer, secret: authSecret });
const auth = createAuth({
  users: storage.users,
  secret: authSecret,
  challenge,
  onSignup: (user) => {
    // Not awaited: the new user's login doesn't wait for our mail.
    mailer.send(signupEmail(SIGNUP_INBOX, user)).catch((err) => console.error("signup notice not sent:", err));
    // An empty tree reads as broken; this one is the user's to rename or delete.
    return storage.folders.create(user.id, "Docs", null);
  },
});
const quota = createQuota(storage.usage);

const STRIPE_VARS = ["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET", "STRIPE_PRICE_PRO", "PUBLIC_URL"] as const;
const missingStripe = STRIPE_VARS.filter((name) => !process.env[name]);
if (missingStripe.length) console.warn(`Billing is off: ${missingStripe.join(", ")} missing from backend/.env.`);
const billing = missingStripe.length
  ? billingUnavailable()
  : createBillingRouter({
      stripe: new Stripe(process.env.STRIPE_SECRET_KEY!),
      webhookSecret: process.env.STRIPE_WEBHOOK_SECRET!,
      proPrice: process.env.STRIPE_PRICE_PRO!,
      publicUrl: process.env.PUBLIC_URL!,
      users: storage.users,
      requireUser: auth.requireUser,
    });

const cli = process.env.AI_CLI?.trim();
if (cli) console.log(`AI runs through the CLI: ${cli}`);
const model = cli ? createCliModel(cli) : createApiModel(process.env.ANTHROPIC_API_KEY);

const app = express();
app.disable("x-powered-by");

// No express.json(): the handlers read the body themselves, and its 100kb default would reject the PDFs.
// Paths as the proxy forwards them: it strips the /api the browser calls.
app.get("/health", (_req, res) => res.sendStatus(204));
app.post("/edit", auth.requireUser, createEditHandler(model, quota));
app.post("/figure", auth.requireUser, createFigureHandler(model, quota));
app.post("/chat", auth.requireUser, createChatHandler(model, quota));
app.get("/fonts", fontFile);
app.get("/usage", auth.requireUser, quota.show);
app.use("/documents", auth.requireUser, createDocumentsRouter(storage.documents, storage.folders));
app.use("/folders", auth.requireUser, createFoldersRouter(storage.folders));
app.use("/auth", auth.router);
app.use("/billing", billing);

app.listen(port, () => console.log(`backend on http://localhost:${port}`));
