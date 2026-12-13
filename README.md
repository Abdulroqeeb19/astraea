# Cosmoryth

Cosmoryth is a browser-based astrology app. It casts a natal chart from a birth date, time and place, then presents it as an interactive wheel with placements, aspects, house cusps, dignities and element/modality balance, plus a current-sky forecast, electional (timing) search, a per-chart journal and a numerology view.

Charts are computed entirely in the browser with [astronomy-engine](https://github.com/cosinekitty/astronomy); no account is needed to use the app. One small Worker serves the built app and the optional daily-email digest: subscribers live in D1, mail goes out through Resend, and the digest is triggered by a scheduler calling one token-guarded route.

## Install

```bash
npm ci
```

## Run locally

The app on its own, with hot reload:

```bash
npm run dev          # http://localhost:3000
```

The full stack, API included (Vite proxies `/api` to it):

```bash
npm run build        # the Worker serves the built app
npm run worker       # wrangler dev on http://127.0.0.1:8787, local D1
```

Give it mail credentials to exercise the subscribe flow:

```bash
npm run worker -- --var RESEND_API_KEY:re_test --var MAIL_FROM:'Cosmoryth <daily@example.com>'
```

## Deploy

Build the app and the Worker bundle into `freebuff-sites-build/`, then deploy that directory's `manifest.json`:

```bash
npm run build:site
```

The Worker needs a D1 database bound as `DB`, and these variables set on the deployment:

| Variable | Default | Purpose |
| --- | --- | --- |
| `AUTH_SECRET` | _(empty)_ | Long random secret (32+ characters) that signs the account session cookie. Without it the site runs signed out and `/auth/signin` says accounts are closed. |
| `RESEND_API_KEY` | _(empty)_ | [Resend](https://resend.com) key. Without it the subscribe form is hidden, the API says mail is not configured, and one-time sign-in codes cannot be sent. |
| `MAIL_FROM` | `Cosmoryth <daily@mail.cosmoryth.info>` | From address on outgoing mail. |
| `APP_URL` | request origin | Public origin: every canonical, `og:url`, JSON-LD id, sitemap, robots, feed, `llms.txt`, OpenAPI server, mailed link, and the app shell rewrite. Set it to the domain when the site answers on one, with or without `https://`, apex or www. Without it the request's own host is used, exactly as it arrived. It is also the origin a sign-in form post is trusted from, alongside the host that served the page. |
| `DIGEST_HOUR` | `6` | Hour of the subscriber's local day when the digest may go out. |
| `DIGEST_TOKEN` | _(empty)_ | Bearer secret for `POST /api/digest`. While it is empty that route is closed. The endpoint sends one page per call and answers with `nextCursor`/`done`; `.github/workflows/digest.yml` walks the pages. |
| `METRICS_TOKEN` | _(empty)_ | Bearer secret for `GET /api/metrics`, the counts the watchdog reads. Without it only the signed-in owner can open that route. |
| `RECONCILE_TOKEN` | _(empty)_ | Bearer secret for `POST /api/owner/reconcile`, the weekly ledger-vs-orders check. It only reports unless `?apply=1` is passed, so the scheduled repair is an explicit act. Without it only the signed-in owner can run it. |
| `MAINTENANCE_TOKEN` | _(empty)_ | Bearer secret for `POST /api/owner/maintenance`, the purge of unconfirmed signups. Kept separate from `RECONCILE_TOKEN` so a leak of one cannot both grant unlocks and delete rows. Without it only the signed-in owner can run it. |
| `PURGE_UNCONFIRMED_DAYS` | `30` | How long an unconfirmed signup is kept before the weekly maintenance run deletes it. |
| `LOG_LEVEL` | `info` | Minimum level for the structured JSON logs (`debug`, `info`, `warn`, `error`). Every API answer carries an `x-request-id` that matches its log line. |
| `BACKUP_TOKEN` | _(empty)_ | Bearer secret for `GET /api/backup`, the daily D1 export. While it is empty that route is closed. See [BACKUP.md](BACKUP.md) for the schedule and the restore procedure. |
| `BACKUP_IPS` | _(empty)_ | Comma-separated addresses allowed to call `/api/backup`, `/api/owner/reconcile` and `/api/owner/maintenance` with a token. Unset means "not pinned". Every export and refusal is logged with its request id and source address. |
| `PAYSTACK_SECRET_KEY` | _(empty)_ | Paystack secret. Without it the paid views offer no checkout. Card, bank transfer and USSD are opened by default; narrow them with `PAYSTACK_CHANNELS`. |
| `OWNER_SUBS` | _(empty)_ | Comma-separated Cosmoryth account ids (`sub`, shown in the account menu) that own every feature and may approve bank transfers. Ownership is by account id only, never by email. |
| `OWNER_EMAIL` | _(empty)_ | Where the owner is mailed when a bank transfer claim is filed. Needs `RESEND_API_KEY`; several addresses can be comma-separated. |
| `BANK_NAME`, `BANK_ACCOUNT_NAME`, `BANK_ACCOUNT_NUMBER` | _(empty)_ | The deployment's own African bank account. Set all three to offer direct bank transfer on the paywall; `BANK_TRANSFER_NOTE` adds a line of payment instructions. |
| `PRICE_ANALYSIS`, `PRICE_VOCATION`, `PRICE_ELECTION` | built-in prices | One-time prices in kobo (NGN minor units). |
| `OPENAI_API_KEY` | _(empty)_ | Freebuff API key ([freebuff.com/account/api](https://freebuff.com/account/api)) for the assistant. Without it the Ask button says the assistant is not switched on. |
| `ASSISTANT_MODEL` | `deepseek-v4.1-flash` | Model for the assistant, limited to the allowlist in `worker/assistant.js`. |
| `ASSISTANT_DAILY_LIMIT` | `200` | Answers per UTC day across every visitor, counted in D1. The per-visitor limit (25 an hour) still applies; this is the backstop that survives a crowd with fresh IPs. |
| `INDEXNOW_KEY` | _(empty)_ | IndexNow key. When set, the Worker serves it at `/<key>.txt` for domain verification. Until it is set that route returns 404 and `scripts/indexnow.mjs` refuses to run. |

## Review mode

`REVIEW_FREE_ACCESS` opens every paid view to every visitor while the site is
reviewed. It defaults to off: a deploy without the variable keeps the paywall
closed. To close review mode, remove `REVIEW_FREE_ACCESS` from the deployment
settings and deploy again; the paywall returns.

## Search and AI visibility

The public pages are rendered by the Worker from the same ephemeris modules the
app uses, so a crawler that never runs JavaScript still gets the whole page.
`SEO.md` has the audit that came first, the route inventory, the keyword map,
the validation checklist and the 90-day roadmap.

What is generated, and where it lives:

- `worker/seo/config.js` holds the site identity and the single editable list of
  crawlers allowed in `robots.txt` (Googlebot, Bingbot, OAI-SearchBot, GPTBot,
  PerplexityBot, ClaudeBot, Google-Extended and others).
- `/sitemap.xml`, `/robots.txt`, `/llms.txt` and `/feed.xml` are generated from
  that config, so a new page cannot be missing from one of them.
- `/api/sky/today` is a public, non-personal JSON snapshot of the sky, described
  by `/api/openapi.json`. `/api/health` stays available for monitoring.
- `/` is still the app. It gained Open Graph tags, `Organization`, `WebSite` and
  `WebApplication` JSON-LD, font preloads and a footer of ordinary links, because
  a single page app otherwise gives a crawler no path into the site.

Tell IndexNow (Bing and others) that the site changed after a deploy:

```bash
INDEXNOW_KEY=<your key> node scripts/indexnow.mjs --dry   # list the URLs only
INDEXNOW_KEY=<your key> node scripts/indexnow.mjs         # submit them
```

The script reads the live sitemap and verifies the key file before submitting.

## Security

`SECURITY.md` is the operating checklist. In short: every response carries
security headers and HTML gets a same-origin Content-Security-Policy; JSON and
webhook bodies are capped; the routes that cost money have durable per-address
rate limits in D1; and repeated hostile answers (401/403/404/405/413/429, bad
webhook signatures) add strikes against the caller's IP. 30 strikes in 10
minutes block that address for 24 hours. The owner sees blocked addresses in
the account menu (Security) and can release one there; the same data and
release action are available at `GET`/`POST /api/security/ips`.

Run the dependency audit before deploying:

```bash
npm audit --omit=dev
```

Application-level blocking reduces abuse and spend, but it is not an edge
firewall. For volumetric traffic, add Cloudflare WAF rules and rate limiting in
the Cloudflare dashboard; `EDGE-PROTECTION.md` has the concrete rules,
thresholds and lockout-safe test procedure for both the Free and Pro plans.

## Accuracy harness

`tests/ephemeris.test.mjs` compares the app's numbers with reference ephemeris values at six instants (J2000, a 1985 birth in Paris, a 2026 sky over New York, Apollo 11's launch window, Reykjavik, and Tromso above the polar circle). It checks the ten planets, the retrograde flags, the Ascendant, the Midheaven and all twelve cusps, and runs as part of `npm test` in well under a second.

Tolerances are stated in the test: 60 arcseconds for planetary longitude and 30 arcseconds for angles and cusps. Measured disagreement against the reference is under 20" and 10" respectively, so the limits catch a change in the math without failing on library updates.

The reference values live in `tests/fixtures/ephemeris-reference.json` and come from the Swiss Ephemeris, an implementation independent of astronomy-engine. Regenerate them with:

```bash
npm run fixture:ephemeris                     # rewrite the fixture
node scripts/make-ephemeris-fixture.mjs --check-horizons   # cross-check it against JPL Horizons
```

Chiron and Lilith are outside the harness: they are propagated from orbital elements and a mean-apogee series rather than a planetary ephemeris, so there is no like-for-like reference value.

## Daily digest

`POST /api/digest` sends today's mail to everyone who is due: confirmed, not unsubscribed, not already sent today, and past their local `DIGEST_HOUR`. Call it from a daily scheduler (a cron job, an uptime pinger, anything that can send a header):

```bash
curl -X POST https://your-site/api/digest -H "Authorization: Bearer $DIGEST_TOKEN"
```

- `?dry=1` renders the mail for the first confirmed subscriber and sends nothing.
- `?force=1` ignores the "already sent today" and hour checks.

`GET /api/health` reports that the site is up and whether mail is configured. `GET /api/health/full` adds the database, digest, payments, auth, backup, bank and assistant flags for the owner or a `METRICS_TOKEN` bearer.

## Routes

| Route | Does |
| --- | --- |
| `POST /api/subscribe` | Validates the address and profile, stores a pending subscriber, mails a confirm link. Rate limited per client. |
| `GET /api/confirm?t=<token>` | Confirms the address. |
| `GET /api/unsubscribe?t=<token>` | Renders one confirmation button; nothing changes on this request, so a mail scanner cannot unsubscribe a reader. |
| `POST /api/unsubscribe` | Stops the daily mail. Same route, token in the body or the URL; a mail client's one-click POST from an address it was sent to works, a cross-site form post is refused. |
| `POST /api/digest` | Sends the day's mail; needs `DIGEST_TOKEN`. |
| `GET /api/health` | Public: `ok` and whether mail is configured. |
| `GET /api/health/full` | Owner or `METRICS_TOKEN`: all the configuration flags. |
| `GET /api/sky/today` | Public, non-personal snapshot of the sky: ten bodies, lunar state, retrogrades. 60 requests per 10 minutes per address. |
| `GET /api/openapi.json` | OpenAPI 3.1 description of the public routes. |
| `GET /astrology` and the pages under `SEO.md` | Server-rendered public pages: hub, natal chart, horoscopes, ephemeris, forecast, numerology, digest, trust pages. |
| `GET /sitemap.xml`, `/robots.txt`, `/llms.txt`, `/feed.xml` | Generated from `worker/seo/config.js` and the computed sky. |
| `GET /api/owner/paystack` | Owner only. Asks Paystack for the newest transaction with the configured secret key, so `{"key":"accepted"}` proves the key works and a 502 means it is revoked or wrong. Read-only; `/api/health` cannot tell you this. |
| `GET /api/owner/payments` | Owner only. Recent orders with the number of unlocks each still holds. Curl-only: no screen in the app calls it. |
| `POST /api/paystack/refund` | Owner only. Reverses a charge at Paystack; the webhook is what revokes the unlock. Curl-only: no screen in the app calls it. |
| `GET /api/security/ips` | Owner only. Lists unexpired IP blocks and the strike policy. |
| `POST /api/security/ips` | Owner only. `{"action":"block","ip":"...","minutes":...}` or `{"action":"unblock","ip":"..."}`. |

### Machine routes (token or owner, no UI)

| Route | Auth | Does |
| --- | --- | --- |
| `POST /api/owner/reconcile` | Owner or `RECONCILE_TOKEN` | Compares the ledger with the orders; reports only unless `?apply=1`. |
| `POST /api/owner/maintenance` | Owner or `MAINTENANCE_TOKEN` | Purges unconfirmed signups older than `PURGE_UNCONFIRMED_DAYS`. |
| `GET /api/metrics` | Owner or `METRICS_TOKEN` | Counts the watchdog reads. |
| `GET /api/backup` | Owner or `BACKUP_TOKEN` | Daily D1 export. Closed while `BACKUP_TOKEN` is empty. |
| `GET /api/health/full` | Owner or `METRICS_TOKEN` | All configuration flags. |

Journal entries, the saved profile and the chart itself never leave the browser. `data/`, `dist/`, `freebuff-sites-build/`, `.env` and `node_modules/` are ignored by Git.
