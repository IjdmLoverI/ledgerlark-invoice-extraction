# Billing

Plans live in `src/lib/plans.ts`:

| Plan     | Price     | Pages / month | Webhook endpoints | Notes                 |
| -------- | --------- | ------------- | ----------------- | --------------------- |
| Free     | $0        | 50            | 1                 | up to 3 people        |
| Pro      | $29/month | 1,000         | 5                 |                       |
| Business | $99/month | 5,000         | 100               | priority in the queue |

## How it fits together

```mermaid
sequenceDiagram
  participant U as Owner
  participant App as Ledgerlark
  participant P as Billing provider (Stripe or fake)
  participant H as receiveBillingWebhook()
  U->>App: Upgrade to Pro
  App->>P: create Checkout session (client_reference_id = workspace)
  P-->>U: hosted checkout page
  U->>P: pay / confirm
  P->>H: checkout.session.completed (signed)
  P->>H: customer.subscription.created (signed)
  H->>App: verify signature, dedupe by event id, ignore stale events, upsert subscription
  App-->>U: quota and plan updated
```

- `src/server/billing/events.ts` is the only place that changes a subscription. It verifies the `Stripe-Signature` header with `Stripe.webhooks.constructEvent`, records every event id in `billing_events` (redeliveries are no-ops), and refuses to apply an event older than the last one it applied (Stripe does not guarantee order). Event timestamps are whole seconds, so on a tie it also refuses what can only be older: a `created` event, anything after a cancellation, and a return to `incomplete`.
- Plans are mapped from the **price** on the subscription item, never from metadata a client could set: the configured `STRIPE_PRICE_*` ids, or any price you tagged with `metadata.plan` (`pro` or `business`) in the Stripe Dashboard. Tag old and yearly prices that way before changing `STRIPE_PRICE_*`. An event for the tracked subscription on a price the app cannot map still updates its status, period and cancellation, and keeps the stored plan, so a cancellation is never lost.
- The billing period comes from the subscription item (`items.data[0].current_period_start/end`), where current Stripe API versions put it.
- `active`, `trialing` and `past_due` keep paid limits (dunning grace); `canceled`, `unpaid` and `incomplete` fall back to Free, and so does a paid period that ended more than three days ago (Stripe's webhook retry window) without a renewal event.
- Quota (`src/server/billing/quota.ts`): every extraction run is metered. An upload reserves its pages, and so does each Reprocess, because a re-run costs the same OCR and LLM work; a run that fails for good gets its own reservation back, never an earlier run's. Re-runs queue behind fresh uploads and are capped at 5 runs per document per period. Paid plans meter by billing period, Free by calendar month (UTC). Uploads over the limit fail with HTTP 402 `quota_exceeded`.

## Demo mode (`BILLING_PROVIDER=fake`)

- **Checkout** opens `/billing/fake-checkout/<id>`, a clearly labelled stand-in for Stripe Checkout that asks for no payment details.
- Confirming builds Stripe-shaped `checkout.session.completed` and `customer.subscription.created` events, signs them with `Stripe.webhooks.generateTestHeaderString` and a per-deployment key derived from `BETTER_AUTH_SECRET`, and passes them in-process to the same `receiveBillingWebhook()` the real `/api/billing/webhook` route uses. Signature verification is not skipped. In this mode the public route answers 404, so nobody outside the server can post billing events.
- **Customer Portal** opens `/billing/fake-portal`, where you can switch plans, cancel at period end, resume, simulate a failed payment (`past_due`) or cancel immediately. Each button sends the event Stripe would send.

## Real Stripe (test mode)

The owner of the deployment does this; nothing here creates accounts.

1. In the Stripe Dashboard (test mode) create a product "Ledgerlark" with two monthly prices: $29 (Pro) and $99 (Business). Copy the price ids, and add the metadata `plan=pro` or `plan=business` to each price.
2. Developers → API keys: copy the test secret key (`sk_test_…`).
3. Developers → Webhooks → Add endpoint: `https://<your-domain>/api/billing/webhook` with events `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`. Copy the signing secret (`whsec_…`).
4. Settings → Billing → Customer portal: enable plan switching between the two prices and cancellation.
5. Set the environment:

   ```env
   BILLING_PROVIDER=stripe
   STRIPE_SECRET_KEY=sk_test_...
   STRIPE_WEBHOOK_SECRET=whsec_...
   STRIPE_PRICE_PRO=price_...
   STRIPE_PRICE_BUSINESS=price_...
   ```

For local testing with real Stripe, forward events with the Stripe CLI (`stripe listen --forward-to localhost:3203/api/billing/webhook`) and use its printed `whsec_…` as `STRIPE_WEBHOOK_SECRET`. The test card `4242 4242 4242 4242` works in Checkout's test mode.
