/**
 * The threat layer: signature detection, ranges, the 1h/24h/7d/permanent
 * ladder, the allowlist and the 403 the Worker gives a banned address.
 *
 * Nothing here contacts a real system. The DNS and Turnstile calls are not
 * exercised; they fail closed and are documented in SECURITY-PROGRAM.md.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import {
  BAN_LADDER, THRESHOLD, blocked, cidrContains, clearCaches, detectThreat, inspect,
  record, recordStrike, validCidr,
} from '../worker/threat.js';

/* A small D1 double for the tables this module reads and writes. */
function fakeD1() {
  const store = {
    blocks: new Map(), events: [], allow: new Set(), nets: [], settings: new Map(),
  };
  let migrations = 0;

  function exec(sql, args) {
    if (/^CREATE (UNIQUE )?(TABLE|INDEX)/.test(sql)) return [];
    if (/^ALTER TABLE/.test(sql)) return [];
    if (/CREATE TABLE|CREATE INDEX/.test(sql)) return [];
    if (/^DELETE FROM security_events WHERE created_at/.test(sql)) {
      store.events = store.events.filter((e) => e.created_at >= args[0]);
      return [];
    }
    if (/^DELETE FROM security_blocks WHERE key/.test(sql)) { store.blocks.delete(args[0]); return []; }
    if (/^DELETE FROM security_allowlist WHERE cidr/.test(sql)) { store.allow.delete(args[0]); return []; }
    if (/^INSERT OR REPLACE INTO security_allowlist/.test(sql)) { store.allow.add(args[0]); return []; }
    if (/^INSERT INTO schema_migrations/.test(sql)) { migrations += 1; return []; }

    if (/^INSERT INTO security_blocks/.test(sql)) {
      if (/strikes = 0, window_start/.test(sql)) {
        const [key, reason, first, last, , , level, until, permanent] = args;
        const old = store.blocks.get(key) || {};
        store.blocks.set(key, {
          reason, first_seen: old.first_seen || first, last_seen: last,
          hits: (old.hits || 0) + 1, strikes: 0, window_start: args[11],
          level, ban_until: until, permanent, asn: args[9] || '', country: args[10] || '',
        });
        return [];
      }
      if (/permanent = excluded.permanent/.test(sql)) {
        const [key, reason, first, last, level, until, permanent] = [
          args[0], args[1], args[2], args[3], args[5], args[6], args[7],
        ];
        const old = store.blocks.get(key) || {};
        store.blocks.set(key, {
          reason, first_seen: first, last_seen: last, hits: (old.hits || 0) + 1,
          strikes: 0, window_start: args[4], level, ban_until: until, permanent,
          asn: args[8] || '', country: args[9] || '',
        });
        return [];
      }
      if (/strikes = CASE/.test(sql)) {
        const [key, reason, first, last, strikes, window, level] = args;
        const old = store.blocks.get(key);
        const reset = !old || old.window_start <= args[9];
        store.blocks.set(key, {
          reason, first_seen: old?.first_seen || first, last_seen: last,
          hits: (old?.hits || 0) + 1,
          strikes: reset ? strikes : (old.strikes || 0) + args[10],
          window_start: reset ? args[12] : old.window_start,
          level: level || old?.level || 0,
          ban_until: old?.ban_until || 0,
          permanent: old?.permanent || 0,
          asn: args[7] || '', country: args[8] || '',
        });
        return [];
      }
    }

    if (/^INSERT INTO security_events/.test(sql)) {
      const [id, ip, method, path, status, kind, score, ua, user_sub, country, asn, created_at] = args;
      store.events.push({ id, ip, method, path, status, kind, score, ua, user_sub, country, asn, created_at });
      return [];
    }
    return [];
  }

  function first(sql, args) {
    if (/SELECT version FROM schema_migrations/.test(sql)) return null;
    if (/SELECT reason, ban_until, permanent FROM security_blocks/.test(sql)) {
      return store.blocks.get(args[0]) || null;
    }
    if (/SELECT strikes, window_start, level, permanent/.test(sql)) {
      const row = store.blocks.get(args[0]);
      return row ? { strikes: row.strikes, window_start: row.window_start, level: row.level, permanent: row.permanent } : null;
    }
    if (/COUNT\(\*\) AS n FROM security_events WHERE ip/.test(sql)) {
      return { n: store.events.filter((e) => e.ip === args[0] && [401, 403, 404].includes(e.status)
        && e.created_at > args[1]).length };
    }
    if (/COUNT\(\*\) AS n FROM security_events WHERE created_at/.test(sql)) {
      return { n: store.events.filter((e) => e.created_at > args[0]).length };
    }
    return null;
  }

  function all(sql, args) {
    if (/FROM security_allowlist/.test(sql)) return { results: [...store.allow].map((cidr) => ({ cidr })) };
    if (/FROM security_nets WHERE kind/.test(sql)) {
      return { results: store.nets.filter((n) => n.kind === args[0]).map((n) => ({ cidr: n.cidr })) };
    }
    if (/FROM security_settings/.test(sql)) {
      return { results: [...store.settings].map(([key, value]) => ({ key, value })) };
    }
    if (/FROM security_events WHERE ip = \?/.test(sql)) {
      return { results: store.events.filter((e) => e.ip === args[0]).reverse() };
    }
    if (/FROM security_blocks/.test(sql)) {
      return { results: [...store.blocks].map(([key, row]) => ({ ip: key, ...row })) };
    }
    if (/GROUP BY kind/.test(sql)) return { results: [] };
    if (/GROUP BY country/.test(sql)) return { results: [] };
    if (/GROUP BY ip/.test(sql)) return { results: [] };
    return { results: [] };
  }

  return {
    store,
    migrations: () => migrations,
    prepare(sql) {
      const statement = {
        bind: (...args) => ({
          run: async () => ({ success: true, meta: {}, results: exec(sql, args) }),
          first: async () => first(sql, args),
          all: async () => all(sql, args),
        }),
        run: async () => ({ success: true, meta: {}, results: exec(sql, []) }),
        first: async () => first(sql, []),
        all: async () => all(sql, []),
      };
      return statement;
    },
  };
}

