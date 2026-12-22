/**
 * The abuse layer: durable per-address rate limits, automatic blocking after
 * repeated hostile answers, the owner's release route, body caps and the
 * response headers every deployment sends.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import worker from '../worker/index.js';
import { handleApi } from '../worker/api.js';
import {
  ABUSE, blockIp, clientIp, isIpBlocked, listBlocked, rateLimit, strikeIp, unblockIp, validIp,
} from '../worker/security.js';

/* A D1 double for the two security tables. */
function fakeD1() {
  const ips = new Map();
  const limits = new Map();

  async function exec(sql, args) {
    if (/^CREATE (UNIQUE )?(TABLE|INDEX)/.test(sql)) return [];
    if (/^ALTER TABLE/.test(sql)) return [];

    if (/^INSERT INTO security_ips/.test(sql)) {
      if (/blocked_until = excluded.blocked_until/.test(sql)) {
        const [ip, strikes, windowStart, blockedUntil, reason, updatedAt] = args;
        const row = ips.get(ip) || {};
        ips.set(ip, {
          ip, strikes, window_start: windowStart, blocked_until: blockedUntil, reason, updated_at: updatedAt,
        });
        return [];
      }
      // The strike upsert: ip, weight, now, reason, iso, cutoff, weight, weight, cutoff, now.
      const [ip, weight, now, reason, iso, cutoff, resetWeight, addWeight, cutoffAgain, nowAgain] = args;
      const row = ips.get(ip);
      if (!row) {
        ips.set(ip, {
          ip, strikes: weight, window_start: now, blocked_until: 0, reason, updated_at: iso,
        });
      } else {
        const expired = row.window_start <= cutoff || row.window_start <= cutoffAgain;
        row.strikes = expired ? resetWeight : row.strikes + addWeight;
        row.window_start = expired ? nowAgain : row.window_start;
        row.reason = reason;
        row.updated_at = iso;
      }
      return [];
    }

    if (/SELECT blocked_until, reason FROM security_ips WHERE ip = \?/.test(sql)) {
      return [ips.get(args[0])].filter(Boolean).map((r) => ({
        blocked_until: r.blocked_until, reason: r.reason,
      }));
    }
    if (/SELECT strikes, blocked_until FROM security_ips WHERE ip = \?/.test(sql)) {
      return [ips.get(args[0])].filter(Boolean).map((r) => ({
        strikes: r.strikes, blocked_until: r.blocked_until,
      }));
    }
    if (/UPDATE security_ips SET blocked_until = \?, reason = \? WHERE ip = \?/.test(sql)) {
      const row = ips.get(args[2]);
      if (row) { row.blocked_until = args[0]; row.reason = args[1]; }
      return [];
    }
    if (/SELECT ip, strikes, blocked_until, reason, updated_at FROM security_ips WHERE blocked_until > \?/.test(sql)) {
      return [...ips.values()]
        .filter((r) => r.blocked_until > args[0])
        .sort((a, b) => b.blocked_until - a.blocked_until)
        .slice(0, args[1]);
    }
    if (/DELETE FROM security_ips WHERE ip = \?/.test(sql)) {
      ips.delete(args[0]);
      return [];
    }

    /* The entitlements route also reads these two tables; this double only
       needs to answer with empty lists. */
    if (/SELECT feature, chart_key FROM chart_unlocks WHERE user_sub = \?/.test(sql)) return [];
    if (/SELECT feature, chart_key, created_at FROM bank_transfers/.test(sql)) return [];

    /* schema_migrations tracking used by migrate() */
    if (/^SELECT version FROM schema_migrations/.test(sql)) return [];
    if (/^INSERT INTO schema_migrations/.test(sql)) return [];

    if (/INSERT INTO rate_limits/.test(sql)) {
      const [key, now, cutoff, cutoffAgain, nowAgain] = args;
      const row = limits.get(key);
      if (!row || row.window_start <= Math.min(cutoff, cutoffAgain)) {
        limits.set(key, { count: 1, window_start: nowAgain ?? now });
      } else {
        row.count += 1;
      }
      return [{ count: limits.get(key).count }];
    }

    throw new Error(`fake D1 got an unexpected statement: ${sql}`);
  }

  return {
    ips,
    limits,
    prepare(sql) {
      let args = [];
      const stmt = {
        bind(...bound) { args = bound; return stmt; },
        async first() { return (await exec(sql, args))[0] ?? null; },
        async all() { return { results: await exec(sql, args) }; },
        async run() { await exec(sql, args); return { success: true }; },
      };
      return stmt;
    },
  };
}

