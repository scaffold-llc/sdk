"use client";

import { useStripeRedirect, useSubscription, type SubscriptionOptions } from "@scaffold-llc/sdk/react";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export interface PlanGateProps extends SubscriptionOptions {
  /** The plan whose users see the children, like `pro`, or several, like `["pro", "team"]`. */
  plan: string | string[];
  /** The Stripe price the prompt's checkout button buys for a user on no plan. Left out, the prompt has no button for them. */
  priceId?: string;
  /** Shown to anyone else instead of the upgrade prompt. */
  fallback?: ReactNode;
  /** Where a visitor goes to sign in before checkout. */
  signInUrl?: string;
  /** Your server's route that answers `{ url }`, a Stripe Checkout page. */
  checkoutEndpoint?: string;
  /** Your server's route that answers `{ url }`, a Stripe billing portal session. */
  portalEndpoint?: string;
  children?: ReactNode;
  className?: string;
}

/** Statuses Stripe's billing portal fixes, with a new card or payment method. */
const NEEDS_BILLING = new Set(["past_due", "unpaid", "incomplete", "paused"]);

/**
 * Shows its children only to a signed-in user on `plan`. Anyone else sees `fallback`, or else an upgrade prompt: checkout for a user on no plan,
 * and the billing portal for a user on another plan or whose payment failed. It only shapes the page: your server checks the plan too.
 */
export function PlanGate({ plan, priceId, fallback, signInUrl, checkoutEndpoint = "/api/checkout", portalEndpoint = "/api/billing-portal", endpoint, channel, children, className }: PlanGateProps) {
  const { subscription, error, reload, hasPlan } = useSubscription({ endpoint, channel });
  const checkout = useStripeRedirect(checkoutEndpoint, { signInUrl });
  const portal = useStripeRedirect(portalEndpoint);
  if (hasPlan(plan)) return children;
  if (subscription === undefined) {
    if (error === null) return null;
    return (
      <Card className={cn("w-full max-w-md", className)}>
        <CardContent className="grid gap-3">
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
          <Button variant="outline" onClick={reload}>
            Try again
          </Button>
        </CardContent>
      </Card>
    );
  }
  if (fallback !== undefined) return fallback;

  const wanted = [plan].flat()[0] ?? "";
  const name = wanted.charAt(0).toUpperCase() + wanted.slice(1);
  const unpaid = subscription.status !== undefined && NEEDS_BILLING.has(subscription.status);
  const paid = subscription.status === undefined || subscription.status === "active" || subscription.status === "trialing";
  const billing = unpaid || (subscription.plan !== null && paid);
  const action = billing ? portal : checkout;
  return (
    <Card className={cn("w-full max-w-md", className)}>
      <CardHeader>
        <CardTitle>{unpaid ? "Your last payment did not go through" : `Upgrade to ${name}`}</CardTitle>
        <CardDescription>{unpaid ? "Update your card in billing to keep your plan." : billing ? `This is part of the ${name} plan. Change your plan in billing.` : `This is part of the ${name} plan.`}</CardDescription>
      </CardHeader>
      {(billing || priceId !== undefined) && (
        <CardFooter className="grid gap-2">
          <Button disabled={action.isPending} onClick={() => void (billing ? portal.open() : checkout.open({ price_id: priceId ?? "" }))}>
            {billing ? "Manage billing" : `Upgrade to ${name}`}
          </Button>
          {action.error !== null && (
            <p role="alert" className="text-destructive text-sm">
              {action.error}
            </p>
          )}
        </CardFooter>
      )}
    </Card>
  );
}