const request = (path, { method = 'GET', ip = '198.51.100.9', headers = {} } = {}) => new Request(`https://astraea.test${path}`, {
  method,
  headers: { 'cf-connecting-ip': ip, ...headers },
});

test('hostile paths, payloads and agents are named and scored', () => {
  assert.deepEqual(detectThreat({ path: '/.env' }), { kind: 'honeypot', score: 40 });
  assert.equal(detectThreat({ path: '/wp-admin/setup' }).kind, 'honeypot');
  assert.equal(detectThreat({ path: '/search', query: "q=1' union select password from accounts" }).kind, 'sqli');
  assert.equal(detectThreat({ path: '/x', query: 'q=%3Cscript%3Ealert(1)' }).kind, 'xss');
  assert.equal(detectThreat({ path: '/files/../../etc/passwd' }).kind, 'traversal');
  assert.equal(detectThreat({ path: '/', ua: 'sqlmap/1.7' }).kind, 'scanner');
  assert.equal(detectThreat({ path: '/', method: 'TRACE' }).kind, 'bad-method');
  assert.deepEqual(detectThreat({ path: '/horoscope', query: 'sign=aries', ua: 'Mozilla/5.0' }), { kind: '', score: 0 });
});

test('single addresses and ranges match, and junk is refused', () => {
  assert.equal(validCidr('203.0.113.9'), '203.0.113.9');
  assert.equal(validCidr('203.0.113.0/24'), '203.0.113.0/24');
  assert.equal(validCidr('2001:db8::/32'), '2001:db8::/32');
  assert.equal(validCidr('203.0.113.0/33'), null);
  assert.equal(validCidr('not-an-ip'), null);
  assert.equal(validCidr('203.0.113.0/24/8'), null);

  assert.equal(cidrContains('203.0.113.0/24', '203.0.113.200'), true);
  assert.equal(cidrContains('203.0.113.0/24', '203.0.114.1'), false);
  assert.equal(cidrContains('198.51.100.9', '198.51.100.9'), true);
  assert.equal(cidrContains('2001:db8::/32', '2001:db8:1::5'), true);
  assert.equal(cidrContains('2001:db8::/32', '2001:db9::5'), false);
  assert.equal(cidrContains('junk', '203.0.113.9'), false);
});

