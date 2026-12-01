# Backups and restore

The deployment's only irreplaceable state is in one D1 database: the subscriber
list, the bank-transfer claims waiting for the owner, the paid unlocks and the
Paystack orders behind them. Everything else can be recomputed from code and the
sky, or is disposable.

Two things protect that state:

- **A daily export** taken by `.github/workflows/backup.yml` and kept as a
  GitHub Actions artifact for 90 days.
- **D1 Time Travel**, Cloudflare's own point-in-time restore, which covers the
  last 30 days inside the database itself.

Use Time Travel for a mistake made in the last few days. Use the export when the
database has been recreated, a table has been dropped, or Time Travel's window
has passed.

## What the export contains

| Table | Why it matters |
| --- | --- |
| `subscribers` | Every address, its confirmation state and its unsubscribe token. Losing it ends the digest for everyone. |
| `bank_transfers` | Claims the owner has not approved yet. Losing it loses money that was actually sent. |
| `chart_unlocks` | Who paid for which chart. Losing it takes paid access away from customers. |
| `paystack_orders` | The reference of every charge, so a replayed webhook cannot double-grant and a refund can be traced. |

Deliberately **not** exported: `security_ips` (a stale IP block is worse than a
clean list), `rate_limits` and `assistant_usage` (day-scoped counters). Restoring
them would carry old state forward for no benefit.

The export is JSON:

```json
{
  "schemaVersion": 1,
  "generatedAt": "2026-12-01T02:17:04.512Z",
  "tables": { "subscribers": [], "bank_transfers": [], "chart_unlocks": [], "paystack_orders": [] }
}
```

Each table is copied as it stands (`SELECT *`), so a column added to the schema
later is in the next export without a code change.

## Setup, once

1. Generate one random string and keep it out of the repository:

   ```sh
   openssl rand -hex 32
   ```

2. Add it as `BACKUP_TOKEN` in **Sites → Secrets** for this project (Preview and
   Production if you use both). Until it is set, `GET /api/backup` answers
   `503 No BACKUP_TOKEN is set, so this route is closed.`

3. Add the **same** value as `BACKUP_TOKEN` in **GitHub → Settings → Secrets and
   variables → Actions**. The workflow cannot read the site's copy, so the two
   must match by hand.

4. Check it end to end without waiting for the schedule: Actions → **D1 backup**
   → *Run workflow*. A good run logs one line per table with its row count.

The endpoint is reachable only with the token: a wrong or missing one gets 401,
an unset one gets 503, and the answer is `Cache-Control: no-store` so no CDN
keeps a copy.

## Taking one by hand

```sh
curl -sS -H "Authorization: Bearer $BACKUP_TOKEN" \
  https://astraea-project-hrsbi6.freebuff.site/api/backup \
  -o astraea-d1-$(date -u +%F).json
```

The export holds personal data (email addresses, birth profiles) and the
subscriber tokens that make unsubscribe links work. Treat the file as private:
do not commit it, do not paste it into an issue, and delete local copies once
they are no longer needed.

## Restore

### Fastest path: Time Travel, last 30 days

```sh
npx wrangler d1 time-travel info astraea-subscribers --remote
npx wrangler d1 time-travel restore astraea-subscribers --remote --timestamp=<unix-or-iso>
```

This restores the whole database to an instant, so anything written after that
instant is lost. Take an export first if the current state matters.

### From an export

1. Download the artifact from the workflow run (or take a fresh export).

2. Make sure the schema exists. On a fresh database, apply it first — the
   Worker also creates these tables on first use, but a restore is easier to
   verify when the schema is known:

   ```sh
   npx wrangler d1 execute astraea-subscribers --remote --file worker/schema.sql
   ```

3. Turn the export into SQL:

   ```sh
   node scripts/restore-backup.mjs astraea-d1-2026-12-01.json > restore.sql
   ```

   It prints the row counts it is about to write to stderr. Read them.

4. Apply it:

   ```sh
   npx wrangler d1 execute astraea-subscribers --remote --file restore.sql
   ```

   The script empties each table before inserting, because it restores a point
   in time rather than merging two histories. If you want to keep what is there
   now, take an export before you start.

5. Verify, without trusting the restore command:

   ```sh
   npx wrangler d1 execute astraea-subscribers --remote --command \
     "SELECT (SELECT COUNT(*) FROM subscribers) AS subscribers,
             (SELECT COUNT(*) FROM bank_transfers) AS transfers,
             (SELECT COUNT(*) FROM chart_unlocks) AS unlocks,
             (SELECT COUNT(*) FROM paystack_orders) AS orders"
   ```

   Those four counts must match the numbers step 3 printed. Then check the
   behaviour that matters: `/api/health` answers 200, a subscriber's unsubscribe
   link still works from its stored token, and a buyer who paid sees their
   unlock on `/api/entitlements` after signing in.

## What a backup does not cover

- **Secrets and variables.** Paystack key, mail key, owner allowlist and prices
  live in Sites → Secrets, not in D1. Record which ones you set somewhere safe.
- **The 90-day artifact window.** Download an export you intend to keep past
  three months; Time Travel will not reach back that far either.
- **Rows written between the last export and the failure.** The schedule is
  daily at 02:17 UTC. If that gap matters for a launch, take an export by hand
  before it.
