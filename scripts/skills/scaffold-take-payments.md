---
name: scaffold-take-payments
description: Take payments in an app hosted on Scaffold through the person's own Stripe account, and act on each payment once. Use when the person asks for checkout, subscriptions, billing or Stripe in their app.
---

# Take payments

The app charges through a Stripe account the person owns. Scaffold links that account to the project, forwards its events to the app and shows its revenue. Stripe pays the person out, and the account stays theirs. Linking one needs the Paid plan.

If the app's pages are React, the buttons are ready-made in `@scaffold-llc/sdk/react`: `<PricingTable />`, `<CheckoutButton />` and `<CustomerPortalButton />`. Each posts to a route of the app's server with the user's access token, and that route opens the Stripe page with the person's key and answers `{ url }`. https://scaffold.llc/docs/ui shows them with the routes' code. If the app uses Tailwind and shadcn/ui, `npx shadcn@latest add https://scaffold.llc/r/pricing-table.json` copies them in as its own editable source instead.

1. Read first. {{app_payments.account_get}} shows whether an account is linked, whether it can charge and pay out, and what Stripe still needs.
2. If none is linked, say you are about to link one, then call {{app_payments.connect_start}}. It answers a setup page. Give the person the link: only they can finish it, in their browser. Read `app_payments.account_get` again once they say they have.
3. The app makes its charges with the person's own Stripe key. Ask them to set it as a secret env var themselves, with `npx @scaffold-llc/sdk env set` in their terminal or in the project's settings, so the key never passes through the chat. Never put it in the code or the upload.
4. Add a `POST /api/stripe/webhook` route to the app. Scaffold forwards the account's Stripe events there, signed as Stripe signs them. Check each one with `verifyWebhook` from `@scaffold-llc/sdk`: pass the raw body, the `Stripe-Signature` header and `SCAFFOLD_STRIPE_WEBHOOK_SECRET`, which the app is given. Read the raw body before any JSON parser does.
5. Give what was paid for only in that route, on the event, never when the browser comes back from checkout. Keep each event's id and skip one you already took, since an event can arrive twice.
6. Deploy as the scaffold-deploy skill says. Then make a test payment and read {{app_payments.webhook_delivery_list}}: the event is there with each try and whether the app took it.
7. If a delivery failed, fix the route and deploy, then offer {{app_payments.webhook_delivery_resend}}. It forwards the event again and cannot be taken back, so ask first.
8. {{app_payments.revenue_get}} shows what the account took over 30 days.
