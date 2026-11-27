# Astraea

Astraea is a browser-based astrology app. It casts a natal chart from a birth date, time and place, then presents it as an interactive wheel with placements, aspects, house cusps, dignities and element/modality balance, plus a current-sky forecast, electional (timing) search, a per-chart journal and a numerology view.

Charts are computed entirely in the browser with [astronomy-engine](https://github.com/cosinekitty/astronomy); no account is needed to use the app. A small Node service backs the optional daily-email digest: it stores subscribers, sends confirm/unsubscribe links and mails each subscriber a summary of the day's sky.

## Install

```bash
npm ci
```

Copy the environment file and adjust it:

```bash
cp .env.example .env
```

## Run locally

Run the API service and the Vite dev server in two terminals:

```bash
npm run server   # API on http://127.0.0.1:8787
npm run dev      # app on http://localhost:3000
```

Vite proxies `/api` to the service on port 8787, so open <http://localhost:3000>.

To run the built version instead, build once and let the service serve `dist/`:

```bash
npm run build
npm run server   # serves the app and the API from the same port
```

The daily digest can be triggered manually:

```bash
npm run digest:dry   # render without sending
npm run digest       # send to confirmed subscribers
```

## Environment variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `8787` | Port the API/static service listens on. |
| `DATA_DIR` | `data` | Where the subscriber database and mail outbox are written. |
| `APP_URL` | `http://localhost:3000` | Public origin used in confirm and unsubscribe links. |
| `RESEND_API_KEY` | _(empty)_ | [Resend](https://resend.com) key for sending mail. When unset, mail is written to `data/outbox/` instead of sent, so the flow works offline. |
| `MAIL_FROM` | `Astraea <daily@yourdomain.com>` | From address on outgoing mail. |
| `DIGEST_HOUR` | `6` | Hour of the subscriber's local day when the digest may go out. |

`PREVIEW_HOST` is optional and dev-only: it adds a hostname to Vite's `allowedHosts` when the dev server is reached through a tunnelled preview URL.

`data/`, `dist/`, `.env` and `node_modules/` are ignored by Git — never commit them.
