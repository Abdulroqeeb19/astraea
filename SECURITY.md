# Security

This is the operating checklist for the deployed Worker. It covers what the code
enforces, what the owner must configure, and what remains outside the app.
`SECURITY-PROGRAM.md` is the fuller threat-logging, ban, allowlist, alert and
rotation guide; this file is the short summary.

## Enforced in the Worker

- **Accounts and ownership.** Accounts are local: an email with a PBKDF2-SHA256
  password, or a six-digit code mailed to that address. An account, and the
  password it carries, is only written after the mailed code has been entered,
  so a sign-up for an address its owner does not control leaves nothing behind
  and such a password can never be used to sign in. Unlocks are read from
  the signed-in account's opaque `sub`, never from a client-supplied id. The
  owner allowlist is matched by exact `sub`. Sessions are random ids in an
  HttpOnly, SameSite=Lax cookie signed with `AUTH_SECRET` and checked against a
  D1 row, so signing out (or deleting the account) ends the session at once.
  Codes expire after ten minutes, die after five wrong tries and are stored as
  an HMAC; a successful one is deleted. A password can be set from a signed-in
  session (changing one needs the password in use), and a forgotten one is
  reset with a mailed code; either action ends every other session. Bank transfer approval requires an owner session and a same-origin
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
  - backup, metrics, digest and the owner repair/purge routes 10–60 per 10
    minutes; every token-bearing route also locks itself for 15 minutes after 10
    bad tokens, whichever address they come from
- **Automatic IP blocking.** Every request is written to `security_events`
  with its address, path, status, user agent, user, country and ASN, and kept
  for 90 days. Honeypot paths, SQL injection, XSS, traversal, scanner agents and
  401/403/404 floods are scored. 30 points inside 10 minutes, or one
  high-confidence signature, moves the address up a ban ladder: 1 hour,
  24 hours, 7 days, permanent. Single addresses and CIDR ranges are supported.
  An allowlist (`OWNER_IPS`, `ALLOW_IPS`, stored ranges and verified Googlebot)
  always wins. The response is a bare 403 with `Retry-After`. The owner can
  search, ban, release, allow, import, set country rules and export an abuse
  file at `GET/POST /api/security/ips`; `SECURITY-PROGRAM.md` has the calls.
  `TURNSTILE_SECRET` adds a challenge for Tor and datacenter addresses on
  state-changing requests; without it they are flagged and rate-limited only.
  A ban can alert the owner through `TELEGRAM_BOT_TOKEN` and
  `TELEGRAM_CHAT_ID`.
- **Failure mode.** Visitor routes and the reputation store fail open: a D1
  error never blocks a reader and never takes the API down. The bearer-token
  routes fail closed instead, answering 503 rather than becoming unlimited,
  because their only credential is a static string. Application limits are a
  per-address speed bump; the edge rules in `infra/rate-limit.json` remain the
  authoritative layer (`EDGE-PROTECTION.md`).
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
2. Set `AUTH_SECRET` to a long random value (32+ characters) and keep it out of
   the repository. Changing it signs everyone out.
3. Create the owner's account, copy the `sub` shown in the account menu, and set
   `OWNER_SUBS` to that exact value. An email or a prefix is not accepted.
4. Generate a long random `DIGEST_TOKEN` and send it only in the scheduler's
   `Authorization: Bearer` header. Rotate it if it has ever been pasted into a
   chat, ticket or shell history.
5. Set `PAYSTACK_SECRET_KEY`; confirm the Paystack dashboard points its webhook
   at `/api/paystack/webhook`.
6. Set the bank details only for an account you control, and keep `OWNER_EMAIL`
   current so claims are seen.
7. Run `npm audit --omit=dev` before each deploy. It is clean at the time of
   writing; treat a new advisory as a release blocker.
8. Open the account menu, then Security, after any suspicious traffic, or read
   `GET /api/security/ips`. Release an address only when the traffic was
   legitimate (for example a shared office network).
9. Take an export before risky changes: `git bundle create astraea.bundle --all`
   plus a source archive. The chat can produce both on request.
10. If a secret leaks, rotate it in Sites secrets and redeploy. Changing
   `DIGEST_TOKEN` also requires updating the scheduler.
11. Set `RECONCILE_TOKEN` and `MAINTENANCE_TOKEN` to different random values.
    They replace the old single `ADMIN_TOKEN`: repair only runs when the caller
    passes `?apply=1`, and deleting rows uses its own secret, so one leak cannot
    do both.
12. Optionally set `BACKUP_IPS` to the comma-separated addresses allowed to
    call `/api/backup`, `/api/owner/reconcile` and `/api/owner/maintenance` with
    a token. Every export and every refusal is logged with its request id and
    source address. Rotate `BACKUP_TOKEN` quarterly and after any staff or
    machine change; an export is never anonymous.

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
  account password and email protected and sign out on shared devices.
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
assistant usage, IP reputation and an append-only `owner_actions` trail (actor,
action, target, time, address) written by every owner route. Chart data and journal entries never leave the
browser. Keep a copy of the source and, for real users, an exported D1 dump. The
repository alone does not contain user rows.
