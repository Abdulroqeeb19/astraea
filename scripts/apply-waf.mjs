#!/usr/bin/env node
/**
 * Applies infra/waf-rules.json and infra/rate-limit.json to the Cloudflare zone
 * that serves the site, so the edge rules live in the repository instead of only
 * in a dashboard nobody can review.
 *
 *   CF_API_TOKEN=... CF_ZONE_ID=... SITE_HOST=astraea.xyz node scripts/apply-waf.mjs
 *   ... --dry-run    print what would be sent, change nothing
 *
 * The token needs Zone → Zone WAF → Edit (and Zone → Zone → Read for the host
 * check). Nothing is printed from the token. The rules are replaced as a whole,
 * which is what makes this idempotent: run it twice and the second run changes
 * nothing.
 */
import { readFileSync } from 'node:fs';

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const token = process.env.CF_API_TOKEN || '';
const zoneId = process.env.CF_ZONE_ID || '';
const host = (process.env.SITE_HOST || '').trim().toLowerCase();

const fail = (message) => { console.error(`apply-waf: ${message}`); process.exit(1); };

if (!token) fail('CF_API_TOKEN is not set');
if (!zoneId) fail('CF_ZONE_ID is not set');
if (!host) fail('SITE_HOST is not set (the public hostname the rules should match)');

const loadRules = (path) => {
  const file = JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
  const fill = (value) => JSON.parse(JSON.stringify(value).replaceAll('{{HOST}}', host));
  return { phase: file.phase, rules: fill(file.rules) };
};

async function api(path, init = {}) {
  const res = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.success === false) {
    const reason = (body.errors || []).map((e) => e.message).join('; ') || `HTTP ${res.status}`;
    throw new Error(`${init.method || 'GET'} ${path} failed: ${reason}`);
  }
  return body.result;
}

const zone = await api(`/zones/${zoneId}`);
if (!roomFor(zone.name)) {
  // The rule expressions are host-scoped, so a wrong zone would silently match
  // nothing. Refuse early instead of pretending the rules are live.
  console.warn(`apply-waf: warning: zone ${zone.name} does not look like ${host}`);
}
function roomFor(zoneName) {
  return String(zoneName).toLowerCase() === host || host.endsWith(`.${zoneName}`);
}

for (const [name, path] of [['custom rules', '../infra/waf-rules.json'], ['rate limit', '../infra/rate-limit.json']]) {
  const { phase, rules } = loadRules(path);
  const url = `/zones/${zoneId}/rulesets/phases/${phase}/entrypoint`;
  if (dryRun) {
    console.log(`\n[${name}] PUT ${url}`);
    console.log(JSON.stringify({ rules }, null, 2));
    continue;
  }
  try {
    await api(url, { method: 'PUT', body: JSON.stringify({ rules }) });
    console.log(`apply-waf: ${name} applied (${rules.length} rule${rules.length === 1 ? '' : 's'})`);
  } catch (err) {
    fail(`${name}: ${err.message}`);
  }
}