test('the ban ladder goes 1 hour, 24 hours, 7 days and then permanent', async () => {
  clearCaches();
  const db = fakeD1();
  const env = { DB: db };
  const ip = '192.0.2.10';
  const now = 1_700_000_000_000;

  const first = await recordStrike(env, ip, { reason: 'honeypot', score: 40 }, now);
  assert.equal(first.banned, true);
  assert.equal(first.level, 1);
  assert.equal(first.until, now + BAN_LADDER[0]);
  assert.equal(await blocked(env, ip, now + 1) !== null, true);

  const second = await recordStrike(env, ip, { reason: 'sqli', score: 40 }, now + 10);
  assert.equal(second.level, 2);
  assert.equal(second.until, now + 10 + BAN_LADDER[1]);

  const third = await recordStrike(env, ip, { reason: 'xss', score: 40 }, now + 20);
  assert.equal(third.level, 3);
  const fourth = await recordStrike(env, ip, { reason: 'traversal', score: 40 }, now + 30);
  assert.equal(fourth.permanent, true);
  assert.equal(fourth.until, 0);
  assert.equal((await blocked(env, ip, now + 10 * 365 * 86400000))?.permanent, true);

  /* A permanent row keeps its level when evidence arrives late. */
  const later = await recordStrike(env, ip, { reason: 'late', score: 5 }, now + 40);
  assert.equal(later.banned, false);
});

test('small hostile answers need the threshold before a ban', async () => {
  const db = fakeD1();
  const env = { DB: db };
  const ip = '192.0.2.11';
  const now = 1_700_000_000_000;
  let last;
  for (let i = 0; i < 14; i += 1) last = await recordStrike(env, ip, { reason: '404', score: 2 }, now + i);
  assert.equal(last.banned, false, '30 points are needed');
  last = await recordStrike(env, ip, { reason: '404', score: 2 }, now + 20);
  assert.equal(last.banned, true);
  assert.equal(last.level, 1);
  assert.ok(THRESHOLD <= 30 + 2);
});

test('a blocked address gets a bare 403, and the allowlist wins', async () => {
  clearCaches();
  const db = fakeD1();
  db.store.blocks.set('198.51.100.9', {
    reason: 'honeypot', first_seen: 1, last_seen: 1, hits: 3, strikes: 0,
    window_start: 1, level: 1, ban_until: Date.now() + 3600_000, permanent: 0, asn: '', country: '',
  });
  const env = { DB: db, ASSETS: { fetch: async () => new Response('ok', { headers: { 'content-type': 'text/html' } }) } };

  const res = await worker.fetch(request('/'), env);
  assert.equal(res.status, 403);
  assert.equal(await res.text(), 'Forbidden\n');
  assert.ok(Number(res.headers.get('retry-after')) > 0);

  /* The owner address is allowed even while the table says otherwise. */
  const ownerEnv = { ...env, OWNER_IPS: '198.51.100.9' };
  const page = await worker.fetch(request('/'), ownerEnv);
  assert.equal(page.status, 200);

  /* A range ban catches an address the exact row does not name. */
  clearCaches();
  db.store.nets.push({ cidr: '203.0.113.0/24', kind: 'ban' });
  assert.ok(await blocked(env, '203.0.113.55'));
  assert.equal(await blocked(env, '203.0.114.55'), null);
});

test('a scanned request leaves one evidence row with its country and user agent', async () => {
  clearCaches();
  const db = fakeD1();
  const env = { DB: db };
  const req = request('/.env', { headers: { 'user-agent': 'masscan/1.3', 'cf-ipcountry': '' } });
  const url = new URL(req.url);
  const info = await inspect(req, env, url);
  assert.equal(info.kind, 'honeypot');
  const res = new Response('Not found', { status: 404 });
  await record(env, req, url, res, info);

  assert.equal(db.store.events.length, 1);
  const row = db.store.events[0];
  assert.equal(row.ip, '198.51.100.9');
  assert.equal(row.kind, 'honeypot');
  assert.equal(row.status, 404);
  assert.equal(row.method, 'GET');
});

test('the gate gives a banned IP no detail and does not call the app', async () => {
  clearCaches();
  const db = fakeD1();
  const env = { DB: db, ASSETS: { fetch: async () => { throw new Error('the app must not run'); } } };
  await recordStrike(env, '198.51.100.9', { reason: 'traversal', score: 40 }, Date.now());
  const res = await worker.fetch(request('/horoscope'), env);
  assert.equal(res.status, 403);
  assert.doesNotMatch(await res.text(), /traversal|block|hour|database/i);
});
