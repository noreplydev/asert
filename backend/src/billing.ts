import express, { type RequestHandler, type Response } from "express";
import type Stripe from "stripe";
import type { Subscription, User, UserRepository } from "./db/storage.ts";

export interface BillingOptions {
  stripe: Stripe;
  webhookSecret: string;
  /** The Pro plan's monthly price id in Stripe. */
  proPrice: string;
  /** Where the browser reaches the site, e.g. https://asert.app; Stripe sends people back there. */
  publicUrl: string;
  users: UserRepository;
  requireUser: RequestHandler;
}

// Only a paid-up subscription unlocks Pro: after a failed payment the user is on free until Stripe collects it.
const PAYING = new Set(["active", "trialing"]);
// Still billing the customer, paid up or not: kept on the user so a failed payment is fixed in the portal, not paid twice.
const LIVE = new Set([...PAYING, "past_due", "unpaid", "paused"]);

const UNAVAILABLE = "Billing isn't available right now. Try again in a moment.";

const idOf = (ref: string | { id: string } | null) => (typeof ref === "string" ? ref : (ref?.id ?? null));

function toSubscription(s: Stripe.Subscription): Subscription {
  const periodEnd = Math.max(...s.items.data.map((i) => i.current_period_end));
  return {
    id: s.id,
    status: s.status,
    anchor: new Date(s.billing_cycle_anchor * 1000),
    periodEnd: new Date(periodEnd * 1000),
    cancelAtPeriodEnd: s.cancel_at_period_end || s.cancel_at !== null,
  };
}

/**
 * Checkout, the customer portal, and the webhook that keeps `users.plan` in step with Stripe. Stripe is the source of
 * truth: every sync rereads the customer's subscriptions instead of trusting the event, so events arriving late,
 * twice or out of order all settle on the same state.
 */
export function createBillingRouter(options: BillingOptions) {
  const { stripe, users, proPrice, requireUser } = options;
  const publicUrl = options.publicUrl.replace(/\/+$/, "");

  const sync = async (customerId: string) => {
    const user = await users.byStripeCustomer(customerId);
    if (!user) {
      // Not one of ours (another app on the account, or created by hand): nothing to update, and retrying won't help.
      console.warn(`billing: no user for Stripe customer ${customerId}`);
      return;
    }
    const { data } = await stripe.subscriptions.list({ customer: customerId, status: "all", limit: 20 });
    const pro = data.filter((s) => s.items.data.some((i) => i.price.id === proPrice));
    // Newest first; a paid-up one wins over one whose payment is failing.
    const current = pro.find((s) => PAYING.has(s.status)) ?? pro.find((s) => LIVE.has(s.status));
    const paid = !!current && PAYING.has(current.status);
    await users.setSubscription(user.id, paid ? "pro" : "free", current ? toSubscription(current) : null);
  };

  const portalUrl = async (customerId: string) =>
    (await stripe.billingPortal.sessions.create({ customer: customerId, return_url: `${publicUrl}/app` })).url;

  const fail = (res: Response, err: unknown) => {
    console.error(`billing ${res.req.path} failed:`, err instanceof Error ? err.message : err);
    res.status(502).json({ error: UNAVAILABLE });
  };

  const router = express.Router();

  // Raw: the signature is over the exact bytes Stripe sent.
  router.post("/webhook", express.raw({ type: "*/*" }), async (req, res) => {
    let event: Stripe.Event;
    try {
      event = stripe.webhooks.constructEvent(req.body as Buffer, req.headers["stripe-signature"] ?? "", options.webhookSecret);
    } catch (err) {
      console.warn("billing webhook refused:", err instanceof Error ? err.message : err);
      res.status(400).end();
      return;
    }
    let customerId: string | null = null;
    if (event.type === "checkout.session.completed" && event.data.object.mode === "subscription") {
      customerId = idOf(event.data.object.customer);
    } else if (event.type.startsWith("customer.subscription.")) {
      customerId = idOf((event.data.object as Stripe.Subscription).customer);
    }
    try {
      if (customerId) await sync(customerId);
      res.json({ received: true });
    } catch (err) {
      // A 5xx makes Stripe send the event again later.
      console.error(`billing webhook ${event.type} failed:`, err instanceof Error ? err.message : err);
      res.status(500).end();
    }
  });

  /** `{url}` of a Checkout page for Pro; with a subscription already, paid up or failing, the portal, so nobody pays twice. */
  router.post("/checkout", requireUser, async (_req, res) => {
    const user = res.locals.user as User;
    try {
      if (user.subscription && user.stripeCustomerId) {
        res.json({ url: await portalUrl(user.stripeCustomerId) });
        return;
      }
      const customer =
        user.stripeCustomerId ??
        (await users.claimStripeCustomer(
          user.id,
          (await stripe.customers.create({ email: user.email, metadata: { userId: user.id } })).id,
        ));
      const session = await stripe.checkout.sessions.create({
        mode: "subscription",
        customer,
        client_reference_id: user.id,
        line_items: [{ price: proPrice, quantity: 1 }],
        success_url: `${publicUrl}/api/billing/done?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${publicUrl}/pricing`,
      });
      res.json({ url: session.url });
    } catch (err) {
      fail(res, err);
    }
  });

  /** `{url}` of Stripe's portal: cancel, change card, invoices. */
  router.post("/portal", requireUser, async (_req, res) => {
    const user = res.locals.user as User;
    if (!user.stripeCustomerId) {
      res.status(400).json({ error: "There's no billing to manage yet." });
      return;
    }
    try {
      res.json({ url: await portalUrl(user.stripeCustomerId) });
    } catch (err) {
      fail(res, err);
    }
  });

  // Checkout's way back. Syncs before the editor loads so it opens on Pro, whether or not the webhook has landed.
  router.get("/done", requireUser, async (req, res) => {
    const user = res.locals.user as User;
    const sessionId = typeof req.query.session_id === "string" ? req.query.session_id : "";
    try {
      const session = await stripe.checkout.sessions.retrieve(sessionId);
      const customer = idOf(session.customer);
      if (customer && customer === user.stripeCustomerId) await sync(customer);
    } catch (err) {
      // The webhook still brings the plan; the person shouldn't be stuck on an error for it.
      console.error("billing return sync failed:", err instanceof Error ? err.message : err);
    }
    res.redirect(303, "/app");
  });

  return router;
}

/** Stand-in when Stripe isn't configured: the server runs, and upgrading says so instead of failing. */
export function billingUnavailable() {
  const router = express.Router();
  router.use((_req, res) => {
    res.status(503).json({ error: "Billing isn't set up yet." });
  });
  return router;
}
