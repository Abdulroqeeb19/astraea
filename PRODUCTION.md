# Astraea production readiness

Audit date: 2026-12-03. Solo maintainer, Cloudflare Sites (Workers + D1), browser-side ephemeris.

## A. Gap report

| Item | Status | Decision | Priority | Effort |
| --- | --- | --- | --- | --- |
| Ephemeris runs client-side (astronomy-engine) | Done | Keep; deterministic | - | - |
| Chart math runs client-side | Done | Keep | - | - |
| Birth data stored client-side only | Done (browser) | Keep; subscribers.profile in D1 holds a copy for digest | - | - |
| Digest scheduling | Manual trigger + hourly GH Action added | Hourly GitHub Action is the real scheduler; Sites deploys via manifest so Workers cron is not configured | P1 | S |
| Digest idempotency | lastSent check | Add idempotency key (done: lastSent===iso) | P1 | S |
| Failed sends | `last_failed_at` / `last_error` per subscriber, retried next run, counted in `/api/metrics` | Done | P1 | S |
| Dead letter queue | Missing | DEFER (trigger: >1k subscribers or >1% fail rate) | P2 | M |
| Bounce/unsubscribe webhooks | Svix-verified webhook; hard bounces and complaints suppress; transient ones retry | Done; see DELIVERABILITY.md for DNS/DMARC | P2 | M |
| Ephemeris cache | monthCache (bounded LRU) | Done | P1 | S |
| Chart result cache | Added LRU in chart.js | Done | P1 | S |
| Daily sky computed once/day | Client recomputes; acceptable | Cache by date+chartKey (future) | P3 | S |
| CDN/edge caching static assets | Workers ASSETS | Host provides HTTP/2+3 | P1 | S |
| Edge WAF / bot challenge / rate limit | Rules as code in `infra/`, applied by `scripts/apply-waf.mjs` | Dashboard step per zone; `--dry-run` proves the diff | P1 | S |
| Rate limiting chart/signup | D1-backed per route | Done | - | - |
| Timeouts on external calls | Added to mail/paystack/assistant | Done | P1 | S |
| Retries/backoff/jitter | Added | Done | P1 | S |
| Circuit breakers | Missing | DEFER (trigger: third-party outage observed) | P3 | M |
| Store UTC | Birth data UTC computed client-side | Done | - | - |
| Historical tz data | Intl (OS tzdb) | Done | - | - |
| Digests in user local time | dayZone + digestHour | Done | - | - |
| DB indexing | Partial (confirm_token, blocked_until, transfer_ref) | Add missing (done in schema) | P2 | S |
| Query optimization/N+1 | Minor | Audit per release | P3 | S |
| Connection pooling | N/A (D1 serverless) | NOT NEEDED | - | - |
| DB migrations/versioning | Added migrate.js + schema_migrations | Done | P1 | M |
| Secrets management | Sites secrets + env | Done; never in repo | - | - |
| TLS | Host (Cloudflare) | Done | - | - |
| Encryption at rest (birth data) | D1 encrypted at rest by Cloudflare | NOT NEEDED at app layer | - | - |
| CORS | same-origin checks + sky/today open | Done | - | - |
| CSRF | sameOrigin on mutations | Done | - | - |
| XSS | text content, CSP | Done | - | - |
| SQL injection | Parameterized | Done | - | - |
| SSRF | No URL fetching except Resend/Paystack/assistant (fixed hosts) | Done | - | - |
| Auth | Local email + password and emailed one-time codes; signed HttpOnly session | Done | - | - |
| Privacy policy + deletion/export | Added /api/me/export + /api/me/delete | Add public page | P2 | M |
| CI/CD | GitHub Actions (test+build, backup, digest) | Done | - | - |
| Docker | Not present | NOT NEEDED (Workers) | - | - |
| Health checks | /api/health | Done | - | - |
| Rollbacks | Sites redeploy previous build | Runbook below | P2 | S |
| Feature flags | dev-unlock only | DEFER (trigger: risky feature launch) | P3 | M |
| Payment reconciliation | `/api/owner/reconcile` + weekly workflow | Done (repairs missed webhooks and missed refunds) | P1 | S |
| Entitlement check | Server-side `/api/entitlements/has` + price-consistency test | Done; premium views still compute client-side (documented below) | P2 | S |
| Monitoring/logging | JSON logs with request ids, masked addresses | Done | P2 | M |
| Metrics/alerts/SLIs/SLOs | `/api/metrics` (counts only) + hourly `watchdog.yml` | Defined below; watchdog fails the run, GitHub mails the owner | P1 | S |
| Error budgets | Missing | Policy below | P2 | S |
| Backups | Daily export + Time Travel | Done | - | - |
| Tested restore | Drill run 2026-12-04: synthetic export → `restore-backup.mjs` → schema applied in SQLite → row counts and schema_migrations verified. It found `schema.sql` missing three columns, now fixed and guarded by a test. A real production export still needs `BACKUP_TOKEN`; repeat quarterly. | Done (synthetic) | P2 | S |
| p99/tail latency | Not measured | Add load test | P2 | M |
| Core Web Vitals | Not measured | Add Lighthouse in CI | P3 | M |
| Cost optimization | Free tiers | Review monthly | P3 | S |
| API versioning | None | DEFER (trigger: public API consumers) | P4 | M |

