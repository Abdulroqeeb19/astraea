/**
 * The deployed API, exercised through its fetch handler with a fake D1 binding
 * and a stubbed Resend endpoint.
 *
 * These are the routes the subscribe form, the confirm email and the digest
 * scheduler call in production, so they are tested where they run: on the
 * Worker side, without a Node server.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { handleApi } from '../worker/api.js';
import { chartKey } from '../src/lib/chart-key.js';
import { signSvix } from '../worker/svix.js';
import { BACKUP_TABLES } from '../worker/backup.js';
import { rateLimit, rateLimitStrict } from '../worker/security.js';

const PROFILE = {
  name: 'Alex Rivera', date: '1990-06-15', time: '14:32',
  lat: 40.7128, lon: -74.006, offset: -4, place: 'New York, NY',
  timezone: 'America/New_York', houseSystem: 'placidus',
};

/* A D1 double: it understands the handful of statements the stores issue. */
function fakeD1() {
  const rows = [];
  const rateLimits = [];
  const transfers = [];
  const schemaVersions = [];
  const unlocks = [];
  const orders = [];
  const ownerActions = [];
  const find = (where, arg) => rows.find((r) => r[where] === arg);

  async function exec(sql, args) {
    if (/^CREATE (UNIQUE )?(TABLE|INDEX)/.test(sql)) return [];
    if (/^ALTER TABLE/.test(sql)) return [];
    if (/^INSERT INTO bank_transfers/.test(sql)) {
      const [id, user_sub, feature, chart_key, amount, currency, payer_name, transfer_ref, note, created_at] = args;
      if (transfers.some((t) => t.transfer_ref === transfer_ref)) {
        throw new Error('UNIQUE constraint failed: bank_transfers.transfer_ref');
      }
      transfers.push({
        id, user_sub, feature, chart_key, amount, currency, payer_name, transfer_ref, note,
        status: 'pending', created_at, decided_at: null,
      });
      return [];
    }
    if (/SELECT feature, chart_key, created_at FROM bank_transfers/.test(sql)) {
      return transfers.filter((t) => t.user_sub === args[0] && t.status === 'pending');
    }
    if (/SELECT \* FROM bank_transfers WHERE status = 'pending'/.test(sql)) {
      return transfers.filter((t) => t.status === 'pending');
    }
    if (/SELECT COUNT\(\*\) AS n FROM bank_transfers/.test(sql)) {
      return [{ n: transfers.filter((t) => t.status === 'pending').length }];
    }
    if (/SELECT \* FROM bank_transfers WHERE id = \?/.test(sql)) {
      return transfers.filter((t) => t.id === args[0]);
    }
    if (/UPDATE bank_transfers SET status = \?/.test(sql)) {
      const [status, decided_at, id] = args;
      const row = transfers.find((t) => t.id === id && t.status === 'pending');
      if (row) { row.status = status; row.decided_at = decided_at; }
      return [];
    }
    if (/^INSERT INTO paystack_orders/.test(sql)) {
      const [reference, user_sub, feature, chart_key, amount, currency, status, event_hash, created_at] = args;
      const existing = orders.find((o) => o.reference === reference);
      if (!existing) {
        orders.push({ reference, user_sub, feature, chart_key, amount, currency, status, event_hash, created_at });
      } else {
        existing.status = status;
        existing.event_hash = event_hash || existing.event_hash;
        existing.amount = amount;
        existing.currency = currency;
      }
      return [];
    }
    if (/^INSERT OR IGNORE INTO webhook_events/.test(sql)) {
      return [];
    }
    if (/^SELECT 1 AS hit FROM webhook_events/.test(sql)) {
      return [];
    }
    if (/^INSERT INTO payment_ledger/.test(sql)) {
      return [];
    }
    if (/^INSERT INTO chart_unlocks/.test(sql)) {
      const [user_sub, feature, chart_key, reference] = args;
      if (!unlocks.some((u) => u.user_sub === user_sub && u.feature === feature && u.chart_key === chart_key)) {
        unlocks.push({ user_sub, feature, chart_key, reference });
      }
      return [];
    }
    if (/^DELETE FROM chart_unlocks WHERE reference = \?/.test(sql)) {
      const before = unlocks.length;
      for (let i = unlocks.length - 1; i >= 0; i--) {
        if (unlocks[i].reference === args[0]) unlocks.splice(i, 1);
      }
      return [{ changes: before - unlocks.length }];
    }
    if (/^UPDATE paystack_orders SET status = 'refunded'/.test(sql)) {
      const row = orders.find((o) => o.reference === args[0]);
      if (row) row.status = 'refunded';
      return [];
    }
    if (/^UPDATE paystack_orders SET status = 'failed'/.test(sql)) {
      const row = orders.find((o) => o.reference === args[0]);
      if (row) row.status = 'failed';
      return [];
    }
    if (/^UPDATE paystack_orders SET status = 'disputed'/.test(sql)) {
      const row = orders.find((o) => o.reference === args[0]);
      if (row) row.status = 'disputed';
      return [];
    }
    if (/^UPDATE paystack_orders SET status = 'abandoned'/.test(sql)) {
      const row = orders.find((o) => o.reference === args[0]);
      if (row) row.status = 'abandoned';
      return [];
    }
    if (/LEFT JOIN chart_unlocks u ON u\.reference = o\.reference/.test(sql)) {
      const limit = Number(args[0]) || 100;
      return orders
        .filter((o) => o.status === 'success' && o.chart_key && !unlocks.some((u) => u.reference === o.reference))
        .slice(0, limit);
    }
    if (/JOIN chart_unlocks u ON u\.reference = o\.reference[\s\S]*status = 'refunded'/.test(sql)) {
      const limit = Number(args[0]) || 100;
      return orders
        .filter((o) => o.status === 'refunded' && unlocks.some((u) => u.reference === o.reference))
        .slice(0, limit);
    }
    if (/^SELECT reference, user_sub, feature, chart_key, amount, currency, status, created_at FROM paystack_orders/.test(sql)) {
      return [...orders].reverse().slice(0, Number(args[0]) || 25);
    }
    if (/^SELECT reference, COUNT\(\*\) AS n FROM chart_unlocks/.test(sql)) {
      const counts = {};
      for (const u of unlocks) counts[u.reference || ''] = (counts[u.reference || ''] || 0) + 1;
      return Object.entries(counts).map(([reference, n]) => ({ reference, n }));
    }
    if (/SELECT feature, chart_key FROM chart_unlocks WHERE user_sub = \?/.test(sql)) {
      return unlocks.filter((u) => u.user_sub === args[0]);
    }
    if (/SELECT 1 AS hit FROM chart_unlocks/.test(sql)) {
      return unlocks.filter((u) => u.user_sub === args[0] && u.feature === args[1] && u.chart_key === args[2]);
    }
    if (/^INSERT INTO subscribers/.test(sql)) {
      const [id, email, token, confirmToken, confirmExpiresAt, profile, createdAt, accountSub] = args;
      const existing = find('email', email);
      if (existing) {
        Object.assign(existing, {
          token,
          confirm_token: confirmToken,
          confirm_expires_at: confirmExpiresAt,
          profile,
          account_sub: accountSub ?? existing.account_sub ?? null,
          unsubscribed_at: null,
          last_sent: null,
        });
      } else {
        rows.push({
          id, email, token, confirm_token: confirmToken, confirm_expires_at: confirmExpiresAt,
          profile, created_at: createdAt, confirmed_at: null, unsubscribed_at: null, last_sent: null,
          account_sub: accountSub ?? null,
        });
      }
      return [];
    }
    if (/SELECT \* FROM subscribers WHERE email = \?/.test(sql)) {
      return [find('email', args[0])].filter(Boolean);
    }
    if (/SELECT \* FROM subscribers WHERE account_sub = \?/.test(sql)) {
      return rows.filter((r) => r.account_sub === args[0]);
    }
    if (/SELECT \* FROM subscribers WHERE token = \?/.test(sql)) {
      return [find('token', args[0])].filter(Boolean);
    }
    if (/SELECT \* FROM subscribers WHERE confirm_token = \?/.test(sql)) {
      return [find('confirm_token', args[0])].filter(Boolean);
    }
    if (/SET confirmed_at = \?/.test(sql)) {
      /* Mirrors the real statement: the token is spent, and an unsubscribe is
         never cleared by a confirmation. */
      const row = find('id', args[1]);
      if (row && !row.unsubscribed_at) {
        row.confirmed_at = args[0];
        row.confirm_token = null;
        row.confirm_expires_at = null;
      }
      return [];
    }
    if (/SET unsubscribed_at = \?/.test(sql)) {
      const row = find('id', args[1]);
      if (row) row.unsubscribed_at = args[0];
      return [];
    }
    if (/SET last_failed_at = \?, last_error = \?/.test(sql)) {
      const row = find('id', args[2]);
      if (row) { row.last_failed_at = args[0]; row.last_error = args[1]; }
      return [];
    }
    if (/SET last_sent = \?, last_sent_at = \?, last_error = NULL/.test(sql)) {
      const row = find('id', args[2]);
      if (row) { row.last_sent = args[0]; row.last_sent_at = args[1]; row.last_error = null; }
      return [];
    }
    if (/SET last_sent = \?, last_sent_at = \?/.test(sql)) {
      const row = find('id', args[2]);
      if (row) { row.last_sent = args[0]; row.last_sent_at = args[1]; }
      return [];
    }
    if (/SET last_sent = \?/.test(sql)) {
      const row = find('id', args[1]);
      if (row) row.last_sent = args[0];
      return [];
    }
    if (/AS subscribers/.test(sql)) {
      return [{
        subscribers: rows.length,
        confirmed: rows.filter((r) => r.confirmed_at && !r.unsubscribed_at).length,
        unsubscribed: rows.filter((r) => r.unsubscribed_at).length,
        unlocks: unlocks.length,
        paid_orders: orders.filter((o) => o.status === 'success').length,
        refunded_orders: orders.filter((o) => o.status === 'refunded').length,
        pending_transfers: transfers.filter((t) => t.status === 'pending').length,
        last_sent_at: rows.map((r) => r.last_sent_at).filter(Boolean).sort().pop() || null,
        failed_sends: rows.filter((r) => r.last_failed_at && r.last_failed_at > String(args[0])).length,
      }];
    }
    if (/MAX\(version\) AS version FROM schema_migrations/.test(sql)) {
      const max = schemaVersions.length ? Math.max(...schemaVersions) : 0;
      return [{ version: max }];
    }
    if (/^DELETE FROM subscribers WHERE confirmed_at IS NULL AND created_at < \?/.test(sql)) {
      const cutoff = String(args[0]);
      const before = rows.length;
      for (let i = rows.length - 1; i >= 0; i -= 1) {
        if (!rows[i].confirmed_at && String(rows[i].created_at) < cutoff) rows.splice(i, 1);
      }
      return [{ changes: before - rows.length }];
    }
    if (/WHERE confirmed_at IS NOT NULL/.test(sql)) {
      const after = String(args[0] ?? '');
      const limit = Number(args[1] || 1000);
      return rows
        .filter((r) => r.confirmed_at && !r.unsubscribed_at && String(r.id) > after)
        .sort((a, b) => String(a.id).localeCompare(String(b.id)))
        .slice(0, limit);
    }
    if (/^SELECT version FROM schema_migrations/.test(sql)) {
      const sorted = [...schemaVersions].sort((a, b) => b - a);
      return sorted.map((v) => ({ version: v }));
    }
    if (/^INSERT INTO schema_migrations/.test(sql)) {
      const [version] = args;
      if (!schemaVersions.includes(Number(version))) schemaVersions.push(Number(version));
      return [];
    }
    if (/^DELETE FROM schema_migrations/.test(sql)) {
      const [version] = args;
      const i = schemaVersions.indexOf(Number(version));
      if (i >= 0) schemaVersions.splice(i, 1);
      return [];
    }
    if (/^INSERT INTO owner_actions/.test(sql)) {
      const [id, actor_sub, action, target, created_at, ip] = args;
      ownerActions.push({ id, actor_sub, action, target, created_at, ip });
      return [];
    }
    if (/SELECT count, window_start FROM rate_limits WHERE key = \?/.test(sql)) {
      return rateLimits.filter((r) => r.key === args[0]);
    }
    if (/^INSERT INTO rate_limits/.test(sql)) {
      const [key, now, cutoff] = [args[0], args[1], args[2]];
      let row = rateLimits.find((r) => r.key === key);
      if (!row) {
        row = { key, count: 1, window_start: now };
        rateLimits.push(row);
      } else if (row.window_start <= cutoff) {
        row.count = 1;
        row.window_start = now;
      } else {
        row.count += 1;
      }
      return [{ count: row.count }];
    }
    throw new Error(`fake D1 got an unexpected statement: ${sql}`);
  }

  const db = {
    rows,
    rateLimits,
    transfers,
    unlocks,
    orders,
    ownerActions,
    async exec() {},
    prepare(sql) {
      let args = [];
      const stmt = {
        bind(...bound) { args = bound; return stmt; },
        async first() { return (await exec(sql, args))[0] ?? null; },
        async all() { return { results: await exec(sql, args) }; },
        async run() {
          const out = await exec(sql, args);
          const changes = Array.isArray(out) && out[0] && typeof out[0].changes === 'number' ? out[0].changes : 0;
          return { success: true, meta: { changes } };
        },
      };
      return stmt;
    },
  };
  return db;
}

