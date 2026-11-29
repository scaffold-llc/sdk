import { useEffect, useState, type ReactNode } from "react";
import { askAppServer, explain } from "./app_server.js";
import { useLive } from "./live.js";
import { Button, Notice } from "./parts.js";
import { useAuth, useRoot, useUser } from "./provider.js";

interface ServerPageProps {
  /** Where a signed-out visitor goes instead, like your sign-in page. Left out, your server is asked without a token and decides. */
  signInUrl?: string;
  variant?: "primary" | "secondary";
  /** As wide as what holds it. */
  block?: boolean;
  /** The button's words. */
  children?: ReactNode;
  className?: string;
}

export interface CheckoutButtonProps extends ServerPageProps {
  /** The Stripe price to buy, which your server gets as `price_id`. */
  priceId: string;
  /** Your server's route that answers `{ url }`, the address of a Stripe Checkout page. Defaults to `/api/checkout`. */
  endpoint?: string;
}

export interface CustomerPortalButtonProps extends ServerPageProps {
  /** Your server's route that answers `{ url }`, the address of a Stripe billing portal session. Defaults to `/api/billing-portal`. */
  endpoint?: string;
}

/** Takes the user to a Stripe Checkout page your server opens for a price. Your server gets their access token, to know who is buying. */
export function CheckoutButton({ priceId, endpoint = "/api/checkout", children = "Subscribe", ...rest }: CheckoutButtonProps) {
  return (
    <ServerPageButton {...rest} component="CheckoutButton" endpoint={endpoint} body={{ price_id: priceId }}>
      {children}
    </ServerPageButton>
  );
}

/** Takes the signed-in user to Stripe's billing portal, where they change their card or plan, see invoices and cancel. */
export function CustomerPortalButton({ endpoint = "/api/billing-portal", variant = "secondary", children = "Manage billing", ...rest }: CustomerPortalButtonProps) {
  return (
    <ServerPageButton {...rest} component="CustomerPortalButton" endpoint={endpoint} variant={variant} body={{}}>
      {children}
    </ServerPageButton>
  );
}

interface ServerPageButtonProps extends ServerPageProps {
  component: string;
  endpoint: string;
  body: Record<string, string>;
}

const NO_PAGE = "The page could not be opened. Try again.";

export interface StripeRedirect {
  /** Posts `body` to the route as the signed-in user and goes to the page it answers. */
  open: (body?: Record<string, string>) => Promise<void>;
  /** True from the click until the page opens or the route fails. */
  isPending: boolean;
  /** Why the page did not open, in words for the person. */
  error: string | null;
}

/** The checkout and billing buttons' work, for your own button: ask your server's route for a Stripe page as the signed-in user and go there. */
export function useStripeRedirect(endpoint: string, { signInUrl }: { signInUrl?: string } = {}): StripeRedirect {
  const { getToken } = useAuth();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  // Back from Stripe, a browser may show this page as it was left, button still waiting.
  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) setBusy(false);
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, []);

  const open = async (body: Record<string, string> = {}) => {
    setBusy(true);
    setFailure(null);
    try {
      const token = await getToken();
      if (token === null && signInUrl !== undefined) return window.location.assign(signInUrl);
      const answer = (await askAppServer(endpoint, token, NO_PAGE, body)) as { url?: unknown } | null;
      // Only a web address is followed, so nothing a server answers can run as script here.
      const page = typeof answer?.url === "string" ? new URL(answer.url, window.location.href) : undefined;
      if (page?.protocol !== "https:" && page?.protocol !== "http:") throw new Error(NO_PAGE);
      window.location.assign(page);
    } catch (error) {
      setFailure(explain(error, NO_PAGE));
      setBusy(false);
    }
  };
  return { open, isPending: busy, error: failure };
}

