# Getting the digest into an inbox

A digest that lands in spam is indistinguishable from a product that stopped
working, and a sending domain that keeps hitting dead addresses gets suspended
by the provider. This is the setup that keeps both from happening, plus the
commands to prove each step is actually in place.

Code already shipped: the digest sets `List-Unsubscribe` and
`List-Unsubscribe-Post: List-Unsubscribe=One-Click` (RFC 8058), so a mailbox
provider's own unsubscribe button hits `GET/POST /api/unsubscribe?t=…` and stops
the mail without the reader opening the message. The Resend webhook verifies a
Svix signature and suppresses hard bounces and complaints (see "Webhook" below).

## 1. Use a sending subdomain

Send from `mail.<your-domain>` (for example `daily@mail.cosmoryth.info`), never from
the apex. Transactional mail then has its own reputation: a bad day cannot take
the website's domain down with it.

In Resend: **Domains → Add domain**, enter `mail.<your-domain>`, and copy the
records it shows into DNS. Resend generates the DKIM key for you.

## 2. DNS records to check

| Record | Name | Value | Why |
| --- | --- | --- | --- |
| SPF | `mail.<domain>` TXT | `v=spf1 include:amazonses.com ~all` (use exactly what Resend shows) | Authorises Resend's sending hosts. One SPF record only — a second one breaks both. |
| DKIM | `resend._domainkey.mail.<domain>` TXT | the `p=…` value from Resend | Cryptographic proof the message is yours. |
| DMARC | `_dmarc.<domain>` TXT | `v=DMARC1; p=none; rua=mailto:dmarc@<domain>; adkim=r; aspf=r; pct=100` | Start at `p=none` while you watch the reports, then move to `p=quarantine`. |
| MX (optional) | `mail.<domain>` | Resend's inbound MX, if you want replies | Only needed if the from-address should accept mail. |

Verify from a machine with the real resolver:

```bash
dig +short TXT mail.example.com
dig +short TXT resend._domainkey.mail.example.com
dig +short TXT _dmarc.example.com
```

Resend's dashboard shows the same records as Verified/Not verified; trust that
status over a cached `dig`.

## 3. Webhook (bounce and complaint handling)

1. Resend: **Webhooks → Add**, endpoint
   `https://<site>/api/resend/webhook`, events `email.bounced`,
   `email.complained`, `email.delivered`.
2. Copy the signing secret (it starts with `whsec_`) into the deployment's
   `RESEND_WEBHOOK_SECRET`.
3. The Worker then requires `svix-id`, `svix-timestamp` and `svix-signature` on
   every call and rejects anything older than five minutes. Until that `whsec_`
   secret is set the route stays closed: `DIGEST_TOKEN` is not accepted here, so
   the scheduler's token cannot unsubscribe anyone. Set this secret before
   expecting bounce and complaint handling to work.

A **permanent** bounce or a **complaint** sets `unsubscribed_at` on the row and
stops all future mail. A **transient** bounce is logged and retried on the next
run, because the mailbox may be full today and fine tomorrow.

## 4. List hygiene

- Only confirmed addresses receive the digest (double opt-in is enforced in
  `worker/store.js`).
- Unconfirmed signups are purged after 30 days by the weekly maintenance run.
- Never import a list. A purchased list is the fastest way to a suspension.
- Keep the first send small: a new domain sending hundreds of messages on day
  one looks like a spam run. The paged digest naturally ramps with the list.

## 5. What to watch

`GET /api/metrics` (bearer `METRICS_TOKEN`) reports `confirmed`,
`unsubscribed` and the last send time. The watchdog fails when confirmed
subscribers exist and nothing has been sent for 26 hours.

Provider-side, watch the bounce and complaint rates in Resend. A hard-bounce
rate above ~2% or a complaint rate above ~0.1% means the list is stale or the
signup is attracting the wrong people; stop and clean before sending again.

## 6. Test it end to end

```bash
# Render the mail without sending it
curl -sS -X POST "https://<site>/api/digest?dry=1" \
  -H "Authorization: Bearer $DIGEST_TOKEN" | head -c 600

# Send one page to yourself, with a force flag so the local-hour rule is ignored
curl -sS -X POST "https://<site>/api/digest?force=1&limit=1" \
  -H "Authorization: Bearer $DIGEST_TOKEN"
```

Then check the message headers in a real mailbox: `Authentication-Results`
should show `spf=pass`, `dkim=pass` and `dmarc=pass`.
