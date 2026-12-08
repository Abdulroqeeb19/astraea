/**
 * Local accounts: email + password, emailed codes, and signed session cookies.
 *
 * The tests run against a real SQLite database through a small D1-shaped
 * adapter, so the migrations, the upserts and the joins are the same ones the
 * Worker runs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import {
  handleAuth, getUser, hashPassword, verifyPassword, sameOrigin,
  issueSignInCode, verifySignInCode,
} from '../worker/accounts.js';
import { handleApi } from '../worker/api.js';

/** A D1-shaped adapter over Node's in-memory SQLite. */
function d1() {
  const db = new DatabaseSync(':memory:');
  return {
    db,
    prepare(sql) {
      let args = [];
      const stmt = {
        bind(...bound) { args = bound; return stmt; },
        async first() { return db.prepare(sql).get(...args) ?? null; },
        async all() { return { results: db.prepare(sql).all(...args) }; },
        async run() { db.prepare(sql).run(...args); return { success: true }; },
      };
      return stmt;
    },
  };
}

const env = () => ({
  DB: d1(),
  AUTH_SECRET: 'test-secret-that-is-longer-than-thirty-two-bytes',
  APP_ORIGIN: 'https://astraea.test',
  RESEND_API_KEY: 're_test',
});

const post = (path, fields, { cookie = '', origin = 'https://astraea.test' } = {}) => new Request(
  `https://astraea.test${path}`,
  {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      origin,
      ...(cookie ? { cookie } : {}),
    },
    body: new URLSearchParams(fields).toString(),
  },
);

const get = (path, cookie = '') => new Request(`https://astraea.test${path}`, {
  headers: cookie ? { cookie } : {},
});

const cookieOf = (res) => String(res.headers.get('set-cookie') || '').split(';')[0];

test('passwords are salted PBKDF2 and a wrong password never verifies', async () => {
  const stored = await hashPassword('correct horse battery staple');
  assert.match(stored, /^pbkdf2\$100000\$[A-Za-z0-9_-]+\$[A-Za-z0-9_-]+$/);
  assert.equal(await verifyPassword('correct horse battery staple', stored), true);
  assert.equal(await verifyPassword('correct horse battery stapl', stored), false);
  assert.equal(await verifyPassword('anything', 'not-a-hash'), false);
  assert.notEqual(await hashPassword('same input'), await hashPassword('same input'), 'each hash has its own salt');
});

test('signing up creates an account and a session that can be read back', async () => {
  const e = env();
  const res = await handleAuth(post('/auth/signup', {
    name: 'Ada', email: 'Ada@Example.com', password: 'longenough', confirm: 'longenough',
  }), e, new URL('https://astraea.test/auth/signup'));
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/');

  const cookie = cookieOf(res);
  assert.match(cookie, /^astraea_session=/);
  assert.match(String(res.headers.get('set-cookie')), /HttpOnly/);
  assert.match(String(res.headers.get('set-cookie')), /Secure/);

  const user = await getUser(get('/auth/session', cookie), e);
  assert.equal(user.email, 'ada@example.com');
  assert.equal(user.name, 'Ada');
  assert.equal(user.email_verified, true);
  assert.match(user.sub, /^usr_/);

  const duplicate = await handleAuth(post('/auth/signup', {
    email: 'ada@example.com', password: 'longenough', confirm: 'longenough',
  }), e, new URL('https://astraea.test/auth/signup'));
  assert.equal(duplicate.status, 409);
});

test('sign in rejects a bad password and accepts the right one', async () => {
  const e = env();
  await handleAuth(post('/auth/signup', {
    email: 'bob@example.com', password: 'longenough', confirm: 'longenough',
  }), e, new URL('https://astraea.test/auth/signup'));

  const bad = await handleAuth(post('/auth/signin', {
    email: 'bob@example.com', password: 'wrong-password',
  }), e, new URL('https://astraea.test/auth/signin'));
  assert.equal(bad.status, 401);
  assert.equal(bad.headers.get('set-cookie'), null);

  const ok = await handleAuth(post('/auth/signin', {
    email: 'bob@example.com', password: 'longenough', returnTo: '/risk-calendar',
  }), e, new URL('https://astraea.test/auth/signin'));
  assert.equal(ok.status, 303);
  assert.equal(ok.headers.get('location'), '/risk-calendar');
  assert.ok(await getUser(get('/', cookieOf(ok)), e));
});

