/**
 * Request-level threat detection, evidence logging and escalating bans.
 *
 * The Worker cannot program a firewall, so this module is the application
 * layer: it reads each request before any route runs, turns obvious attack
 * signatures into a score, keeps one evidence row per request in D1, and bans
 * a repeat offender for 1 hour, 24 hours, 7 days and then permanently. The
 * edge rules in `infra/` and `EDGE-PROTECTION.md` stay the outer layer.
 *
 * Rules that keep normal readers safe:
 * - A missing table, a D1 error or a missing address fails open. Nobody is
 *   locked out because the database had a bad minute.
 * - The allowlist always wins: the owner's addresses, machine callers and a
 *   Googlebot that passes both DNS checks are never blocked.
 * - A single odd request is evidence, not a ban. A ban needs 30 points inside
 *   10 minutes, or one high-confidence signature (a honeypot path, SQL
 *   injection, path traversal) worth a short first ban.
 * - No retaliation and no scanning: this module only reads its own traffic.
 */
import { migrate } from './migrate.js';
import { getUser } from './accounts.js';

/** 1 hour, 24 hours, 7 days, then permanent. Index 0 is the first ban. */
export const BAN_LADDER = [60 * 60 * 1000, 24 * 60 * 60 * 1000, 7 * 24 * 60 * 60 * 1000, 0];
export const THRESHOLD = 30;
export const WINDOW_MS = 10 * 60 * 1000;
export const RETENTION_DAYS = 90;

/** Paths no real visitor asks for. A hit is a scanner, not a mistake. */
export const HONEYPOT = [
  '/.env', '/.git', '/.aws', '/.ssh', '/wp-admin', '/wp-login.php', '/wp-content',
  '/xmlrpc.php', '/phpmyadmin', '/pma', '/admin.php', '/config.json', '/backup.zip',
  '/server-status', '/vendor/', '/cgi-bin/', '/actuator', '/.well-known/security.txt.bak',
];

const SCANNER_UA = /sqlmap|nikto|nmap|masscan|zgrab|nuclei|acunetix|wpscan|dirbuster|gobuster|dirb|hydra|nessus|openvas|qualys|whatweb|joomscan|w3af|skipfish|zap\/|burp|censys|shodan|paloalto|xpanel|morfeus/i;
const BAD_METHOD = new Set(['TRACE', 'TRACK', 'CONNECT', 'PROPFIND', 'PUT', 'DELETE', 'PATCH']);

