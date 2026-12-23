/**
 * Local accounts: email + password, emailed codes, and signed session cookies.
 *
 * An account only exists once a mailed code has proved the address, so the
 * tests drive the two steps a person does: ask for a code, then enter it with
 * the password. They run against a real SQLite database through a small
 * D1-shaped adapter, so the migrations, the upserts and the joins are the same
 * ones the Worker runs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import {
  handleAuth, getUser, hashPassword, verifyPassword, sameOrigin, sameOriginRequest,
  issueSignInCode, verifySignInCode, dropSignInCode, accountTakesEmail, moveAccountEmail, mailEmailChangeCode,
} from '../worker/accounts.js';
import { handleApi } from '../worker/api.js';
import { rateLimitLeft } from '../worker/security.js';
import { normalizeEmail } from '../src/lib/subscriber.js';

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
  APP_URL: 'https://astraea.test',
  RESEND_API_KEY: 're_test',
  MAIL_FROM: 'Cosmoryth <daily@test>',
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

/** Stand in for Resend and hand back the code that was mailed. */
function mailbox() {
  const sent = [];
  const realFetch = global.fetch;
  global.fetch = async (url, init) => {
    if (String(url) !== 'https://api.resend.com/emails') throw new Error(`unexpected fetch ${url}`);
    sent.push(JSON.parse(init.body));
    return { ok: true, status: 200, json: async () => ({ id: `msg-${sent.length}` }) };
  };
  return {
    sent,
    code() {
      const found = String(sent.at(-1)?.text || '').match(/\b(\d{6})\b/);
      assert.ok(found, `no six-digit code in: ${sent.at(-1)?.text}`);
      return found[1];
    },
    restore() { global.fetch = realFetch; },
  };
}

/** Sign up the way a person does: address, then the mailed code and password. */
async function signUp(e, { email, name = '', password = 'longenough' }) {
  const box = mailbox();
  try {
    const start = await handleAuth(post('/auth/signup', { name, email }), e, new URL('https://astraea.test/auth/signup'));
    assert.equal(start.status, 200);
    const code = box.code();
    const done = await handleAuth(post('/auth/signup/verify', {
      email, name, code, password, confirm: password,
    }), e, new URL('https://astraea.test/auth/signup/verify'));
    return { start, code, done, cookie: cookieOf(done) };
  } finally {
    box.restore();
  }
}

test('passwords are salted PBKDF2 and a wrong password never verifies', async () => {
  const stored = await hashPassword('correct horse battery staple');
  assert.match(stored, /^pbkdf2\$100000\$[A-Za-z0-9_-]+\$[A-Za-z0-9_-]+$/);
  assert.equal(await verifyPassword('correct horse battery staple', stored), true);
  assert.equal(await verifyPassword('correct horse battery stapl', stored), false);
  assert.equal(await verifyPassword('anything', 'not-a-hash'), false);
  assert.notEqual(await hashPassword('same input'), await hashPassword('same input'), 'each hash has its own salt');
});

test('signing up emails a code, creates nothing, and only the code completes the account', async () => {
  const e = env();
  const box = mailbox();
  try {
    const start = await handleAuth(post('/auth/signup', {
      name: 'Ada', email: 'Ada@Example.com',
    }), e, new URL('https://astraea.test/auth/signup'));
    assert.equal(start.status, 200);
    const html = await start.text();
    assert.match(html, /action="\/auth\/signup\/verify"/);
    assert.doesNotMatch(html, /freebuff/i);
    assert.equal(start.headers.get('set-cookie'), null, 'asking for a code is not signing in');
    assert.equal(e.DB.db.prepare('SELECT COUNT(*) AS n FROM accounts').get().n, 0, 'no account before the code');
    assert.deepEqual(box.sent.at(-1).to, ['ada@example.com']);
    assert.match(box.sent.at(-1).subject, /confirmation code/i);

    const code = box.code();
    const wrong = await handleAuth(post('/auth/signup/verify', {
      email: 'ada@example.com', name: 'Ada',
      code: code === '000000' ? '000001' : '000000',
      password: 'longenough', confirm: 'longenough',
    }), e, new URL('https://astraea.test/auth/signup/verify'));
    assert.equal(wrong.status, 401);
    assert.equal(e.DB.db.prepare('SELECT COUNT(*) AS n FROM accounts').get().n, 0, 'a wrong code creates nothing');

    const done = await handleAuth(post('/auth/signup/verify', {
      email: 'ada@example.com', name: 'Ada', code, password: 'longenough', confirm: 'longenough',
    }), e, new URL('https://astraea.test/auth/signup/verify'));
    assert.equal(done.status, 303);
    assert.equal(done.headers.get('location'), '/');
    assert.match(String(done.headers.get('set-cookie')), /HttpOnly/);
    assert.match(String(done.headers.get('set-cookie')), /Secure/);

    const user = await getUser(get('/', cookieOf(done)), e);
    assert.equal(user.email, 'ada@example.com');
    assert.equal(user.name, 'Ada');
    assert.equal(user.email_verified, true);
    assert.match(user.sub, /^usr_/);

    /* A taken address is answered exactly like a free one: same page, same
       status. Only the inbox can see which code it received. */
    const duplicate = await handleAuth(post('/auth/signup', {
      email: 'ada@example.com',
    }), e, new URL('https://astraea.test/auth/signup'));
    assert.equal(duplicate.status, 200);
    assert.match(await duplicate.text(), /action="\/auth\/signup\/verify"/);
    assert.match(box.sent.at(-1).subject, /sign-in code/i);
    assert.equal(e.DB.db.prepare('SELECT COUNT(*) AS n FROM accounts').get().n, 1, 'no second account');
  } finally {
    box.restore();
  }
});