/** A button that asks the app's own server for a page at Stripe, as the signed-in user, and goes there. */
function ServerPageButton({ component, endpoint, body, signInUrl, variant, block, children, className }: ServerPageButtonProps) {
  const root = useRoot(component, "scaffold-action", className);
  const { open, isPending, error } = useStripeRedirect(endpoint, { signInUrl });
  return (
    <div {...root} data-block={block ? "" : undefined}>
      <Button variant={variant} block={block} disabled={isPending} onClick={() => void open(body)}>
        {children}
      </Button>
      {error !== null && <Notice tone="danger">{error}</Notice>}
    </div>
  );
}

export interface Plan {
  name: string;
  /** As shown, like `$12`. */
  price: string;
  /** What the price is for, like `per month`. */
  period?: string;
  description?: string;
  features?: string[];
  /** The Stripe price its button buys. Give `href` instead for a plan with nothing to pay, like a free one. */
  priceId?: string;
  /** Where its button links instead of checkout, like your sign-up page. */
  href?: string;
  /** The button's words. */
  action?: string;
  /** Stands out as the one to pick. */
  featured?: boolean;
}

export interface PricingTableProps {
  plans: Plan[];
  /** As on `CheckoutButton`, for every plan's button. */
  endpoint?: string;
  signInUrl?: string;
  className?: string;
}

/** Your plans side by side, each with a button that starts its checkout or a link. */
export function PricingTable({ plans, endpoint, signInUrl, className }: PricingTableProps) {
  const root = useRoot("PricingTable", "scaffold-plans", className);
  return (
    <div {...root}>
      {plans.map((plan) => {
        const variant = plan.featured ? "primary" : "secondary";
        return (
          <section key={plan.name} className="scaffold-plan" data-featured={plan.featured ? "" : undefined} aria-label={plan.name}>
            <h3 className="scaffold-plan-name">{plan.name}</h3>
            <p className="scaffold-plan-price">
              <strong>{plan.price}</strong>
              {plan.period !== undefined && <span> {plan.period}</span>}
            </p>
            {plan.description !== undefined && <p className="scaffold-text">{plan.description}</p>}
            <ul className="scaffold-plan-features">
              {plan.features?.map((feature) => (
                <li key={feature}>{feature}</li>
              ))}
            </ul>
            {plan.priceId !== undefined ? (
              <CheckoutButton priceId={plan.priceId} endpoint={endpoint} signInUrl={signInUrl} variant={variant} block>
                {plan.action ?? "Subscribe"}
              </CheckoutButton>
            ) : (
              plan.href !== undefined && (
                <a className="scaffold-button" data-variant={variant} data-block="" href={plan.href}>
                  {plan.action ?? "Get started"}
                </a>
              )
            )}
          </section>
        );
      })}
    </div>
  );
}

export interface Subscription {
  /** The plan the user is on, as your server names it, like `pro`. Null for a user on none. */
  plan: string | null;
  /** Stripe's status of the subscription, like `active`, `trialing`, `past_due` or `canceled`. Left out, the plan counts as paid. */
  status?: string;
  /** When the period paid for ends, as an ISO 8601 time: the next renewal, or the end of the plan once canceled. */
  current_period_end?: string;
  /** True once the user canceled: the plan lasts until `current_period_end`. */
  cancel_at_period_end?: boolean;
}

export interface SubscriptionOptions {
  /** Your server's route that answers the signed-in user's `Subscription` to a GET with their access token. Defaults to `/api/subscription`. */
  endpoint?: string;
  /** The realtime channel your server publishes to when a subscription changes, so an open page sees it at once. */
  channel?: string;
}

export interface SubscriptionState {
  /** What your route answered for the signed-in user, `{ plan: null }` for a visitor, or undefined until known. */
  subscription: Subscription | undefined;
  /** True until the first answer, or while the browser does not know who is signed in. */
  isLoading: boolean;
  /** Why the last load failed, in words for the person, or null. */
  error: string | null;
  reload: () => void;
  /** Whether the user is on `plan`, or on one of several, and it is paid: active, trialing, or no status given. */
  hasPlan: (plan: string | string[]) => boolean;
}