## B. Phased plan

### Week 1
- Caching: bounded LRU for month context and natal charts (done).
- Timeouts/retries on Resend, Paystack, assistant (done).
- Digest scheduler: hourly GitHub Action (done), calling `/api/digest` with `DIGEST_TOKEN`. There is no Worker `scheduled()` handler and no `triggers.crons` in `wrangler.jsonc`: Sites deploys via the manifest, so the Action is the only scheduler in production.
- Migrations: schema_migrations + runner (done).
- Data deletion/export endpoints (done).
- Resend bounce webhook (done).
- Run `npm audit --omit=dev`; fix advisories.

### Month 1
- Privacy policy page + terms update.
- Structured JSON logging + /api/metrics.
- Load test (k6) against /api/sky/today and chart flow; record p99.
- Lighthouse CI for CWV on the app shell.
- Restore drill from a real export.
- Svix signature verification on Resend webhook.
- Circuit breaker wrapper for external calls.

### Quarter 1
- Dead letter queue (Cloudflare Queues) if subscriber count or fail rate warrants.
- Feature flags table.
- Canary deploy via Sites preview env.
- Chaos: kill Resend/Paystack in staging, verify graceful degradation.

## C. Code and config delivered

- `worker/mail.js`: timeout, 3 attempts, jittered backoff, idempotency key.
- `worker/paystack.js`: timeout, 3 attempts, jittered backoff.
- `worker/assistant.js`: timeout on model call.
- `src/astro/forecast.js`: bounded monthCache (LRU, 16).
- `src/astro/chart.js`: bounded natal chart cache (LRU, 32).
- `worker/migrate.js` + `schema_migrations` tracking; wired into store/entitlements/transfers/security.
- `worker/api.js`: `/api/resend/webhook`, `/api/me/export`, `/api/me/delete`, `runDigestJob` (served by `/api/digest`).
- `worker/index.js`: no `scheduled()` handler; the digest is triggered externally.
- `wrangler.jsonc`: no `triggers.crons` (Sites deploys via the manifest; the hourly GitHub Action is the real scheduler).
- `.github/workflows/digest.yml`: hourly external scheduler.
- `infra/waf-rules.json` + `infra/rate-limit.json` + `scripts/apply-waf.mjs`: the edge rules from EDGE-PROTECTION.md as code, applied with the Cloudflare API (`--dry-run` prints them).
- `lighthouserc.json` + `.github/workflows/lighthouse.yml`: nightly performance, accessibility and SEO budgets against production.
- `.github/workflows/watchdog.yml`: hourly health, digest freshness, scheduler and accuracy-check alarms.
- `COSTS.md`: the four cost lines, the guardrail in code for each, and the four alerts worth setting.
- `PRODUCTION.md`: this document.

## D. Runbooks

### Rollback
1. Find the last good deploy operation in Sites inspect output.
2. Redeploy the previous build artifact (`freebuff-sites-build/` from git) with a fresh requestId.
3. If DB schema changed, run `rollback(db, N)` from `worker/migrate.js` (reverse migration) before redeploying old code.
4. Verify `/api/health` returns 200 and a signed-in user sees their unlocks.

### Restore from backup
See `BACKUP.md`. Summary: Time Travel first (30 days), else restore from the daily export via `scripts/restore-backup.mjs`, verify row counts, then behaviour checks.

### Incident response
1. Block the offending IP: `POST /api/security/ips` with `{action:"block", ip, minutes, reason}`.
2. If spend at risk: lower `ASSISTANT_DAILY_LIMIT` and redeploy, or unset `OPENAI_API_KEY`.
3. If payments at risk: unset `PAYSTACK_SECRET_KEY`.
4. Rotate the leaked secret in Sites secrets, redeploy.
5. Export repo + DB schema after the incident.

### Rotate a secret (rehearsed order)
Every secret has the same shape of rotation, and the order is what keeps
production working:

1. Create the new value at the provider (Paystack dashboard, Resend, or a fresh
   `openssl rand -hex 32` for `DIGEST_TOKEN`, `BACKUP_TOKEN`, `METRICS_TOKEN`,
   `RECONCILE_TOKEN`, `MAINTENANCE_TOKEN`, `RESEND_WEBHOOK_SECRET`).
