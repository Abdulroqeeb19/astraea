# Payments security

## Paystack

### Merchant name on the hosted checkout page
The name and logo shown on Paystack's hosted checkout page come from the
Paystack dashboard, not from this codebase. Changing the reference prefix
(`COSMORYTH-...`) in `worker/paystack.js` only changes the transaction
reference, not the merchant name.

To change the merchant name shown to customers:

1. Log in to the [Paystack Dashboard](https://dashboard.paystack.com).
2. Go to **Settings → Compliance**.
3. Under your business name, click **Change trading name**.
4. Enter **Cosmoryth** and a reason for the change.
5. Review and click **Save and submit**.
6. Wait for approval (usually under 24 hours). Your account stays active
   during review.

To change the logo, upload a new one in the same Compliance section.

### Payment processing
- Initialization is server-side only (`worker/api.js` `initializeUnlock`); amount and currency come from `amountFor()` and never from client input.
- Verification uses Paystack's verify endpoint (`worker/paystack.js` `verifyPayment`) and checks status, amount (kobo), currency and reference before granting value. The callback page is untrusted.
- Webhook `/api/paystack/webhook` verifies `x-paystack-signature` (HMAC-SHA512 over the raw body), optional IP allowlist (`PAYSTACK_IPS`), rejects replays via `webhook_events`, and processes idempotently.
- States handled: `charge.success`, `refund.processed` (partial/full), `charge.failed`, `charge.dispute.*`.
- No card data is stored; popup/redirect only.

## Local bank gateway
- Unique claim per order via `bank_transfers` (unique `transfer_ref`), owner approval required.
- Screenshots or "I have paid" claims are never proof; only owner approval grants value.
- Mismatches (under/over/late/duplicate/expired) go to the manual review queue (pending claims) and are reconciled by the owner.

## Integrity
- Row-level uniqueness (`paystack_orders.reference` PK, `chart_unlocks` PK) prevents double grants.
- Append-only `payment_ledger` records provider, reference, amount, currency, status and raw event hash.
- Daily reconciliation via `/api/owner/reconcile` and `.github/workflows/reconcile.yml`.

## Headers
- CSP in `worker/index.js` allows only `https://js.paystack.co` scripts and `https://api.paystack.co` connections.

## Go-live checklist
- [ ] Swap test keys for live keys (`PAYSTACK_SECRET_KEY`, `PAYSTACK_PUBLIC_KEY`).
- [ ] Set `PAYSTACK_IPS` to Paystack's published egress IPs.
- [ ] Confirm webhook URL in Paystack dashboard points to `/api/paystack/webhook`.
- [ ] Confirm the merchant/trading name on the hosted checkout page reads Cosmoryth (changed in Settings → Compliance → Change trading name).
- [ ] Verify one small real payment end to end, including reconciliation.
- [ ] Confirm `RECONCILE_TOKEN` and `MAINTENANCE_TOKEN` secrets exist.
- [ ] Confirm alerts (`TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`) fire on a test signature failure.