const request = (path, {
  method = 'GET', body, ip = '203.0.113.10', headers = {},
} = {}) => new Request(`https://astraea.test${path}`, {
  method,
  headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip, ...headers },
  body,
});

const owner = {
  user: async () => ({ sub: 'owner-1' }),
  sameOrigin: () => true,
};

test('the caller address is read only from the Cloudflare header', () => {
  assert.equal(clientIp(request('/api/health')), '203.0.113.10');
  assert.equal(clientIp(request('/api/health', { ip: '2001:db8::1' })), '2001:db8::1');
  assert.equal(clientIp(request('/api/health', { ip: 'not an ip' })), '');
  assert.equal(validIp('198.51.100.4'), '198.51.100.4');
  assert.equal(validIp('not an ip'), null);
});

test('a durable rate limit counts inside a window and resets after it', async () => {
  const db = fakeD1();
  const start = 1_000_000;
  const rule = { limit: 2, windowMs: 60_000 };

  assert.equal((await rateLimit(db, 'route|ip', rule, start)).allowed, true);
  assert.equal((await rateLimit(db, 'route|ip', rule, start + 1)).allowed, true);
  const third = await rateLimit(db, 'route|ip', rule, start + 2);
  assert.equal(third.allowed, false);
  assert.equal(third.used, 3);

  const later = await rateLimit(db, 'route|ip', rule, start + 60_001);
  assert.equal(later.allowed, true, 'the next window starts at one');
});

test('strikes accumulate, block for a day, expire and can be released', async () => {
  const db = fakeD1();
  const ip = '198.51.100.7';
  const start = 2_000_000;
  for (let i = 0; i < 9; i += 1) {
    const out = await strikeIp(db, ip, { weight: 3, now: start + i });
    assert.equal(out.blocked, false);
  }
  const tenth = await strikeIp(db, ip, { weight: 3, now: start + 10 });
  assert.equal(tenth.blocked, true);
  assert.equal(tenth.until, start + 10 + ABUSE.blockMs);

  const hit = await isIpBlocked(db, ip, start + 11);
  assert.equal(hit.ip, ip);
  assert.equal(hit.retryAfter, Math.ceil(ABUSE.blockMs / 1000));

  assert.equal(await isIpBlocked(db, ip, start + 10 + ABUSE.blockMs), null, 'the block expires');

  assert.equal((await listBlocked(db, start + 11)).length, 1);
  await unblockIp(db, ip);
  assert.equal((await listBlocked(db, start + 11)).length, 0);

  await blockIp(db, '192.0.2.44', 30, 'manual test', start);
  assert.ok(await isIpBlocked(db, '192.0.2.44', start + 1));
  assert.equal(await isIpBlocked(db, '192.0.2.44', start + 31 * 60_000), null);
});