2. Set it in Sites → Secrets for Production, and in the matching GitHub Actions
   secret when a workflow uses it (`DIGEST_TOKEN`, `BACKUP_TOKEN`,
   `METRICS_TOKEN`, `RECONCILE_TOKEN`, `MAINTENANCE_TOKEN`). They must match, or
   the job fails closed.
3. Deploy, then prove the new value is accepted, not merely present.
   - **Paystack.** `/api/health` answering `payments: paystack` proves only that
     `PAYSTACK_SECRET_KEY` is set: the route reads
     `env.PAYSTACK_SECRET_KEY ? ... : ...` and never calls Paystack, so a
     revoked, mistyped or test-mode key reports `paystack` too. The real proof is
     `GET /api/owner/paystack` while signed in as the owner: it makes one
     read-only call (`GET /transaction?perPage=1`) with the configured key and
     answers `{"ok":true,"key":"accepted"}` only when Paystack accepts it, or
     502 `{"ok":false,"key":"rejected","error":"Invalid key"}` when it does
     not. Beyond that, a signed webhook is the proof the key can verify money:
     send Paystack's dashboard test event to `/api/paystack/webhook` and expect
     200 (that is `x-paystack-signature` checked against this key). A real
     checkout is the last proof, and it has to be a non-owner account, because
     the owner bypasses the paywall and an owner purchase proves nothing.
   - **Other secrets.** `POST /api/digest?dry=1` with the new `DIGEST_TOKEN`,
     `GET /api/metrics` with the new `METRICS_TOKEN`, `GET /api/backup` with the
     new `BACKUP_TOKEN`.
4. Revoke the old value at the provider last, once the new one is proven.
5. Record the date here. Suspected leak means step 2 first, revoke immediately.

**Paystack's old-key overlap.** Rotation is not instant. When you generate a new
secret key, Paystack asks how long the current key keeps working and keeps both
keys valid until that moment ("immediately" is one of the choices). Use a short
window — 30 minutes is enough to save the key in Sites and deploy — and pick
"immediately" only when the key is known to be in someone else's hands. The
Worker only ever holds one secret in `env`, so a webhook signed with the old key
during the overlap fails verification; Paystack retries failed deliveries and
signs each retry with the current key, and `/api/owner/reconcile` repairs an
order whose webhook was lost in the swap. Do not call the rotation finished until
the overlap has expired and `/api/owner/paystack` still says `accepted`.

Never commit a secret: `.gitignore` blocks `.paystack-secret-key`, and a leaked
key still has to be rotated even after the file is removed, because history and
forks keep the old value.

## E. Tests

- Load test: k6 script hitting `/api/sky/today` (60/min) and a simulated chart flow. Record p50/p95/p99. Target p99 < 500ms for sky/today, < 2s for chart compute (client).
- Security scan: `npm audit --omit=dev` in CI (already). Add OWASP ZAP baseline against preview URL quarterly.
- Restore drill: quarterly, restore a backup into a fresh D1 and verify counts + behaviour.

## F. SLOs

| SLI | Target | Window |
| --- | --- | --- |
| Availability (GET /api/health) | 99.9% | 30 days |
| p99 latency /api/sky/today | < 500 ms | 7 days |
| p99 latency chart compute (client) | < 2 s | 7 days |
| Error rate (5xx) | < 0.1% | 7 days |
| Digest delivery success | > 99% | 30 days |

Error budget policy: a 30-day window with 99.9% availability leaves ~43 minutes of downtime. Burning >50% of the budget in 7 days freezes non-critical deploys until the cause is fixed and a postmortem is written.

## DEFER

| Item | Trigger |
| --- | --- |
| Read replicas | D1 read latency p99 > 200ms sustained |
| Autoscaling | N/A (serverless) |
| WebSockets/SSE | Only if live sky updates are added |
| Distributed tracing | > 3 external services or multi-worker |
| Canary/blue-green | > 1 deploy/week with user-visible regressions |
| Terraform/IaC | > 2 environments to manage |
| Chaos engineering | After first production incident |
| WAF/DDoS beyond host | Volumetric attack observed |
| DR beyond backups | RPO/RTO requirement < 1 hour |

## NOT NEEDED AT THIS SCALE

- Kubernetes, Helm: serverless host, single Worker.
- Service discovery: one Worker.
- Sharding/partitioning: single D1, < 100k rows expected.
- Leader election: no distributed workers.
- Distributed transactions/saga: single D1, single-writer.
- Distributed locks: per-key D1 rows suffice.
- Multi-region: single region, global CDN for assets.
- gRPC: HTTP/JSON only.
- CAP trade-offs: single primary store.
- Load balancers beyond host: Cloudflare handles it.