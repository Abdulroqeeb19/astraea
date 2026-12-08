# What Cosmoryth costs, and the limits that keep it boring

The bill has four parts: Cloudflare (Worker + D1), Resend (mail), Paystack
(transaction fees) and the Freebuff model API (assistant). Each has a limit in
code or in a workflow, so a bad day is a throttled feature rather than a
surprise invoice.

## The guardrails that already exist

| Limit | Where | What happens at the limit |
| --- | --- | --- |
| 25 subscriptions per digest page (max 200) | `DIGEST_PAGE` / `DIGEST_MAX_PAGE` in `worker/api.js` | One invocation sends a bounded batch; the scheduler walks pages. |
| 60 pages per scheduler run | `.github/workflows/digest.yml` | The run fails loudly instead of looping. |
| 6 subscribes / 10 min per address | `ENDPOINT_LIMITS` | 429, and repeated hits block the address for hours. |
| 20 assistant questions / hour per address | `worker/api.js` | 429. |
| `ASSISTANT_DAILY_LIMIT` (default 200) answers per UTC day, all visitors | `worker/assistant.js` + D1 | The assistant refuses until the next UTC day. This is the real spend cap. |
| 40 API requests / 10 s per address at the edge | `infra/rate-limit.json` | Cloudflare blocks at the edge, so no Worker invocation is billed. |
| 30-day purge of unconfirmed signups | weekly maintenance run | Fewer rows, fewer sends, no dead addresses. |
| One page per digest run per subscriber | `lastSent` check | Nobody gets the same day twice, so retries cannot double-bill. |

## Rough monthly cost at a few hundred subscribers

These are order-of-magnitude figures, not quotes; check the providers' current
pricing before promising anything.

- **Cloudflare** — Workers paid plan (needed for more than 100k requests/day),
  D1 rows read/written. A few hundred subscribers and a few thousand page views
  sit far inside the included allowance. Time Travel and D1 backups are included.
- **Resend** — one email per subscriber per day. 300 subscribers is ~9,000
  emails a month, which is inside the paid tier's first step. This is the line
  item that grows with the list, and the only one that grows fast.
- **Paystack** — a percentage plus a flat fee per successful charge. One-time
  unlocks, so revenue arrives before the fee matters; refunds reverse the fee
  according to Paystack's terms.
- **Freebuff API** — only the assistant spends here. At 200 answers/day worst
  case, the cap is the budget; typical weeks are far below it.

## The alerts to set (and why each one)

1. **Cloudflare budget alert** at 50% and 90% of the expected monthly spend.
   Catches a scraper before it catches you.
2. **Resend usage alert** at 70% of the plan's monthly email allowance. A digest
   loop (a page cursor bug) shows up here first.
3. **`/api/metrics` failed-in-last-day** — the watchdog already fails when the
   digest goes stale; a rising `failedInLastDay` means the provider is rejecting
   sends, which is a deliverability problem before it is a cost problem.
4. **Assistant daily cap hit** — watch `assistant_usage` in D1; a day that hits
   the cap every day is a day the feature should be priced or narrowed.

## What is deliberately not built

- No per-customer spend dashboard: the four numbers above are enough for a
  one-person operation, and a dashboard nobody reads is not a control.
- No auto-scaling of the assistant cap: raising it is a decision, not a reflex.
- No retry storm: every retry has a timeout, jittered backoff and a small attempt
  count (`worker/mail.js`, `worker/paystack.js`, `worker/assistant.js`).