function harness({ env = {}, ip = '10.0.0.1' } = {}) {
  const db = fakeD1();
  const sent = [];
  const realFetch = global.fetch;
  global.fetch = async (url, init) => {
    if (String(url) !== 'https://api.resend.com/emails') throw new Error(`unexpected fetch ${url}`);
    sent.push(JSON.parse(init.body));
    return { ok: true, status: 200, json: async () => ({ id: `msg-${sent.length}` }) };
  };
  return {
    db,
    sent,
    env: { DB: db, RESEND_API_KEY: 'test-key', MAIL_FROM: 'Cosmoryth <daily@test>', ...env },
    ip,
    restore: () => { global.fetch = realFetch; },
  };
}

const call = (env, path, { method = 'GET', body, headers = {}, ip = '10.0.0.1', ctx } = {}) => {
  const request = new Request(`https://astraea.test${path}`, {
    method,
    headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip, ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return handleApi(request, env, new URL(request.url), ctx);
};

const signedIn = (sub = 'user-1') => ({
  user: async () => ({ sub, email: `${sub}@test`, email_verified: true, name: 'Test Reader' }),
  sameOrigin: () => true,
});

let seq = 0;
const uniqIp = () => `10.1.${Math.floor(seq / 250)}.${(seq += 1) % 250}`;

test('the public health answer names mail and assistant state', async () => {
  const h = harness();
  try {
    const res = await call(h.env, '/api/health');
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true, mail: 'resend', assistant: 'unset' });
  } finally { h.restore(); }
});

test('the full health answer needs the owner or METRICS_TOKEN', async () => {
  const h = harness({ env: { METRICS_TOKEN: 'metrics-secret' } });
  try {
    const closed = await call(h.env, '/api/health/full');
    assert.equal(closed.status, 401);

    const token = await call(h.env, '/api/health/full', { headers: { authorization: 'Bearer metrics-secret' } });
    assert.equal(token.status, 200);
    assert.deepEqual(await token.json(), {
      ok: true, db: 'd1', mail: 'resend', digest: 'closed',
      auth: 'unconfigured', payments: 'unconfigured', owner: 'unset', backup: 'closed', bank: 'unset',
      assistant: 'unset',
    });
  } finally { h.restore(); }
});

test('an account with an unverified email cannot export or delete a subscription', async () => {
  const h = harness();
  try {
    await call(h.env, '/api/subscribe', { ctx: { sameOrigin: () => true }, method: 'POST', ip: uniqIp(), body: { email: 'a@example.com', profile: PROFILE } });
    const row = h.db.rows.find((r) => r.email === 'a@example.com');
    const unverified = {
      user: async () => ({ sub: 'user-1', email: 'a@example.com', email_verified: false }),
      sameOrigin: () => true,
    };

    const exported = await call(h.env, '/api/me/export', { ctx: unverified });
    assert.equal(exported.status, 403);
    const deleted = await call(h.env, '/api/me/delete', { ctx: unverified, method: 'POST' });
    assert.equal(deleted.status, 403);
    assert.equal(h.db.rows.some((r) => r.id === row.id), true, 'the unconfirmed row survives');

    const verified = {
      user: async () => ({ sub: 'user-1', email: 'a@example.com', email_verified: true }),
      sameOrigin: () => true,
    };
    const me = await call(h.env, '/api/me/export', { ctx: verified });
    assert.equal(me.status, 200);
    assert.equal((await me.json()).subscriber.email, 'a@example.com');
  } finally { h.restore(); }
});

