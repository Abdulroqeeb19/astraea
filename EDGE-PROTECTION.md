# Edge protection

This is the Cloudflare plan that sits in front of the Worker. It covers what to
add, the thresholds to start with, and how to try each rule without locking
yourself out. The application layer is described in `SECURITY.md`; the two are
meant to run together, not replace each other.

## Read this first: the zone

Cloudflare WAF and rate limiting rules belong to a **zone**, not to a Worker or
a hostname. `astraea-project-hrsbi6.freebuff.site` lives in Freebuff's zone, so
its WAF settings are not yours to edit. To use anything in this document:

1. Put Cosmoryth on a hostname in a Cloudflare zone you control, for example
   `astraea.example.com`, added as a custom domain on the Sites project.
2. In your own zone, create a proxied (orange cloud) `CNAME` for that hostname
   pointing at the deployed site.
3. Confirm the request really passes through your zone:

```bash
curl -sI https://astraea.example.com/api/health | grep -i -E 'HTTP/|cf-ray|server'
```

You should see `server: cloudflare` and a `cf-ray` header. If the platform will
not accept the custom hostname, the edge layer is unavailable and the app-level
blocking in `SECURITY.md` is the only layer. Do not point the record at the
site with the proxy off (grey cloud); then Cloudflare cannot filter anything.

## What each plan gives you

These limits decide the rule set, so they are worth knowing before designing it.

| | Free | Pro |
| --- | --- | --- |
| Custom WAF rules | 5 | 20 |
| Regex in rules | No | No |
| `Log` action | No | No |
| Managed rules | Free Managed Ruleset, on by default | Cloudflare Managed Ruleset, OWASP Core Ruleset |
| Rate limiting rules | 1 | 2 |
| Counting | IP only | IP only |
| Counting window | 10 s | 1 min |
| Mitigation timeout | 10 s | 1 h |

Two consequences shape everything below:

- On Free there is exactly one rate limiting rule and its mitigation lasts ten
  seconds. It is a burst absorber, not a ban. Long bans stay in the Worker,
  where the app already blocks an address for 24 hours after 30 strikes.
- There is no `Log` action before Business. You cannot dry-run a rule in
  production, so the testing procedure below uses a staging hostname and a
  reversible action instead.

`http.request.body.size` requires Enterprise, so body-size rules are not in the
Free or Pro set. The Worker already rejects oversized JSON after buffering.

## Division of labour

| Attack | Handled by | Where you see it |
| --- | --- | --- |
| Volumetric L3/L4, large L7 floods | Cloudflare DDoS protection, automatic on all plans | Cloudflare dashboards |
| Burst from one address | Edge rate limiting (this document) | Security Events |
| Scanners, `.env`, `wp-admin`, bad methods | Edge custom rules (this document) | Security Events |
| Repeated 401/403/404/405/413/429 from one address | Worker strikes, 24 h block | Account menu > Security, `/api/security/ips` |
| Distributed low-and-slow abuse | Worker per-route limits and the assistant daily cap | Worker logs, `/api/health` |
| Account or payment abuse | Worker auth, owner checks, Paystack signatures | Worker logs |

Edge blocks never reach the Worker, so they do **not** appear in the owner
Security panel. Check both places after an incident.

## Free plan rule set

All expressions include the host so the rules cannot catch other names on the
same zone. Replace `astraea.example.com` before saving. Use the expression
editor's builder if you prefer; the text forms below are what it produces.

### Rule 1: owner and machine-to-machine bypass (Skip)

Order matters. This rule must be first.

```
(http.host eq "astraea.example.com") and (
  ip.src in {203.0.113.10} or
  http.request.uri.path eq "/api/health" or
  http.request.uri.path eq "/api/security/ips" or
  http.request.uri.path eq "/api/paystack/webhook" or
  http.request.uri.path eq "/api/digest"
)
```

Action: **Skip**, with all of these selected:

- All remaining custom rules
- Rate limiting rules
- Managed rules (the Free Managed Ruleset)

Replace `203.0.113.10` with your current address. It is the break-glass path:
an owner address that is never edge-challenged or edge-rate-limited, so you can
always reach `/api/security/ips` to release an application block. Keep it
current, or delete it and rely on the path exemptions if your address changes
often. The four paths are exempt because they are called by machines, not
browsers:

- `/api/health` is the uptime check and returns only status labels.
- `/api/security/ips` is the release route. The Worker already exempts it from
  IP blocking so an owner can unblock themselves.