test('signing out deletes the session row, not just the cookie', async () => {
  const e = env();
  const signup = await handleAuth(post('/auth/signup', {
    email: 'cy@example.com', password: 'longenough', confirm: 'longenough',
  }), e, new URL('https://astraea.test/auth/signup'));
  const cookie = cookieOf(signup);
  assert.ok(await getUser(get('/', cookie), e));

  const out = await handleAuth(post('/auth/signout', {}, { cookie }), e, new URL('https://astraea.test/auth/signout'));
  assert.equal(out.status, 303);
  assert.equal(cookieOf(out), 'astraea_session=');
  assert.equal(await getUser(get('/', cookie), e), null, 'the old cookie is dead');
});

test('a code signs in an existing account once and then expires', async () => {
  const e = env();
  await handleAuth(post('/auth/signup', {
    email: 'dee@example.com', password: 'longenough', confirm: 'longenough',
  }), e, new URL('https://astraea.test/auth/signup'));

  const code = await issueSignInCode(e, 'dee@example.com');
  assert.match(code, /^\d{6}$/);
  assert.equal(await verifySignInCode(e, 'dee@example.com', '000000'), code === '000000' ? 'ok' : 'wrong');
  assert.equal(await verifySignInCode(e, 'dee@example.com', code), 'ok');
  assert.equal(await verifySignInCode(e, 'dee@example.com', code), 'expired', 'a used code cannot be replayed');
});

test('a code creates an account for a new email and the route signs it in', async () => {
  const e = env();
  const code = await issueSignInCode(e, 'new@example.com');
  const res = await handleAuth(post('/auth/otp/verify', {
    email: 'new@example.com', code,
  }), e, new URL('https://astraea.test/auth/otp/verify'));
  assert.equal(res.status, 303);
  const user = await getUser(get('/', cookieOf(res)), e);
  assert.equal(user.email, 'new@example.com');

  /* The account can now also sign in with a password once one is set only by
     sign-up; an OTP-created account has no password and is not vulnerable to an
     empty-password sign-in. */
  const wrong = await handleAuth(post('/auth/signin', {
    email: 'new@example.com', password: 'anything',
  }), e, new URL('https://astraea.test/auth/signin'));
  assert.equal(wrong.status, 401);
});

test('deleting the account removes the sign-in row and every session', async () => {
  const e = env();
  const signup = await handleAuth(post('/auth/signup', {
    email: 'del@example.com', password: 'longenough', confirm: 'longenough',
  }), e, new URL('https://astraea.test/auth/signup'));
  const cookie = cookieOf(signup);
  const user = await getUser(get('/', cookie), e);

  const res = await handleApi(
    new Request('https://astraea.test/api/me/delete', {
      method: 'POST', headers: { origin: 'https://astraea.test', cookie },
    }),
    e,
    new URL('https://astraea.test/api/me/delete'),
    { user: async () => user, sameOrigin: () => true },
  );
  assert.equal(res.status, 200);
  assert.match(String(res.headers.get('set-cookie')), /^astraea_session=;/);

  assert.equal(await getUser(get('/', cookie), e), null);
  assert.equal(e.DB.db.prepare('SELECT COUNT(*) AS n FROM accounts').get().n, 0);
  assert.equal(e.DB.db.prepare('SELECT COUNT(*) AS n FROM auth_sessions').get().n, 0);
});

test('the account pages never mention Freebuff and old links go to the new page', async () => {
  const e = env();
  const page = await handleAuth(get('/auth/signin'), e, new URL('https://astraea.test/auth/signin'));
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.doesNotMatch(html, /freebuff/i);
  assert.match(html, /href="\/auth\/signup/);

  const old = await handleAuth(get('/auth/freebuff/signin'), e, new URL('https://astraea.test/auth/freebuff/signin'));
  assert.equal(old.status, 303);
  assert.match(String(old.headers.get('location')), /^\/auth\/signin/);
});

test('a form post from another origin is refused', async () => {
  const e = env();
  const res = await handleAuth(post('/auth/signup', {
    email: 'eve@example.com', password: 'longenough', confirm: 'longenough',
  }, { origin: 'https://evil.test' }), e, new URL('https://astraea.test/auth/signup'));
  assert.equal(res.status, 403);

  assert.equal(sameOrigin(get('/auth/signin'), 'https://astraea.test'), true);
  assert.equal(sameOrigin(post('/auth/signin', {}, { origin: 'https://evil.test' }), 'https://astraea.test'), false);
  assert.equal(sameOrigin(new Request('https://astraea.test/', {
    method: 'POST', headers: { 'sec-fetch-site': 'cross-site' },
  }), 'https://astraea.test'), false);
});

test('accounts stay closed when AUTH_SECRET is missing', async () => {
  const e = { ...env(), AUTH_SECRET: '' };
  const res = await handleAuth(get('/auth/signin'), e, new URL('https://astraea.test/auth/signin'));
  assert.equal(res.status, 503);
  const user = await getUser(get('/'), e);
  assert.equal(user, null);
});
