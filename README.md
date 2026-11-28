# Astraea

Astraea is a browser-based astrology app. It casts a natal chart from a birth date, time and place, then presents it as an interactive wheel with placements, aspects, house cusps, dignities and element/modality balance, plus a current-sky forecast, electional (timing) search, a per-chart journal and a numerology view.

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
npm run worker -- --var RESEND_API_KEY:re_test --var MAIL_FROM:'Astraea <daily@example.com>'
```

## Deploy

Build the app and the Worker bundle into `freebuff-sites-build/`, then deploy that directory's `manifest.json`:

```bash
npm run build:site
```

The Worker needs a D1 database bound as `DB`, and these variables set on the deployment:

| Variable | Default | Purpose |
| --- | --- | --- |
| `RESEND_API_KEY` | _(empty)_ | [Resend](https://resend.com) key. Without it the subscribe form is hidden and the API says mail is not configured. |
| `MAIL_FROM` | `Astraea <daily@astraea.example>` | From address on outgoing mail. |
| `APP_URL` | request origin | Public origin used in confirm and unsubscribe links. |
| `DIGEST_HOUR` | `6` | Hour of the subscriber's local day when the digest may go out. |
| `DIGEST_TOKEN` | _(empty)_ | Bearer secret for `POST /api/digest`. While it is empty that route is closed. |

## Daily digest

`POST /api/digest` sends today's mail to everyone who is due: confirmed, not unsubscribed, not already sent today, and past their local `DIGEST_HOUR`. Call it from a daily scheduler (a cron job, an uptime pinger, anything that can send a header):

```bash
curl -X POST https://your-site/api/digest -H "Authorization: Bearer $DIGEST_TOKEN"
```

- `?dry=1` renders the mail for the first confirmed subscriber and sends nothing.
- `?force=1` ignores the "already sent today" and hour checks.

`GET /api/health` reports whether the database, mail and digest route are wired up.

## Routes

| Route | Does |
| --- | --- |
| `POST /api/subscribe` | Validates the address and profile, stores a pending subscriber, mails a confirm link. Rate limited per client. |
| `GET /api/confirm?t=…` | Confirms the address. |
| `GET /api/unsubscribe?t=…` | Stops the daily mail. |
| `POST /api/digest` | Sends the day's mail; needs `DIGEST_TOKEN`. |
| `GET /api/health` | Reports which parts are configured. |

Journal entries, the saved profile and the chart itself never leave the browser. `data/`, `dist/`, `freebuff-sites-build/`, `.env` and `node_modules/` are ignored by Git.