test('repeated hostile answers block the address, and the owner can release it', async () => {
  const db = fakeD1();
  const env = { DB: db, OWNER_SUBS: 'owner-1' };
  const ip = '203.0.113.77';
  const crossOrigin = { user: async () => ({ sub: 'user-1' }), sameOrigin: () => false };

  let last;
  for (let i = 0; i < 12; i += 1) {
    last = await handleApi(
      request('/api/transfers', { method: 'POST', ip, body: '{}' }),
      env,
      new URL('https://astraea.test/api/transfers'),
      crossOrigin,
    );
    assert.ok([403, 429].includes(last.status), `attempt ${i + 1} was ${last.status}`);
  }

  const blocked = await handleApi(
    request('/api/entitlements', { ip }), env, new URL('https://astraea.test/api/entitlements'),
    { user: async () => ({ sub: 'user-1' }), sameOrigin: () => true },
  );
  assert.equal(blocked.status, 403);
  assert.match((await blocked.json()).error, /blocked/);
  assert.ok(Number(blocked.headers.get('retry-after')) > 0);

  const nonOwner = await handleApi(
    request('/api/security/ips', { ip }), env, new URL('https://astraea.test/api/security/ips'),
    { user: async () => ({ sub: 'user-1' }), sameOrigin: () => true },
  );
  assert.equal(nonOwner.status, 403);

  const view = await handleApi(
    request('/api/security/ips', { ip }), env, new URL('https://astraea.test/api/security/ips'), owner,
  );
  assert.equal(view.status, 200);
  const seen = await view.json();
  assert.equal(seen.blocked[0].ip, ip);
  assert.equal(seen.policy.blockHours, 24);

  const released = await handleApi(
    request('/api/security/ips', {
      method: 'POST', ip, body: JSON.stringify({ action: 'unblock', ip }),
    }),
    env,
    new URL('https://astraea.test/api/security/ips'),
    owner,
  );
  assert.equal(released.status, 200);
  assert.equal((await released.json()).blocked.length, 0);

  const after = await handleApi(
    request('/api/entitlements', { ip }), env, new URL('https://astraea.test/api/entitlements'),
    { user: async () => ({ sub: 'user-1' }), sameOrigin: () => true },
  );
  assert.equal(after.status, 200);
});

test('an oversized body is refused before a route runs', async () => {
  const db = fakeD1();
  const env = { DB: db, PAYSTACK_SECRET_KEY: 'test-secret' };
  const big = await handleApi(
    request('/api/paystack/webhook', {
      method: 'POST', body: 'x'.repeat(70_000),
      headers: { 'x-paystack-signature': 'nope' },
    }),
    env,
    new URL('https://astraea.test/api/paystack/webhook'),
  );
  assert.equal(big.status, 413);

  const declared = await handleApi(
    request('/api/assistant', {
      method: 'POST', body: '{}', headers: { 'content-length': '99999' },
    }),
    env,
    new URL('https://astraea.test/api/assistant'),
  );
  assert.equal(declared.status, 413);
});

test('every inline script on a public page is allowed by the CSP hash', async () => {
  const res = await worker.fetch(new Request('https://astraea.test/terms'), {});
  assert.equal(res.status, 200);
  const csp = res.headers.get('content-security-policy') || '';
  const html = await res.text();
  const inline = [...html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)]
    .filter(([, attrs]) => !/\bsrc=/.test(attrs) && !/application\/ld\+json/.test(attrs));
  assert.ok(inline.length > 0, 'the page has at least one inline script');
  for (const [, , body] of inline) {
    const hash = createHash('sha256').update(body, 'utf8').digest('base64');
    assert.ok(csp.includes(`'sha256-${hash}'`), `the inline script sha256-${hash} is not allowed by the CSP`);
  }
});

test('every response carries the security headers, and HTML also gets the CSP', async () => {
  const assets = {
    fetch: async () => new Response('<!doctype html><html><body>ok</body></html>', {
      headers: { 'content-type': 'text/html; charset=utf-8' },
    }),
  };
  const page = await worker.fetch(new Request('https://astraea.test/'), { ASSETS: assets });
  assert.equal(page.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(page.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
  assert.match(page.headers.get('strict-transport-security') || '', /max-age=31536000/);
  const csp = page.headers.get('content-security-policy') || '';
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /object-src 'none'/);
  assert.match(csp, /frame-ancestors 'none'/, 'the page may not be framed');
  assert.equal(page.headers.get('x-frame-options'), 'DENY', 'the older frame header is sent too');

  const json = await worker.fetch(new Request('https://astraea.test/api/health'), {});
  assert.equal(json.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(json.headers.get('content-security-policy'), null, 'JSON needs no page policy');
});