/** Hostile patterns, checked against the decoded path and query only. */
const SIGNATURES = [
  { kind: 'sqli', score: 25, re: /(union\s+(all\s+)?select|information_schema|sleep\s*\(|benchmark\s*\(|pg_sleep|waitfor\s+delay|'\s*or\s*'?1'?\s*=\s*'?1|"\s*or\s*"1"\s*=\s*"1|;\s*drop\s+table)/i },
  { kind: 'xss', score: 20, re: /(<script|%3cscript|javascript\s*:|onerror\s*=|onload\s*=|document\.cookie|<svg\/onload)/i },
  { kind: 'traversal', score: 20, re: /(\.\.\/|\.\.\\|%2e%2e(%2f|%5c|\/)|%252e%252e|\/etc\/passwd|\/proc\/self|boot\.ini)/i },
  { kind: 'injection', score: 15, re: /(\$\{jndi:|%24%7bjndi|\(\)\s*\{\s*:|;cat\s+\/|`id`|\|\s*whoami)/i },
];

const schemas = new WeakMap();

/** Create the tables this module needs, once per database object. */
export function ready(db) {
  if (!db) return Promise.resolve();
  if (!schemas.has(db)) {
    const promise = (async () => {
      await migrate(db);
      for (const sql of SCHEMA) await db.prepare(sql).run();
    })();
    schemas.set(db, promise);
    promise.catch(() => { schemas.delete(db); });
  }
  return schemas.get(db);
}

export const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS security_events (id TEXT PRIMARY KEY, ip TEXT NOT NULL, method TEXT NOT NULL, path TEXT NOT NULL, status INTEGER NOT NULL, kind TEXT, score INTEGER NOT NULL, ua TEXT, user_sub TEXT, country TEXT, asn TEXT, created_at TEXT NOT NULL)',
  'CREATE INDEX IF NOT EXISTS security_events_created ON security_events (created_at)',
  'CREATE INDEX IF NOT EXISTS security_events_ip ON security_events (ip, created_at)',
  'CREATE TABLE IF NOT EXISTS security_blocks (key TEXT PRIMARY KEY, reason TEXT NOT NULL, first_seen INTEGER NOT NULL, last_seen INTEGER NOT NULL, hits INTEGER NOT NULL, strikes INTEGER NOT NULL, window_start INTEGER NOT NULL, level INTEGER NOT NULL, ban_until INTEGER NOT NULL, permanent INTEGER NOT NULL, asn TEXT, country TEXT)',
  'CREATE INDEX IF NOT EXISTS security_blocks_until ON security_blocks (ban_until)',
  'CREATE TABLE IF NOT EXISTS security_allowlist (cidr TEXT PRIMARY KEY, label TEXT NOT NULL, created_at TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS security_nets (cidr TEXT PRIMARY KEY, kind TEXT NOT NULL, label TEXT, updated_at TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS security_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL)',
];

/* ------------------------------------------------------------------ */
/* addresses and ranges                                                */
/* ------------------------------------------------------------------ */

/** IPv4 to an unsigned integer, or null. */
function v4(value) {
  const parts = String(value).split('.');
  if (parts.length !== 4) return null;
  let out = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n > 255) return null;
    out = out * 256 + n;
  }
  return out;
}

/** IPv6 to 8 numbers, or null. Handles `::` and a dotted last group. */
function v6(value) {
  let text = String(value).toLowerCase();
  const zone = text.indexOf('%');
  if (zone >= 0) text = text.slice(0, zone);
  if (!text.includes(':')) return null;
  const halves = text.split('::');
  if (halves.length > 2) return null;
  const parse = (part) => (part ? part.split(':') : []);
  let head = parse(halves[0]);
  let tail = parse(halves[1] || '');
  if (text.includes('::') && halves.length === 1) tail = [];
  const expand = (list) => {
    const out = [];
    for (const group of list) {
      if (group.includes('.')) {
        const n = v4(group);
        if (n === null) return null;
        out.push(Math.floor(n / 65536), n % 65536);
      } else {
        if (!/^[0-9a-f]{1,4}$/.test(group)) return null;
        out.push(parseInt(group, 16));
      }
    }
    return out;
  };
  const h = expand(head);
  const t = expand(tail);
  if (!h || !t) return null;
  if (!text.includes('::') && h.length !== 8) return null;
  if (h.length + t.length > 8) return null;
  return [...h, ...Array(8 - h.length - t.length).fill(0), ...t];
}

/**
 * Does `ip` fall inside `cidr`? Accepts a bare address or address/prefix.
 * Returns false for anything it cannot parse, so a typo never allows a range.
 */
export function cidrContains(cidr, ip) {
  const [base, bits] = String(cidr || '').split('/');
  const limit = bits === undefined ? (base.includes(':') ? 128 : 32) : Number(bits);
  if (!Number.isInteger(limit)) return false;
  const a = base.includes(':') ? v6(base) : v4(base);
  const b = String(ip || '').includes(':') ? v6(ip) : v4(ip);
  if (a === null || b === null) return false;
  if ((base.includes(':') !== String(ip).includes(':'))) return false;
  if (base.includes(':')) {
    if (limit < 0 || limit > 128) return false;
    for (let i = 0; i < 8; i += 1) {
      const remaining = limit - i * 16;
      if (remaining <= 0) break;
      const mask = remaining >= 16 ? 0xffff : (0xffff << (16 - remaining)) & 0xffff;
      if ((a[i] & mask) !== (b[i] & mask)) return false;
    }
    return true;
  }
  if (limit < 0 || limit > 32) return false;
  if (limit === 0) return true;
  const mask = limit === 32 ? 0xffffffff : (0xffffffff << (32 - limit)) >>> 0;
  return ((a & mask) >>> 0) === ((b & mask) >>> 0);
}

/** A stored range, or a single address, or null when the text is neither. */
export function validCidr(value) {
  const text = String(value ?? '').trim().toLowerCase();
  const [base, bits, extra] = text.split('/');
  if (extra !== undefined || !base) return null;
  const wide = base.includes(':');
  const address = wide ? v6(base) : v4(base);
  if (address === null) return null;
  if (bits !== undefined) {
    const n = Number(bits);
    if (!Number.isInteger(n) || n < 0 || n > (wide ? 128 : 32)) return null;
  }
  return text;
}

const isIp = (value) => {
  const text = String(value || '');
  return text.includes(':') ? v6(text) !== null : v4(text) !== null;
};

/* ------------------------------------------------------------------ */
/* detection                                                           */
/* ------------------------------------------------------------------ */

/** True when the user agent looks like a known attack tool. */
export function scannerAgent(ua) {
  return SCANNER_UA.test(String(ua || ''));
}

/**
 * Score one request from what it asks for, without touching storage.
 * Returns `{ kind, score }`; score 0 means nothing hostile was visible.
 */
export function detectThreat({ path = '/', query = '', method = 'GET', ua = '' } = {}) {
  const raw = `${path}?${query}`;
  let decoded = raw;
  try { decoded = decodeURIComponent(raw); } catch { /* keep the raw text */ }
  const hay = `${decoded} ${raw}`.toLowerCase();
  const cleanPath = String(path).toLowerCase();

  if (HONEYPOT.some((p) => cleanPath === p || cleanPath.startsWith(p))) {
    return { kind: 'honeypot', score: 40 };
  }
  for (const sig of SIGNATURES) {
    if (sig.re.test(hay)) return { kind: sig.kind, score: sig.score };
  }
  if (scannerAgent(ua)) return { kind: 'scanner', score: 15 };
  if (BAD_METHOD.has(String(method).toUpperCase())) return { kind: 'bad-method', score: 10 };
  return { kind: '', score: 0 };
}

/** Response types that mean enumeration when they arrive in a flood. */
export function enumerationStatus(status) {
  return status === 401 || status === 403 || status === 404;
}

/* ------------------------------------------------------------------ */
/* allowlist                                                           */
/* ------------------------------------------------------------------ */

/** Paths machine callers use. They bypass the reputation gate, not the routes. */
export const ALLOW_PATHS = new Set([
  '/api/health', '/api/security/ips', '/api/paystack/webhook', '/api/resend/webhook', '/api/digest',
]);

function csv(value) {
  return String(value || '').split(',').map((s) => s.trim()).filter(Boolean);
}

/** Addresses from the environment: OWNER_IPS and ALLOW_IPS, single or CIDR. */
export function envAllow(env, ip) {
  if (!ip) return '';
  for (const entry of [...csv(env?.OWNER_IPS), ...csv(env?.ALLOW_IPS)]) {
    if (validCidr(entry) && cidrContains(entry, ip)) return 'owner';
  }
  return '';
}

/* Verified Googlebot: reverse DNS must end in googlebot.com or google.com and
   the forward lookup must return the same address. A failed lookup is a "no",
   never an error. Results are cached for an hour in this isolate. */
const bots = new Map();

/** True only when both DNS checks pass. */
export async function verifiedGooglebot(ip, ua, now = Date.now()) {
  if (!/googlebot/i.test(String(ua || '')) || !isIp(ip)) return false;
  const hit = bots.get(ip);
  if (hit && hit.until > now) return hit.ok;
  const finish = (ok) => { bots.set(ip, { ok, until: now + 3600_000 }); return ok; };
  try {
    const ptr = ip.includes(':')
      ? ip.split(':').reverse().join('.') + '.ip6.arpa'
      : ip.split('.').reverse().join('.') + '.in-addr.arpa';
    const names = await lookupPtr(ptr);
    const name = names.find((n) => /\.(googlebot|google)\.com$/i.test(n));
    if (!name) return finish(false);
    const forward = await lookupAddr(name);
    return finish(forward.includes(ip));
  } catch {
    return finish(false);
  }
}

async function doh(params) {
  const res = await fetch(`https://dns.google/resolve?${params}`, {
    headers: { accept: 'application/dns-json' },
  });
  if (!res.ok) throw new Error(`dns ${res.status}`);
  const body = await res.json();
  return (body.Answer || []).map((a) => String(a.data || '').replace(/\.$/, '')).filter(Boolean);
}

const lookupPtr = (name) => doh(`name=${encodeURIComponent(name)}&type=PTR`);
const lookupAddr = (name) => doh(`name=${encodeURIComponent(name)}&type=A`);

/* ------------------------------------------------------------------ */
/* policy                                                              */
/* ------------------------------------------------------------------ */

const cache = new Map();

async function settings(db, now) {
  const hit = cache.get('settings');
  if (hit && hit.until > now) return hit.value;
  const value = { block: [], challenge: [] };
  try {
    const { results } = await db.prepare('SELECT key, value FROM security_settings').all();
    for (const row of results || []) {
      if (row.key === 'block_countries') value.block = String(row.value || '').split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
      if (row.key === 'challenge_countries') value.challenge = String(row.value || '').split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
    }
  } catch { /* unset means every country is served */ }
  cache.set('settings', { value, until: now + 60_000 });
  return value;
}

async function ranges(db, kind, now) {
  const key = `ranges:${kind}`;
  const hit = cache.get(key);
  if (hit && hit.until > now) return hit.value;
  let value = [];
  try {
    const { results } = await db.prepare('SELECT cidr FROM security_nets WHERE kind = ?').bind(kind).all();
    value = (results || []).map((r) => r.cidr);
  } catch { value = []; }
  cache.set(key, { value, until: now + 60_000 });
  return value;
}

/* One form field from a small urlencoded body, without consuming the request
   the route will read later. Only runs when Turnstile is configured. */
async function formToken(request) {
  const type = request.headers.get('content-type') || '';
  if (!type.includes('application/x-www-form-urlencoded')) return '';
  const length = Number(request.headers.get('content-length') || 0);
  if (length > 32768) return '';
  try {
    const body = await request.clone().text();
    return new URLSearchParams(body.slice(0, 32768)).get('cf-turnstile-response') || '';
  } catch {
    return '';
  }
}

/** Clear the per-isolate caches after the owner changes a rule. */
export function clearCaches() {
  cache.clear();
  bots.clear();
}

/**
 * Is this address blocked? Returns `{ until, permanent, retryAfter, reason }`
 * or null. A range ban and an exact ban both count.
 */
export async function blocked(env, ip, now = Date.now()) {
  if (!env?.DB || !ip) return null;
  try {
    await ready(env.DB);
    const row = await env.DB.prepare('SELECT reason, ban_until, permanent FROM security_blocks WHERE key = ?')
      .bind(ip).first();
    if (row) {
      const permanent = Number(row.permanent) === 1;
      const until = Number(row.ban_until) || 0;
      if (permanent || until > now) {
        return {
          until: permanent ? 0 : until,
          permanent,
          retryAfter: permanent ? 86400 : Math.max(1, Math.ceil((until - now) / 1000)),
          reason: row.reason || 'abuse',
        };
      }
    }
    for (const kind of ['ban']) {
      const list = await ranges(env.DB, kind, now);
      const hit = list.find((cidr) => cidrContains(cidr, ip));
      if (hit) {
        return { until: 0, permanent: true, retryAfter: 86400, reason: `range ${hit}` };
      }
    }
    return null;
  } catch (err) {
    console.error('threat block lookup failed', err.message);
    return null;
  }
}

/** The allowlist rows, loaded once a minute per isolate. */
async function allowedRanges(db, now) {
  const hit = cache.get('allow');
  if (hit && hit.until > now) return hit.value;
  let value = [];
  try {
    const { results } = await db.prepare('SELECT cidr FROM security_allowlist').all();
    value = (results || []).map((r) => r.cidr);
  } catch { value = []; }
  cache.set('allow', { value, until: now + 60_000 });
  return value;
}

/* The action the challenge widget stamps on its token. A token carrying any
   other action is rejected, so a token minted for another surface cannot be
   replayed here. */
const TURNSTILE_ACTION = 'security_challenge';

async function turnstile(env, token, ip) {
  if (!env?.TURNSTILE_SECRET) return null;
  if (typeof token !== 'string' || token.length === 0 || token.length > 2048) return false;
  const expectedHostnames = new Set(
    String(env.TURNSTILE_HOSTNAMES || '').split(',').map((host) => host.trim()).filter(Boolean),
  );
  if (expectedHostnames.size === 0) return false;
  const form = new URLSearchParams({
    secret: env.TURNSTILE_SECRET,
    response: token,
  });
  if (ip) form.set('remoteip', ip);
  let result;
  try {
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      signal: AbortSignal.timeout(10_000),
      body: form,
    });
    if (!res.ok) return false;
    result = await res.json();
  } catch {
    return false;
  }
  return (
    result?.success === true &&
    result?.action === TURNSTILE_ACTION &&
    expectedHostnames.has(String(result?.hostname || ''))
  );
}

