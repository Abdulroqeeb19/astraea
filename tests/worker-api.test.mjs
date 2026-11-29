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

const PROFILE = {
  name: 'Alex Rivera', date: '1990-06-15', time: '14:32',
  lat: 40.7128, lon: -74.006, offset: -4, place: 'New York, NY',
  timezone: 'America/New_York', houseSystem: 'placidus',
};

/* A D1 double: it understands the handful of statements store.js issues. */
function fakeD1() {
  const rows = [];
  const find = (where, arg) => rows.find((r) => r[where] === arg);

  async function exec(sql, args) {
    if (/^CREATE (TABLE|INDEX)/.test(sql)) return [];
    if (/^INSERT INTO subscribers/.test(sql)) {
      const [id, email, token, confirmToken, profile, createdAt] = args;
      const existing = find('email', email);
      if (existing) {
        Object.assign(existing, {
          token, confirm_token: confirmToken, profile, unsubscribed_at: null, last_sent: null,
        });
      } else {
        rows.push({
          id, email, token, confirm_token: confirmToken, profile, created_at: createdAt,
          confirmed_at: null, unsubscribed_at: null, last_sent: null,
        });
      }
      return [];
    }
    if (/SELECT \* FROM subscribers WHERE email = \?/.test(sql)) {
      return [find('email', args[0])].filter(Boolean);
    }
    if (/SELECT \* FROM subscribers WHERE token = \?/.test(sql)) {
      return [find('token', args[0])].filter(Boolean);
    }
    if (/SELECT \* FROM subscribers WHERE confirm_token = \?/.test(sql)) {
      return [find('confirm_token', args[0])].filter(Boolean);
    }
    if (/SET confirmed_at = \?/.test(sql)) {
      const row = find('id', args[1]);
      if (row) { row.confirmed_at = args[0]; row.unsubscribed_at = null; }
      return [];
    }
    if (/SET unsubscribed_at = \?/.test(sql)) {
      const row = find('id', args[1]);
      if (row) row.unsubscribed_at = args[0];
      return [];
    }
    if (/SET last_sent = \?/.test(sql)) {
      const row = find('id', args[1]);
      if (row) row.last_sent = args[0];
      return [];
    }
    if (/WHERE confirmed_at IS NOT NULL/.test(sql)) {
      return rows.filter((r) => r.confirmed_at && !r.unsubscribed_at);
    }
    throw new Error(`fake D1 got an unexpected statement: ${sql}`);
  }

  const db = {
    rows,
    async exec() {},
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
    env: { DB: db, RESEND_API_KEY: 'test-key', MAIL_FROM: 'Astraea <daily@test>', ...env },
    ip,
    restore: () => { global.fetch = realFetch; },
  };
}

const call = (env, path, { method = 'GET', body, headers = {}, ip = '10.0.0.1' } = {}) => {
  const request = new Request(`https://astraea.test${path}`, {
    method,
    headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip, ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return handleApi(request, env, new URL(request.url));
};

let seq = 0;
const uniqIp = () => `10.1.${Math.floor(seq / 250)}.${(seq += 1) % 250}`;

test('health names the state of each dependency', async () => {
  const h = harness();
  try {
    const res = await call(h.env, '/api/health');
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), {
      ok: true, db: 'd1', mail: 'resend', digest: 'closed',
      auth: 'unconfigured', payments: 'unconfigured', owner: 'unset',
    });
  } finally { h.restore(); }
});

test('subscribe rejects a bad address and a missing profile', async () => {
  const h = harness();
  try {
    const bad = await call(h.env, '/api/subscribe', { method: 'POST', ip: uniqIp(), body: { email: 'nope', profile: PROFILE } });
    assert.equal(bad.status, 400);
    assert.match((await bad.json()).error, /email address/);

    const noProfile = await call(h.env, '/api/subscribe', { method: 'POST', ip: uniqIp(), body: { email: 'a@b.co' } });
    assert.equal(noProfile.status, 400);
    assert.match((await noProfile.json()).error, /Cast a chart/);
    assert.equal(h.sent.length, 0);
  } finally { h.restore(); }
});

test('subscribe stores a pending subscriber and mails a confirm link', async () => {
  const h = harness();
  try {
    const res = await call(h.env, '/api/subscribe', {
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
  } finally { h.restore(); }
});

test('a confirmed subscriber is told they are already on the list', async () => {
  const h = harness();
  try {
    const ip = uniqIp();
    await call(h.env, '/api/subscribe', { method: 'POST', ip, body: { email: 'a@example.com', profile: PROFILE } });
    const token = h.db.rows[0].confirm_token;

    const confirmed = await call(h.env, `/api/confirm?t=${token}`);
    assert.equal(confirmed.status, 200);
    assert.match(await confirmed.text(), /You are confirmed/);
    assert.ok(h.db.rows[0].confirmed_at);

    const again = await call(h.env, '/api/subscribe', { method: 'POST', ip, body: { email: 'a@example.com', profile: PROFILE } });
    assert.deepEqual(await again.json(), { ok: true, status: 'already' });
    assert.equal(h.sent.length, 1);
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

test('unsubscribe marks the row and stops future mail', async () => {
  const h = harness({ env: { DIGEST_TOKEN: 'secret' } });
  try {
    const ip = uniqIp();
    await call(h.env, '/api/subscribe', { method: 'POST', ip, body: { email: 'b@example.com', profile: PROFILE } });
    await call(h.env, `/api/confirm?t=${h.db.rows[0].confirm_token}`);
    const token = h.db.rows[0].token;

    const res = await call(h.env, `/api/unsubscribe?t=${token}`);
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

test('subscribe is refused when the deployment cannot send mail', async () => {
  const h = harness({ env: { RESEND_API_KEY: '' } });
  try {
    const res = await call(h.env, '/api/subscribe', { method: 'POST', ip: uniqIp(), body: { email: 'c@example.com', profile: PROFILE } });
    assert.equal(res.status, 503);
    assert.match((await res.json()).error, /not configured/);
    assert.equal(h.db.rows.length, 0);
  } finally { h.restore(); }
});

test('a send failure is reported, not swallowed', async () => {
  const h = harness();
  global.fetch = async () => ({ ok: false, status: 422, json: async () => ({ message: 'domain not verified' }) });
  try {
    const res = await call(h.env, '/api/subscribe', { method: 'POST', ip: uniqIp(), body: { email: 'd@example.com', profile: PROFILE } });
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
      last = await call(h.env, '/api/subscribe', { method: 'POST', ip, body: { email: `r${i}@example.com`, profile: PROFILE } });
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
    await call(h.env, '/api/subscribe', { method: 'POST', ip, body: { email: 'digest@example.com', profile: PROFILE } });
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

test('the dry digest renders mail without sending it', async () => {
  const h = harness({ env: { DIGEST_TOKEN: 'secret' } });
  try {
    const ip = uniqIp();
    await call(h.env, '/api/subscribe', { method: 'POST', ip, body: { email: 'dry@example.com', profile: PROFILE } });
    await call(h.env, `/api/confirm?t=${h.db.rows[0].confirm_token}`);

    const res = await call(h.env, '/api/digest?dry=1', { method: 'POST', headers: { authorization: 'Bearer secret' } });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.preview.subject.length > 0, true);
    assert.match(body.preview.text, /ASTRAEA/);
    assert.equal(h.sent.length, 1);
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