test('signing up again with a known address applies the password that was typed', async () => {
  const e = env();
  const { cookie: first } = await signUp(e, { email: 'again@example.com', password: 'firstpass' });
  const box = mailbox();
  try {
    const asked = await handleAuth(post('/auth/signup', { email: 'again@example.com' }),
      e, new URL('https://astraea.test/auth/signup'));
    assert.equal(asked.status, 200, 'the same page as a new address');
    assert.match(box.sent.at(-1).subject, /sign-in code/i);

    const code = box.code();
    const done = await handleAuth(post('/auth/signup/verify', {
      email: 'again@example.com', code, password: 'secondpass', confirm: 'secondpass',
    }), e, new URL('https://astraea.test/auth/signup/verify'));
    assert.equal(done.status, 303);
    assert.ok(await getUser(get('/', cookieOf(done)), e), 'the code signs the existing account in');
    assert.equal(await getUser(get('/', first), e), null, 'the session from the first sign-up is dead');
    assert.equal(e.DB.db.prepare('SELECT COUNT(*) AS n FROM auth_sessions').get().n, 1, 'only this browser holds a session');
    assert.equal(e.DB.db.prepare('SELECT COUNT(*) AS n FROM accounts').get().n, 1);
    assert.match(box.sent.at(-1).subject, /password was changed/i, 'the owner is told');
    assert.deepEqual(box.sent.at(-1).to, ['again@example.com']);

    const old = await handleAuth(post('/auth/signin', {
      email: 'again@example.com', password: 'firstpass',
    }), e, new URL('https://astraea.test/auth/signin'));
    assert.equal(old.status, 401, 'the code and the typed password replaced the old one');

    const typed = await handleAuth(post('/auth/signin', {
      email: 'again@example.com', password: 'secondpass',
    }), e, new URL('https://astraea.test/auth/signin'));
    assert.equal(typed.status, 303, 'the password typed on the sign-up page now signs in');
  } finally {
    box.restore();
  }
});

test("a sign-up for someone else's address leaves no account and no password behind", async () => {
  const e = env();
  const box = mailbox();
  try {
    /* The attacker knows the address but not the inbox: asking for a code
       changes nothing they can use. */
    const squat = await handleAuth(post('/auth/signup', {
      email: 'victim@example.com', name: 'Victim',
    }), e, new URL('https://astraea.test/auth/signup'));
    assert.equal(squat.status, 200);
    assert.equal(squat.headers.get('set-cookie'), null);
    assert.equal(e.DB.db.prepare('SELECT COUNT(*) AS n FROM accounts').get().n, 0);

    const guessed = await handleAuth(post('/auth/signin', {
      email: 'victim@example.com', password: 'squatters-password',
    }), e, new URL('https://astraea.test/auth/signin'));
    assert.equal(guessed.status, 401);
    assert.equal(guessed.headers.get('set-cookie'), null);

    /* The victim completes the sign-up from their own inbox. */
    const code = box.code();
    const res = await handleAuth(post('/auth/signup/verify', {
      email: 'victim@example.com', name: 'Victim', code,
      password: 'victims-password', confirm: 'victims-password',
    }), e, new URL('https://astraea.test/auth/signup/verify'));
    assert.equal(res.status, 303);
    assert.equal((await getUser(get('/', cookieOf(res)), e)).email, 'victim@example.com');

    const row = e.DB.db.prepare('SELECT password_hash, email_verified_at FROM accounts').get();
    assert.ok(await verifyPassword('victims-password', row.password_hash), 'the owner chose the password');
    assert.ok(row.email_verified_at);

    const attacker = await handleAuth(post('/auth/signin', {
      email: 'victim@example.com', password: 'squatters-password',
    }), e, new URL('https://astraea.test/auth/signin'));
    assert.equal(attacker.status, 401);
    assert.equal(attacker.headers.get('set-cookie'), null);
  } finally {
    box.restore();
  }
});

test('sign in rejects a bad password and accepts the right one', async () => {
  const e = env();
  const { done } = await signUp(e, { email: 'bob@example.com' });
  assert.equal(done.status, 303);

  const bad = await handleAuth(post('/auth/signin', {
    email: 'bob@example.com', password: 'wrong-password',
  }), e, new URL('https://astraea.test/auth/signin'));
  assert.equal(bad.status, 401);
  assert.equal(bad.headers.get('set-cookie'), null);

  const ok = await handleAuth(post('/auth/signin', {
    email: 'bob@example.com', password: 'longenough', returnTo: '/journal',
  }), e, new URL('https://astraea.test/auth/signin'));
  assert.equal(ok.status, 303);
  assert.equal(ok.headers.get('location'), '/journal');
  assert.ok(await getUser(get('/', cookieOf(ok)), e));
});

test('an account with no password can set one from its session', async () => {
  const e = env();
  const { cookie } = await signUp(e, { email: 'code@example.com' });
  e.DB.db.prepare('UPDATE accounts SET password_hash = NULL WHERE email = ?').run('code@example.com');

  const form = await handleAuth(get('/auth/password', cookie), e, new URL('https://astraea.test/auth/password'));
  assert.equal(form.status, 200);
  assert.doesNotMatch(await form.text(), /name="current"/, 'there is no password to ask for yet');

  const short = await handleAuth(post('/auth/password', { password: 'short', confirm: 'short' }, { cookie }),
    e, new URL('https://astraea.test/auth/password'));
  assert.equal(short.status, 400);

  const saved = await handleAuth(post('/auth/password', { password: 'longenough', confirm: 'longenough' }, { cookie }),
    e, new URL('https://astraea.test/auth/password'));
  assert.equal(saved.status, 200);
  assert.match(cookieOf(saved), /^cosmoryth_session=/);
  assert.equal(await getUser(get('/', cookie), e), null, 'the session before the change is gone');
  assert.ok(await getUser(get('/', cookieOf(saved)), e));

  const signIn = await handleAuth(post('/auth/signin', { email: 'code@example.com', password: 'longenough' }),
    e, new URL('https://astraea.test/auth/signin'));
  assert.equal(signIn.status, 303);
  assert.ok(await getUser(get('/', cookieOf(signIn)), e));
});