/**
 * Decide what to do with a request before it reaches a route.
 *
 * Returns `{ block }` for a hard 403, `{ challenge }` when a flagged network
 * must pass Turnstile, and `{ allow, kind, score }` otherwise. Never throws.
 */
export async function inspect(request, env, url) {
  const ip = String(request.headers.get('cf-connecting-ip') || '').trim();
  const ua = request.headers.get('user-agent') || '';
  const path = url.pathname;
  const method = request.method;
  const seen = detectThreat({ path, query: url.search.slice(1), method, ua });
  const info = { ip, allow: '', kind: seen.kind, score: seen.score, action: 'pass' };

  if (ALLOW_PATHS.has(path)) return { ...info, allow: 'path' };
  if (envAllow(env, ip)) return { ...info, allow: 'owner' };
  if (!env?.DB || !ip) return { ...info, action: seen.score >= 20 ? 'evidence' : 'pass' };

  try {
    const allow = await allowedRanges(env.DB, Date.now());
    if (allow.some((cidr) => cidrContains(cidr, ip))) return { ...info, allow: 'allowlist' };
    if (await verifiedGooglebot(ip, ua)) return { ...info, allow: 'googlebot' };

    const ban = await blocked(env, ip);
    if (ban) {
      return { ...info, block: { retryAfter: ban.retryAfter, permanent: ban.permanent } };
    }

    const country = String(request.cf?.country || '').toUpperCase();
    const policy = await settings(env.DB, Date.now());
    if (country && policy.block.includes(country)) return { ...info, block: { retryAfter: 86400, permanent: false } };
    const netKind = (await ranges(env.DB, 'tor', Date.now())).some((c) => cidrContains(c, ip))
      ? 'tor'
      : (await ranges(env.DB, 'datacenter', Date.now())).some((c) => cidrContains(c, ip))
        ? 'datacenter' : '';
    const challenged = netKind || (country && policy.challenge.includes(country));
    if (challenged) {
      if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
        return { ...info, action: 'challenge-flag', net: netKind || 'country' };
      }
      const token = request.headers.get('cf-turnstile-response') || await formToken(request);
      const ok = await turnstile(env, token, ip);
      if (ok === false) return { ...info, challenge: { net: netKind || 'country' } };
      if (ok === null) return { ...info, action: 'challenge-flag', net: netKind || 'country' };
      return { ...info, action: 'challenge-passed', net: netKind || 'country' };
    }
    return { ...info, action: seen.score >= 20 ? 'evidence' : 'pass' };
  } catch (err) {
    console.error('threat inspect failed', err.message);
    return info;
  }
}

