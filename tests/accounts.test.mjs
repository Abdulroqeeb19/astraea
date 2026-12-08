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

    const duplicate = await handleAuth(post('/auth/signup', {
      email: 'ada@example.com',
    }), e, new URL('https://astraea.test/auth/signup'));
    assert.equal(duplicate.status, 409);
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

    /* The victim signs in the only way they can: a code to their own inbox. */
    const code = await issueSignInCode(e, 'victim@example.com');
    const res = await handleAuth(post('/auth/otp/verify', { email: 'victim@example.com', code }),
      e, new URL('https://astraea.test/auth/otp/verify'));
    assert.equal(res.status, 303);
    assert.equal((await getUser(get('/', cookieOf(res)), e)).email, 'victim@example.com');

    const row = e.DB.db.prepare('SELECT password_hash, email_verified_at FROM accounts').get();
    assert.equal(row.password_hash, null, 'no password was attached by the other person');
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
    email: 'bob@example.com', password: 'longenough', returnTo: '/risk-calendar',
  }), e, new URL('https://astraea.test/auth/signin'));
  assert.equal(ok.status, 303);
  assert.equal(ok.headers.get('location'), '/risk-calendar');
  assert.ok(await getUser(get('/', cookieOf(ok)), e));
});

test('an account made with a code can set a password from its session', async () => {
  const e = env();
  const code = await issueSignInCode(e, 'code@example.com');
  const signedIn = await handleAuth(post('/auth/otp/verify', { email: 'code@example.com', code }),
    e, new URL('https://astraea.test/auth/otp/verify'));
  assert.equal(signedIn.status, 303);
  const cookie = cookieOf(signedIn);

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

test('a reset refuses an address with no account and sends no mail', async () => {
  const e = env();
  const box = mailbox();
  try {
    const res = await handleAuth(post('/auth/reset', { email: 'nobody@example.com' }),
      e, new URL('https://astraea.test/auth/reset'));
    assert.equal(res.status, 404);
    assert.equal(box.sent.length, 0);
  } finally {
    box.restore();
  }
});

test('the limits are counted before the account lookup answers', async () => {
  const e = env();
  /* The sign-up helper already spent one of the three per-address requests. */
  await signUp(e, { email: 'known@example.com' });
  const allowed1 = await handleAuth(post('/auth/signup', { email: 'known@example.com' }),
    e, new URL('https://astraea.test/auth/signup'));
  assert.equal(allowed1.status, 409);
  const allowed2 = await handleAuth(post('/auth/signup', { email: 'known@example.com' }),
    e, new URL('https://astraea.test/auth/signup'));
  assert.equal(allowed2.status, 409);
  const spent = await handleAuth(post('/auth/signup', { email: 'known@example.com' }),
    e, new URL('https://astraea.test/auth/signup'));
  assert.equal(spent.status, 429, 'the lookup stops answering once the limit is spent');

  const f = env();
  await signUp(f, { email: 'known2@example.com' });
  for (let i = 0; i < 10; i += 1) {
    const probe = await handleAuth(post('/auth/reset', { email: `probe${i}@example.com` }),
      f, new URL('https://astraea.test/auth/reset'));
    assert.equal(probe.status, 404);
  }
  const registered = await handleAuth(post('/auth/reset', { email: 'known2@example.com' }),
    f, new URL('https://astraea.test/auth/reset'));
  const unregistered = await handleAuth(post('/auth/reset', { email: 'nothere@example.com' }),
    f, new URL('https://astraea.test/auth/reset'));
  assert.equal(registered.status, 429);
  assert.equal(unregistered.status, 429, 'both addresses are answered alike');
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

test('a code signs in an existing account once and then expires', async () => {
  const e = env();
  await signUp(e, { email: 'dee@example.com' });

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

  /* An OTP-created account has no password, so no guessed password signs it in. */
  const wrong = await handleAuth(post('/auth/signin', {
    email: 'new@example.com', password: 'anything',
  }), e, new URL('https://astraea.test/auth/signin'));
  assert.equal(wrong.status, 401);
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

test('the account pages never mention Freebuff and old links go to the new page', async () => {
  const e = env();
  const page = await handleAuth(get('/auth/signin'), e, new URL('https://astraea.test/auth/signin'));
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.doesNotMatch(html, /freebuff/i);
  assert.match(html, /href="\/auth\/signup/);

  const signup = await handleAuth(get('/auth/signup'), e, new URL('https://astraea.test/auth/signup'));
  assert.equal(signup.status, 200);
  const signupHtml = await signup.text();
  assert.doesNotMatch(signupHtml, /freebuff/i);
  assert.doesNotMatch(signupHtml, /name="password"/, 'no password is asked for before the code');

  const old = await handleAuth(get('/auth/freebuff/signin'), e, new URL('https://astraea.test/auth/freebuff/signin'));
  assert.equal(old.status, 303);
  assert.match(String(old.headers.get('location')), /^\/auth\/signin/);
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

test('accounts stay closed when AUTH_SECRET is missing', async () => {
  const e = { ...env(), AUTH_SECRET: '' };
  const res = await handleAuth(get('/auth/signin'), e, new URL('https://astraea.test/auth/signin'));
  assert.equal(res.status, 503);
  const user = await getUser(get('/'), e);
  assert.equal(user, null);
});