- `/api/paystack/webhook` is called by Paystack. A challenge page here would
  turn every payment confirmation into a failed delivery.
- `/api/digest` is called by your scheduler with a bearer token.

### Rule 2: scanner paths (Block)

```
(http.host eq "astraea.example.com") and (
  http.request.uri.path eq "/wp-login.php" or
  http.request.uri.path eq "/xmlrpc.php" or
  http.request.uri.path eq "/server-status" or
  http.request.uri.path eq "/config.json" or
  http.request.uri.path eq "/backup.zip" or
  starts_with(http.request.uri.path, "/wp-admin") or
  starts_with(http.request.uri.path, "/wp-content") or
  starts_with(http.request.uri.path, "/phpmyadmin") or
  starts_with(http.request.uri.path, "/.env") or
  starts_with(http.request.uri.path, "/.git") or
  starts_with(http.request.uri.path, "/.aws") or
  starts_with(http.request.uri.path, "/vendor/")
)
```

Action: **Block**. This can go live first. No real visitor requests these, and
today the SPA answers them with `index.html` and a 200, which costs a Worker
invocation and leaves no trace. `starts_with` and `eq` work on Free; regex does
not.

### Rule 3: wrong methods on the API (Block)

```
(http.host eq "astraea.example.com") and
starts_with(http.request.uri.path, "/api/") and
not http.request.method in {"GET" "HEAD" "POST" "OPTIONS"}
```

Action: **Block**. The Worker already answers 405 and adds a strike, but the
edge answer is cheaper. Nothing in the app sends `PUT`, `PATCH`, `DELETE` or
`TRACE`.

### Rule 4: flagged document requests (Managed Challenge)

```
(http.host eq "astraea.example.com") and
not starts_with(http.request.uri.path, "/api/") and
cf.threat_score gt 20
```

Action: **Managed Challenge**. Only document and asset requests are challenged.
Do not extend this to `/api/*`: the app calls its own API with `fetch`, and a
challenge response to a fetch fails the call instead of showing a solvable
page. That would break the assistant and checkout for any visitor Cloudflare
flags, which is worse than the abuse it prevents.

`cf.threat_score` is a 0 to 100 score with higher meaning worse; 20 is a
conservative line that leaves ordinary visitors alone. If the expression
editor rejects the field on your plan, delete this rule and keep the others.
The rate limit matters more.

### Rule 5: keep it free

Four rules cover the useful cases and the fifth slot is the one you will want
when traffic shows something specific. Fine to leave empty.

### The one rate limit rule (Free)

Expression:

```
(http.host eq "astraea.example.com") and starts_with(http.request.uri.path, "/api/")
```

- Count by: **IP address**
- Requests: **40**
- Period: **10 seconds**
- Action: **Block**
- Mitigation timeout: **10 seconds**

Why 40: a full page load is one document plus around a dozen assets plus zero
to two API calls, and none of the assets are counted here. Forty API requests
in ten seconds from one address is a script, not a reader. The Worker's own
limits are deliberately tighter per route (subscribe 6 per 10 minutes,
assistant 20 per hour, transfers 6 per hour), so this rule sits far above them
and never competes with legitimate behaviour. It catches the flood that would
otherwise become 40 Worker invocations and 40 D1 writes.

Free mitigation is only ten seconds, so a false positive costs ten seconds,
not an hour. That is also why long bans belong in the Worker.

## Pro plan changes

Pro is worth it for three reasons: 20 custom rules, a one minute counting
window, and a one hour mitigation timeout. Keep the four rules above, then:

1. **Raise the burst rule.** One rate limiting rule at 60 requests per minute
   per IP on `/api/`, action Block, mitigation 10 minutes. Ten minutes is long
   enough to matter and short enough that a shared office NAT recovers without
   you.
2. **Add a second rate limiting rule for documents.** `not
   starts_with(http.request.uri.path, "/api/")`, 300 requests per minute per
   IP, action Managed Challenge, mitigation 30 minutes. This absorbs a
   refresh loop or a scraper that walks the SPA without touching the API.
3. **Deploy the full Cloudflare Managed Ruleset** in addition to the Free one,
   and the OWASP Core Ruleset in anomaly scoring mode with a threshold of 40.
   Watch Security Events for a week before lowering it.
4. **Use the extra custom rule slots for evidence, not guesswork.** After a
   week of Security Events, add rules for the specific ASNs or paths that
   actually appeared. Do not start with country blocks or hosting-provider
   blocks; they catch real users on VPNs and mobile networks and are hard to
   tune back.