/* ------------------------------------------------------------------ */
/* evidence and escalation                                             */
/* ------------------------------------------------------------------ */

function scoreOf(status, seen) {
  if (seen.score) return seen.score;
  if (status === 401) return 6;
  if (status === 403) return 6;
  if (status === 404) return 2;
  if (status === 405) return 3;
  if (status === 413) return 8;
  if (status === 429) return 4;
  return 0;
}

async function countEnumeration(db, ip, now) {
  try {
    const row = await db.prepare(
      "SELECT COUNT(*) AS n FROM security_events WHERE ip = ? AND status IN (401, 403, 404) AND created_at > ?",
    ).bind(ip, new Date(now - WINDOW_MS).toISOString()).first();
    return Number(row?.n) || 0;
  } catch {
    return 0;
  }
}

/**
 * Add points to an address. Two paths lead to a ban: 30 points inside ten
 * minutes from many small answers, or one signature worth 20 or more (a
 * honeypot, SQL injection, traversal). Each ban moves one step up the ladder;
 * the fourth is permanent. A permanent ban is never overwritten by a short one.
 */
export async function recordStrike(env, ip, { reason = 'abuse', score = 1, country = '', asn = '' } = {}, now = Date.now()) {
  if (!env?.DB || !ip || !isIp(ip)) return { banned: false };
  const points = Math.max(1, Math.min(100, Math.floor(Number(score) || 1)));
  try {
    await ready(env.DB);
    const row = await env.DB.prepare(
      'SELECT strikes, window_start, level, permanent FROM security_blocks WHERE key = ?',
    ).bind(ip).first();
    const fresh = !row || Number(row.window_start) <= now - WINDOW_MS;
    const strikes = (fresh ? 0 : Number(row.strikes) || 0) + points;
    const level = Math.min(BAN_LADDER.length, Number(row?.level) || 0);
    const permanent = Number(row?.permanent) === 1;
    const breach = strikes >= THRESHOLD || points >= 20;
    const maybePermanent = breach && !permanent && level + 1 >= BAN_LADDER.length;

    if (!breach || permanent) {
      await env.DB.prepare(
        `INSERT INTO security_blocks (key, reason, first_seen, last_seen, hits, strikes, window_start, level, ban_until, permanent, asn, country)
         VALUES (?, ?, ?, ?, 1, ?, ?, ?, 0, 0, ?, ?)
         ON CONFLICT(key) DO UPDATE SET
           reason = excluded.reason, last_seen = excluded.last_seen, hits = security_blocks.hits + 1,
           strikes = CASE WHEN security_blocks.window_start <= ? THEN excluded.strikes ELSE security_blocks.strikes + ? END,
           window_start = CASE WHEN security_blocks.window_start <= ? THEN ? ELSE security_blocks.window_start END,
           asn = excluded.asn, country = excluded.country`,
      ).bind(
        ip, reason, now, now, strikes, fresh ? now : Number(row?.window_start) || now, level,
        asn, country, now - WINDOW_MS, points, now - WINDOW_MS, now,
      ).run();
      return { banned: false, strikes };
    }

    const next = Math.min(BAN_LADDER.length, level + 1);
    const until = maybePermanent ? 0 : now + BAN_LADDER[next - 1];
    await env.DB.prepare(
      `INSERT INTO security_blocks (key, reason, first_seen, last_seen, hits, strikes, window_start, level, ban_until, permanent, asn, country)
       VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET
         reason = excluded.reason, last_seen = excluded.last_seen, hits = security_blocks.hits + 1,
         strikes = 0, window_start = ?, level = ?, ban_until = ?, permanent = ?,
         asn = excluded.asn, country = excluded.country`,
    ).bind(
      ip, reason, now, now, strikes, now, next, until, maybePermanent ? 1 : 0, asn, country, now, next, until, maybePermanent ? 1 : 0,
    ).run();
    await alert(env, {
      kind: maybePermanent ? 'permanent ban' : 'ban',
      ip, reason, hours: maybePermanent ? 0 : Math.round(BAN_LADDER[next - 1] / 3600000),
      country,
    });
    return { banned: true, level: next, until, permanent: maybePermanent };
  } catch (err) {
    console.error('threat strike failed', err.message);
    return { banned: false };
  }
}