test('subscribe rejects a bad address and a missing profile', async () => {
  const h = harness();
  try {
    const bad = await call(h.env, '/api/subscribe', { ctx: { sameOrigin: () => true },  method: 'POST', ip: uniqIp(), body: { email: 'nope', profile: PROFILE } });
    assert.equal(bad.status, 400);
    assert.match((await bad.json()).error, /email address/);

    const noProfile = await call(h.env, '/api/subscribe', { ctx: { sameOrigin: () => true },  method: 'POST', ip: uniqIp(), body: { email: 'a@b.co' } });
    assert.equal(noProfile.status, 400);
    assert.match((await noProfile.json()).error, /Cast a chart/);
    assert.equal(h.sent.length, 0);
  } finally { h.restore(); }
});

test('subscribe stores a pending subscriber and mails a confirm link', async () => {
  const h = harness();
  try {
    const res = await call(h.env, '/api/subscribe', { ctx: { sameOrigin: () => true }, 
      method: 'POST', ip: uniqIp(), body: { email: '  Alex@Example.com ', profile: PROFILE },
    });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true, status: 'pending' });

    assert.equal(h.db.rows.length, 1);
    const row = h.db.rows[0];
    assert.equal(row.email, 'alex@example.com');
    assert.equal(row.confirmed_at, null);
    assert.equal(JSON.parse(row.profile).place, 'New York, NY');

    assert.equal(h.sent.length, 1);
    assert.equal(h.sent[0].to[0], 'alex@example.com');
    assert.match(h.sent[0].html, new RegExp(`https://astraea.test/api/confirm\\?t=${row.confirm_token}`));
    const ttl = Date.parse(row.confirm_expires_at) - Date.now();
    assert.ok(ttl > 47 * 3600 * 1000 && ttl <= 48 * 3600 * 1000, 'the link carries a 48-hour deadline');
  } finally { h.restore(); }
});

test('a confirmed subscriber is told they are already on the list', async () => {
  const h = harness();
  try {
    const ip = uniqIp();
    await call(h.env, '/api/subscribe', { ctx: { sameOrigin: () => true },  method: 'POST', ip, body: { email: 'a@example.com', profile: PROFILE } });
    const token = h.db.rows[0].confirm_token;

    const confirmed = await call(h.env, `/api/confirm?t=${token}`);
    assert.equal(confirmed.status, 200);
    assert.match(await confirmed.text(), /You are confirmed/);
    assert.ok(h.db.rows[0].confirmed_at);

        const again = await call(h.env, '/api/subscribe', { ctx: { sameOrigin: () => true }, method: 'POST', ip, body: { email: 'a@example.com', profile: PROFILE } });
    assert.deepEqual(await again.json(), { ok: true, status: 'pending' });
    assert.equal(h.sent.length, 2);
  } finally { h.restore(); }
});

test('a bad confirm token shows the expired page', async () => {
  const h = harness();
  try {
    const res = await call(h.env, '/api/confirm?t=not-a-token');
    assert.equal(res.status, 400);
    assert.match(await res.text(), /That link has expired/);
  } finally { h.restore(); }
});

test('a confirmation link stops working after 48 hours', async () => {
  const h = harness();
  try {
    await call(h.env, '/api/subscribe', { ctx: { sameOrigin: () => true }, method: 'POST', ip: uniqIp(), body: { email: 'late@example.com', profile: PROFILE } });
    const row = h.db.rows[0];
    row.confirm_expires_at = new Date(Date.now() - 1000).toISOString();

    const res = await call(h.env, `/api/confirm?t=${row.confirm_token}`);
    assert.equal(res.status, 410);
    assert.match(await res.text(), /That link has expired/);
    assert.equal(row.confirmed_at, null, 'an expired link confirms nothing');
  } finally { h.restore(); }
});

test('a row saved before expiry existed has no usable confirmation link', async () => {
  const h = harness();
  try {
    await call(h.env, '/api/subscribe', { ctx: { sameOrigin: () => true }, method: 'POST', ip: uniqIp(), body: { email: 'legacy@example.com', profile: PROFILE } });
    const row = h.db.rows[0];
    delete row.confirm_expires_at;

    const res = await call(h.env, `/api/confirm?t=${row.confirm_token}`);
    assert.equal(res.status, 410);
    assert.equal(row.confirmed_at, null);
  } finally { h.restore(); }
});

test('a late confirm does not undo an unsubscribe', async () => {
  const h = harness({ env: { DIGEST_TOKEN: 'secret' } });
  try {
    await call(h.env, '/api/subscribe', { ctx: { sameOrigin: () => true }, method: 'POST', ip: uniqIp(), body: { email: 'gone@example.com', profile: PROFILE } });
    const row = h.db.rows[0];
    const off = await call(h.env, '/api/unsubscribe', { method: 'POST', body: { t: row.token } });
    assert.equal(off.status, 200);
    assert.ok(row.unsubscribed_at);
    const token = row.confirm_token;

    const res = await call(h.env, `/api/confirm?t=${token}`);
    assert.equal(res.status, 200);
    assert.match(await res.text(), /You are unsubscribed/);
    assert.ok(row.unsubscribed_at, 'the unsubscribe survives the late confirm');
    assert.equal(row.confirmed_at, null);

    const report = await call(h.env, '/api/digest', {
      method: 'POST', headers: { authorization: 'Bearer secret' },
    });
    assert.equal(report.status, 200);
    assert.deepEqual((await report.json()).sent, 0, 'no mail after the late confirm');
  } finally { h.restore(); }
});

test('confirming spends the link so a second click finds nothing', async () => {
  const h = harness();
  try {
    await call(h.env, '/api/subscribe', { ctx: { sameOrigin: () => true }, method: 'POST', ip: uniqIp(), body: { email: 'once@example.com', profile: PROFILE } });
    const row = h.db.rows[0];
    const token = row.confirm_token;

    assert.equal((await call(h.env, `/api/confirm?t=${token}`)).status, 200);
    assert.ok(row.confirmed_at);
    assert.equal(row.confirm_token, null, 'the token is cleared once used');

    const again = await call(h.env, `/api/confirm?t=${token}`);
    assert.equal(again.status, 400);
    assert.equal(row.confirmed_at !== null, true);
  } finally { h.restore(); }
});

test('unsubscribe marks the row and stops future mail', async () => {
  const h = harness({ env: { DIGEST_TOKEN: 'secret' } });
  try {
    const ip = uniqIp();
    await call(h.env, '/api/subscribe', { ctx: { sameOrigin: () => true },  method: 'POST', ip, body: { email: 'b@example.com', profile: PROFILE } });
    await call(h.env, `/api/confirm?t=${h.db.rows[0].confirm_token}`);
    const token = h.db.rows[0].token;

    /* Opening the link is only a question: a scanner must not unsubscribe. */
    const prompt = await call(h.env, `/api/unsubscribe?t=${token}`);
    assert.equal(prompt.status, 200);
    assert.match(await prompt.text(), /Stop the daily email/);
    assert.equal(h.db.rows[0].unsubscribed_at, null, 'opening the link changes nothing');

    const res = await call(h.env, '/api/unsubscribe', { method: 'POST', body: { t: token } });
    assert.equal(res.status, 200);
    assert.match(await res.text(), /You are unsubscribed/);
    assert.ok(h.db.rows[0].unsubscribed_at);

    const report = await call(h.env, '/api/digest', {
      method: 'POST', headers: { authorization: 'Bearer secret' },
    }, );
    assert.equal(report.status, 200);
    assert.deepEqual((await report.json()).sent, 0);
  } finally { h.restore(); }
});

