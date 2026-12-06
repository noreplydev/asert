import { call } from "./documents";

/** Leaves for Stripe: Checkout to start Pro, the portal to manage it. Rejects with a message meant for the person. */
export async function openBilling(to: "checkout" | "portal") {
  const { url } = await call<{ url: string }>(`/billing/${to}`, { method: "POST" });
  location.assign(url);
}