/**
 * Store one evidence row for the request and score it. Runs after the answer
 * is built, so it can never delay or change the reply.
 */
export async function record(env, request, url, response, info = {}) {
  if (!env?.DB) return;
  const ip = info.ip || String(request.headers.get('cf-connecting-ip') || '').trim();
  if (!ip || !isIp(ip)) return;
  const now = Date.now();
  const method = String(request.method || 'GET').slice(0, 12);
  const path = String(url.pathname || '/').slice(0, 300);
  const ua = String(request.headers.get('user-agent') || '').slice(0, 300);
  const status = Number(response?.status) || 0;
  const seen = info.kind ? { kind: info.kind, score: info.score } : detectThreat({ path, query: url.search.slice(1), method, ua });
  let score = scoreOf(status, seen);
  let kind = seen.kind;
  const country = String(request.cf?.country || '').toUpperCase().slice(0, 2);
  const asn = String(request.cf?.asn || '').slice(0, 12);

  /* A page load fetches about fifteen immutable assets. Logging each one would
     spend the D1 write budget on files that cannot be changed by a request, so
     a successful asset read is skipped. A hostile or failed asset request is
     still recorded and scored. */
  const asset = /^\/assets\//.test(path) || /\.(js|css|map|png|jpe?g|gif|svg|webp|ico|woff2?)$/i.test(path);
  if (asset && (status === 200 || status === 304) && (method === 'GET' || method === 'HEAD') && !seen.score) return;

  try {
    await ready(env.DB);
    let userSub = '';
    if (request.headers.get('cookie') && env.AUTH_SECRET) {
      try { userSub = String((await getUser(request, env))?.sub || '').slice(0, 80); } catch { userSub = ''; }
    }
    if (enumerationStatus(status)) {
      const count = await countEnumeration(env.DB, ip, now);
      if (count >= 20) {
        score = Math.max(score, 15);
        kind = kind || 'enumeration';
      }
    }
    await env.DB.prepare(
      'INSERT INTO security_events (id, ip, method, path, status, kind, score, ua, user_sub, country, asn, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ).bind(
      crypto.randomUUID(), ip, method, path, status, kind || '', score, ua, userSub, country, asn,
      new Date(now).toISOString(),
    ).run();

    if (score > 0 && !info.allow) {
      await recordStrike(env, ip, {
        reason: `${kind || 'response'} ${status} ${path}`.slice(0, 80), score, country, asn,
      }, now);
    }

    /* One in two hundred requests sweeps old evidence. The table is
       append-only for every route; only this sweep deletes, and only by age. */
    if (Math.random() < 0.005) {
      await env.DB.prepare('DELETE FROM security_events WHERE created_at < ?')
        .bind(new Date(now - RETENTION_DAYS * 86400000).toISOString()).run();
    }
  } catch (err) {
    console.error('threat log failed', err.message);
  }
}