test('a Resend webhook needs a fresh Svix signature, and a hard bounce stops mail', async () => {
  const svixSecret = `whsec_${Buffer.alloc(32, 7).toString('base64')}`;
  const h = harness({ env: { RESEND_WEBHOOK_SECRET: svixSecret } });
  try {
    await call(h.env, '/api/subscribe', { ctx: { sameOrigin: () => true },  method: 'POST', ip: uniqIp(), body: { email: 'bounce@example.com', profile: PROFILE } });
    const row = h.db.rows.find((r) => r.email === 'bounce@example.com');
    await call(h.env, `/api/confirm?t=${row.confirm_token}`);

    const event = { type: 'email.bounced', data: { to: ['bounce@example.com'], bounce: { type: 'Permanent' } } };
    const body = JSON.stringify(event);
    const id = 'msg_1';

    const unsigned = await call(h.env, '/api/resend/webhook', { method: 'POST', body: event });
    assert.equal(unsigned.status, 401);

    const stale = String(Math.floor(Date.now() / 1000) - 3600);
    const staleSig = await signSvix(svixSecret, id, stale, body);
    const old = await call(h.env, '/api/resend/webhook', {
      method: 'POST', body: event,
      headers: { 'svix-id': id, 'svix-timestamp': stale, 'svix-signature': `v1,${staleSig}` },
    });
    assert.equal(old.status, 401);

    const now = String(Math.floor(Date.now() / 1000));
    const sig = await signSvix(svixSecret, id, now, body);
    const res = await call(h.env, '/api/resend/webhook', {
      method: 'POST', body: event,
      headers: { 'svix-id': id, 'svix-timestamp': now, 'svix-signature': `v1,${sig}` },
    });
    assert.equal(res.status, 200);
    assert.ok(row.unsubscribed_at);
  } finally { h.restore(); }
});

test('a transient bounce does not unsubscribe an address', async () => {
  const svixSecret = `whsec_${Buffer.alloc(32, 9).toString('base64')}`;
  const h = harness({ env: { RESEND_WEBHOOK_SECRET: svixSecret } });
  try {
    await call(h.env, '/api/subscribe', { ctx: { sameOrigin: () => true },  method: 'POST', ip: uniqIp(), body: { email: 'soft@example.com', profile: PROFILE } });
    const row = h.db.rows.find((r) => r.email === 'soft@example.com');
    await call(h.env, `/api/confirm?t=${row.confirm_token}`);

    const event = { type: 'email.bounced', data: { to: ['soft@example.com'], bounce: { type: 'Transient' } } };
    const body = JSON.stringify(event);
    const id = 'msg_2';
    const now = String(Math.floor(Date.now() / 1000));
    const sig = await signSvix(svixSecret, id, now, body);
    const res = await call(h.env, '/api/resend/webhook', {
      method: 'POST', body: event,
      headers: { 'svix-id': id, 'svix-timestamp': now, 'svix-signature': `v1,${sig}` },
    });
    assert.equal(res.status, 200);
    assert.equal(row.unsubscribed_at, null);
  } finally { h.restore(); }
});

test('a complaint suppresses an address, though Resend names the event email.complained', async () => {
  /* Resend sends `email.complained`, not `email.complaint`, so matching the
     noun alone silently dropped every complaint. */
  const svixSecret = `whsec_${Buffer.alloc(32, 5).toString('base64')}`;
  const h = harness({ env: { RESEND_WEBHOOK_SECRET: svixSecret } });
  try {
    await call(h.env, '/api/subscribe', { ctx: { sameOrigin: () => true },  method: 'POST', ip: uniqIp(), body: { email: 'spam@example.com', profile: PROFILE } });
    const row = h.db.rows.find((r) => r.email === 'spam@example.com');
    await call(h.env, `/api/confirm?t=${row.confirm_token}`);

    const event = { type: 'email.complained', data: { to: ['spam@example.com'], email_id: 'em_1' } };
    const body = JSON.stringify(event);
    const id = 'msg_complaint_1';
    const now = String(Math.floor(Date.now() / 1000));
    const sig = await signSvix(svixSecret, id, now, body);
    const res = await call(h.env, '/api/resend/webhook', {
      method: 'POST', body: event,
      headers: { 'svix-id': id, 'svix-timestamp': now, 'svix-signature': `v1,${sig}` },
    });
    assert.equal(res.status, 200);
    assert.ok(row.unsubscribed_at, 'a spam complaint must stop the mail to that address');
  } finally { h.restore(); }
});

test('the webhook is closed without a Svix secret, and DIGEST_TOKEN is not its password', async () => {
  const h = harness({ env: { DIGEST_TOKEN: 'scheduler-secret', RESEND_WEBHOOK_SECRET: 'not-a-svix-secret' } });
  try {
    await call(h.env, '/api/subscribe', { ctx: { sameOrigin: () => true },  method: 'POST', ip: uniqIp(), body: { email: 'closed@example.com', profile: PROFILE } });
    const row = h.db.rows.find((r) => r.email === 'closed@example.com');
    await call(h.env, `/api/confirm?t=${row.confirm_token}`);

    const event = { type: 'email.bounced', data: { to: ['closed@example.com'], bounce: { type: 'Permanent' } } };

    const bearer = await call(h.env, '/api/resend/webhook', {
      method: 'POST', body: event, headers: { authorization: 'Bearer scheduler-secret' },
    });
    assert.equal(bearer.status, 503, 'the digest token is not a webhook password');
    assert.match((await bearer.json()).error, /RESEND_WEBHOOK_SECRET/);

    const query = await call(h.env, '/api/resend/webhook?token=scheduler-secret', { method: 'POST', body: event });
    assert.equal(query.status, 503, 'a token in the query string is not a password either');

    const missing = await call({ ...h.env, RESEND_WEBHOOK_SECRET: '' }, '/api/resend/webhook', {
      method: 'POST', body: event, headers: { authorization: 'Bearer scheduler-secret' },
    });
    assert.equal(missing.status, 503);

    const svix = `whsec_${Buffer.alloc(32, 3).toString('base64')}`;
    const body = JSON.stringify(event);
    const now = String(Math.floor(Date.now() / 1000));
    const sig = await signSvix(svix, 'msg_3', now, body);
    const signed = await call({ ...h.env, RESEND_WEBHOOK_SECRET: svix }, '/api/resend/webhook', {
      method: 'POST', body: event,
      headers: { 'svix-id': 'msg_3', 'svix-timestamp': now, 'svix-signature': `v1,${sig}` },
    });
    assert.equal(signed.status, 200, 'a real Svix signature still works');
    assert.ok(row.unsubscribed_at, 'a permanent bounce still stops the mail');
  } finally { h.restore(); }
});

test('subscribe is refused when the deployment cannot send mail', async () => {
  const h = harness({ env: { RESEND_API_KEY: '' } });
  try {
    const res = await call(h.env, '/api/subscribe', { ctx: { sameOrigin: () => true },  method: 'POST', ip: uniqIp(), body: { email: 'c@example.com', profile: PROFILE } });
    assert.equal(res.status, 503);
    assert.match((await res.json()).error, /not configured/);
    assert.equal(h.db.rows.length, 0);
  } finally { h.restore(); }
});

test('a send failure is reported, not swallowed', async () => {
  const h = harness();
  global.fetch = async () => ({ ok: false, status: 422, json: async () => ({ message: 'domain not verified' }) });
  try {
    const res = await call(h.env, '/api/subscribe', { ctx: { sameOrigin: () => true },  method: 'POST', ip: uniqIp(), body: { email: 'd@example.com', profile: PROFILE } });
    assert.equal(res.status, 502);
    assert.match((await res.json()).error, /could not be sent/);
  } finally { h.restore(); }
});

test('subscribe is rate limited per client', async () => {
  const h = harness();
  try {
    const ip = uniqIp();
    let last;
    for (let i = 0; i < 9; i += 1) {
      last = await call(h.env, '/api/subscribe', { ctx: { sameOrigin: () => true },  method: 'POST', ip, body: { email: `r${i}@example.com`, profile: PROFILE } });
    }
    assert.equal(last.status, 429);
  } finally { h.restore(); }
});