Do not lower the edge rate limit to the Worker's own numbers. The Worker limits
are per route and per window; duplicating them at the edge means one short
burst can trigger both layers and makes the 24 hour block look arbitrary.

## Testing without locking yourself out

### Before any rule

1. Record your address: `curl -s https://www.cloudflare.com/cdn-cgi/trace | grep '^ip='`
2. Save that address in rule 1, and save the rule before creating any other.
3. Log in to the Cloudflare dashboard from a second network (phone hotspot) and
   leave the tab open. That is your way back in if the first rule is wrong.
4. Export the current ruleset so you can restore it:

```bash
curl -s "https://api.cloudflare.com/client/v4/zones/$ZONE_ID/rulesets/phases/http_request_firewall_custom/entrypoint" \
  -H "Authorization: Bearer $CF_API_TOKEN" > edge-rules-backup.json
```

Use an API token scoped to **Zone > WAF > Edit** for that zone only, and keep it
out of the repository. The same token lets you clear the rules from any network:

```bash
# Remove all custom rules (rollback).
curl -s -X PUT "https://api.cloudflare.com/client/v4/zones/$ZONE_ID/rulesets/phases/http_request_firewall_custom/entrypoint" \
  -H "Authorization: Bearer $CF_API_TOKEN" -H 'content-type: application/json' \
  --data '{"rules":[]}'

# Remove the rate limiting rule (rollback).
curl -s -X PUT "https://api.cloudflare.com/client/v4/zones/$ZONE_ID/rulesets/phases/http_ratelimit/entrypoint" \
  -H "Authorization: Bearer $CF_API_TOKEN" -H 'content-type: application/json' \
  --data '{"rules":[]}'
```

Both are safe: an empty rule list means "no edge rules", not "block
everything". Keep these two commands somewhere outside the zone, for example in
your password manager notes.

### Stage on a second hostname

Free has no `Log` action, so do not experiment on the production hostname.
Instead:

1. Add a second custom hostname, `staging.astraea.example.com`, to the same
   Sites project and the same zone, proxied.
2. Create each rule with `http.host eq "staging.astraea.example.com"` first.
3. Test from a non-owner network as described below.
4. Change only the host in the expression to the production hostname and save.
5. Once the production hostname is live, delete the staging hostname.

The alternatives are worse: a rule-wide "Managed Challenge" is not a dry run,
and the dashboard's test button does not exist for custom rules on Free.

### Checks that prove a rule fired

`cf-mitigated` is the header Cloudflare sets when its security products handled
a request. It is the difference between "the app said 403" and "the edge said
403".

```bash
# Scanner rule: expect 403 and cf-mitigated: block.
curl -sI https://astraea.example.com/wp-login.php | grep -i -E 'HTTP/|cf-mitigated'

# Owner skip: the same URL from the owner address should return 200 and the SPA,
# with no cf-mitigated header.
curl -sI https://astraea.example.com/wp-login.php | grep -i -E 'HTTP/|cf-mitigated'

# The app's own owner check still runs and still refuses the list.
curl -s -o /dev/null -w '%{http_code}\n' https://astraea.example.com/api/security/ips
# 403 from the Worker when signed out, not a Cloudflare block page.
```

Rate limit, from a non-owner network. Sixty subscribe attempts with an invalid
body: the app answers 400/422, and the edge starts answering 429 partway
through.

```bash
seq 1 60 | xargs -P 10 -I{} curl -s -o /dev/null -w '%{http_code}\n' \
  -X POST https://astraea.example.com/api/subscribe \
  -H 'content-type: application/json' --data '{"email":"not-an-email"}'
```

Run it twice: once as a normal visitor (expect no 429 from the edge) and once
as the owner (expect no 429 at all, because rule 1 skips the rate limit). Do
not run this against the production hostname until the rule has been staged.
The Worker's own subscribe limit is 6 per 10 minutes, so a 429 alone does not
prove which layer answered; check `cf-mitigated` on one of the 429 responses:

```bash
curl -sI -X POST https://astraea.example.com/api/subscribe \
  -H 'content-type: application/json' --data '{"email":"not-an-email"}' \
  | grep -i -E 'HTTP/|cf-mitigated|retry-after'
```

Cloudflare rate limit blocks return 429 with `cf-mitigated: challenge` or
`block`; the Worker's 429 has no `cf-mitigated` header.

