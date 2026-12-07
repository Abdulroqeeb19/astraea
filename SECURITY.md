# Security

This is the operating checklist for the deployed Worker. It covers what the code
enforces, what the owner must configure, and what remains outside the app.

## Enforced in the Worker

- **Accounts and ownership.** Unlocks are read from the signed-in Freebuff user
  (`sub`), never from a client-supplied id. The owner allowlist is matched by
  exact `sub`. Bank transfer approval requires an owner session and a same-origin
  request, and writes the same unlock row a Paystack payment writes.
- **Same-origin mutations.** Checkout, transfer claims, decisions, the assistant
  and owner security actions refuse a request whose `Origin` is not the
  deployment. `GET` routes read only what the session already allows.
- **Payments.** Paystack webhooks must carry a valid HMAC-SHA512 signature of
  the raw body. References are recorded once and grants are idempotent, so a
  replay cannot double-grant or double-charge. The amount and metadata are
  checked against the server's price and the signed-in buyer.
- **Input limits.** JSON bodies are capped at 16 KiB before any route runs,
  Paystack webhooks at 64 KiB. Emails, names, notes, references, questions,
  history, chart facts and chart keys are trimmed and bounded. SQL is always
  parameterised.
- **Durable rate limits.** Per-address fixed windows in D1 front the routes that
  cost money or invite guessing:
  - subscribe 6 per 10 minutes
  - confirm and unsubscribe 60 per 10 minutes
  - transfer claims 6 per hour
  - Paystack initialize 10 per hour, verify 30 per 10 minutes
  - assistant 20 per hour, plus the existing shared daily budget
- **Automatic IP blocking.** Authentication failures, origin refusals, unknown
  endpoints, wrong methods, oversized bodies, rate-limit hits and bad webhook
  signatures add strikes to the caller's `cf-connecting-ip`. 30 strikes inside
  10 minutes blocks that address for 24 hours; further strikes extend it. The
  owner sees the list under Security in the account menu and can release an
  address from there; the same data and release action are available at
  `GET/POST /api/security/ips`.
- **Failure mode.** The reputation store fails open: a D1 error never blocks a
  normal visitor and never takes the API down.
- **Response headers.** Every response has `X-Content-Type-Options: nosniff`,
  `Referrer-Policy: strict-origin-when-cross-origin` and a restrictive
  `Permissions-Policy`; HTTPS responses add HSTS. HTML also gets a
  Content-Security-Policy limited to this origin, with inline styles allowed
  because the design uses style attributes. Cloudflare's injected analytics
  beacon is blocked by that policy.
- **Secrets.** Keys are read from the deployment environment, never sent to the
  browser, never written into the repository, and never echoed in logs.
- **Health disclosure.** `GET /api/health` is public and answers only `{ ok,
  mail }`. The remaining deployment flags are behind `/api/health/full`, which
  needs the owner session or a `METRICS_TOKEN` bearer token.

## Owner setup checklist

1. Set `APP_URL` to the exact public origin. It is used for mailed links, for
the same-origin check, and for every canonical, sitemap, feed and `llms.txt`
URL. When the site moves to a custom domain, change this one value.
2. Set `OWNER_SUBS` to the owner's Freebuff `sub`. Keep it exact; an email or a
   prefix is not accepted.
3. Generate a long random `DIGEST_TOKEN` and send it only in the scheduler's
   `Authorization: Bearer` header. Rotate it if it has ever been pasted into a
   chat, ticket or shell history.
4. Set `PAYSTACK_SECRET_KEY`; confirm the Paystack dashboard points its webhook
   at `/api/paystack/webhook`.
5. Set the bank details only for an account you control, and keep `OWNER_EMAIL`
   current so claims are seen.
6. Run `npm audit --omit=dev` before each deploy. It is clean at the time of
   writing; treat a new advisory as a release blocker.
7. Open the account menu, then Security, after any suspicious traffic, or read
   `GET /api/security/ips`. Release an address only when the traffic was
   legitimate (for example a shared office network).
8. Take an export before risky changes: `git bundle create astraea.bundle --all`
   plus a source archive. The chat can produce both on request.
9. If a secret leaks, rotate it in Sites secrets and redeploy. Changing
   `DIGEST_TOKEN` also requires updating the scheduler.

## Attacks the app cannot stop by itself

- **Edge flooding.** Application blocking happens after a request reaches the
  Worker. It reduces abuse and spend but cannot absorb a volumetric attack.
  Cloudflare's own WAF, managed rules and rate limiting are the layer for that.
  `EDGE-PROTECTION.md` has the rule expressions, thresholds, plan limits and the
  staged test procedure. The rules live in the Cloudflare dashboard, not in this
  repository, and only apply to a hostname in a zone the owner controls.
- **A determined attacker rotating addresses.** 30 strikes reset per window and
  per address. The assistant's shared daily cap is the backstop for spend.
- **Compromised owner session.** The owner can approve transfers; keep the
  Freebuff account protected and sign out on shared devices.
- **Third-party outages.** Resend, Paystack and the Freebuff API are trusted
  dependencies. Failures are reported, not hidden, and a failed mail send never
  loses a transfer claim.

## Incident response

1. Block the address: `POST /api/security/ips` with
   `{"action":"block","ip":"203.0.113.9","minutes":1440,"reason":"..."}` while
   signed in as the owner.
2. If spend is at risk, lower `ASSISTANT_DAILY_LIMIT` and redeploy, or unset
   `OPENAI_API_KEY` to switch the assistant off entirely.
3. If payments are at risk, unset `PAYSTACK_SECRET_KEY` to close checkout.
4. Rotate the secret that may have leaked. Deploy again.
5. Read the Worker logs for `security` lines; they name the failed lookup or
   strike that could not be stored, never a secret.
6. Export the repository and database schema after the incident.

## Data and backups

The D1 database holds subscribers, unlocks, transfer claims, Paystack references,
assistant usage and IP reputation. Chart data and journal entries never leave the
browser. Keep a copy of the source and, for real users, an exported D1 dump. The
repository alone does not contain user rows.