test('changing a password needs the current one', async () => {
  const e = env();
  const { cookie } = await signUp(e, { email: 'chg@example.com', password: 'firstpass' });

  const page = await handleAuth(get('/auth/password', cookie), e, new URL('https://astraea.test/auth/password'));
  assert.match(await page.text(), /name="current"/);

  const bad = await handleAuth(post('/auth/password', {
    current: 'wrong-one', password: 'secondpass', confirm: 'secondpass',
  }, { cookie }), e, new URL('https://astraea.test/auth/password'));
  assert.equal(bad.status, 401);
  assert.equal(bad.headers.get('set-cookie'), null);

  const ok = await handleAuth(post('/auth/password', {
    current: 'firstpass', password: 'secondpass', confirm: 'secondpass',
  }, { cookie }), e, new URL('https://astraea.test/auth/password'));
  assert.equal(ok.status, 200);
  assert.equal(await getUser(get('/', cookie), e), null, 'the old session is gone');
  assert.ok(await getUser(get('/', cookieOf(ok)), e));

  const old = await handleAuth(post('/auth/signin', { email: 'chg@example.com', password: 'firstpass' }),
    e, new URL('https://astraea.test/auth/signin'));
  assert.equal(old.status, 401);
  const fresh = await handleAuth(post('/auth/signin', { email: 'chg@example.com', password: 'secondpass' }),
    e, new URL('https://astraea.test/auth/signin'));
  assert.equal(fresh.status, 303);
});

test('a forgotten password is reset with an emailed code and ends older sessions', async () => {
  const e = env();
  const { cookie } = await signUp(e, { email: 'reset@example.com', password: 'forgotten' });
  const box = mailbox();
  try {
    const asked = await handleAuth(post('/auth/reset', { email: 'reset@example.com' }),
      e, new URL('https://astraea.test/auth/reset'));
    assert.equal(asked.status, 200);
    assert.match(await asked.text(), /action="\/auth\/reset\/verify"/);
    assert.match(box.sent.at(-1).subject, /password reset code/i);
    const code = box.code();

    const wrong = await handleAuth(post('/auth/reset/verify', {
      email: 'reset@example.com',
      code: code === '000000' ? '000001' : '000000',
      password: 'brandnew1', confirm: 'brandnew1',
    }), e, new URL('https://astraea.test/auth/reset/verify'));
    assert.equal(wrong.status, 401);

    const done = await handleAuth(post('/auth/reset/verify', {
      email: 'reset@example.com', code, password: 'brandnew1', confirm: 'brandnew1',
    }), e, new URL('https://astraea.test/auth/reset/verify'));
    assert.equal(done.status, 303);
    assert.match(box.sent.at(-1).subject, /password was changed/i, 'the owner is told about the reset');
    assert.deepEqual(box.sent.at(-1).to, ['reset@example.com']);
    assert.match(String(box.sent.at(-1).text), /through a password reset/i, 'the notice names the reset');
    assert.equal(e.DB.db.prepare('SELECT COUNT(*) AS n FROM auth_sessions').get().n, 1, 'every older session is gone');
    assert.equal(await getUser(get('/', cookie), e), null);
    assert.ok(await getUser(get('/', cookieOf(done)), e));

    const old = await handleAuth(post('/auth/signin', { email: 'reset@example.com', password: 'forgotten' }),
      e, new URL('https://astraea.test/auth/signin'));
    assert.equal(old.status, 401);
    const fresh = await handleAuth(post('/auth/signin', { email: 'reset@example.com', password: 'brandnew1' }),
      e, new URL('https://astraea.test/auth/signin'));
    assert.equal(fresh.status, 303);
  } finally {
    box.restore();
  }
});

test('a reset answers an unknown address with the same page and sends no mail', async () => {
  const e = env();
  const box = mailbox();
  try {
    const res = await handleAuth(post('/auth/reset', { email: 'nobody@example.com' }),
      e, new URL('https://astraea.test/auth/reset'));
    assert.equal(res.status, 200, 'no 404, so the page cannot be used to probe addresses');
    assert.match(await res.text(), /action="\/auth\/reset\/verify"/);
    assert.equal(box.sent.length, 0, 'an unknown address is not mailed');

    await signUp(e, { email: 'somebody@example.com' });
    const known = await handleAuth(post('/auth/reset', { email: 'somebody@example.com' }),
      e, new URL('https://astraea.test/auth/reset'));
    assert.equal(known.status, 200, 'a known address gets the same page');
    assert.match(box.sent.at(-1).subject, /password reset code/i);
  } finally {
    box.restore();
  }
});

test('the limits are counted before the account lookup answers', async () => {
  const e = env();
  /* The sign-up helper already spent one of the three per-address requests. */
  await signUp(e, { email: 'known@example.com' });
  const box = mailbox();
  try {
    const allowed1 = await handleAuth(post('/auth/signup', { email: 'known@example.com' }),
      e, new URL('https://astraea.test/auth/signup'));
    assert.equal(allowed1.status, 200);
    const allowed2 = await handleAuth(post('/auth/signup', { email: 'known@example.com' }),
      e, new URL('https://astraea.test/auth/signup'));
    assert.equal(allowed2.status, 200);
    const spent = await handleAuth(post('/auth/signup', { email: 'known@example.com' }),
      e, new URL('https://astraea.test/auth/signup'));
    assert.equal(spent.status, 429, 'the lookup stops answering once the limit is spent');
  } finally {
    box.restore();
  }

  const f = env();
  await signUp(f, { email: 'known2@example.com' });
  for (let i = 0; i < 10; i += 1) {
    const probe = await handleAuth(post('/auth/reset', { email: `probe${i}@example.com` }),
      f, new URL('https://astraea.test/auth/reset'));
    assert.equal(probe.status, 200);
  }
  const registered = await handleAuth(post('/auth/reset', { email: 'known2@example.com' }),
    f, new URL('https://astraea.test/auth/reset'));
  const unregistered = await handleAuth(post('/auth/reset', { email: 'nothere@example.com' }),
    f, new URL('https://astraea.test/auth/reset'));
  assert.equal(registered.status, 429);
  assert.equal(unregistered.status, 429, 'both addresses are answered alike');
});