/* ------------------------------------------------------------------ */
/* alerts                                                              */
/* ------------------------------------------------------------------ */

/**
 * Tell the owner about a ban or a spike. Telegram only, and only when both
 * values are set; a failed alert never changes the traffic decision.
 */
export async function alert(env, event) {
  const token = env?.TELEGRAM_BOT_TOKEN;
  const chat = env?.TELEGRAM_CHAT_ID;
  const text = `[cosmoryth] ${event.kind}: ${event.ip || 'unknown'} ${event.reason ? `- ${event.reason}` : ''}`;
  if (token && chat) {
    try {
      await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ chat_id: chat, text: text.slice(0, 500) }),
      });
    } catch (err) {
      console.error('security alert failed', err.message);
    }
  } else if (event.kind === 'permanent ban' || event.kind === 'spike') {
    console.warn(JSON.stringify({ event: 'security.alert', ...event }));
  }
}

/* ------------------------------------------------------------------ */
/* owner actions                                                       */
/* ------------------------------------------------------------------ */

/** Add a range to the allowlist and clear any block it carries. */
export async function allowRange(db, cidr, label = 'owner') {
  const range = validCidr(cidr);
  if (!db || !range) return false;
  try {
    await ready(db);
    await db.prepare('INSERT OR REPLACE INTO security_allowlist (cidr, label, created_at) VALUES (?, ?, ?)')
      .bind(range, String(label).slice(0, 80), new Date().toISOString()).run();
    await db.prepare('DELETE FROM security_blocks WHERE key = ?').bind(range).run();
    clearCaches();
    return true;
  } catch (err) {
    console.error('threat allow failed', err.message);
    return false;
  }
}