test('the digest route needs a token and the right secret', async () => {
  const h = harness({ env: { DIGEST_TOKEN: 'secret' } });
  try {
    const closed = await call(h.env, '/api/digest', { method: 'POST', headers: { authorization: 'Bearer wrong' } });
    assert.equal(closed.status, 401);

    const open = await call(harness({ env: {} }).env, '/api/digest', { method: 'POST' });
    assert.equal(open.status, 503);
  } finally { h.restore(); }
});

test('the digest sends once a day and can be forced', async () => {
  const h = harness({ env: { DIGEST_TOKEN: 'secret' } });
  try {
    const ip = uniqIp();
    await call(h.env, '/api/subscribe', { ctx: { sameOrigin: () => true },  method: 'POST', ip, body: { email: 'digest@example.com', profile: PROFILE } });
    await call(h.env, `/api/confirm?t=${h.db.rows[0].confirm_token}`);
    assert.equal(h.sent.length, 1);

    const auth = { authorization: 'Bearer secret' };
    const first = await call(h.env, '/api/digest?force=1', { method: 'POST', headers: auth });
    assert.equal(first.status, 200);
    assert.equal((await first.json()).sent, 1);
    assert.equal(h.sent.length, 2);
    assert.match(h.sent[1].subject, /\d{1,3}$/);
    assert.ok(h.db.rows[0].last_sent);

    const second = await call(h.env, '/api/digest', { method: 'POST', headers: auth });
    assert.equal((await second.json()).sent, 0);
    assert.equal(h.sent.length, 2);
  } finally { h.restore(); }
});

test('maintenance removes unconfirmed signups and keeps confirmed ones', async () => {
  const h = harness({ env: { MAINTENANCE_TOKEN: 'maintenance-secret', RECONCILE_TOKEN: 'reconcile-secret' } });
  try {
    await call(h.env, '/api/subscribe', { ctx: { sameOrigin: () => true },  method: 'POST', ip: uniqIp(), body: { email: 'old@example.com', profile: PROFILE } });
    await call(h.env, '/api/subscribe', { ctx: { sameOrigin: () => true },  method: 'POST', ip: uniqIp(), body: { email: 'new@example.com', profile: PROFILE } });
    await call(h.env, '/api/subscribe', { ctx: { sameOrigin: () => true },  method: 'POST', ip: uniqIp(), body: { email: 'kept@example.com', profile: PROFILE } });
    const kept = h.db.rows.find((r) => r.email === 'kept@example.com');
    await call(h.env, `/api/confirm?t=${kept.confirm_token}`);

    /* Age the first unconfirmed row past the cutoff; the other stays fresh. */
    h.db.rows.find((r) => r.email === 'old@example.com').created_at = '2020-01-01T00:00:00.000Z';

    const closed = await call(h.env, '/api/owner/maintenance', { method: 'POST' });
    assert.equal(closed.status, 401);

    /* The repair token cannot delete rows, and the purge token cannot repair. */
    const wrongToken = await call(h.env, '/api/owner/maintenance', {
      method: 'POST', headers: { authorization: 'Bearer reconcile-secret' },
    });
    assert.equal(wrongToken.status, 401);

    const res = await call(h.env, '/api/owner/maintenance', {
      method: 'POST', headers: { authorization: 'Bearer maintenance-secret' },
    });
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.purged, 1);
    assert.equal(h.db.ownerActions.some((a) => a.action === 'owner.maintenance'), true, 'the purge is recorded');
    assert.equal(h.db.rows.some((r) => r.email === 'old@example.com'), false);
    assert.equal(h.db.rows.some((r) => r.email === 'new@example.com'), true);
    assert.equal(h.db.rows.some((r) => r.email === 'kept@example.com'), true);
  } finally { h.restore(); }
});

test('metrics are closed without a token and count rows with one', async () => {
  const h = harness({ env: { METRICS_TOKEN: 'metrics-secret' } });
  try {
    const closed = await call(h.env, '/api/metrics');
    assert.equal(closed.status, 401);

    await call(h.env, '/api/subscribe', { ctx: { sameOrigin: () => true },  method: 'POST', ip: uniqIp(), body: { email: 'counted@example.com', profile: PROFILE } });
    const row = h.db.rows.find((r) => r.email === 'counted@example.com');
    await call(h.env, `/api/confirm?t=${row.confirm_token}`);

    const res = await call(h.env, '/api/metrics', { headers: { authorization: 'Bearer metrics-secret' } });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.subscribers.total, 1);
    assert.equal(body.subscribers.confirmed, 1);
    assert.ok(body.schema.version >= 1);
    assert.equal(JSON.stringify(body).includes('counted@example.com'), false);
  } finally { h.restore(); }
});

test('every api answer carries a request id', async () => {
  const h = harness();
  try {
    const res = await call(h.env, '/api/health');
    assert.match(res.headers.get('x-request-id'), /^[0-9a-f]{8}$/);
  } finally { h.restore(); }
});

test('the digest walks subscribers in cursor pages', async () => {
  const h = harness({ env: { DIGEST_TOKEN: 'secret' } });
  try {
    for (const email of ['page-a@example.com', 'page-b@example.com', 'page-c@example.com']) {
      await call(h.env, '/api/subscribe', { ctx: { sameOrigin: () => true },  method: 'POST', ip: uniqIp(), body: { email, profile: PROFILE } });
      const row = h.db.rows.find((r) => r.email === email);
      await call(h.env, `/api/confirm?t=${row.confirm_token}`);
    }
    const auth = { authorization: 'Bearer secret' };

    const first = await (await call(h.env, '/api/digest?force=1&limit=2', { method: 'POST', headers: auth })).json();
    assert.equal(first.scanned, 2);
    assert.equal(first.done, false);
    assert.ok(first.nextCursor);

    const second = await (await call(h.env, `/api/digest?force=1&limit=2&cursor=${first.nextCursor}`, { method: 'POST', headers: auth })).json();
    assert.equal(second.scanned, 1);
    assert.equal(second.done, true);
    assert.equal(second.nextCursor, '');
    assert.equal(first.sent + second.sent, 3);
  } finally { h.restore(); }
});

test('a failed digest send is recorded, retried, and cleared by the next success', async () => {
  const h = harness({ env: { DIGEST_TOKEN: 'secret', METRICS_TOKEN: 'metrics-secret' } });
  try {
    await call(h.env, '/api/subscribe', { ctx: { sameOrigin: () => true },  method: 'POST', ip: uniqIp(), body: { email: 'flaky@example.com', profile: PROFILE } });
    const row = h.db.rows.find((r) => r.email === 'flaky@example.com');
    await call(h.env, `/api/confirm?t=${row.confirm_token}`);

    const auth = { authorization: 'Bearer secret' };
    const realFetch = global.fetch;
    global.fetch = async () => ({ ok: false, status: 500, json: async () => ({ message: 'upstream down' }) });
    const failedRun = await (await call(h.env, '/api/digest?force=1', { method: 'POST', headers: auth })).json();
    global.fetch = realFetch;

    assert.equal(failedRun.failed, 1);
    assert.ok(row.last_failed_at);
    assert.match(row.last_error, /upstream down|resend rejected/);
    assert.equal(row.last_sent, null);

    const metrics = await (await call(h.env, '/api/metrics', { headers: { authorization: 'Bearer metrics-secret' } })).json();
    assert.equal(metrics.digest.failedInLastDay, 1);

    const okRun = await (await call(h.env, '/api/digest?force=1', { method: 'POST', headers: auth })).json();
    assert.equal(okRun.sent, 1);
    assert.equal(row.last_error, null);
  } finally { h.restore(); }
});

test('the dry digest renders mail without sending it', async () => {
  const h = harness({ env: { DIGEST_TOKEN: 'secret' } });
  try {
    const ip = uniqIp();
    await call(h.env, '/api/subscribe', { ctx: { sameOrigin: () => true },  method: 'POST', ip, body: { email: 'dry@example.com', profile: PROFILE } });
    await call(h.env, `/api/confirm?t=${h.db.rows[0].confirm_token}`);

    const res = await call(h.env, '/api/digest?dry=1', { method: 'POST', headers: { authorization: 'Bearer secret' } });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.preview.subject.length > 0, true);
    assert.match(body.preview.text, /COSMORYTH/);
    assert.equal(h.sent.length, 1);
  } finally { h.restore(); }
});