### Test the challenge rule deliberately

Threat score is not something you can fake with curl. To prove rule 4 works,
temporarily add a header condition on the staging hostname:

```
(http.host eq "staging.astraea.example.com") and
http.request.headers["x-waf-test"][0] eq "1"
```

Request the staging home page with and without `-H 'x-waf-test: 1'` and confirm
one answer carries the challenge. Then remove the condition. Never leave a test
header condition in a rule that matches the production hostname.

### After the rules are live

Run through the flows that matter and confirm they still work from a normal
browser, not just curl:

1. Load the app and cast a chart.
2. Submit the subscribe form with a real address you control, then confirm from
   the mail.
3. Ask the assistant one question, if `OPENAI_API_KEY` is set.
4. Send a test webhook from the Paystack dashboard and confirm the delivery log
   shows 200.
5. Call `POST /api/digest?dry=1` with the bearer token and confirm it renders.
6. Open the account menu, then Security, and confirm your own address is not on
   the block list.

If any of these fail with a Cloudflare page or a challenge, rule 1 is missing a
path or your address changed. Fix that before touching the other rules.

### If you do get locked out

In order:

1. Try from the phone hotspot. The owner skip rule is tied to the home address,
   so a different network usually gets through.
2. Turn the rules off with the API rollback commands above.
3. In the dashboard, set the custom ruleset and the rate limiting rule to
   empty, or use **Security > Settings** to lower the security level.
4. Only then consider **Under Attack Mode**, and turn it off as soon as the
   rules are fixed. It challenges every visitor, including the digest
   scheduler and Paystack, and is not a permanent setting.

On Free the rate limit clears itself in ten seconds. On Pro, a mistaken one
hour mitigation is the real lockout risk, which is why the Pro rollout starts
at ten minutes.

## Operating it

- **Review weekly at first.** Security Events shows which rules matched and
  which addresses were actioned. Sort by path to spot a rule catching real
  traffic. A rule that fires only on `/wp-login.php` is working; a rule that
  fires on `/` for ordinary browsers is too broad.
- **Keep both layers.** The edge cannot see a signed-in user misusing the
  assistant, and the Worker cannot absorb a flood. Do not remove the strikes
  and D1 limits because the edge is on.
- **Do not turn on Bot Fight Mode on Free.** It challenges traffic matching
  known bot patterns and, unlike Super Bot Fight Mode, cannot be skipped with a
  custom rule. Paystack webhooks and the digest scheduler are exactly the kind
  of traffic it will challenge. Leave it off; the managed ruleset and the rules
  above cover the useful cases.
- **Re-check the plan limits when you upgrade.** Rule counts and windows change
  between plans and over time. The numbers in this document were correct at the
  time of writing; the Cloudflare dashboard is authoritative.
- **Record the expressions in the repository only after testing.** If you add
  or change a rule, update this file with the final expression and the date, so
  the next incident does not start from the dashboard.

## Quick reference

Free, in order:

| # | Match | Action |
| --- | --- | --- |
| 1 | Owner IP, `/api/health`, `/api/security/ips`, `/api/paystack/webhook`, `/api/digest` | Skip all |
| 2 | Scanner paths | Block |
| 3 | `/api/*` with a method other than GET, HEAD, POST, OPTIONS | Block |
| 4 | Non-API request with `cf.threat_score gt 20` | Managed Challenge |
| 5 | (spare) | |

Rate limit: `/api/*`, 40 requests per 10 seconds per IP, Block for 10 seconds.

Pro: same, with 60 requests per minute and a 10 minute mitigation, a second
300 per minute document rule, and the full managed rulesets.

## Country and network rules (shipped off)

`infra/waf-rules.json` carries two rules with `"enabled": false`:

- **Country challenge**: `ip.geoip.country in {"ZZ"}`. Replace `ZZ` with the
  country codes you do not serve, keep the challenge action, then enable it.
  Start with challenge, not block, and read the evidence for a week.
- **Datacenter or Tor challenge**: `ip.geoip.asnum in {0}`. Put the ASNs from
  the owner list in place of `0` and enable it only after the app-level feed
  import has shown the same ranges.

Cloudflare has no country field for "Tor"; the app layer holds the Tor exit
list in `security_nets` and shows a Turnstile check on writes. Use the edge rule
for the ASNs that keep coming back. `SECURITY-PROGRAM.md` sections 4 and 12
cover the feed import and the order of rollout.