/** Remove a range from the allowlist. */
export async function denyRange(db, cidr) {
  const range = validCidr(cidr);
  if (!db || !range) return false;
  try {
    await ready(db);
    await db.prepare('DELETE FROM security_allowlist WHERE cidr = ?').bind(range).run();
    clearCaches();
    return true;
  } catch (err) {
    console.error('threat deny failed', err.message);
    return false;
  }
}

/** Release an address or range and reset its ladder. */
export async function release(db, key) {
  const range = validCidr(key);
  if (!db || !range) return false;
  try {
    await ready(db);
    await db.prepare('DELETE FROM security_blocks WHERE key = ?').bind(range).run();
    clearCaches();
    return true;
  } catch (err) {
    console.error('threat release failed', err.message);
    return false;
  }
}

/** Ban a single address or range by hand. `minutes` 0 means permanent. */
export async function banRange(db, key, { minutes = 1440, reason = 'blocked by the owner' } = {}, now = Date.now()) {
  const range = validCidr(key);
  if (!db || !range) return false;
  const permanent = Number(minutes) === 0;
  const until = permanent ? 0 : now + Math.max(5, Math.min(525600, Number(minutes) || 1440)) * 60000;
  try {
    await ready(db);
  } catch (err) {
    console.error('threat ban failed', err.message);
    return false;
  }
  await db.prepare(
    `INSERT INTO security_blocks (key, reason, first_seen, last_seen, hits, strikes, window_start, level, ban_until, permanent, asn, country)
     VALUES (?, ?, ?, ?, 1, 0, ?, ?, ?, ?, '', '')
     ON CONFLICT(key) DO UPDATE SET
       reason = excluded.reason, ban_until = excluded.ban_until, permanent = excluded.permanent,
       level = MAX(security_blocks.level, excluded.level)`,
  ).bind(range, String(reason).slice(0, 80), now, now, now, permanent ? 4 : 1, until, permanent ? 1 : 0).run();
  clearCaches();
  return true;
}


/** Import a list of IPs or ranges, one per line, with a shared reason. */
export async function importList(db, text, reason = 'imported by the owner') {
  if (!db) return { imported: 0, skipped: 0 };
  const lines = String(text || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean).slice(0, 5000);
  let imported = 0;
  let skipped = 0;
  for (const line of lines) {
    if (await banRange(db, line, { minutes: 0, reason })) imported += 1;
    else skipped += 1;
  }
  return { imported, skipped };
}

/** Country rules. Both lists are empty by default: every country is served. */
export async function setCountries(db, { block = [], challenge = [] } = {}) {
  if (!db) return false;
  const clean = (list) => [...new Set((Array.isArray(list) ? list : String(list || '').split(',')))]
    .map((c) => String(c).trim().toUpperCase()).filter((c) => /^[A-Z]{2}$/.test(c)).slice(0, 250).join(',');
  try {
    await ready(db);
    const now = new Date().toISOString();
    for (const [key, value] of [['block_countries', clean(block)], ['challenge_countries', clean(challenge)]]) {
      await db.prepare('INSERT INTO security_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at')
        .bind(key, value, now).run();
    }
    clearCaches();
    return true;
  } catch (err) {
    console.error('threat country setting failed', err.message);
    return false;
  }
}

/** Import Tor exits, open proxies or datacenter ranges from a maintained feed. */
export async function importNets(db, kind, list) {
  if (!db || !['tor', 'datacenter', 'proxy', 'ban'].includes(kind)) return { imported: 0, skipped: 0 };
  const lines = (Array.isArray(list) ? list : String(list || '').split(/\r?\n/)).map((s) => String(s).trim()).filter(Boolean);
  let imported = 0;
  let skipped = 0;
  try {
    await ready(db);
    for (const line of lines.slice(0, 10000)) {
      const cidr = validCidr(line);
      if (!cidr) { skipped += 1; continue; }
      await db.prepare('INSERT INTO security_nets (cidr, kind, label, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(cidr) DO UPDATE SET kind = excluded.kind, updated_at = excluded.updated_at')
        .bind(cidr, kind, kind, new Date().toISOString()).run();
      imported += 1;
    }
    clearCaches();
  } catch (err) {
    console.error('threat net import failed', err.message);
    return { imported: 0, skipped: lines.length };
  }
  return { imported, skipped };
}