test('reconciliation repairs a paid order that lost its unlock', async () => {
  const h = harness({ env: { RECONCILE_TOKEN: 'reconcile-secret', MAINTENANCE_TOKEN: 'maintenance-secret', OWNER_SUBS: 'owner-1' } });
  const key = chartKey(PROFILE);
  h.db.orders.push({
    reference: 'REF-LOST', user_sub: 'user-1', feature: 'election', chart_key: key,
    amount: 800000, currency: 'NGN', status: 'success', created_at: '2026-12-01T10:00:00.000Z',
  });
  h.db.orders.push({
    reference: 'REF-REFUNDED', user_sub: 'user-1', feature: 'analysis', chart_key: key,
    amount: 650000, currency: 'NGN', status: 'refunded', created_at: '2026-11-01T10:00:00.000Z',
  });
  h.db.unlocks.push({ user_sub: 'user-1', feature: 'analysis', chart_key: key, reference: 'REF-REFUNDED' });

  try {
    const closed = await call(h.env, '/api/owner/reconcile', { method: 'POST' });
    assert.equal(closed.status, 401);

    const wrongToken = await call(h.env, '/api/owner/reconcile', {
      method: 'POST', headers: { authorization: 'Bearer maintenance-secret' },
    });
    assert.equal(wrongToken.status, 401, 'the purge token cannot grant or revoke');

    const auth = { authorization: 'Bearer reconcile-secret' };
    /* Default is a report: nothing is granted or revoked without apply=1. */
    const dry = await (await call(h.env, '/api/owner/reconcile', { method: 'POST', headers: auth })).json();
    assert.equal(dry.apply, false);
    assert.equal(dry.missing.length, 1);
    assert.equal(dry.stale.length, 1);
    assert.equal(dry.granted, 0);
    assert.equal(dry.revoked, 0);
    assert.equal(h.db.unlocks.some((u) => u.reference === 'REF-LOST'), false, 'a dry run grants nothing');

    const report = await (await call(h.env, '/api/owner/reconcile?apply=1', { method: 'POST', headers: auth })).json();
    assert.equal(report.apply, true);
    assert.equal(report.missing.length, 1);
    assert.equal(report.stale.length, 1);
    assert.equal(report.granted, 1);
    assert.equal(report.revoked, 1);
    assert.ok(h.db.unlocks.some((u) => u.feature === 'election' && u.reference === 'REF-LOST'));
    assert.equal(h.db.unlocks.some((u) => u.reference === 'REF-REFUNDED'), false);
    assert.equal(h.db.ownerActions.some((a) => a.action === 'owner.reconcile'), true, 'the repair is recorded');

    const again = await (await call(h.env, '/api/owner/reconcile?apply=1', { method: 'POST', headers: auth })).json();
    assert.equal(again.missing.length, 0);
    assert.equal(again.stale.length, 0);
  } finally { h.restore(); }
});

test('the owner can prove the Paystack key is accepted, and only the owner', async () => {
  const h = harness({ env: { OWNER_SUBS: 'owner-1', PAYSTACK_SECRET_KEY: 'sk_test_owner_probe' } });
  const seen = [];
  try {
    const anon = await call(h.env, '/api/owner/paystack', { ip: uniqIp() });
    assert.equal(anon.status, 401);

    const stranger = await call(h.env, '/api/owner/paystack', { ctx: signedIn('user-1'), ip: uniqIp() });
    assert.equal(stranger.status, 403);

    const unset = await call({ ...h.env, PAYSTACK_SECRET_KEY: '' }, '/api/owner/paystack', { ctx: signedIn('owner-1') });
    assert.equal(unset.status, 503);
    assert.match((await unset.json()).error, /PAYSTACK_SECRET_KEY/);

    global.fetch = async (url, init) => {
      seen.push({ url: String(url), auth: init.headers.Authorization });
      return { ok: true, status: 200, json: async () => ({ status: true, data: [{ reference: 'ASTRAEA-analysis-1' }] }) };
    };
    const accepted = await call(h.env, '/api/owner/paystack', { ctx: signedIn('owner-1') });
    assert.equal(accepted.status, 200);
    assert.deepEqual(await accepted.json(), { ok: true, key: 'accepted', transactions: 1 });
    assert.equal(seen[0].url, 'https://api.paystack.co/transaction?perPage=1');
    assert.equal(seen[0].auth, 'Bearer sk_test_owner_probe');

    global.fetch = async () => ({ ok: false, status: 401, json: async () => ({ status: false, message: 'Invalid key' }) });
    const rejected = await call(h.env, '/api/owner/paystack', { ctx: signedIn('owner-1') });
    assert.equal(rejected.status, 502);
    const body = await rejected.json();
    assert.equal(body.ok, false);
    assert.equal(body.key, 'rejected');
    assert.match(body.error, /Invalid key/);
  } finally { h.restore(); }
});

test('the server answers whether an account owns a chart', async () => {
  /* No review flag: this is the paid path a plain deploy runs. */
  const h = harness({ env: { OWNER_SUBS: 'owner-1' } });
  const key = chartKey(PROFILE);
  try {
    const anon = await call(h.env, `/api/entitlements/has?feature=analysis&chartKey=${key}`);
    assert.equal(anon.status, 401);

    const owned = await call(
      h.env,
      `/api/entitlements/has?feature=analysis&chartKey=${key}`,
      { ctx: signedIn('buyer-1') },
    );
    assert.equal((await owned.json()).owned, false);

    h.db.unlocks.push({ user_sub: 'buyer-1', feature: 'analysis', chart_key: key, reference: 'REF-1' });
    const after = await call(
      h.env,
      `/api/entitlements/has?feature=analysis&chartKey=${key}`,
      { ctx: signedIn('buyer-1') },
    );
    assert.equal((await after.json()).owned, true);

    const bad = await call(h.env, '/api/entitlements/has?feature=nope&chartKey=nope', { ctx: signedIn('buyer-1') });
    assert.equal(bad.status, 400);
  } finally { h.restore(); }
});

test('review mode opens every paid view without a payment', async () => {
  const h = harness({ env: { REVIEW_FREE_ACCESS: 'on' } });
  const key = chartKey(PROFILE);
  try {
    const res = await call(
      h.env,
      `/api/entitlements/has?feature=analysis&chartKey=${key}`,
      { ctx: signedIn('buyer-2') },
    );
    const body = await res.json();
    assert.equal(body.owned, true);
    assert.equal(body.freeAccess, true);

    const state = await call(h.env, '/api/entitlements', { ctx: signedIn('buyer-2') });
    const snap = await state.json();
    assert.equal(snap.freeAccess, true);
    assert.equal(snap.owner, false);
  } finally { h.restore(); }
});

/* ---------------------------------------------------------------- */
/* direct bank transfers                                            */
/* ---------------------------------------------------------------- */
const BANK_ENV = {
  BANK_NAME: 'Test Bank',
  BANK_ACCOUNT_NAME: 'Cosmoryth',
  BANK_ACCOUNT_NUMBER: '0123456789',
  OWNER_SUBS: 'owner-1',
  OWNER_EMAIL: 'owner@astraea.test',
};
const KEY = chartKey(PROFILE);

const transferBody = (over = {}) => ({
  feature: 'analysis', chartKey: KEY, payerName: 'Ada Obi', transferRef: 'TRX-9001', ...over,
});

test('a transfer cannot be reported when no bank account is configured', async () => {
  const h = harness();
  try {
    const res = await call(h.env, '/api/transfers', { method: 'POST', body: transferBody(), ctx: signedIn() });
    assert.equal(res.status, 503);
    assert.match((await res.json()).error, /not set up/);
  } finally { h.restore(); }
});

