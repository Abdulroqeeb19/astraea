# Account journey audit: sign up to settings

Date: 10 December 2026
Scope: everything a visitor touches from the first sign-up form to account settings and deletion.
Method: read every route and client module on that path; measured a production build. No code was changed by the audit itself.

**Status: all P0 and P1 items are fixed. Section 3 records the fix for each one. P2 item 5 (the legacy freebuff redirect) is removed, the owner payments/refund routes are documented as curl-only, the machine routes are listed in one README table, the manual bank transfer limb is kept by decision, the auth palette is extracted to `public/tokens.css`, and the two identity records are joined through `account_sub` (item 8); all P2 items are now done and only P3 items remain open.**

## 1. Headline

**There is no settings page.** The account dropdown is the only place where a signed-in person can do anything to their account, and it holds six links in one menu. Name, email, digest status, session list, theme and consent are not reachable there.

Everything else on the path is in good shape: local accounts, PBKDF2 passwords, server-side sessions, one-time codes, rate limits, per-chart one-time unlocks, and a clean owner path for bank transfers and blocked addresses.

## 2. Route inventory on this path

| Path | What it is | Who can open it |
| --- | --- | --- |
| `/` | App shell, birth data modal on a first visit | Everyone |
| `/auth` | Redirect to `/auth/signin` | Everyone |
| `/auth/signin` | Email + password, plus a one-time-code block | Everyone |
| `/auth/signup` | Name (optional) + email, then a code page with password | Everyone |
| `/auth/signup/verify` | Six-digit code + password + confirm | Everyone |
| `/auth/otp`, `/auth/otp/verify` | Code sign-in for an existing account | Everyone |
| `/auth/reset`, `/auth/reset/verify` | Code, then a new password | Everyone |
| `/auth/password` | Set or change a password; ends other sessions | Signed in |
| `/auth/signout` | POST only | Signed in |
| `/api/entitlements` | Snapshot: user, owner flag, unlocks, claims, prices | Browser |
| `/api/entitlements/has` | One feature on one chart | Browser |
| `/api/paystack/initialize`, `/api/paystack/verify` | Card, bank, USSD checkout | Signed in |
| `/api/transfers`, `/api/transfers/queue`, `/api/transfers/decide` | Manual bank transfer claim and owner approval | Signed in / owner |
| `/api/me/export` | Download account JSON | Signed in, verified email |
| `/api/me/delete` | Remove subscriber row, unlocks, account, sessions | Signed in, verified email |
| `/api/security/ips` | Owner: blocked addresses | Owner |
| *(missing)* `/settings` | Nothing exists | - |

The signed-in surface is `accountSlot()` in `src/lib/entitlements.js`: the display name, owner chip, pending-transfer badge, and a menu with the account id, Bank transfers (owner), Security (owner), Set or change password, Download my data, Delete my data, Sign out.

## 3. Findings, by priority

### P0: fixed on 10 December 2026

**1. The session cookie, the form posts and the Paystack return URL used an undocumented `APP_ORIGIN`.**

`accounts.js` read `env.APP_ORIGIN` for the cookie's `Secure` flag and for nine same-origin checks, `paystack.js` built `callback_url` from it, and `worker/index.js` passed it to the API. `.env.example` and the README documented only `APP_URL`. A deployment that followed the README would refuse every sign-in, sign-up, reset, password and sign-out POST as cross-site, issue the cookie without `Secure`, and send Paystack a relative return URL.

**Fixed.** `accounts.js` has `sameOriginRequest(request, env)`. It trusts two origins only: the host that served the page, and `siteOrigin(env, url)` (APP_URL, or the request host when APP_URL is empty). All nine form checks, `worker/index.js` and `worker/api.js` call it. The cookie sets `Secure` from the scheme that served the page, with APP_URL as the fallback. `initializePayment` takes an `origin` and omits `callback_url` when it has none. No code reads `APP_ORIGIN` any more. README's `APP_URL` row now says it is also the form origin. New tests cover a deployment with no APP_URL and one with a custom APP_URL.

**2. The auth pages told a stranger whether an address has an account.**

Sign-up answered 409 "An account with that email already exists"; reset answered 404 "There is no Cosmoryth account with that email address."

**Fixed.** A new and an existing address get the same page and the same status. An existing address is mailed a sign-in code instead of a confirmation code, and only its own inbox can see the difference. The code then signs that account in, applies the password typed on the form (reading the code and typing a password is the same authority as a reset), ends every earlier session, and mails the owner that the password changed. A reset for an address with no account gets the same code page and no mail. Tests assert the parity, the sign-in, the dead earlier cookie, the owner notice, and the empty mailbox for an unknown reset.