const NO_PLAN: Subscription = { plan: null };
const PAID = new Set(["active", "trialing"]);
/** Statuses Stripe's billing portal fixes, with a new card or payment method. */
const NEEDS_BILLING = new Set(["past_due", "unpaid", "incomplete", "paused"]);

const paid = (subscription: Subscription) => subscription.status === undefined || PAID.has(subscription.status);

/** The signed-in user's subscription, from a route of your own server, which keeps what your Stripe webhook hears. Nothing is asked for a visitor. */
export function useSubscription({ endpoint = "/api/subscription", channel }: SubscriptionOptions = {}): SubscriptionState {
  const { isLoaded, isSignedIn } = useUser();
  const live = useLive<Subscription>(isSignedIn ? endpoint : null, { channel });
  const subscription = isSignedIn ? live.data : isLoaded ? NO_PLAN : undefined;
  const hasPlan = (plan: string | string[]) => subscription?.plan != null && [plan].flat().includes(subscription.plan) && paid(subscription);
  return { subscription, isLoading: !isLoaded || live.isLoading, error: live.error, reload: live.reload, hasPlan };
}

export interface PlanGateProps extends SubscriptionOptions {
  /** The plan whose users see the children, like `pro`, or several, like `["pro", "team"]`. */
  plan: string | string[];
  /** The Stripe price the prompt's checkout button buys for a user on no plan. Left out, the prompt has no button for them. */
  priceId?: string;
  /** Shown to anyone else instead of the upgrade prompt. */
  fallback?: ReactNode;
  /** As on `CheckoutButton`: where a visitor goes to sign in first. */
  signInUrl?: string;
  /** Your checkout route, as `endpoint` on `CheckoutButton`. */
  checkoutEndpoint?: string;
  /** Your billing portal route, as `endpoint` on `CustomerPortalButton`. */
  portalEndpoint?: string;
  children?: ReactNode;
  className?: string;
}

/**
 * Shows its children only to a signed-in user on `plan`. Anyone else sees `fallback`, or else an upgrade prompt: checkout for a user on no plan,
 * and the billing portal for a user on another plan or whose payment failed. It only shapes the page: your server checks the plan too.
 */
export function PlanGate({ plan, priceId, fallback, signInUrl, checkoutEndpoint, portalEndpoint, endpoint, channel, children, className }: PlanGateProps) {
  const root = useRoot("PlanGate", "scaffold-card", className);
  const { subscription, error, reload, hasPlan } = useSubscription({ endpoint, channel });
  if (hasPlan(plan)) return children;
  if (subscription === undefined) {
    if (error === null) return null;
    return (
      <div {...root}>
        <Notice tone="danger">{error}</Notice>
        <Button variant="secondary" onClick={reload}>
          Try again
        </Button>
      </div>
    );
  }
  if (fallback !== undefined) return fallback;
  const wanted = [plan].flat()[0] ?? "";
  const name = wanted.charAt(0).toUpperCase() + wanted.slice(1);
  const unpaid = subscription.status !== undefined && NEEDS_BILLING.has(subscription.status);
  const onAnother = subscription.plan !== null && paid(subscription);
  return (
    <div {...root}>
      <h2 className="scaffold-title">{unpaid ? "Your last payment did not go through" : `Upgrade to ${name}`}</h2>
      <p className="scaffold-text">{unpaid ? "Update your card in billing to keep your plan." : onAnother ? `This is part of the ${name} plan. Change your plan in billing.` : `This is part of the ${name} plan.`}</p>
      {unpaid || onAnother ? (
        <CustomerPortalButton endpoint={portalEndpoint} variant="primary" />
      ) : (
        priceId !== undefined && (
          <CheckoutButton priceId={priceId} endpoint={checkoutEndpoint} signInUrl={signInUrl}>
            {`Upgrade to ${name}`}
          </CheckoutButton>
        )
      )}
    </div>
  );
}