test('a transfer claim is queued, and only the owner can approve it into an unlock', async () => {
  const h = harness({ env: BANK_ENV });
  try {
    const unsigned = await call(h.env, '/api/transfers', { method: 'POST', body: transferBody() });
    assert.equal(unsigned.status, 403, 'no origin check means no handler');
    const signedOut = await call(h.env, '/api/transfers', {
      method: 'POST', body: transferBody(),
      ctx: { user: async () => null, sameOrigin: () => true },
    });
    assert.equal(signedOut.status, 401);

    const filed = await call(h.env, '/api/transfers', {
      method: 'POST', body: transferBody(), ctx: signedIn('user-1'),
    });
    assert.equal(filed.status, 200);
    const claim = await filed.json();
    assert.equal(claim.status, 'pending');
    assert.equal(claim.notified, true);
    assert.equal(h.db.unlocks.length, 0, 'filing a claim grants nothing');

    assert.equal(h.sent.length, 1, 'the owner is mailed about the claim');
    assert.deepEqual(h.sent[0].to, ['owner@astraea.test']);
    assert.match(h.sent[0].subject, /NGN 6,500 from Ada Obi/);
    assert.match(h.sent[0].html, /TRX-9001/);

    const again = await call(h.env, '/api/transfers', {
      method: 'POST', body: transferBody(), ctx: signedIn('user-2'),
    });
    assert.equal(again.status, 409, 'one receipt cannot be claimed twice');

    const state = await (await call(h.env, '/api/entitlements', { ctx: signedIn('user-1') })).json();
    assert.deepEqual(state.unlocks, []);
    assert.equal(state.claims.length, 1);
    assert.equal(state.bank.number, '0123456789', 'the account to pay into is offered');

    const ownerState = await (await call(h.env, '/api/entitlements', { ctx: signedIn('owner-1') })).json();
    assert.equal(ownerState.pendingTransfers, 1, 'the owner menu carries the count');
    assert.equal((await call(h.env, '/api/transfers/queue', { ctx: signedIn('user-1') })).status, 403);
    const queue = await (await call(h.env, '/api/transfers/queue', { ctx: signedIn('owner-1') })).json();
    assert.equal(queue.pending.length, 1);
    assert.equal(queue.pending[0].transferRef, 'TRX-9001');

    const decided = await call(h.env, '/api/transfers/decide', {
      method: 'POST', body: { id: claim.id, decision: 'approve' }, ctx: signedIn('owner-1'),
    });
    assert.equal(decided.status, 200);
    assert.equal(h.db.unlocks.length, 1);
    assert.deepEqual(h.db.unlocks[0], { user_sub: 'user-1', feature: 'analysis', chart_key: KEY, reference: 'BANK-TRX-9001' });
    assert.equal(h.db.orders[0].reference, 'BANK-TRX-9001');

    const replay = await call(h.env, '/api/transfers/decide', {
      method: 'POST', body: { id: claim.id, decision: 'approve' }, ctx: signedIn('owner-1'),
    });
    assert.equal(replay.status, 409, 'a decided claim cannot be approved twice');

    const after = await (await call(h.env, '/api/entitlements', { ctx: signedIn('user-1') })).json();
    assert.deepEqual(after.unlocks, [{ feature: 'analysis', chartKey: KEY }]);
    assert.equal(after.claims.length, 0);

    const settledOwner = await (await call(h.env, '/api/entitlements', { ctx: signedIn('owner-1') })).json();
    assert.equal(settledOwner.pendingTransfers, 0, 'the count clears once decided');
  } finally { h.restore(); }
});

test('a claim still reaches the owner when the deployment sets OWNER_EMAILS', async () => {
  const h = harness({ env: { ...BANK_ENV, OWNER_EMAIL: '', OWNER_EMAILS: 'ops@astraea.test, second@astraea.test' } });
  try {
    const res = await call(h.env, '/api/transfers', {
      method: 'POST', body: transferBody({ transferRef: 'TRX-9010' }), ctx: signedIn('user-5'),
    });
    assert.equal(res.status, 200);
    assert.equal((await res.json()).notified, true);
    assert.deepEqual(h.sent.map((m) => m.to[0]), ['ops@astraea.test', 'second@astraea.test']);
  } finally { h.restore(); }
});

/* ---------------------------------------------------------------- */
/* payments: a grant, then a refund that takes it back              */
/* ---------------------------------------------------------------- */
const PAYSTACK_SECRET = 'sk_test_refund_probe';

async function signWebhook(body) {
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(PAYSTACK_SECRET),
    { name: 'HMAC', hash: 'SHA-512' }, false, ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, '0')).join('');
}

const postWebhook = async (env, body) => {
  const request = new Request('https://astraea.test/api/paystack/webhook', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-paystack-signature': await signWebhook(body) },
    body,
  });
  return handleApi(request, env, new URL(request.url), { user: async () => null, sameOrigin: () => false });
};

test('the webhook grants a paid feature and a full refund takes it back', async () => {
  const h = harness({ env: { PAYSTACK_SECRET_KEY: PAYSTACK_SECRET, OWNER_SUBS: 'owner-1' } });
  const reference = 'ASTRAEA-analysis-refund-probe';
  const event = (name, data) => JSON.stringify({ event: name, data });
  try {
    const paid = event('charge.success', {
      reference, status: 'success', amount: 650000, currency: 'NGN',
      metadata: { sub: 'buyer-1', feature: 'analysis', chartKey: KEY },
    });
    assert.equal((await postWebhook(h.env, paid)).status, 200);
    assert.equal(h.db.orders.length, 1);
    assert.equal(h.db.orders[0].status, 'success');
    assert.equal(h.db.unlocks.length, 1, 'the payment unlocked the view');

    const before = await (await call(h.env, '/api/owner/payments', { ctx: signedIn('owner-1') })).json();
    assert.equal(before.orders[0].reference, reference);
    assert.equal(before.orders[0].unlocks, 1);
    assert.equal(before.payments, 'paystack');
    assert.equal((await call(h.env, '/api/owner/payments', { ctx: signedIn('buyer-1') })).status, 403);

    /* A partial refund leaves the buyer with the feature. */
    const partial = event('refund.processed', {
      status: 'processed', amount: 200000, transaction: { reference, amount: 650000 },
    });
    assert.equal((await postWebhook(h.env, partial)).status, 200);
    assert.equal(h.db.orders[0].status, 'refunded');
    assert.equal(h.db.unlocks.length, 1, 'a partial refund does not revoke');

    const full = event('refund.processed', {
      status: 'processed', amount: 650000, transaction: { reference, amount: 650000 },
    });
    assert.equal((await postWebhook(h.env, full)).status, 200);
    assert.equal(h.db.unlocks.length, 0, 'a full refund takes the feature back');

    const after = await (await call(h.env, '/api/owner/payments', { ctx: signedIn('owner-1') })).json();
    assert.equal(after.orders[0].unlocks, 0);

    const forged = new Request('https://astraea.test/api/paystack/webhook', {
      method: 'POST', headers: { 'x-paystack-signature': 'deadbeef' }, body: full,
    });
    assert.equal((await handleApi(forged, h.env, new URL(forged.url), {
      user: async () => null, sameOrigin: () => false,
    })).status, 401, 'an unsigned refund event is refused');
  } finally { h.restore(); }
});

test('a verify call grants only a successful naira payment at the full price', async () => {
  const h = harness({ env: { PAYSTACK_SECRET_KEY: 'sk_test_verify_probe' } });
  const reference = 'COSMORYTH-analysis-verify-1';
  const key = chartKey(PROFILE);
  const paid = (over = {}) => ({
    status: 'success', reference, amount: 650000, currency: 'NGN',
    metadata: { sub: 'user-1', feature: 'analysis', chartKey: key }, ...over,
  });
  let current = paid();
  global.fetch = async (url, init) => {
    assert.equal(String(url), `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`);
    assert.equal(init.headers.Authorization, 'Bearer sk_test_verify_probe');
    return { ok: true, status: 200, json: async () => ({ status: true, data: current }) };
  };
  try {
    current = paid({ currency: 'USD' });
    const wrongCurrency = await call(h.env, '/api/paystack/verify', {
      method: 'POST', body: { reference }, ctx: signedIn('user-1'),
    });
    assert.equal(wrongCurrency.status, 400);
    assert.equal(h.db.unlocks.length, 0, 'a dollar amount equal to the naira number is not the price');

    current = paid({ amount: 640000 });
    const short = await call(h.env, '/api/paystack/verify', {
      method: 'POST', body: { reference }, ctx: signedIn('user-1'),
    });
    assert.equal(short.status, 400);
    assert.equal(h.db.unlocks.length, 0);

    current = paid();
    const ok = await call(h.env, '/api/paystack/verify', {
      method: 'POST', body: { reference }, ctx: signedIn('user-1'),
    });
    assert.equal(ok.status, 200);
    assert.equal((await ok.json()).ok, true);
    assert.deepEqual(h.db.unlocks, [{ user_sub: 'user-1', feature: 'analysis', chart_key: key, reference }]);
  } finally { h.restore(); }
});