**3. "Delete my data" understated what it deletes, and left local data behind.**

The confirm text mentioned the subscriber record, digest and unlocks. The route also deleted the account row, every session and unused codes, cleared the cookie, and nothing told the person.

**Fixed.** The confirm text now lists the account, sessions, digest and unlocks, and says the chart and journal in this browser are cleared too. On success the journal and saved profile are removed, the sample chart is restored, and a modal confirms that the account is deleted and signed out. A typed `DELETE` dialog remains part of the settings work in P1.

**4. One failed `/api/entitlements` request removed the Sign in button for the whole session.**

`accountSlot()` returned a skeleton while the snapshot was null, and nothing retried.

**Fixed.** `loadEntitlements()` records the failure, and `accountSlot()` then shows a Sign in link plus a Retry button. The retry calls `loadEntitlements(true)` and re-renders.

### P1: the settings surface

**5. Build `/settings` (signed in only).** Proposed sections, each one small:
- **Profile**: name (currently write-once at sign-up), email shown read-only with a Change button.
- **Sign-in**: set or change password (link to `/auth/password`), "sign in with a code" explanation, and a **session list** with "sign out other devices". Sessions are already rows in `auth_sessions`, so the list is one query and the revoke is one delete.
- **Email digest**: on/off for the address on the account. Today the digest lives in a separate `subscribers` table and the person must retype the email on the Calendar page.
- **Data**: download everything (JSON plus the journal CSV), and delete, behind the typed `DELETE` dialog.
- **Appearance**: theme, which today is only the header toggle.

The header dropdown then becomes: name, link to Settings, Sign out (plus the two owner items).

**Fixed.** `/settings` has the profile name, sign-in with the session list, the daily email switch, data export and delete, and appearance. Four `/api/me` routes serve it, and the header menu links to it.

**6. No way to change the email.** `accounts.email` is `UNIQUE` and is the login name; a change needs a code to the new address, a notice to the old one, and a decision about existing unlocks (they are keyed to `sub`, so they survive). Worth one route: `POST /auth/email`.

**Fixed.** `/settings` takes a new address, mails a code to it, and moves the account once that code is typed. Two routes serve it, `POST /api/me/email` and `POST /api/me/email/confirm`, and the old address gets a notice.

**7. No name edit.** The name is used for numerology, the digest greeting and the assistant facts. It can be changed in the birth form but not on the account. One field.

**Fixed.** The name is edited on `/settings` and saved through `POST /api/me/profile`, which changes the account name only.

**8. The digest is not part of the account.** `subscribers` and `accounts` are separate tables with separate confirm and unsubscribe semantics. A signed-in buyer who wants the daily email must type the address again and confirm again. Consolidating (join on verified email, store `account_sub` on the subscriber row) would also make deletion and export honest in one place.

**Fixed.** The subscriber row now carries `account_sub`, so a signed-in subscription is linked to the account that owns it. Turning the daily email on through settings stores that link; deletion and export find the row by the account as well as by address, and the account's address move carries the link with it. Anonymous subscribers keep a null link and still unsubscribe through the email link.

**9. No legal link or consent line on any auth page.** Sign-up collects an email and a password; `/privacy` and `/terms` exist but are not linked from the auth template (`accounts.js` `page()`). One line of text.

**Fixed.** The shared footer of every account page says what the address is used for and links `/privacy` and `/terms`.

**10. Resend has no cooldown.** "Send another code" can be pressed until the 3-per-10-minute limit answers 429 (`EMAIL_CODE_LIMIT`). A 60-second disabled state avoids the error and the support mail.

**Fixed.** Every code page reads its wait from `rateLimitLeft` and counts it down on the button. One minute after a send, and after the third code in ten minutes the rest of that window.

**11. The account menu does not close on outside click or Escape.** Only the two owner buttons close it. One document listener.

**Fixed.** `wireAccountMenu()` listens on the document. A press outside the menu closes it, Escape closes it and puts focus back on the summary, and an open dialog keeps Escape for itself.

### P2: interfaces to remove or consolidate

