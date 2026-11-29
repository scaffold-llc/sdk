import { SignatureError, verifyAccessToken, type AccessTokenClaims } from "@scaffold-llc/sdk";

// The server half of <CheckoutButton />, <PricingTable /> and <CustomerPortalButton /> from
// @scaffold-llc/sdk/react, for any server that hands you a Request: Next.js, Hono, Bun, Deno.

// The secret key of your Stripe account, the one connected to the project, set as a variable of the project.
const STRIPE_KEY = process.env.STRIPE_KEY!;
// Every deployed app gets its own address.
const APP_URL = process.env.SCAFFOLD_APP_URL!;
// What this app sells. The browser names a price, and only one of these opens a page.
const PRICES = new Set(["price_pro_monthly", "price_team_monthly"]);

/** A write to Stripe's API, which takes form fields and answers the page's address. */
async function stripe(path: string, fields: Record<string, string>): Promise<{ url: string }> {
  const response = await fetch(`https://api.stripe.com/v1/${path}`, { method: "POST", headers: { Authorization: `Bearer ${STRIPE_KEY}` }, body: new URLSearchParams(fields) });
  const answer = (await response.json()) as { url: string; error?: { message: string } };
  if (!response.ok) throw new Error(answer.error?.message ?? `Stripe answered ${response.status}`);
  return answer;
}

/** A failure the button shows the person as written. */
const refusal = (status: number, message: string) => Response.json({ error: { message } }, { status });

/** Who a button's request is from: it carries the signed-in user's access token. */
async function userOf(request: Request): Promise<AccessTokenClaims | undefined> {
  try {
    return await verifyAccessToken(request.headers.get("authorization"));
  } catch (error) {
    if (error instanceof SignatureError) return undefined;
    throw error;
  }
}

// POST /api/checkout answers a Stripe Checkout page for the price in the body.
export async function checkout(request: Request): Promise<Response> {
  const user = await userOf(request);
  if (!user) return refusal(401, "Sign in to continue.");
  const { price_id } = (await request.json()) as { price_id?: string };
  if (!price_id || !PRICES.has(price_id)) return refusal(400, "That plan is not for sale.");
  const page = await stripe("checkout/sessions", {
    // "payment" for a price paid once.
    mode: "subscription",
    "line_items[0][price]": price_id,
    "line_items[0][quantity]": "1",
    // Comes back in checkout.session.completed at /api/stripe/webhook, beside the Stripe customer to save for this user.
    client_reference_id: user.sub,
    customer_email: user.email,
    success_url: `${APP_URL}/account`,
    cancel_url: `${APP_URL}/pricing`,
  });
  return Response.json({ url: page.url });
}

// POST /api/billing-portal answers the user's Stripe billing portal. `customerOf` reads the
// customer id your webhook handler saved for a user from checkout.session.completed.
export async function billingPortal(request: Request, customerOf: (userId: string) => Promise<string | undefined>): Promise<Response> {
  const user = await userOf(request);
  if (!user) return refusal(401, "Sign in to continue.");
  const customer = await customerOf(user.sub);
  if (!customer) return refusal(404, "You have no plan to manage yet.");
  const page = await stripe("billing_portal/sessions", { customer, return_url: `${APP_URL}/account` });
  return Response.json({ url: page.url });
}