test('the lamp stylesheet and script are served by the asset binding', async () => {
  const fetched = [];
  const e = {
    ...env(),
    ASSETS: {
      async fetch(req) {
        const path = new URL(req.url).pathname;
        fetched.push(path);
        const css = path.endsWith('.css');
        return new Response(css ? 'body{}' : 'void 0', {
          headers: { 'content-type': css ? 'text/css; charset=utf-8' : 'text/javascript; charset=utf-8' },
        });
      },
    },
  };

  const css = await handleAuth(get('/auth/accounts.css'), e, new URL('https://astraea.test/auth/accounts.css'));
  assert.equal(css.status, 200);
  assert.match(String(css.headers.get('content-type')), /text\/css/);

  const js = await handleAuth(get('/auth/lamp.js'), e, new URL('https://astraea.test/auth/lamp.js'));
  assert.equal(js.status, 200);
  assert.match(String(js.headers.get('content-type')), /text\/javascript/);

  assert.deepEqual(fetched, ['/auth/accounts.css', '/auth/lamp.js']);
});

test('the password page sends a signed-out visitor to sign in', async () => {
  const e = env();
  const res = await handleAuth(get('/auth/password'), e, new URL('https://astraea.test/auth/password'));
  assert.equal(res.status, 303);
  assert.match(String(res.headers.get('location')), /^\/auth\/signin/);
});