const callWithCrossOrigin = (env, path, body) => {
  const request = new Request(`https://astraea.test${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return handleApi(request, env, new URL(request.url), {
    user: async () => ({ sub: 'user-1' }),
    sameOrigin: () => false,
  });
};

test('a claim still files when mail is not configured, and says it was not sent', async () => {
  const h = harness({ env: { ...BANK_ENV, RESEND_API_KEY: '' } });
  try {
    const res = await call(h.env, '/api/transfers', {
      method: 'POST', body: transferBody({ transferRef: 'TRX-9002' }), ctx: signedIn('user-3'),
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'pending');
    assert.equal(body.notified, false);
    assert.equal(h.sent.length, 0);
    assert.equal(h.db.transfers.length, 1, 'the claim is kept even without mail');
  } finally { h.restore(); }
});

test('a claim still files, and says so, when the mail API fails', async () => {
  const h = harness({ env: BANK_ENV });
  const real = h.env;
  try {
    const env = { ...real, RESEND_API_KEY: 'bad-key' };
    global.fetch = async () => ({ ok: false, status: 401, json: async () => ({ message: 'invalid key' }) });
    const res = await call(env, '/api/transfers', {
      method: 'POST', body: transferBody({ transferRef: 'TRX-9003' }), ctx: signedIn('user-4'),
    });
    assert.equal(res.status, 200);
    assert.equal((await res.json()).notified, false);
  } finally { h.restore(); }
});

test('a cross-origin transfer claim is refused', async () => {
  const h = harness({ env: BANK_ENV });
  try {
    const res = await callWithCrossOrigin(h.env, '/api/transfers', transferBody());
    assert.equal(res.status, 403);
    assert.equal(h.db.transfers.length, 0);
  } finally { h.restore(); }
});

test('unknown api routes answer with JSON, not the app shell', async () => {
  const h = harness();
  try {
    const res = await call(h.env, '/api/nothing');
    assert.equal(res.status, 404);
    assert.match(res.headers.get('content-type'), /application\/json/);
  } finally { h.restore(); }
});

test('a backup export can be pinned to known addresses', async () => {
  const token = 'b'.repeat(48);
  const h = harness({ env: { BACKUP_TOKEN: token, BACKUP_IPS: '203.0.113.9' } });
  try {
    const stranger = await call(h.env, '/api/backup', {
      ip: '198.51.100.4', headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(stranger.status, 403, 'an address outside the list never reaches the export');

    const listed = await call(h.env, '/api/backup', {
      ip: '203.0.113.9', headers: { authorization: 'Bearer nope' },
    });
    assert.equal(listed.status, 401, 'a listed address still needs the token');
  } finally { h.restore(); }
});

test('a run of bad tokens locks the route for every address', async () => {
  const h = harness({ env: { METRICS_TOKEN: 'metrics-secret' } });
  try {
    for (let i = 0; i < 10; i += 1) {
      const bad = await call(h.env, '/api/metrics', {
        headers: { authorization: 'Bearer wrong' }, ip: uniqIp(),
      });
      assert.equal(bad.status, 401);
    }
    /* A fresh address and the right token: the lock belongs to the route. */
    const locked = await call(h.env, '/api/metrics', {
      headers: { authorization: 'Bearer metrics-secret' }, ip: uniqIp(),
    });
    assert.equal(locked.status, 429);
    assert.match((await locked.json()).error, /locked/);
  } finally { h.restore(); }
});

test('a cross-origin unsubscribe POST is refused and changes nothing', async () => {
  const h = harness();
  try {
    await call(h.env, '/api/subscribe', {
      ctx: { sameOrigin: () => true }, method: 'POST', ip: uniqIp(),
      body: { email: 'cs@example.com', profile: PROFILE },
    });
    const row = h.db.rows[0];
    const res = await call(h.env, '/api/unsubscribe', {
      method: 'POST', body: { t: row.token },
      headers: { origin: 'https://evil.test' }, ctx: { sameOrigin: () => false },
    });
    assert.equal(res.status, 403);
    assert.equal(row.unsubscribed_at, null);
  } finally { h.restore(); }
});

test('an owner purge leaves an audit row that the backup never exports', async () => {
  const h = harness({ env: { MAINTENANCE_TOKEN: 'maintenance-secret' } });
  try {
    await call(h.env, '/api/owner/maintenance', {
      method: 'POST', headers: { authorization: 'Bearer maintenance-secret' },
    });
    assert.equal(h.db.ownerActions.length, 1);
    assert.equal(h.db.ownerActions[0].action, 'owner.maintenance');
    assert.equal(h.db.ownerActions[0].actor_sub, 'operator');
    assert.equal(BACKUP_TABLES.includes('owner_actions'), false, 'the trail is never exported');
  } finally { h.restore(); }
});

test('the assistant can require an account', async () => {
  const open = harness();
  try {
    const anonOpen = await call(open.env, '/api/assistant', {
      ctx: { sameOrigin: () => true }, method: 'POST', ip: uniqIp(), body: { question: 'hello' },
    });
    assert.equal(anonOpen.status, 503, 'no key: off, but not a sign-in wall');

    const gated = harness({ env: { ASSISTANT_REQUIRE_ACCOUNT: '1' } });
    try {
      const anon = await call(gated.env, '/api/assistant', {
        ctx: { sameOrigin: () => true }, method: 'POST', ip: uniqIp(), body: { question: 'hello' },
      });
      assert.equal(anon.status, 401);
      assert.match((await anon.json()).signIn, /signin/);

      const signed = await call(gated.env, '/api/assistant', {
        ctx: signedIn('user-1'), method: 'POST', ip: uniqIp(), body: { question: 'hello' },
      });
      assert.equal(signed.status, 503, 'a signed-in visitor still meets the missing key');
    } finally { gated.restore(); }
  } finally { open.restore(); }
});

test('the place proxy answers with coordinates and zones, and refuses bad queries', async () => {
  const realFetch = global.fetch;
  const seen = [];
  global.fetch = async (url) => {
    seen.push(String(url));
    return {
      ok: true,
      status: 200,
      json: async () => ({
        results: [
          {
            name: 'Paris', admin1: 'Ile-de-France', country: 'France',
            latitude: 48.8566, longitude: 2.3522, timezone: 'Europe/Paris',
          },
          /* No coordinates and no zone: never offered as a choice. */
          { name: 'Nowhere', latitude: 'north', longitude: null },
        ],
      }),
    };
  };
  try {
    const res = await call({}, '/api/geocode?q=Paris');
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.deepEqual(body.results, [{
      name: 'Paris', region: 'Ile-de-France', country: 'France',
      lat: 48.8566, lon: 2.3522, timezone: 'Europe/Paris',
    }]);
    assert.match(seen[0], /^https:\/\/geocoding-api\.open-meteo\.com\/v1\/search\?name=Paris/);
    assert.match(res.headers.get('cache-control'), /max-age=86400/);

    assert.equal((await call({}, '/api/geocode?q=P')).status, 400, 'one letter is not a search');
    assert.equal((await call({}, '/api/geocode')).status, 400, 'no query is not a search');
    assert.equal((await call({}, '/api/geocode?q=Paris', { method: 'POST', body: {} })).status, 405);

    global.fetch = async () => { throw new Error('offline'); };
    const down = await call({}, '/api/geocode?q=Paris');
    assert.equal(down.status, 502);
    assert.equal((await down.json()).ok, false);
  } finally {
    global.fetch = realFetch;
  }
});

test('visitor limits fail open and bearer limits fail closed', async () => {
  const broken = { prepare() { throw new Error('d1 is down'); } };
  const visitor = await rateLimit(broken, 'visitor', { limit: 1, windowMs: 1000 });
  assert.equal(visitor.allowed, true);
  const bearer = await rateLimitStrict(broken, 'bearer', { limit: 1, windowMs: 1000 });
  assert.equal(bearer.allowed, false);
});