| Interface | State | Suggestion |
| --- | --- | --- |
| `/api/owner/payments`, `/api/paystack/refund` | Documented as curl-only | Both routes are documented in the README as curl-only, and the worker no longer calls them a console. |
| `/api/owner/reconcile`, `/api/owner/maintenance`, `/api/metrics`, `/api/backup`, `/api/health/full` | Listed in one README table | All five machine routes now sit in one "Machine routes (token or owner, no UI)" table in the README. |
| Manual bank transfer: `src/lib/transfers.js`, `/api/transfers*`, `bank_transfers` table, claim email | Kept (decision) | The African bank account is used, so the limb stays. The decision is recorded here so it is not reopened. |
| Two identity records: `subscribers.email` and `accounts.email` | Joined in item 8 | The subscriber row now carries `account_sub`, so a signed-in subscription is linked to the account that owns it. Deletion, export and an address move all follow that link; anonymous subscribers keep a null link and still unsubscribe through the email link. The email column is still kept on the subscriber row so anonymous subscribers and mail delivery keep working. |
| `/auth/freebuff*` redirect | Removed | Old links are gone; the route now returns 404. |
| Auth palette duplicated in the `STYLE` string (`accounts.js`) and `src/styles.css` | Extracted to `public/tokens.css` | The account-page colour tokens now live in `public/tokens.css`; `accounts.js` imports them and keeps only auth-specific rules (panel, field, gradient). Variable names were aligned with `src/styles.css` (`--ivory`, `--gold-soft`). |

### P3: speed and structure, measured

Production build (`npm run build`, Vite 6.4.6, 288 modules):

| Asset | Raw | Gzip |
| --- | --- | --- |
| `index-*.js` (entry) | 314.25 kB | 110.33 kB |
| `index-*.css` | 78.23 kB | 14.81 kB |
| `jspdf.es.min-*.js` (on click only) | 390.82 kB | 128.84 kB |
| `html2canvas.esm-*.js` (on click only) | 202.38 kB | 48.04 kB |
| `analysis-*.js` (lazy) | 29.08 kB | 10.34 kB |
| `vocation-*.js` (lazy) | 47.59 kB | 15.58 kB |

Good news: `dist/index.html` preloads only the entry JS and the CSS; the PDF stack is imported at `src/lib/playbook-pdf.js:35` and never ships on first paint.

- **Only two views are lazy** (`analysis`, `vocation`). `election`, `risk`, `playbook` and `journal` sit in the entry chunk. Moving `risk` and `election` behind `lazyView` is the cheapest win: first paint stops paying for two engines most visitors never open. Measure before and after; no number is claimed here.
- **`src/main.js` is 1824 lines** and holds the header, six views, the birth modal and all click routing. Split into `ui/header.js`, `ui/calendar.js`, `ui/events.js`, `ui/playbook.js`, `ui/numerology.js`, `ui/birth-modal.js`. Same behaviour, twice the reviewability.
- **The assistant is offered on deployments that cannot answer it.** `mountAssistant()` runs on every page; with no `OPENAI_API_KEY` the panel loads and then says it is off. The subscribe card already solves this with a `/api/health` probe. Copy the pattern.
- **`src/styles.css` is 1731 lines**, one file, no purge. At 15 kB gzip that is fine. Do not add a framework; do split auth tokens as in P2.
- **`monthCache` (8 months) and `dashboardPages` (one key)** are correctly bounded; the place lookup debounces at 240 ms and is CDN-cached for a day. No change.

## 4. What is already right, so it is not "cleaned up" by mistake

- Passwords: PBKDF2-SHA256, 100k iterations, per-user salt, constant-time compare.
- Session cookie: random id, HMAC-signed, HttpOnly, SameSite=Lax, matched to a D1 row so sign-out is immediate.
- Codes: HMAC-stored, 10-minute life, five attempts, single use.
- Rate limits per IP and per address on signin, signup, otp, reset, verify.
- `Cache-Control: no-store` and `noindex` on every auth page.
- CSP, HSTS, `X-Frame-Options`, `nosniff`, `Referrer-Policy` on every response.
- Owner identity by `sub`, never by email; unlocks keyed to `sub` + chart key.
- `/api/me/export` and `/api/me/delete` require a verified email and check the origin.

## 5. Not checked

- No live deployment was checked, so the P0 origin failure was read from the code, not observed on a running site.
- No browser pass: the new delete confirmation modal and the Retry button in the header have not been seen on screen.
- No screen reader or keyboard pass on the auth pages.
- No mobile rendering pass.

Tests run after the P0 fixes: `tests/accounts.test.mjs` 21 passed, `tests/seo.test.mjs` 21 passed, `tests/worker-api.test.mjs` 86 passed, all with 0 failures, and `npm run build` passed.