test('an account whose address was never confirmed cannot sign in with a password', async () => {
  const e = env();
  await handleAuth(get('/auth/signin'), e, new URL('https://astraea.test/auth/signin'));
  e.DB.db.prepare(
    `INSERT INTO accounts (id, email, name, password_hash, created_at, email_verified_at, last_signin_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run('usr_legacy', 'legacy@example.com', 'Legacy', await hashPassword('longenough'), new Date().toISOString(), null, null);

  const res = await handleAuth(post('/auth/signin', {
    email: 'legacy@example.com', password: 'longenough',
  }), e, new URL('https://astraea.test/auth/signin'));
  assert.equal(res.status, 401);
  assert.equal(res.headers.get('set-cookie'), null);
});

test('signing out deletes the session row, not just the cookie', async () => {
  const e = env();
  const { cookie } = await signUp(e, { email: 'cy@example.com' });
  assert.ok(await getUser(get('/', cookie), e));

  const out = await handleAuth(post('/auth/signout', {}, { cookie }), e, new URL('https://astraea.test/auth/signout'));
  assert.equal(out.status, 303);
  assert.equal(cookieOf(out), 'cosmoryth_session=');
  assert.equal(await getUser(get('/', cookie), e), null, 'the old cookie is dead');
});

test('a code is accepted once and then expires', async () => {
  const e = env();
  await signUp(e, { email: 'dee@example.com' });

  const code = await issueSignInCode(e, 'dee@example.com');
  assert.match(code, /^\d{6}$/);
  assert.equal(await verifySignInCode(e, 'dee@example.com', '000000'), code === '000000' ? 'ok' : 'wrong');
  assert.equal(await verifySignInCode(e, 'dee@example.com', code), 'ok');
  assert.equal(await verifySignInCode(e, 'dee@example.com', code), 'expired', 'a used code cannot be replayed');
});

test('a code issued for a mixed-case address verifies under its normal form', async () => {
  const e = env();
  const code = await issueSignInCode(e, 'Mixed@Example.com');
  // Issuing under one casing and checking under another must not look expired.
  assert.equal(await verifySignInCode(e, 'mixed@example.com', code), 'ok');
});

test('a sign-in code stays valid up to its millisecond deadline and expires just after', async () => {
  const e = env();
  const code = await issueSignInCode(e, 'boundary@example.com');
  const row = e.DB.db.prepare('SELECT expires_at FROM auth_codes WHERE email = ?').get('boundary@example.com');
  const deadline = Number(row.expires_at);
  // The deadline is about ten minutes ahead, stored in milliseconds.
  assert.ok(deadline > Date.now() + 9 * 60 * 1000, 'the deadline is close to ten minutes ahead');
  assert.ok(deadline <= Date.now() + 10 * 60 * 1000, 'the deadline is no more than ten minutes ahead');

  // One millisecond before the deadline (near the ten-minute mark) the code is still valid.
  const realNow = Date.now;
  Date.now = () => deadline - 1;
  try {
    assert.equal(await verifySignInCode(e, 'boundary@example.com', code), 'ok');
  } finally {
    Date.now = realNow;
  }

  // A fresh code expires exactly at its millisecond deadline.
  const e2 = env();
  const code2 = await issueSignInCode(e2, 'boundary2@example.com');
  const deadline2 = Number(e2.DB.db.prepare('SELECT expires_at FROM auth_codes WHERE email = ?').get('boundary2@example.com').expires_at);
  Date.now = () => deadline2;
  try {
    assert.equal(await verifySignInCode(e2, 'boundary2@example.com', code2), 'expired');
  } finally {
    Date.now = realNow;
  }

  // And one millisecond after the deadline it is also expired.
  const e3 = env();
  const code3 = await issueSignInCode(e3, 'boundary3@example.com');
  const deadline3 = Number(e3.DB.db.prepare('SELECT expires_at FROM auth_codes WHERE email = ?').get('boundary3@example.com').expires_at);
  Date.now = () => deadline3 + 1;
  try {
    assert.equal(await verifySignInCode(e3, 'boundary3@example.com', code3), 'expired');
  } finally {
    Date.now = realNow;
  }
});

test('deleting the account removes the sign-in row and every session', async () => {
  const e = env();
  const { cookie } = await signUp(e, { email: 'del@example.com' });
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
  assert.match(String(res.headers.get('set-cookie')), /^cosmoryth_session=;/);

  assert.equal(await getUser(get('/', cookie), e), null);
  assert.equal(e.DB.db.prepare('SELECT COUNT(*) AS n FROM accounts').get().n, 0);
  assert.equal(e.DB.db.prepare('SELECT COUNT(*) AS n FROM auth_sessions').get().n, 0);
});

test('deleting the account also drops its push subscriptions', async () => {
  const e = env();
  const { cookie } = await signUp(e, { email: 'push@example.com' });
  const user = await getUser(get('/', cookie), e);
  e.DB.db.exec('CREATE TABLE push_subscriptions (endpoint TEXT PRIMARY KEY, p256dh TEXT, auth TEXT, user_sub TEXT, created_at TEXT NOT NULL)');
  const add = e.DB.db.prepare('INSERT INTO push_subscriptions (endpoint, user_sub, created_at) VALUES (?, ?, ?)');
  add.run('https://push.example/1', user.sub, new Date().toISOString());
  add.run('https://push.example/2', 'someone-else', new Date().toISOString());

  const res = await handleApi(
    new Request('https://astraea.test/api/me/delete', {
      method: 'POST', headers: { origin: 'https://astraea.test', cookie },
    }),
    e,
    new URL('https://astraea.test/api/me/delete'),
    { user: async () => user, sameOrigin: () => true },
  );
  assert.equal(res.status, 200);
  const left = e.DB.db.prepare('SELECT endpoint, user_sub FROM push_subscriptions').all()
    .map((r) => ({ endpoint: r.endpoint, user_sub: r.user_sub }));
  assert.deepEqual(left, [
    { endpoint: 'https://push.example/2', user_sub: 'someone-else' },
  ]);
});

test('the account pages never mention Freebuff and legacy freebuff links are gone', async () => {
  const e = env();
  const page = await handleAuth(get('/auth/signin'), e, new URL('https://astraea.test/auth/signin'));
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.doesNotMatch(html, /freebuff/i);
  assert.doesNotMatch(html, /one-time code|\/auth\/otp/);
  assert.match(html, /href="\/auth\/signup/);

  const signup = await handleAuth(get('/auth/signup'), e, new URL('https://astraea.test/auth/signup'));
  assert.equal(signup.status, 200);
  const signupHtml = await signup.text();
  assert.doesNotMatch(signupHtml, /freebuff/i);
  assert.doesNotMatch(signupHtml, /name="password"/, 'no password is asked for before the code');

  const gone = await handleAuth(get('/auth/freebuff/signin'), e, new URL('https://astraea.test/auth/freebuff/signin'));
  assert.equal(gone.status, 404);
});

test('a deployment with no APP_URL still accepts its own form posts and secures the cookie', async () => {
  /* The bug this guards against: the origin used to come from an undocumented
     APP_ORIGIN, so a deployment that followed the README refused every sign-in
     and sign-up post as cross-site. */
  const e = { ...env(), APP_URL: undefined };

  assert.equal(sameOriginRequest(post('/auth/signin', {}, { origin: 'https://astraea.test' }), e), true);
  assert.equal(sameOriginRequest(post('/auth/signin', {}, { origin: 'https://evil.test' }), e), false);

  const { done, cookie } = await signUp(e, { email: 'nourl@example.com' });
  assert.equal(done.status, 303);
  assert.match(String(done.headers.get('set-cookie')), /Secure/, 'the page was served over https');
  assert.ok(await getUser(get('/', cookie), e));
});

test('APP_URL is the origin a form post is trusted from', async () => {
  const e = { ...env(), APP_URL: 'https://cosmoryth.example' };
  assert.equal(sameOriginRequest(post('/auth/signin', {}, { origin: 'https://cosmoryth.example' }), e), true);
  assert.equal(sameOriginRequest(post('/auth/signin', {}, { origin: 'https://astraea.test' }), e), true, 'the host that served it');
  assert.equal(sameOriginRequest(post('/auth/signin', {}, { origin: 'https://evil.test' }), e), false);
});

test('a form post from another origin is refused', async () => {
  const e = env();
  const box = mailbox();
  try {
    const signup = await handleAuth(post('/auth/signup', {
      email: 'eve@example.com',
    }, { origin: 'https://evil.test' }), e, new URL('https://astraea.test/auth/signup'));
    assert.equal(signup.status, 403);
    assert.equal(box.sent.length, 0, 'a foreign form sends no mail');

    const verify = await handleAuth(post('/auth/signup/verify', {
      email: 'eve@example.com', code: '123456', password: 'longenough', confirm: 'longenough',
    }, { origin: 'https://evil.test' }), e, new URL('https://astraea.test/auth/signup/verify'));
    assert.equal(verify.status, 403);
    assert.equal(e.DB.db.prepare('SELECT COUNT(*) AS n FROM accounts').get().n, 0);
  } finally {
    box.restore();
  }

  assert.equal(sameOrigin(get('/auth/signin'), 'https://astraea.test'), true);
  assert.equal(sameOrigin(post('/auth/signin', {}, { origin: 'https://evil.test' }), 'https://astraea.test'), false);
  assert.equal(sameOrigin(new Request('https://astraea.test/', {
    method: 'POST', headers: { 'sec-fetch-site': 'cross-site' },
  }), 'https://astraea.test'), false);
});

/** Call the API as a signed-in reader; the same-origin check is stubbed true. */
const apiAs = (e, user, method, path, body, cookie = '') => handleApi(
  new Request(`https://astraea.test${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      origin: 'https://astraea.test',
      ...(cookie ? { cookie } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }),
  e,
  new URL(`https://astraea.test${path}`),
  { user: async () => user, sameOrigin: () => true },
);

test('the account name can be changed from settings', async () => {
  const e = env();
  const { cookie } = await signUp(e, { email: 'name@example.com' });
  const user = await getUser(get('/', cookie), e);
  assert.ok(user);

  const saved = await apiAs(e, user, 'POST', '/api/me/profile', { name: '  Ada   Lovelace ' }, cookie);
  assert.equal(saved.status, 200);
  assert.equal((await saved.json()).user.name, 'Ada Lovelace');
  assert.equal(e.DB.db.prepare('SELECT name FROM accounts WHERE id = ?').get(user.sub).name, 'Ada Lovelace');

  const empty = await apiAs(e, user, 'POST', '/api/me/profile', { name: '   ' }, cookie);
  assert.equal(empty.status, 400);

  const anon = await apiAs(e, null, 'POST', '/api/me/profile', { name: 'Nobody' });
  assert.equal(anon.status, 401);
});

test('the session list marks this device and can end the others', async () => {
  const e = env();
  const { cookie } = await signUp(e, { email: 'sessions@example.com' });
  const user = await getUser(get('/', cookie), e);
  const later = new Date(Date.now() + 86400000).toISOString();
  e.DB.db.prepare('INSERT INTO auth_sessions (id_hash, user_sub, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .run('another-device', user.sub, new Date().toISOString(), later);

  const res = await apiAs(e, user, 'GET', '/api/me/sessions', undefined, cookie);
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.sessions.length, 2);
  assert.equal(data.sessions.filter((s) => s.current).length, 1, 'exactly one session is this device');
  assert.equal(data.others, 1);
  assert.ok(!JSON.stringify(data).includes('another-device'), 'no session id leaves the route');

  const gone = await apiAs(e, user, 'POST', '/api/me/sessions/revoke', {}, cookie);
  assert.equal(gone.status, 200);
  const left = e.DB.db.prepare('SELECT id_hash FROM auth_sessions WHERE user_sub = ?').all(user.sub)
    .map((row) => row.id_hash);
  assert.equal(left.length, 1, 'the session that asked stays');
  assert.notEqual(left[0], 'another-device');
});

test('the daily email turns on with a confirmation mail and off without one', async () => {
  const e = env();
  const { cookie } = await signUp(e, { email: 'digest@example.com' });
  const user = await getUser(get('/', cookie), e);
  const profile = {
    date: '1990-06-15', time: '14:32', lat: 40.7128, lon: -74.006,
    offset: -4, place: 'New York, NY', timezone: 'America/New_York', houseSystem: 'placidus',
  };

  const before = await apiAs(e, user, 'GET', '/api/entitlements', undefined, cookie);
  assert.equal((await before.json()).digest, 'off', 'a new account has no daily email');

  const box = mailbox();
  try {
    const on = await apiAs(e, user, 'POST', '/api/me/digest', { on: true, profile }, cookie);
    assert.equal(on.status, 200);
    assert.equal((await on.json()).digest, 'pending');
    assert.equal(box.sent.length, 1);
    assert.deepEqual(box.sent.at(-1).to, ['digest@example.com']);
    assert.match(box.sent.at(-1).text, /\/api\/confirm\?t=/, 'turning it on asks for a click');

    const row = e.DB.db.prepare('SELECT * FROM subscribers WHERE email = ?').get('digest@example.com');
    assert.ok(row, 'the address is stored unconfirmed');
    assert.equal(row.confirmed_at, null);

    const snap = await apiAs(e, user, 'GET', '/api/entitlements', undefined, cookie);
    assert.equal((await snap.json()).digest, 'pending');

    const off = await apiAs(e, user, 'POST', '/api/me/digest', { on: false }, cookie);
    assert.equal(off.status, 200);
    assert.equal((await off.json()).digest, 'off');
    const after = e.DB.db.prepare('SELECT unsubscribed_at FROM subscribers WHERE email = ?').get('digest@example.com');
    assert.ok(after.unsubscribed_at, 'leaving is recorded');

    const noProfile = await apiAs(e, user, 'POST', '/api/me/digest', { on: true }, cookie);
    assert.equal(noProfile.status, 400);
    assert.match((await noProfile.json()).error, /chart/i);
  } finally {
    box.restore();
  }
});

test('accounts stay closed when AUTH_SECRET is missing', async () => {
  const e = { ...env(), AUTH_SECRET: '' };
  const res = await handleAuth(get('/auth/signin'), e, new URL('https://astraea.test/auth/signin'));
  assert.equal(res.status, 503);
  const user = await getUser(get('/'), e);
  assert.equal(user, null);
});

test('a code page holds its resend button shut for a minute', async () => {
  const e = env();
  const box = mailbox();
  try {
    const pages = [
      ['/auth/signup', { email: 'cooldown-signup@example.com' }],
      ['/auth/reset', { email: 'cooldown-reset@example.com' }],
    ];
    for (const [path, fields] of pages) {
      const res = await handleAuth(post(path, fields), e, new URL(`https://astraea.test${path}`));
      assert.equal(res.status, 200, `${path} answers with its code page`);
      const html = await res.text();
      assert.match(html, /data-cooldown="60" disabled>Send another code<\/button>/, `${path} starts shut`);
      assert.match(html, /<script src="\/auth\/code-timer.js" defer><\/script>/, `${path} loads the timer`);
    }
  } finally {
    box.restore();
  }

  const file = await handleAuth(get('/auth/code-timer.js'), e, new URL('https://astraea.test/auth/code-timer.js'));
  assert.equal(file.status, 200);
  assert.match(String(file.headers.get('content-type')), /text\/javascript/);
  assert.match(String(file.headers.get('content-type')), /charset=utf-8/);
  const js = await file.text();

  /* The timer runs without a browser: a stand-in button opens, counts down a
     second at a time, and comes back when the minute is over. */
  const button = {
    disabled: false,
    textContent: 'Send another code',
    getAttribute: (name) => (name === 'data-cooldown' ? '60' : null),
  };
  let tick = null;
  let stopped = false;
  new Function('document', 'setInterval', 'clearInterval', js)(
    { querySelector: () => button },
    (fn) => { tick = fn; return 7; },
    () => { stopped = true; },
  );
  assert.equal(button.disabled, true, 'shut as soon as the page opens');
  assert.equal(button.textContent, 'Send another code (1:00)');
  for (let i = 0; i < 59; i += 1) tick();
  assert.equal(button.disabled, true, 'still shut after 59 seconds');
  assert.equal(button.textContent, 'Send another code (0:01)');
  tick();
  assert.equal(button.disabled, false, 'open again after a minute');
  assert.equal(button.textContent, 'Send another code');
  assert.equal(stopped, true, 'no timer is left running');

  /* The third code in ten minutes shuts it for the rest of the window. */
  const long = { disabled: false, textContent: 'Send another code', getAttribute: () => '600' };
  let longTick = null;
  new Function('document', 'setInterval', 'clearInterval', js)(
    { querySelector: () => long },
    (fn) => { longTick = fn; return 8; },
    () => {},
  );
  assert.equal(long.textContent, 'Send another code (10:00)');
  for (let i = 0; i < 540; i += 1) longTick();
  assert.equal(long.disabled, true, 'still shut nine minutes in');
  assert.equal(long.textContent, 'Send another code (1:00)');
});

test('the third code in ten minutes keeps the button shut for the rest of the window', async () => {
  const e = env();
  const box = mailbox();
  const cooldownOf = (html) => {
    const found = html.match(/data-cooldown="(\d+)"/);
    assert.ok(found, 'the resend button carries its wait');
    return Number(found[1]);
  };
  try {
    const ask = () => handleAuth(
      post('/auth/signup', { email: 'window@example.com' }),
      e,
      new URL('https://astraea.test/auth/signup'),
    );

    const first = await ask();
    assert.equal(first.status, 200);
    assert.equal(cooldownOf(await first.text()), 60, 'one minute after the first code');

    const second = await ask();
    assert.equal(second.status, 200);
    assert.equal(cooldownOf(await second.text()), 60, 'one minute after the second code');

    const third = await ask();
    assert.equal(third.status, 200);
    const html = await third.text();
    const wait = cooldownOf(html);
    assert.ok(wait >= 590 && wait <= 600, `the rest of the ten-minute window, got ${wait}`);
    assert.match(html, /That is the third code in ten minutes\. The button below opens again when that time is up\./);
    assert.equal(box.sent.length, 3);

    /* The page and the server read the same counter, so the button opens when
       the limit would allow a send, not after a guess. */
    const rule = { limit: 3, windowMs: 10 * 60 * 1000 };
    const counted = await rateLimitLeft(e.DB, 'auth|signup|window@example.com', rule);
    assert.ok(counted >= 590 && counted <= 600, 'the counter reports the same wait');
    assert.equal(await rateLimitLeft(e.DB, 'auth|signup|window@example.com', { ...rule, limit: 4 }), 0);
    assert.equal(
      await rateLimitLeft(e.DB, 'auth|signup|window@example.com', rule, Date.now() + 11 * 60 * 1000),
      0,
      'an ended window owes nothing',
    );

    const fourth = await ask();
    assert.equal(fourth.status, 429);
    assert.equal(box.sent.length, 3, 'the refused press sends no mail');
  } finally {
    box.restore();
  }
});

test('a wrong or expired code page reads the same wait as the send page', async () => {
  const e = env();
  const box = mailbox();
  const cooldownOf = (html) => {
    const found = html.match(/data-cooldown="(\d+)"/);
    assert.ok(found, 'the resend button carries its wait');
    return Number(found[1]);
  };
  /* A code that is certainly not the one in the last mail. */
  const wrongOf = (code) => String((Number(code) + 1) % 1000000).padStart(6, '0');
  const flows = [
    {
      name: 'sign-up',
      send: '/auth/signup',
      verify: '/auth/signup/verify',
      body: (email, code) => ({ email, code, password: 'longenough', confirm: 'longenough' }),
    },
    {
      name: 'reset',
      send: '/auth/reset',
      verify: '/auth/reset/verify',
      body: (email, code) => ({ email, code, password: 'longenough', confirm: 'longenough' }),
    },
  ];
  const at = (path) => new URL(`https://astraea.test${path}`);
  try {
    for (const [index, flow] of flows.entries()) {
      const email = `resend-${index}@example.com`;
      const send = () => handleAuth(post(flow.send, { email }), e, at(flow.send));
      const typed = () => handleAuth(post(flow.verify, flow.body(email, wrongOf(box.code()))), e, at(flow.verify));

      const first = await send();
      assert.equal(first.status, 200);
      const early = await typed();
      assert.ok([401, 410].includes(early.status), `${flow.name} refuses the wrong code`);
      const earlyHtml = await early.text();
      assert.equal(cooldownOf(earlyHtml), 60, `${flow.name} waits one minute after the first code`);
      assert.doesNotMatch(earlyHtml, /third code in ten minutes/, `${flow.name} has no long-wait notice yet`);

      /* Two more sends reach the limit. The next wrong-code page must show the
         rest of the ten-minute window, not another minute. */
      for (let n = 0; n < 2; n += 1) assert.equal((await send()).status, 200);
      const late = await typed();
      assert.ok([401, 410].includes(late.status), `${flow.name} refuses the wrong code again`);
      const lateHtml = await late.text();
      const wait = cooldownOf(lateHtml);
      assert.ok(wait >= 590 && wait <= 600, `${flow.name} shows the rest of the window, got ${wait}`);
      assert.match(lateHtml, /third code in ten minutes/);
    }
  } finally {
    box.restore();
  }
});

test('the sign-in, sign-up and reset pages link the legal pages and say what the email is for', async () => {
  const e = env();
  for (const path of ['/auth/signin', '/auth/signup', '/auth/reset']) {
    const res = await handleAuth(get(path), e, new URL(`https://astraea.test${path}`));
    assert.equal(res.status, 200, `${path} opens`);
    const html = await res.text();
    assert.match(html, /<a href="\/privacy">privacy page<\/a>/, `${path} links the privacy page`);
    assert.match(html, /<a href="\/terms">terms<\/a>/, `${path} links the terms`);
    assert.match(
      html,
      /We use your email address only to sign you in, to reset your password and, if you ask, to send the daily email\./,
      `${path} says what the address is for`,
    );
  }
});

test('a signed-in person can move the account to another address with a code', async () => {
  const e = env();
  const { cookie } = await signUp(e, { email: 'old@example.com', password: 'longenough' });
  const user = await getUser(get('/', cookie), e);
  const emailNow = () => e.DB.db.prepare('SELECT email FROM accounts WHERE id = ?').get(user.sub).email;
  /* A confirmed digest row on the old address: it must follow the account. */
  e.DB.db.prepare('INSERT INTO subscribers (id, email, token, profile, created_at, confirmed_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run('sub-old', 'old@example.com', 'tok-old', '{}', new Date().toISOString(), new Date().toISOString());
  const box = mailbox();
  try {
    const start = await apiAs(e, user, 'POST', '/api/me/email', { email: 'New@Example.com' }, cookie);
    assert.equal(start.status, 200);
    assert.deepEqual(await start.json(), { ok: true, sent: true });
    assert.deepEqual(box.sent.at(-1).to, ['new@example.com']);
    assert.match(box.sent.at(-1).subject, /email change code/i);
    assert.equal(emailNow(), 'old@example.com', 'nothing moves before the code');

    const same = await apiAs(e, user, 'POST', '/api/me/email', { email: 'old@example.com' }, cookie);
    assert.equal(same.status, 400);
    const bad = await apiAs(e, user, 'POST', '/api/me/email', { email: 'not an address' }, cookie);
    assert.equal(bad.status, 400);

    const code = box.code();
    const wrongCode = code === '000000' ? '000001' : '000000';
    const wrong = await apiAs(e, user, 'POST', '/api/me/email/confirm', { email: 'new@example.com', code: wrongCode }, cookie);
    assert.equal(wrong.status, 401);
    assert.equal(emailNow(), 'old@example.com', 'a wrong code moves nothing');

    const done = await apiAs(e, user, 'POST', '/api/me/email/confirm', { email: 'new@example.com', code }, cookie);
    assert.equal(done.status, 200);
    assert.equal((await done.json()).user.email, 'new@example.com');
    assert.equal(emailNow(), 'new@example.com');

    /* The old inbox hears about it; the old address is gone from the record. */
    assert.deepEqual(box.sent.at(-1).to, ['old@example.com']);
    assert.match(box.sent.at(-1).subject, /email address was changed/i);
    assert.match(box.sent.at(-1).text, /from old@example\.com to new@example\.com/);

    /* The session and the account id do not move: neither is keyed on the address. */
    const after = await getUser(get('/', cookie), e);
    assert.equal(after.email, 'new@example.com');
    assert.equal(after.sub, user.sub);

    /* The digest keeps one record, now on the address the account uses. */
    assert.equal(e.DB.db.prepare('SELECT email FROM subscribers WHERE id = ?').get('sub-old').email, 'new@example.com');
  } finally {
    box.restore();
  }
});

test('an address another account holds gets the same answer and no code', async () => {
  const e = env();
  const { cookie } = await signUp(e, { email: 'mine@example.com' });
  await signUp(e, { email: 'theirs@example.com' });
  const user = await getUser(get('/', cookie), e);
  const box = mailbox();
  try {
    const res = await apiAs(e, user, 'POST', '/api/me/email', { email: 'theirs@example.com' }, cookie);
    assert.equal(res.status, 200, 'the same answer as a free address');
    assert.deepEqual(await res.json(), { ok: true, sent: true });
    assert.equal(box.sent.length, 0, 'no code is mailed for an address this account cannot claim');
    assert.equal(
      e.DB.db.prepare('SELECT email FROM accounts WHERE id = ?').get(user.sub).email,
      'mine@example.com',
    );

    /* A signed-out caller cannot move anything. */
    const anon = await apiAs(e, null, 'POST', '/api/me/email', { email: 'other@example.com' });
    assert.equal(anon.status, 401);
  } finally {
    box.restore();
  }
});

test('normalizeEmail trims, lowercases and validates addresses', () => {
  assert.equal(normalizeEmail('USER@Example.com'), 'user@example.com');
  assert.equal(normalizeEmail('  Ada@Example.com  '), 'ada@example.com');

  for (const bad of ['', '   ', null, 'noatsign', 'missing@domain', 'user@', 'a b@example.com']) {
    assert.throws(() => normalizeEmail(bad), /Invalid email address/, `rejected: ${String(bad)}`);
  }
});

test('auth helpers reject invalid emails before touching the database', async () => {
  const throwingDb = () => ({ prepare() { throw new Error('DB was touched'); }, db: null });
  const env = { DB: throwingDb(), AUTH_SECRET: 'test-secret-that-is-longer-than-thirty-two-bytes', APP_URL: 'https://astraea.test' };
  const user = { sub: 'usr_1', email: 'ok@example.com' };

  const cases = [
    ['issueSignInCode', () => issueSignInCode(env, 'bad')],
    ['verifySignInCode', () => verifySignInCode(env, 'bad', '123456')],
    ['dropSignInCode', () => dropSignInCode(env, 'bad')],
    ['accountTakesEmail', () => accountTakesEmail(env, user, 'bad')],
    ['moveAccountEmail', () => moveAccountEmail(env, user, 'bad', '123456')],
    ['mailEmailChangeCode', () => mailEmailChangeCode(env, 'bad')],
  ];

  for (const [name, fn] of cases) {
    let thrown = null;
    try { await fn(); } catch (err) { thrown = err; }
    assert.ok(thrown, `${name} should throw`);
    assert.match(thrown.message, /Invalid email address/, `${name} should report invalid email`);
  }
});