/** Blocked rows for the owner, newest first. */
export async function listBlocks(db, { limit = 100, q = '' } = {}) {
  if (!db) return [];
  const like = `%${String(q).replace(/[%_]/g, '')}%`;
  let results = [];
  try {
    await ready(db);
    const out = await db.prepare(
      `SELECT key AS ip, reason, first_seen, last_seen, hits, level, ban_until, permanent, asn, country
       FROM security_blocks
       WHERE (? = '%%' OR key LIKE ? OR reason LIKE ? OR country LIKE ?)
       ORDER BY last_seen DESC LIMIT ?`,
    ).bind(like, like, like, like, Math.max(1, Math.min(200, Number(limit) || 100))).all();
    results = out.results || [];
  } catch (err) {
    console.error('threat list failed', err.message);
    return [];
  }
  return results.map((r) => ({
    ip: r.ip,
    reason: r.reason,
    firstSeen: new Date(Number(r.first_seen)).toISOString(),
    lastSeen: new Date(Number(r.last_seen)).toISOString(),
    hits: Number(r.hits) || 0,
    level: Number(r.level) || 0,
    permanent: Number(r.permanent) === 1,
    blockedUntil: Number(r.permanent) === 1 ? null : new Date(Number(r.ban_until)).toISOString(),
    asn: r.asn || '',
    country: r.country || '',
  }));
}

/** Raw evidence for one address, for an abuse report or a false-positive check. */
export async function evidence(db, ip, { limit = 200, since = '' } = {}) {
  if (!db || !isIp(ip)) return [];
  try {
    await ready(db);
    const from = since || new Date(Date.now() - 30 * 86400000).toISOString();
    const { results } = await db.prepare(
      'SELECT path, method, status, kind, score, ua, country, asn, created_at FROM security_events WHERE ip = ? AND created_at > ? ORDER BY created_at DESC LIMIT ?',
    ).bind(ip, from, Math.max(1, Math.min(1000, Number(limit) || 200))).all();
    return results || [];
  } catch (err) {
    console.error('threat evidence failed', err.message);
    return [];
  }
}

/** Counts by kind and country, plus the busiest addresses. */
export async function stats(db, days = 7) {
  if (!db) return { kinds: [], countries: [], top: [], total: 0 };
  try {
    await ready(db);
  const since = new Date(Date.now() - Math.max(1, Math.min(90, Number(days) || 7)) * 86400000).toISOString();
  const kinds = await db.prepare('SELECT kind, COUNT(*) AS n FROM security_events WHERE created_at > ? AND kind != \'\' GROUP BY kind ORDER BY n DESC').bind(since).all();
  const countries = await db.prepare('SELECT country, COUNT(*) AS n FROM security_events WHERE created_at > ? AND country != \'\' GROUP BY country ORDER BY n DESC LIMIT 20').bind(since).all();
  const top = await db.prepare('SELECT ip, COUNT(*) AS n FROM security_events WHERE created_at > ? GROUP BY ip ORDER BY n DESC LIMIT 20').bind(since).all();
  const total = await db.prepare('SELECT COUNT(*) AS n FROM security_events WHERE created_at > ?').bind(since).first();
  return {
    kinds: kinds.results || [],
    countries: countries.results || [],
    top: top.results || [],
    total: Number(total?.n) || 0,
  };
  } catch (err) {
    console.error('threat stats failed', err.message);
    return { kinds: [], countries: [], top: [], total: 0 };
  }
}

/**
 * A plain-text summary the owner can send to a hosting provider. It contains
 * only what the log already holds: address, times, paths, status and score.
 */
export async function abuseReport(db, ip, since = '') {
  const rows = await evidence(db, ip, { limit: 200, since });
  if (!rows.length) return '';
  const first = rows[rows.length - 1].created_at;
  const last = rows[0].created_at;
  const lines = [
    'Abuse report',
    '',
    `Source address: ${ip}`,
    `First seen: ${first}`,
    `Last seen: ${last}`,
    `Requests: ${rows.length}`,
    '',
    'What the requests asked for (time, method, path, status, type, score):',
    ...rows.slice(0, 100).map((r) => `${r.created_at} ${r.method} ${r.path} -> ${r.status} ${r.kind || '-'} ${r.score}`),
    '',
    'The traffic came to one website and no other system was contacted. Logs are kept for 90 days.',
  ];
  return lines.join('\n');
}
