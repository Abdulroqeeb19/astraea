# Security program

This is the operating guide for the threat layer in `worker/threat.js`, the
edge rules in `infra/`, and the parts of the stack that are not code. It says
what runs where, what the owner must configure, how to test it without hurting
anyone, and what this deployment cannot do.

Stack in use: Cloudflare Worker in front of a built static site, D1 for state,
Freebuff Sites as the host, Cloudflare as the CDN and edge. There is no server
shell, no PHP, no file upload route and no customer files on disk.

## 1. What runs where

| Control | Where | Status |
| --- | --- | --- |
| Request evidence: IP, method, path, status, user agent, user, country, ASN, time | `worker/threat.js`, D1 `security_events` | On |
| Signature scoring: honeypot paths, SQLi, XSS, traversal, scanner agents, bad methods | `worker/threat.js` | On |
| 401/403/404 flood scoring | `worker/threat.js` (`enumerationStatus`, 20 answers in 10 minutes) | On |
| Escalating bans 1 hour, 24 hours, 7 days, permanent | `security_blocks.level` | On |
| Block by address or CIDR | `security_blocks.key`, `security_nets` kind `ban` | On |
| Allowlist: owner, ranges, machine paths, verified Googlebot | `OWNER_IPS`, `ALLOW_IPS`, `security_allowlist`, reverse DNS | On |
| Tor, proxy and datacenter handling | feed import into `security_nets`, Turnstile on writes | On when configured |
| Country block or challenge | `security_settings`, off by default | Configurable |
| Per-IP and per-route rate limits | `worker/api.js`, `worker/security.js` | On |
| HTTPS redirect and HSTS preload | `worker/index.js` | On |
| Security headers, CSP, no framing | `worker/index.js` | On |
| Telegram alert on a ban | `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | On when set |
| Edge WAF, rate limit, country and ASN challenge | `infra/waf-rules.json`, `infra/rate-limit.json` | Owner applies |
| Encrypted off-site backup and daily restore drill | `.github/workflows/backup.yml` | On when `BACKUP_KEY` is set |
| Dependency updates | `.github/dependabot.yml` | On |
| 90-day log retention | D1 sweep in `record()` | On |
| Abuse report per address | `GET /api/security/ips?format=abuse&ip=` | On |
| Host malware scan (ClamAV/rkhunter) and file-integrity monitor | Not on this host | See section 8 |

## 2. Threat logging and scoring

Every request that reaches the Worker is inspected, then one row is written to
`security_events` after the answer exists. The row holds the address, method,
path, status, user agent (trimmed to 300 characters), signed-in `sub` when a
session cookie is present, `cf.country`, `cf.asn`, the detected kind and its
score, and the time. Rows are append-only in every route; the only delete is a
sweep of rows older than 90 days, and no route can change a stored row.

Two deliberate exceptions keep the D1 write budget sane: a successful read of
an immutable asset (`/assets/*`, images, CSS, fonts) is not stored, and a
request refused by the gate is stored without another strike on a permanent
row. A failed or hostile asset request is still stored and scored.

Detection is deliberately narrow. A normal page, a search query or a typed
email address scores zero.

| Kind | Example | Score |
| --- | --- | --- |
| `honeypot` | `/.env`, `/.git`, `/wp-admin`, `/phpmyadmin`, `/config.json` | 40 |
| `sqli` | `union select`, `information_schema`, `pg_sleep` | 25 |
| `xss` | `<script`, `javascript:`, `onerror=` | 20 |
| `traversal` | `../`, `%2e%2e%2f`, `/etc/passwd` | 20 |
| `injection` | `${jndi:`, ``;cat /``, backticks | 15 |
| `scanner` | sqlmap, nikto, masscan, nuclei and similar agents | 15 |
| `bad-method` | TRACE, TRACK, CONNECT, PROPFIND | 10 |
| 401/403 flood | 20 answers in 10 minutes from one address | 15 |
| 413 | oversized body | 8 |
| 401 or 403 | one answer | 6 |
| 429 | rate limit hit | 4 |
| 405 | wrong method | 3 |
| 404 | one answer | 2 |

The score is added to the address. A ban needs one of two things:

- **30 points inside ten minutes** from many small answers, or
- **one signature worth 20 or more** (a honeypot path, SQL injection, traversal).

A ban moves one step up the ladder: 1 hour, 24 hours, 7 days, permanent. The
level is kept after a ban expires, so a repeat offender escalates. While a
permanent row exists, later evidence never downgrades it. The response is a
bare `403 Forbidden` with `Retry-After`; the body names no reason.

False positives: an owner releases the address (section 6), which deletes the
row and resets the ladder. Keep a note in the incident issue. A shared office
network that keeps tripping a limit belongs on the allowlist, not in a fight
with the score.

## 3. Allowlist and verified bots

Order of checks in `inspect()`:

The environment allowlist is read before any database query, so an owner whose
D1 queries are failing still gets in. Then:

1. Machine paths: `/api/health`, `/api/security/ips`, `/api/paystack/webhook`,
   `/api/resend/webhook`, `/api/digest`.
2. Owner and allow ranges from `OWNER_IPS` and `ALLOW_IPS`, comma separated,
   single addresses or CIDR. `OWNER_IPS` is the break-glass list: keep it
   current, because a blocked owner can still open the panel only if their
   address is on it.
3. `security_allowlist` rows added from the owner route (CIDR allowed).
4. Verified Googlebot: the user agent must say Googlebot, the PTR must end in
   `googlebot.com` or `google.com`, and the forward lookup must return the same
   address. The check uses DNS-over-HTTPS and is cached for an hour. Any
   failure means "not verified", never an error.
5. The blocklist, exact address first, then ranges.
6. Country rules, then Tor and datacenter ranges.

Webhooks are exempt from the reputation gate because their sender is a machine
with a signature, and a challenge page would turn a payment confirmation into
a failed delivery.

## 4. Tor, proxy, datacenter and country rules

Feeds are data, not code. `POST /api/security/ips` with
`{"action":"nets","kind":"tor","list":"..."}` imports one range per line
(kind: `tor`, `datacenter`, `proxy`, `ban`). A scheduled job should refresh the
Tor exit list (the Tor Project publishes `https://check.torproject.org/torbulkexitlist`)
at least daily. Importing the same list twice changes nothing.

A Tor or datacenter address is not blocked for reading. It is flagged:

- GET and HEAD pass, and the request is logged with the feed match.
- A state-changing request needs a Turnstile token when `TURNSTILE_SECRET` is
  set. Without a token the caller gets the challenge page, which loads
  Turnstile from Cloudflare and posts the token back. Without the secret the
  request passes but the flag is recorded, and the edge rules in
  `infra/waf-rules.json` do the challenging.
- A flagged network that also trips a signature goes up the same ban ladder as
  anyone else.

`TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET` come from a Turnstile widget in the
Cloudflare dashboard. A token is single-use and tied to the widget.

Country rules are off by default. Set them from the owner route:

```json
{"action":"countries","block":["KP"],"challenge":["RU","CN"]}
```

Both lists are stored in `security_settings`. An empty string clears a list. Do
not add a country just because traffic is noisy; challenge first and read the
evidence for a week. This is the same advice as the edge guide, and it matters
more here because a wrong block follows every visitor from that country.

Distributed abuse from many addresses is handled by three things: the
per-account and per-route limits in `worker/api.js`, the shared assistant daily
cap, and an ASN range ban (`banRange`) when the evidence shows one provider.
Banning a whole datacenter is a last step, never the first.

## 5. Rate limits and login safety

`worker/api.js` holds the per-route limits: subscribe, confirm, transfer claims,
Paystack, assistant, digest, backup, owner repair, security routes. They are
durable fixed windows in D1, keyed by route and address, and fail open for
visitors and closed for bearer-token routes. The edge adds the burst rule in
`infra/rate-limit.json`.

Login, signup and reset already use tighter windows and a mailed six-digit code
that dies after five wrong tries. Passwords are PBKDF2-SHA256; sessions are
random ids in HttpOnly, SameSite=Lax cookies, stored hashed in D1. Admin
(owner) actions need a signed-in owner session and a same-origin request.

2FA for the owner: this deployment has no TOTP screen. The owner account is
protected by a long password, a mailed code and a session that can be ended
from the account menu. If the owner account is shared or the threat model
requires a second factor, put the owner routes behind Cloudflare Access
(service token or email one-time PIN) in the edge dashboard, and keep the
Worker check as the second lock. This is a real gap, stated plainly rather
than faked with a checkbox.

## 6. Owner view, bans and abuse reports

All routes need an owner session (`OWNER_SUBS`) and a same-origin POST.

```bash
# Blocked rows, recent evidence, stats, and a search
curl -s -b cookie.txt 'https://example.com/api/security/ips?q=203.0.113'
curl -s -b cookie.txt 'https://example.com/api/security/ips?stats=1&days=7'
curl -s -b cookie.txt 'https://example.com/api/security/ips?ip=203.0.113.9'

# Ban an address for a day, or a range for a week, or permanently
curl -s -b cookie.txt -X POST https://example.com/api/security/ips \
  -H 'content-type: application/json' -H "origin: https://example.com" \
  -d '{"action":"block","ip":"203.0.113.9","minutes":1440,"reason":"scanner"}'
curl -s -b cookie.txt -X POST https://example.com/api/security/ips \
  -H 'content-type: application/json' -H "origin: https://example.com" \
  -d '{"action":"block","ip":"203.0.113.0/24","minutes":0,"reason":"ASN abuse"}'

# One-click release, and put the office network on the allowlist
curl -s -b cookie.txt -X POST https://example.com/api/security/ips \
  -H 'content-type: application/json' -H "origin: https://example.com" \
  -d '{"action":"unblock","ip":"203.0.113.9"}'
curl -s -b cookie.txt -X POST https://example.com/api/security/ips \
  -H 'content-type: application/json' -H "origin: https://example.com" \
  -d '{"action":"allow","ip":"198.51.100.0/24","reason":"office"}'

# Import a list, every line banned permanently
curl -s -b cookie.txt -X POST https://example.com/api/security/ips \
  -H 'content-type: application/json' -H "origin: https://example.com" \
  -d '{"action":"import","list":"203.0.113.4\n203.0.113.0/24","reason":"campaign"}'

# Evidence file for the hosting provider
curl -s -b cookie.txt -o abuse-203.0.113.9.txt \
  'https://example.com/api/security/ips?format=abuse&ip=203.0.113.9'
```

The account menu already has the Security panel: it lists blocked addresses and
releases one. The extra fields above (search, stats, allow, import, countries,
feeds, abuse file) use the same API. The panel does not yet render them; that is
a UI task, not a security gap.

Evidence discipline: the abuse report contains only this site's request rows.
Never scan, probe or retaliate against the source. Send the file to the hosting
provider's abuse address with the timestamps and ask them to handle it.

## 7. DNS and domain hardening

These are registrar and DNS steps, not code:

1. **DNSSEC**: turn it on at the registrar, then confirm the DS record is
   published. Test with `dig +dnssec example.com` and a DNSSEC checker.
2. **Registrar lock**: enable the transfer lock and registrar lock, turn on
   two-factor authentication for the registrar account, and keep the recovery
   codes offline.
3. **SPF**: one record, `v=spf1 include:<provider> -all`. Do not add a second
   SPF record.
4. **DKIM**: publish the selector the mail provider gives you and rotate it on
   the schedule in section 10.
5. **DMARC**: start at `p=none` with a reporting address, watch the reports for
   two weeks, then move to `p=quarantine` and `p=reject`. Add `rua` (aggregate)
   and `ruf` (forensic) only if you will read them.
6. **Monitoring**: use a DNS monitoring service (or a daily `dig` in CI) to
   alert on changed A, MX, NS or TXT records. A change you did not make is an
   incident, not a surprise.
7. **CAA**: publish `CAA 0 issue "<your CA>"` so no other CA can issue a
   certificate for the domain.

## 8. Malware and file integrity (what this host can and cannot do)

The deployment is a Cloudflare Worker and a static build. There is no server
shell, no writable web root and no upload route, so ClamAV and rkhunter have
nothing to scan there and running them would be theatre. The real controls are:

- Static files are built from git and published as immutable assets. Change
  control is git review plus CI, not a nightly scan.
- D1 is the only state. Malware in a SQL row is not a thing; SQL injection and
  stored XSS are, and both are handled by parameterised SQL and output escaping.
- `npm ci` plus `npm audit --omit=dev` runs in CI; Dependabot opens the fixes.
- The backup is encrypted before it leaves the Worker, and the restore drill
  proves it still restores.

If the product later adds an upload route or moves to a VPS, these become real
requirements:

```bash
# On that host only, not here.
sudo apt-get install -y clamav clamav-daemon rkhunter aide
sudo freshclam
sudo clamscan -r --infected --quiet /srv/app /var/www
sudo rkhunter --update && sudo rkhunter --check --sk
sudo aideinit && sudo aide --check
```

Schedule them with systemd timers, send output to the same Telegram chat, and
keep uploads outside the web root with a type allowlist, a size cap and a scan
before the file is served. Do not copy these commands into this deployment.

## 9. Logs, retention and evidence

- Every request row is kept for 90 days. The sweep runs on about one request in
  two hundred, deletes only rows older than the window, and never runs on a
  request that was blocked (blocked requests do not reach `record`).
- Tamper resistance: no route updates or deletes an event; the API exposes read
  and export only. D1 Time Travel and the encrypted GitHub artifacts keep
  older copies. A database owner can still change rows directly in the
  dashboard; that is out of the app's control and must be treated as an
  incident.
- Spikes: a permanent ban writes a Telegram alert when the two Telegram values
  are set. Without them it writes a `security.alert` warning line to the
  Worker log. Add a log-based alert in the Cloudflare dashboard for
  `security.alert` and for 5xx spikes.
- A `security.alerts` schedule is not needed for the app; the GitHub workflows
  cover backups, dependency updates and the rotation reminder.

## 10. Secret and key rotation

| Secret | Used by | Rotate | Notes |
| --- | --- | --- | --- |
| `AUTH_SECRET` | session cookie signature | every 180 days, or at once on suspicion | signs everyone out |
| `DIGEST_TOKEN` | digest scheduler | every 90 days | update the GitHub secret too |
| `BACKUP_TOKEN` | `/api/backup` | every 90 days | update both site and GitHub copies |
| `BACKUP_KEY` | artifact encryption | every 180 days | keep old key until old artifacts expire; losing it loses those backups |
| `RECONCILE_TOKEN`, `MAINTENANCE_TOKEN` | owner repair routes | every 90 days | different values, never one shared token |
| `PAYSTACK_SECRET_KEY` | payments | on provider advice, or at once on suspicion | also rotate the webhook secret if the provider rotates it |
| `RESEND_API_KEY` | mail | every 180 days | check the sending domain stays verified |
| `TURNSTILE_SECRET` | challenge check | every 180 days | rotate the widget pair together |
| `TELEGRAM_BOT_TOKEN` | alerts | every 180 days | revoke in BotFather first |
| `CF_API_TOKEN` (edge apply) | `scripts/apply-waf.mjs` | every 90 days | scoped to Zone WAF Edit only |
| DKIM selector | mail auth | every 180 days | publish the new key before removing the old |

Procedure: create the new value, set it in Sites secrets (and the matching
GitHub secret), deploy, confirm the flow that uses it, then revoke the old value.
Never put a value in the repository, a chat, a screenshot or shell history. The
monthly `.github/workflows/security-reminders.yml` opens an issue with this
table so the schedule is not a memory test.

## 11. Test plan (safe, staging only)

Run these against a staging hostname and a test address, never the production
site, and never against a third party.

1. **Detection, read-only**: `curl -sI 'https://staging.example.com/.env?x=1%20union%20select%201'`
   should return the normal 404 (first hit), and the next request from the same
   test address should return 403 with `Retry-After`. Check the evidence row in
   `GET /api/security/ips?ip=<test>`.
2. **Ladder**: from the test address, hit `/.env` five times with a release in
   between and confirm the durations grow 1h, 24h, 7d, permanent. Use the owner
   release between steps.
3. **Allowlist**: add the test address with `{"action":"allow"}`, repeat step 1
   and confirm 404 instead of 403.
4. **Range**: add `203.0.113.0/24` with `{"action":"block","minutes":5}`, then
   request from a test address inside the range and outside it.
5. **Flood**: 25 requests to a bad path with a 404 in under ten minutes; the
   next answer is 403. Stop at 25; do not run a real flood.
6. **Country**: set `{"action":"countries","challenge":["ZZ"]}` (ZZ matches
   nobody), confirm normal traffic, then clear it. Never use a real country on
   a production host for a test.
7. **Headers**: `curl -sI https://staging.example.com/ | grep -iE 'strict-transport|content-security|x-frame|x-content-type|referrer'`,
   and `curl -sI http://staging.example.com/` for the 308.
8. **Abuse file**: `GET ...?format=abuse&ip=<test>` returns text with the
   timestamps and paths, and no other address.
9. **Restore drill**: run the `D1 backup` workflow; the `restore-test` job must
   restore every table and fail if a row count is short.
10. **Unit**: `node --test tests/threat.test.mjs tests/security.test.mjs`
   covers detection, ranges, the ladder, allowlist, the 403 and the evidence row.

## 12. Deployment checklist

1. Set `OWNER_IPS` to the owner's current address or range. Do this first; it is
   the way back in.
2. Set `AUTH_SECRET`, `BACKUP_TOKEN`, `BACKUP_KEY`, `TURNSTILE_SITE_KEY`,
   `TURNSTILE_SECRET`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`. Leave the
   Turnstile pair unset until the widget exists; the code then only flags.
3. Apply the D1 migration by deploying the Worker; it creates the five tables on
   first use. Confirm `npm test` and `npm run build:site` are green.
4. Apply the edge rules: `CF_API_TOKEN=... CF_ZONE_ID=... SITE_HOST=... node scripts/apply-waf.mjs --dry-run`,
   then without `--dry-run`. Enable the country or ASN rule only after editing
   its list.
5. Import the Tor list and confirm a test address from it gets the challenge,
   not a block, on a form post.
6. Send one request that immediately trips a signature from a test address;
   confirm the 403, the evidence row, the Telegram message and the release.
7. Rotate the test address out, or release it and note the false positive.
8. Run the backup workflow and confirm the restore-test job passes.
9. Turn on DNSSEC, registrar lock, SPF, DKIM, DMARC and CAA.
10. Watch the ban list and the evidence for a week before raising thresholds.

## 13. Known limits

- The application layer runs after Cloudflare accepts the request. A volumetric
  flood must be absorbed at the edge; the Worker cannot do it.
- Reverse DNS and Turnstile are network calls. They fail closed (no allow, no
  pass) and are skipped when the secret is unset.
- A distributed, low-and-slow attack from many addresses spreads its points
  across addresses. Per-account limits and the ASN range ban are the answer;
  both need evidence first.
- No TOTP screen for the owner. Use Cloudflare Access if a second factor is
  required.
- No host malware scan, because there is no host. Read section 8 before adding
  an upload feature.
- The Security panel shows the legacy list and release action only. Search,
  stats, allow, import, country rules and the abuse file are API calls; adding
  them to the panel is UI work that does not change the protections.
