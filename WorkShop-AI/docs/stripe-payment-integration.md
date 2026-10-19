# Stripe payment integration

Owner of this backend module: Zihao Yan (backend). This page is for whoever
builds the payment screen (web or mobile).

Status: backend done and tested against a Stripe **sandbox (test mode)**
account. Visa and Mastercard both go through Stripe; there is no separate
Mastercard or Visa gateway. No real money moves with `sk_test_` keys. The old
mock payment flow (`POST /bookings/{bookingId}/payments` +
`POST /payments/{paymentId}/confirm`) still exists for tests and offline demos.

## The rule that matters most

**Card numbers never touch our backend.** The frontend collects the card with
Stripe's own UI component (Stripe Elements / Payment Element on web, Stripe
React Native SDK on mobile). That component sends the card straight to Stripe.
Our backend only creates the payment and reads the result back from Stripe.
Do not build our own card number / CVC inputs and do not POST card details to
`/api/v1/...`.

## Flow

```
Customer taps "Pay"
  1. POST /api/v1/bookings/{bookingId}/payments/stripe         (our backend)
       <- payment.id, stripe.clientSecret, stripe.publishableKey
  2. Show Stripe Payment Element with clientSecret + publishableKey
     stripe.confirmPayment(...)                                  (Stripe, browser -> Stripe)
  3. POST /api/v1/payments/{paymentId}/stripe/sync               (our backend)
       <- payment.status: succeeded | failed | pending
  4. Show success / failure screen based on payment.status
```

Step 3 is required: it is how our database learns the result (unless a webhook
is configured, see below). Calling it more than once is safe.

## Endpoints

All need `Authorization: Bearer <accessToken>` except the webhook. Full schemas
are in Swagger (`/api-docs`, tag **Payments**).

### 1. Start a payment

`POST /api/v1/bookings/{bookingId}/payments/stripe` — body `{}` or empty.
Only the booking's customer (role `customer`) can call it.

`201` response:

```json
{
  "payment": {
    "id": "c3f0...-uuid",
    "bookingId": "fa7d...-uuid",
    "processor": "stripe",
    "externalPaymentId": "pi_3Q...",
    "amountMinor": 13500,
    "currency": "AUD",
    "status": "pending"
  },
  "stripe": {
    "paymentIntentId": "pi_3Q...",
    "status": "requires_payment_method",
    "clientSecret": "pi_3Q..._secret_...",
    "publishableKey": "pk_test_..."
  }
}
```

- `amountMinor` is in cents: `13500` = A$135.00. The amount always comes from
  the booking; the frontend never sends an amount.
- Use `stripe.publishableKey` from this response to initialise Stripe.js, so
  the frontend needs no Stripe key in its own `.env`.
- `clientSecret` is only for Stripe.js. Do not log it or store it.

### 2. Sync the result

`POST /api/v1/payments/{paymentId}/stripe/sync` — no body.

`200` response:

```json
{
  "payment": { "id": "...", "status": "succeeded", "paidAt": "2026-10-11T10:01:00.000Z" },
  "stripe": {
    "paymentIntentId": "pi_3Q...",
    "status": "succeeded",
    "card": { "brand": "mastercard", "last4": "4444", "expMonth": 12, "expYear": 2034 },
    "decline": null
  }
}
```

| `payment.status` | Show the user |
| --- | --- |
| `succeeded` | Payment successful. Optionally "Paid with Mastercard •••• 4444" from `stripe.card`. |
| `failed` | Payment failed; `stripe.decline.message` is a readable reason. Let them try again with another card (same `paymentId`, same `clientSecret`). |
| `pending` | Still processing; call sync again after a couple of seconds. |

On `succeeded` the backend also sends a `payment_succeeded` notification to
both the customer and the provider, so the frontend does not need to.

### 3. Test-card shortcut (demo / Swagger only)

`POST /api/v1/payments/{paymentId}/stripe/test-confirm`

```json
{ "card": "visa" }        // or "mastercard" or "declined"
```

Pays with a Stripe test card from the server, so the whole flow can be shown
without any card UI. Only works with a `sk_test_` key (403
`STRIPE_TEST_MODE_ONLY` otherwise). **Do not use this from the real payment
screen**; it exists for demos and backend testing.

### 4. Refund

`POST /api/v1/payments/{paymentId}/stripe/refund`

```json
{ "reason": "requested_by_customer" }   // optional; or "duplicate" / "fraudulent"
```

Full refund of a paid booking back to the original card. Rules:

- **Cancel the booking first**: `PATCH /api/v1/bookings/{bookingId}` with
  `{ "status": "cancelled" }`. That call applies the 24h cancellation cutoff,
  so a refund is only possible when cancelling was allowed. Then call refund.
  (Admins can refund without cancelling.)
- Allowed for the booking's customer, its provider, or an admin.
- Only a `succeeded` payment can be refunded, once. Partial refunds are not
  supported.
- On success `payment.status` becomes `refunded`, and both sides get a
  `payment_refunded` notification. Calling it twice never refunds twice.

Response:

```json
{
  "payment": { "id": "...", "status": "refunded", "amountMinor": 13500, "currency": "TRY", "...": "..." },
  "refund": { "id": "re_...", "status": "succeeded", "amountMinor": 13500, "currency": "TRY", "reason": "requested_by_customer" }
}
```

Suggested UI: on a paid booking show **Cancel & refund**, which calls the
cancel endpoint and then the refund endpoint, and shows "Refunded" when the
second call returns. In the Stripe Dashboard (test mode) the payment then shows
as Refunded.

### Webhook (optional)

`POST /api/v1/payments/stripe/webhook` is called by Stripe, not by the app. It
only works when `STRIPE_WEBHOOK_SECRET` is set. Without it, the sync call in
step 3 of the flow is enough.

## Errors

| Status / code | Meaning | Frontend action |
| --- | --- | --- |
| 403 `FORBIDDEN` | Not this booking's customer | Should not happen from the UI |
| 404 `BOOKING_NOT_FOUND` / `PAYMENT_NOT_FOUND` | Wrong id or not yours | Go back |
| 409 `BOOKING_ALREADY_PAID` | Booking was already paid | Show "already paid", refresh booking |
| 409 `BOOKING_CANCELLED` | Booking is cancelled | Hide the pay button for cancelled bookings |
| 409 `BOOKING_NOT_CANCELLED` | Refund called before the booking was cancelled | Cancel the booking first, then refund |
| 409 `PAYMENT_ALREADY_REFUNDED` | Already refunded | Show "Refunded", refresh |
| 409 `PAYMENT_NOT_REFUNDABLE` | Payment is not `succeeded` (pending/failed) | Nothing to refund; hide the button |
| 502 (shown as `INTERNAL_SERVER_ERROR`) | Stripe rejected the request | "Payment service unavailable, try again" |
| 503 (shown as `INTERNAL_SERVER_ERROR`) | Stripe not configured on this backend | Developer setup issue, see below |

5xx details are hidden from the response by the global error handler; the real
reason is in `docker compose logs api`.

## Web example (React)

Packages (frontend team decides whether to add them):

```bash
npm install @stripe/stripe-js @stripe/react-stripe-js
```

```tsx
import { loadStripe } from '@stripe/stripe-js';
import { Elements, PaymentElement, useStripe, useElements } from '@stripe/react-stripe-js';

// 1. Start the payment (backend)
const { payment, stripe: s } = await apiRequest(`/bookings/${bookingId}/payments/stripe`, {
  method: 'POST',
  body: JSON.stringify({}),
});
const stripePromise = loadStripe(s.publishableKey);

// 2. Render
<Elements stripe={stripePromise} options={{ clientSecret: s.clientSecret }}>
  <PayForm paymentId={payment.id} />
</Elements>

function PayForm({ paymentId }: { paymentId: string }) {
  const stripe = useStripe();
  const elements = useElements();
  const onPay = async () => {
    if (!stripe || !elements) return;
    // Cards need no redirect; 'if_required' keeps the user on our page.
    const { error } = await stripe.confirmPayment({ elements, redirect: 'if_required' });
    // 3. Always sync, success or not, so our database matches Stripe.
    const result = await apiRequest(`/payments/${paymentId}/stripe/sync`, { method: 'POST' });
    if (result.payment.status === 'succeeded') { /* success screen */ }
    else { /* show error?.message or result.stripe.decline?.message */ }
  };
  return <><PaymentElement /><button onClick={onPay}>Pay</button></>;
}
```

Mobile (Expo) would use `@stripe/stripe-react-native` with the same
`clientSecret` + `publishableKey` and the same sync call.

## Test cards (sandbox)

Any future expiry date (e.g. 12/34), any 3-digit CVC, any postcode.

| Card | Number | Result |
| --- | --- | --- |
| Visa | 4242 4242 4242 4242 | succeeds |
| Mastercard | 5555 5555 5555 4444 | succeeds |
| Declined | 4000 0000 0000 0002 | declined (`generic_decline`) |

## Local setup

1. `cd backend && npm install` (adds the `stripe` package).
2. In `backend/.env` add the sandbox keys from Stripe Dashboard -> Developers ->
   API keys (make sure the dashboard is in test/sandbox mode). Ask the backend
   owner for them; never commit them or paste them in chat.
   ```
   STRIPE_SECRET_KEY=sk_test_...
   STRIPE_PUBLISHABLE_KEY=pk_test_...
   ```
3. `docker compose up -d --build`.

Without `STRIPE_SECRET_KEY` the Stripe endpoints return 503 and everything else
keeps working.

## Files

| Area | File |
| --- | --- |
| Routes | `backend/src/routes/stripe-payment.routes.js` (webhook is registered in `src/app.js` before the JSON parser) |
| Service (flow, status mapping, notifications) | `backend/src/services/stripe-payment.service.js` |
| Stripe SDK client | `backend/src/services/stripe-client.service.js` |
| SQL | `backend/src/repositories/stripe-payment.repository.js` |
| Config | `backend/src/config/env.js` (`getStripeConfig`) |
| Tests | `backend/tests/stripe-payment.unit.test.js` |

No migration: Stripe payments use the existing `payments` table with
`processor = 'stripe'` and the PaymentIntent id in `external_payment_id`.
