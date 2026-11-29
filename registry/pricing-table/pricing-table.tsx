"use client";

import { useStripeRedirect, type Plan } from "@scaffold-llc/sdk/react";
import type { ReactNode } from "react";

import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

interface StripeButtonProps {
  /** Where a signed-out visitor goes instead, like your sign-in page. Left out, your server is asked without a token and decides. */
  signInUrl?: string;
  variant?: "default" | "outline";
  /** The button's words. */
  children?: ReactNode;
  className?: string;
}

export interface CheckoutButtonProps extends StripeButtonProps {
  /** The Stripe price to buy, which your server gets as `price_id`. */
  priceId: string;
  /** Your server's route that answers `{ url }`, the address of a Stripe Checkout page. */
  endpoint?: string;
}

/** Takes the user to a Stripe Checkout page your server opens for a price. Your server gets their access token, to know who is buying. */
export function CheckoutButton({ priceId, endpoint = "/api/checkout", children = "Subscribe", ...rest }: CheckoutButtonProps) {
  return (
    <StripeButton {...rest} endpoint={endpoint} body={{ price_id: priceId }}>
      {children}
    </StripeButton>
  );
}

export interface CustomerPortalButtonProps extends StripeButtonProps {
  /** Your server's route that answers `{ url }`, the address of a Stripe billing portal session. */
  endpoint?: string;
}

/** Takes the signed-in user to Stripe's billing portal, where they change their card or plan, see invoices and cancel. */
export function CustomerPortalButton({ endpoint = "/api/billing-portal", variant = "outline", children = "Manage billing", ...rest }: CustomerPortalButtonProps) {
  return (
    <StripeButton {...rest} endpoint={endpoint} variant={variant} body={{}}>
      {children}
    </StripeButton>
  );
}

function StripeButton({ endpoint, body, signInUrl, variant, children, className }: StripeButtonProps & { endpoint: string; body: Record<string, string> }) {
  const { open, isPending, error } = useStripeRedirect(endpoint, { signInUrl });
  return (
    <div className={cn("grid gap-2", className)}>
      <Button variant={variant} disabled={isPending} onClick={() => void open(body)}>
        {children}
      </Button>
      {error !== null && (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      )}
    </div>
  );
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
  return (
    <div className={cn("grid gap-4 sm:grid-cols-[repeat(auto-fit,minmax(14rem,1fr))]", className)}>
      {plans.map((plan) => {
        const variant = plan.featured ? "default" : "outline";
        return (
          <Card key={plan.name} aria-label={plan.name} className={cn(plan.featured && "border-primary")}>
            <CardHeader>
              <CardTitle>{plan.name}</CardTitle>
              <p>
                <span className="text-3xl font-semibold tracking-tight">{plan.price}</span>
                {plan.period !== undefined && <span className="text-muted-foreground text-sm"> {plan.period}</span>}
              </p>
              {plan.description !== undefined && <CardDescription>{plan.description}</CardDescription>}
            </CardHeader>
            <CardContent className="flex-1">
              <ul className="grid gap-2 text-sm">
                {plan.features?.map((feature) => (
                  <li key={feature} className="flex gap-2">
                    <svg viewBox="0 0 16 16" aria-hidden="true" className="text-primary mt-0.5 size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="m3 8.5 3 3 7-7" />
                    </svg>
                    {feature}
                  </li>
                ))}
              </ul>
            </CardContent>
            <CardFooter className="grid">
              {plan.priceId !== undefined ? (
                <CheckoutButton priceId={plan.priceId} endpoint={endpoint} signInUrl={signInUrl} variant={variant}>
                  {plan.action ?? "Subscribe"}
                </CheckoutButton>
              ) : (
                plan.href !== undefined && (
                  <a className={buttonVariants({ variant })} href={plan.href}>
                    {plan.action ?? "Get started"}
                  </a>
                )
              )}
            </CardFooter>
          </Card>
        );
      })}
    </div>
  );
}
