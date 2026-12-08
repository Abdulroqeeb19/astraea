/**
 * Accounts owned by this deployment: an email address with a password, or a
 * six-digit code mailed to that address. No external identity provider, no
 * redirect to another site.
 *
 * The session is a random id in an HttpOnly cookie, signed with AUTH_SECRET and
 * matched against a D1 row, so signing out (or deleting the account) really
 * ends it. Passwords are PBKDF2-SHA256 with a per-user salt; codes are stored
 * only as an HMAC, expire after ten minutes and die after five wrong tries.
 *
 * A user is identified by `sub`, an opaque id generated here. Email is profile
 * data and login name, never the identity a purchase is keyed on.
 */
import { migrate } from './migrate.js';
import { sendMail } from './mail.js';
import { cleanEmail } from '../src/lib/subscriber.js';
import { rateLimit } from './security.js';
import { siteOrigin } from './seo/config.js';

const COOKIE = 'astraea_session';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const CODE_TTL_MS = 10 * 60 * 1000;
const CODE_MAX_ATTEMPTS = 5;
/* Cloudflare Workers refuses PBKDF2 above 100,000 iterations. That is also a
   sensible floor, not a weak setting: it is the runtime's maximum. */
const PBKDF2_ITERATIONS = 100000;
const MAX_FORM = 16384;
const MIN_SECRET = 32;

const enc = new TextEncoder();
const ready = new WeakMap();

/** Run the migrations once per database before any account query. */
async function ensure(db) {
  if (!ready.has(db)) {
    const promise = migrate(db);
    ready.set(db, promise);
    promise.catch(() => { ready.delete(db); });
  }
  return ready.get(db);
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

const toHex = (bytes) => Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');

function randomHex(n) {
  return toHex(crypto.getRandomValues(new Uint8Array(n)));
}

function toB64url(bytes) {
  return btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromB64url(value) {
  const padded = String(value).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
}

/** Base64url from a cookie is untrusted; a malformed value is simply no user. */
function tryFromB64url(value) {
  try { return fromB64url(value); } catch { return null; }
}

async function sha256Hex(value) {
  return toHex(await crypto.subtle.digest('SHA-256', enc.encode(value)));
}

async function hmac(secret, value) {
  const key = await crypto.subtle.importKey(
    'raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'],
  );
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(value)));
}

function equalBytes(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}

function authSecret(env) {
  const secret = String(env?.AUTH_SECRET || '');
  return secret.length >= MIN_SECRET ? secret : '';
}

/** True when this deployment can run accounts at all. */
export function authConfigured(env) {
  return !!(authSecret(env) && env?.DB);
}

/* ------------------------------------------------------------------ */
/* passwords                                                          */
/* ------------------------------------------------------------------ */
export async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
    await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']),
    256,
  );
  return `pbkdf2$${PBKDF2_ITERATIONS}$${toB64url(salt)}$${toB64url(bits)}`;
}

export async function verifyPassword(password, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2') return false;
  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations < 10000 || iterations > 1000000) return false;
  try {
    const bits = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt: fromB64url(parts[2]), iterations, hash: 'SHA-256' },
      await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']),
      256,
    );
    return equalBytes(new Uint8Array(bits), fromB64url(parts[3]));
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* sessions                                                           */
/* ------------------------------------------------------------------ */
function cookieHeader(env, value, maxAge) {
  const secure = String(env.APP_ORIGIN || '').startsWith('https://');
  return `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
}

function readCookie(request, name) {
  const header = String(request.headers.get('cookie') || '');
  for (const part of header.split(';')) {
    const at = part.indexOf('=');
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return '';
}

async function signedSession(env, id) {
  return `${id}.${toB64url(await hmac(authSecret(env), `session:${id}`))}`;
}

async function newSession(env, userSub, url) {
  const id = randomHex(32);
  const now = Date.now();
  await env.DB.prepare(
    'INSERT INTO auth_sessions (id_hash, user_sub, created_at, expires_at) VALUES (?, ?, ?, ?)',
  ).bind(
    await sha256Hex(id), userSub,
    new Date(now).toISOString(), new Date(now + SESSION_TTL_MS).toISOString(),
  ).run();
  const value = await signedSession(env, id);
  return {
    cookie: cookieHeader(env, value, Math.floor(SESSION_TTL_MS / 1000)),
    url: url ? siteOrigin(env, url) : '',
  };
}

/**
 * The signed-in user for this request, or null. Verifies the cookie signature
 * and then finds the unexpired session row, so a sign-out takes effect at once.
 */
export async function getUser(request, env) {
  if (!authConfigured(env)) return null;
  await ensure(env.DB);
  const raw = readCookie(request, COOKIE);
  const dot = raw.lastIndexOf('.');
  if (dot <= 0) return null;
  const id = raw.slice(0, dot);
  const given = tryFromB64url(raw.slice(dot + 1));
  if (!given) return null;
  const expected = await hmac(authSecret(env), `session:${id}`);
  if (!equalBytes(given, expected)) return null;

  const row = await env.DB.prepare(
    `SELECT a.id AS sub, a.email, a.name, a.email_verified_at
     FROM auth_sessions s JOIN accounts a ON a.id = s.user_sub
     WHERE s.id_hash = ? AND s.expires_at > ?`,
  ).bind(await sha256Hex(id), new Date().toISOString()).first();
  if (!row) return null;
  return {
    sub: row.sub,
    email: row.email || '',
    name: row.name || '',
    email_verified: !!row.email_verified_at,
  };
}

/** The cookie header that clears the session on this deployment. */
export function clearSessionCookie(env) {
  return cookieHeader(env, '', 0);
}

/** Remove an account and everything that could sign in to it. */
export async function deleteAccount(env, user) {
  if (!authConfigured(env) || !user?.sub) return;
  await ensure(env.DB);
  await env.DB.prepare('DELETE FROM auth_sessions WHERE user_sub = ?').bind(user.sub).run();
  await env.DB.prepare('DELETE FROM accounts WHERE id = ?').bind(user.sub).run();
  if (user.email) {
    await env.DB.prepare('DELETE FROM auth_codes WHERE email = ?').bind(user.email).run();
  }
}

async function endSession(request, env) {
  if (!authConfigured(env)) return;
  const raw = readCookie(request, COOKIE);
  const dot = raw.lastIndexOf('.');
  if (dot <= 0) return;
  const id = raw.slice(0, dot);
  const given = tryFromB64url(raw.slice(dot + 1));
  if (!given || !equalBytes(given, await hmac(authSecret(env), `session:${id}`))) return;
  await env.DB.prepare('DELETE FROM auth_sessions WHERE id_hash = ?').bind(await sha256Hex(id)).run();
}

/** Same-origin check for form posts: a foreign Origin is always refused. */
export function sameOrigin(request, origin) {
  const expected = String(origin || '').replace(/\/$/, '');
  const given = String(request.headers.get('origin') || '').replace(/\/$/, '');
  if (given) return !!expected && given === expected;
  const site = String(request.headers.get('sec-fetch-site') || '').toLowerCase();
  if (site) return site === 'same-origin' || site === 'none';
  /* A form post from a browser we cannot ask (very old client) fails closed. */
  return request.method === 'GET' || request.method === 'HEAD';
}

/* ------------------------------------------------------------------ */
/* email codes                                                        */
/* ------------------------------------------------------------------ */
async function hashCode(env, email, code) {
  return toB64url(await hmac(authSecret(env), `code:${email}:${code}`));
}

/** Store a fresh code for an address and return it (the mailer sends it). */
export async function issueSignInCode(env, email) {
  await ensure(env.DB);
  const code = String(Number.parseInt(randomHex(4).slice(0, 8), 16) % 1000000).padStart(6, '0');
  const now = Date.now();
  await env.DB.prepare(
    `INSERT INTO auth_codes (email, code_hash, expires_at, attempts, created_at)
     VALUES (?, ?, ?, 0, ?)
     ON CONFLICT(email) DO UPDATE SET
       code_hash = excluded.code_hash, expires_at = excluded.expires_at,
       attempts = 0, created_at = excluded.created_at`,
  ).bind(email, await hashCode(env, email, code), now + CODE_TTL_MS, now).run();
  return code;
}

export async function dropSignInCode(env, email) {
  await env.DB.prepare('DELETE FROM auth_codes WHERE email = ?').bind(email).run();
}

/**
 * 'ok' | 'wrong' | 'expired' | 'too-many'. A wrong code burns an attempt; a
 * correct one deletes the row so it cannot be replayed.
 */
export async function verifySignInCode(env, email, code) {
  await ensure(env.DB);
  const row = await env.DB.prepare(
    'SELECT code_hash, expires_at, attempts FROM auth_codes WHERE email = ?',
  ).bind(email).first();
  if (!row) return 'expired';
  if (Number(row.expires_at) <= Date.now()) {
    await dropSignInCode(env, email);
    return 'expired';
  }
  if (Number(row.attempts) >= CODE_MAX_ATTEMPTS) return 'too-many';

  const expected = fromB64url(row.code_hash);
  const given = fromB64url(await hashCode(env, email, code));
  if (!equalBytes(given, expected)) {
    await env.DB.prepare(
      'UPDATE auth_codes SET attempts = attempts + 1 WHERE email = ?',
    ).bind(email).run();
    return 'wrong';
  }
  await dropSignInCode(env, email);
  return 'ok';
}

/* ------------------------------------------------------------------ */
/* account records                                                    */
/* ------------------------------------------------------------------ */
async function byEmail(env, email) {
  return env.DB.prepare('SELECT * FROM accounts WHERE email = ?').bind(email).first();
}

/**
 * An account only exists once a mailed code has proved the address, so
 * `email_verified_at` is always set and a password is never stored for an
 * address its owner has not confirmed.
 */
async function createAccount(env, { email, name = '', password = null }) {
  const id = `usr_${randomHex(12)}`;
  const now = new Date().toISOString();
  try {
    await env.DB.prepare(
      `INSERT INTO accounts (id, email, name, password_hash, created_at, email_verified_at, last_signin_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      id, email, name.slice(0, 80),
      password ? await hashPassword(password) : null,
      now, now, now,
    ).run();
    return id;
  } catch (err) {
    if (/UNIQUE/i.test(err.message || '')) return null;
    throw err;
  }
}

async function touchSignin(env, id) {
  await env.DB.prepare('UPDATE accounts SET last_signin_at = ? WHERE id = ?')
    .bind(new Date().toISOString(), id).run();
}

async function passwordRow(env, sub) {
  return env.DB.prepare('SELECT id, email, password_hash, email_verified_at FROM accounts WHERE id = ?')
    .bind(sub).first();
}

/** Setting or resetting a password also proves the address it belongs to. */
async function setPassword(env, sub, password) {
  const now = new Date().toISOString();
  await env.DB.prepare(
    'UPDATE accounts SET password_hash = ?, email_verified_at = COALESCE(email_verified_at, ?) WHERE id = ?',
  ).bind(await hashPassword(password), now, sub).run();
}

async function endAllSessions(env, sub) {
  await env.DB.prepare('DELETE FROM auth_sessions WHERE user_sub = ?').bind(sub).run();
}

/* ------------------------------------------------------------------ */
/* pages                                                              */
/* ------------------------------------------------------------------ */
const STYLE = `
:root{--bg:#07060d;--panel:rgba(255,255,255,.035);--line:rgba(214,190,140,.18);--ink:#efe9dd;--muted:#938ca4;--gold:#c9a86a;--gold2:#e8d5a8}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;background:radial-gradient(1100px 600px at 50% -10%,#1a1329 0,var(--bg) 60%);color:var(--ink);font:16px/1.6 ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;display:flex;align-items:center;justify-content:center;padding:28px}
.wrap{width:100%;max-width:440px}
.brand{display:flex;align-items:center;gap:10px;justify-content:center;margin-bottom:22px;color:var(--gold2);text-decoration:none;font-family:Georgia,serif;font-size:26px;letter-spacing:.12em;text-transform:uppercase}
.card{background:var(--panel);border:1px solid var(--line);border-radius:16px;padding:28px}
h1{font-family:Georgia,serif;font-weight:600;font-size:28px;line-height:1.2;margin:0 0 6px;color:#fff}
.lede{color:var(--muted);font-size:14px;margin:0 0 20px}
label{display:block;font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:var(--muted);margin:14px 0 6px}
input{width:100%;min-height:46px;padding:0 12px;border-radius:10px;border:1px solid var(--line);background:#0c0a15;color:var(--ink);font:inherit}
input:focus{outline:2px solid var(--gold);outline-offset:2px}
button{width:100%;min-height:46px;margin-top:18px;border-radius:10px;border:0;background:var(--gold);color:#17120a;font:600 15px/1 inherit;cursor:pointer}
button:hover{filter:brightness(1.06)}
.alt{margin:22px 0 0;padding-top:18px;border-top:1px solid var(--line);font-size:14px;color:var(--muted)}
.alt b{display:block;color:var(--ink);font-weight:600;margin-bottom:4px}
.note{margin:0 0 16px;padding:11px 13px;border-radius:10px;font-size:14px;border:1px solid var(--line);background:rgba(201,168,106,.07);color:var(--ink)}
.note.err{border-color:rgba(220,90,90,.45);background:rgba(220,90,90,.08)}
a{color:var(--gold2)}
.fine{font-size:12px;color:var(--muted);margin:14px 0 0}
`;

function page({ title, heading, lede = '', notice = '', error = '', body = '', status = 200, cookie = '' }) {
  return new Response(`<!doctype html>
<html lang="en"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${esc(title)} | Astraea</title><meta name="robots" content="noindex" />
<style>${STYLE}</style></head>
<body><main class="wrap">
<a class="brand" href="/">Astraea</a>
<div class="card">
<h1>${esc(heading)}</h1>
${lede ? `<p class="lede">${esc(lede)}</p>` : ''}
${error ? `<p class="note err" role="alert">${esc(error)}</p>` : ''}
${notice ? `<p class="note" role="status">${esc(notice)}</p>` : ''}
${body}
</div>
<p class="fine">Astraea keeps your birth chart in this browser. An account is only needed for paid features and emails.</p>
</main></body></html>`, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      ...(cookie ? { 'Set-Cookie': cookie } : {}),
    },
  });
}

function redirect(location, cookie) {
  const headers = { Location: location, 'Cache-Control': 'no-store' };
  if (cookie) headers['Set-Cookie'] = cookie;
  return new Response(null, { status: 303, headers });
}

function safeReturn(raw) {
  const value = String(raw || '/');
  if (!value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return '/';
  return value;
}

async function formParams(request) {
  const declared = Number(request.headers.get('content-length') || 0);
  if (declared > MAX_FORM) return null;
  const text = await request.text();
  if (text.length > MAX_FORM) return null;
  return new URLSearchParams(text);
}

const hidden = (name, value) => `<input type="hidden" name="${esc(name)}" value="${esc(value)}" />`;

const cleanName = (raw) => String(raw || '').replace(/\s+/g, ' ').trim().slice(0, 80);

function signInPage({ returnTo, notice, error, status = 200 }) {
  const rt = hidden('returnTo', returnTo);
  return page({
    title: 'Sign in',
    heading: 'Sign in',
    lede: 'Use the email and password you signed up with, or have a one-time code sent to your email.',
    notice,
    error,
    status,
    body: `
<form method="post" action="/auth/signin">
  ${rt}
  <label for="email">Email</label>
  <input id="email" name="email" type="email" autocomplete="email" required maxlength="254" />
  <label for="password">Password</label>
  <input id="password" name="password" type="password" autocomplete="current-password" required maxlength="200" />
  <button type="submit">Sign in</button>
</form>
<p class="fine"><a href="/auth/reset?returnTo=${encodeURIComponent(returnTo)}">Forgot your password?</a></p>
<div class="alt">
  <b>Or sign in with a one-time code</b>
  We will email you a six-digit code. No password needed.
  <form method="post" action="/auth/otp">
    ${rt}
    <label for="otp-email">Email</label>
    <input id="otp-email" name="email" type="email" autocomplete="email" required maxlength="254" />
    <button type="submit">Email me a code</button>
  </form>
  <p class="fine">New here? <a href="/auth/signup?returnTo=${encodeURIComponent(returnTo)}">Create an account</a></p>
</div>`,
  });
}

function signUpPage({ returnTo, email = '', name = '', error, status = 200 }) {
  const rt = hidden('returnTo', returnTo);
  return page({
    title: 'Create an account',
    heading: 'Create an account',
    lede: 'We email a six-digit code to prove the address is yours. You choose your password after you enter it.',
    error,
    status,
    body: `
<form method="post" action="/auth/signup">
  ${rt}
  <label for="name">Name (optional)</label>
  <input id="name" name="name" type="text" autocomplete="name" maxlength="80" value="${esc(name)}" />
  <label for="email">Email</label>
  <input id="email" name="email" type="email" autocomplete="email" required maxlength="254" value="${esc(email)}" />
  <button type="submit">Email me a code</button>
</form>
<p class="alt">Already have an account? <a href="/auth/signin?returnTo=${encodeURIComponent(returnTo)}">Sign in</a></p>`,
  });
}

/**
 * The password is typed here, after the code, so the account that is written
 * carries a password chosen by the person holding the inbox at that moment.
 */
function signUpCodePage({ email, name = '', returnTo, notice = '', error = '', status = 200 }) {
  const carry = `${hidden('email', email)}${hidden('name', name)}${hidden('returnTo', returnTo)}`;
  return page({
    title: 'Confirm your email',
    heading: 'Confirm your email',
    lede: `We sent a six-digit code to ${email}. It expires in ten minutes.`,
    notice,
    error,
    status,
    body: `
<form method="post" action="/auth/signup/verify">
  ${carry}
  <label for="code">Six-digit code</label>
  <input id="code" name="code" type="text" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required />
  <label for="password">Choose a password</label>
  <input id="password" name="password" type="password" autocomplete="new-password" required minlength="8" maxlength="200" />
  <label for="confirm">Confirm password</label>
  <input id="confirm" name="confirm" type="password" autocomplete="new-password" required minlength="8" maxlength="200" />
  <button type="submit">Create account</button>
</form>
<div class="alt">
  <b>Nothing arrived?</b>
  Check spam, then ask for a new code.
  <form method="post" action="/auth/signup">
    ${carry}
    <button type="submit">Send a new code</button>
  </form>
</div>`,
  });
}

function codePage({ email, returnTo, notice, error, status = 200 }) {
  return page({
    title: 'Enter your code',
    heading: 'Check your email',
    lede: `We sent a six-digit code to ${email}. It expires in ten minutes.`,
    notice,
    error,
    status,
    body: `
<form method="post" action="/auth/otp/verify">
  ${hidden('email', email)}
  ${hidden('returnTo', returnTo)}
  <label for="code">Six-digit code</label>
  <input id="code" name="code" type="text" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required />
  <button type="submit">Sign in</button>
</form>
<div class="alt">
  <b>Nothing arrived?</b>
  Check spam, then ask for a new code.
  <form method="post" action="/auth/otp">
    ${hidden('email', email)}
    ${hidden('returnTo', returnTo)}
    <button type="submit">Send a new code</button>
  </form>
</div>`,
  });
}

function resetPage({ email = '', returnTo = '/', notice = '', error = '', status = 200 }) {
  return page({
    title: 'Reset your password',
    heading: 'Reset your password',
    lede: 'We email a six-digit code to the address on your account, then you choose a new password.',
    notice,
    error,
    status,
    body: `
<form method="post" action="/auth/reset">
  ${hidden('returnTo', returnTo)}
  <label for="email">Email</label>
  <input id="email" name="email" type="email" autocomplete="email" required maxlength="254" value="${esc(email)}" />
  <button type="submit">Email me a code</button>
</form>
<p class="alt">Remembered it? <a href="/auth/signin?returnTo=${encodeURIComponent(returnTo)}">Sign in</a></p>`,
  });
}

function resetCodePage({ email, returnTo, notice = '', error = '', status = 200 }) {
  return page({
    title: 'Choose a new password',
    heading: 'Choose a new password',
    lede: `We sent a six-digit code to ${email}. It expires in ten minutes.`,
    notice,
    error,
    status,
    body: `
<form method="post" action="/auth/reset/verify">
  ${hidden('email', email)}
  ${hidden('returnTo', returnTo)}
  <label for="code">Six-digit code</label>
  <input id="code" name="code" type="text" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required />
  <label for="password">New password</label>
  <input id="password" name="password" type="password" autocomplete="new-password" required minlength="8" maxlength="200" />
  <label for="confirm">Confirm new password</label>
  <input id="confirm" name="confirm" type="password" autocomplete="new-password" required minlength="8" maxlength="200" />
  <button type="submit">Save new password</button>
</form>
<div class="alt">
  <b>Nothing arrived?</b>
  Check spam, then ask for a new code.
  <form method="post" action="/auth/reset">
    ${hidden('email', email)}
    ${hidden('returnTo', returnTo)}
    <button type="submit">Send a new code</button>
  </form>
</div>`,
  });
}

/** The signed-in page where an account gets a password, or changes it. */
function passwordPage({ hasPassword = false, notice = '', error = '', status = 200, cookie = '' }) {
  const changes = hasPassword;
  return page({
    title: changes ? 'Change your password' : 'Set a password',
    heading: changes ? 'Change your password' : 'Set a password',
    lede: changes
      ? 'Enter the password you use now, then the one you want next. Every other device is signed out.'
      : 'Your email is confirmed. Set a password to sign in without waiting for a code.',
    notice,
    error,
    status,
    cookie,
    body: `
<form method="post" action="/auth/password">
  ${changes ? `<label for="current">Current password</label>
  <input id="current" name="current" type="password" autocomplete="current-password" required maxlength="200" />` : ''}
  <label for="password">New password</label>
  <input id="password" name="password" type="password" autocomplete="new-password" required minlength="8" maxlength="200" />
  <label for="confirm">Confirm new password</label>
  <input id="confirm" name="confirm" type="password" autocomplete="new-password" required minlength="8" maxlength="200" />
  <button type="submit">${changes ? 'Change password' : 'Set password'}</button>
</form>
<p class="fine">${changes
    ? 'Forgot this password? <a href="/auth/reset">Reset it with an emailed code</a>.'
    : '<a href="/">Back to Astraea</a>'}</p>`,
  });
}

/* ------------------------------------------------------------------ */
/* routes                                                             */
/* ------------------------------------------------------------------ */
const SIGNIN_LIMIT = { limit: 20, windowMs: 10 * 60 * 1000 };
const OTP_LIMIT = { limit: 10, windowMs: 10 * 60 * 1000 };
const EMAIL_CODE_LIMIT = { limit: 3, windowMs: 10 * 60 * 1000 };

function caller(request) {
  return String(request.headers.get('cf-connecting-ip') || 'unknown');
}

async function overLimit(env, key, rule) {
  if (!env.DB) return false;
  try {
    const gate = await rateLimit(env.DB, key, rule);
    return !gate.allowed;
  } catch {
    return false;
  }
}

function mailFor(code, kind = 'signin') {
  const what = kind === 'signup'
    ? 'confirmation'
    : kind === 'reset' ? 'password reset' : 'sign-in';
  return {
    subject: `Your Astraea ${what} code: ${code}`,
    text: `Your Astraea ${what} code is ${code}.\n\nIt expires in ten minutes. If you did not ask for it, ignore this message.\n`,
    html: `<p>Your Astraea ${what} code is</p>
<p style="font:600 32px/1.2 ui-monospace,monospace;letter-spacing:.18em">${code}</p>
<p>It expires in ten minutes. If you did not ask for it, ignore this message.</p>`,
  };
}

/** Issue a code and mail it. False means the message did not go out. */
async function mailCode(env, email, kind) {
  const code = await issueSignInCode(env, email);
  try {
    await sendMail(env, {
      to: email,
      ...mailFor(code, kind),
      idempotencyKey: `astraea-code-${await sha256Hex(`${email}:${code}`)}`,
    });
    return true;
  } catch (err) {
    await dropSignInCode(env, email).catch(() => {});
    console.error('sign-in code mail failed', err.message);
    return false;
  }
}

/**
 * Handles every /auth route. Returns null for paths it does not own.
 */
export async function handleAuth(request, env, url) {
  const path = url.pathname;
  if (path !== '/auth' && !path.startsWith('/auth/')) return null;

  /* Old Freebuff links stay useful: send them to the account page instead of a
     dead end. */
  if (path.startsWith('/auth/freebuff')) {
    return redirect(`/auth/signin?returnTo=${encodeURIComponent('/')}`);
  }
  if (path === '/auth' || path === '/auth/') return redirect('/auth/signin');

  if (!authConfigured(env)) {
    return page({
      title: 'Accounts unavailable',
      heading: 'Accounts are not configured',
      lede: 'This deployment has no AUTH_SECRET or database attached, so signing in is closed.',
      status: 503,
    });
  }

  const method = request.method;
  const returnTo = safeReturn(url.searchParams.get('returnTo'));

  try {
    await ensure(env.DB);
    if (path === '/auth/signin') {
      if (method === 'GET' || method === 'HEAD') return signInPage({ returnTo });
      if (method !== 'POST') return page({ title: 'Method not allowed', heading: 'Use the sign-in form.', status: 405 });
      if (!sameOrigin(request, env.APP_ORIGIN)) {
        return signInPage({ returnTo, error: 'That request came from another site.', status: 403 });
      }
      const form = await formParams(request);
      if (!form) return signInPage({ returnTo, error: 'That form was too large.', status: 413 });
      const email = cleanEmail(form.get('email'));
      const password = String(form.get('password') || '');
      const back = safeReturn(form.get('returnTo'));
      if (!email || !password) return signInPage({ returnTo: back, error: 'Enter your email and password.', status: 400 });
      if (await overLimit(env, `auth|signin|${caller(request)}`, SIGNIN_LIMIT)) {
        return signInPage({ returnTo: back, error: 'Too many attempts. Try again in a few minutes.', status: 429 });
      }
      if (await overLimit(env, `auth|signin|${email}`, SIGNIN_LIMIT)) {
        return signInPage({ returnTo: back, error: 'Too many attempts. Try again in a few minutes.', status: 429 });
      }

      const row = await byEmail(env, email);
      const ok = row?.password_hash ? await verifyPassword(password, row.password_hash) : false;
      /* An account whose address was never confirmed cannot sign in: the
         password may have been chosen by someone who does not read the inbox. */
      if (!ok || !row.email_verified_at) {
        return signInPage({
          returnTo: back,
          error: 'Email or password is incorrect. If you signed up with a code, use "Email me a code".',
          status: 401,
        });
      }
      await touchSignin(env, row.id);
      const session = await newSession(env, row.id, url);
      return redirect(back, session.cookie);
    }

    if (path === '/auth/signup') {
      if (method === 'GET' || method === 'HEAD') return signUpPage({ returnTo });
      if (method !== 'POST') return page({ title: 'Method not allowed', heading: 'Use the sign-up form.', status: 405 });
      if (!sameOrigin(request, env.APP_ORIGIN)) {
        return signUpPage({ returnTo, error: 'That request came from another site.', status: 403 });
      }
      const form = await formParams(request);
      if (!form) return signUpPage({ returnTo, error: 'That form was too large.', status: 413 });
      const name = cleanName(form.get('name'));
      const email = cleanEmail(form.get('email'));
      const back = safeReturn(form.get('returnTo'));
      const again = (error, status) => signUpPage({ returnTo: back, name, email, error, status });
      if (!email) return again('Enter a valid email address.', 400);
      /* The limits are counted before the lookup: a 409 must cost the caller the
         same budget as every other answer, or it becomes a free way to learn
         which addresses already have an account. */
      if (await overLimit(env, `auth|signup|${caller(request)}`, SIGNIN_LIMIT)) {
        return again('Too many attempts. Try again in a few minutes.', 429);
      }
      if (await overLimit(env, `auth|signup|${email}`, EMAIL_CODE_LIMIT)) {
        return again('A code was just sent. Wait a few minutes before asking again.', 429);
      }
      if (await byEmail(env, email)) {
        return again('That email already has an account. Sign in instead, or use a one-time code.', 409);
      }
      if (!env.RESEND_API_KEY) {
        return again('Email sending is not configured on this deployment, so a new account cannot be confirmed.', 503);
      }

      /* Nothing is written yet: the code is the only state, so a sign-up for an
         address its owner does not control leaves no account behind. */
      if (!await mailCode(env, email, 'signup')) {
        return again('The code could not be emailed. Try again in a moment.', 502);
      }
      return signUpCodePage({ email, name, returnTo: back, notice: 'Code sent. Enter it below and choose a password.' });
    }

    if (path === '/auth/signup/verify') {
      if (method !== 'POST') return page({ title: 'Method not allowed', heading: 'Enter the code from your email.', status: 405 });
      if (!sameOrigin(request, env.APP_ORIGIN)) {
        return page({ title: 'Refused', heading: 'That request came from another site.', status: 403 });
      }
      const form = await formParams(request);
      if (!form) return page({ title: 'Too large', heading: 'That form was too large.', status: 413 });
      const email = cleanEmail(form.get('email'));
      const name = cleanName(form.get('name'));
      const code = String(form.get('code') || '').replace(/\D/g, '').slice(0, 6);
      const password = String(form.get('password') || '');
      const confirm = String(form.get('confirm') || '');
      const back = safeReturn(form.get('returnTo'));
      const again = (error, status) => signUpCodePage({ email, name, returnTo: back, error, status });

      if (!email) return again('Enter a valid email address.', 400);
      if (password.length < 8) return again('Use a password of at least 8 characters.', 400);
      if (password.length > 200) return again('That password is too long.', 400);
      if (password !== confirm) return again('The two passwords do not match.', 400);
      if (code.length !== 6) return again('Enter the six-digit code from your email.', 400);
      if (await overLimit(env, `auth|verify|${caller(request)}`, SIGNIN_LIMIT)) {
        return again('Too many attempts. Try again in a few minutes.', 429);
      }

      const result = await verifySignInCode(env, email, code);
      if (result !== 'ok') {
        const message = result === 'too-many'
          ? 'Too many wrong codes. Ask for a new one.'
          : result === 'expired'
            ? 'That code has expired. Ask for a new one.'
            : 'That code is not right. Check the digits and try again.';
        return again(message, result === 'expired' ? 410 : 401);
      }

      const id = await createAccount(env, { email, name, password });
      if (!id) return again('An account with that email already exists. Sign in instead.', 409);
      const session = await newSession(env, id, url);
      return redirect(back, session.cookie);
    }

    if (path === '/auth/otp') {
      if (method !== 'POST') return page({ title: 'Method not allowed', heading: 'Use the sign-in form.', status: 405 });
      if (!sameOrigin(request, env.APP_ORIGIN)) {
        return signInPage({ returnTo, error: 'That request came from another site.', status: 403 });
      }
      const form = await formParams(request);
      if (!form) return signInPage({ returnTo, error: 'That form was too large.', status: 413 });
      const email = cleanEmail(form.get('email'));
      const back = safeReturn(form.get('returnTo'));
      if (!email) return signInPage({ returnTo: back, error: 'Enter a valid email address.', status: 400 });
      if (!env.RESEND_API_KEY) {
        return signInPage({ returnTo: back, error: 'Email sending is not configured on this deployment.', status: 503 });
      }
      if (await overLimit(env, `auth|otp|${caller(request)}`, OTP_LIMIT)) {
        return signInPage({ returnTo: back, error: 'Too many codes requested. Try again in a few minutes.', status: 429 });
      }
      if (await overLimit(env, `auth|otp|${email}`, EMAIL_CODE_LIMIT)) {
        return signInPage({ returnTo: back, error: 'A code was just sent. Wait a few minutes before asking again.', status: 429 });
      }

      if (!await mailCode(env, email, 'signin')) {
        return signInPage({ returnTo: back, error: 'The code could not be emailed. Try again in a moment.', status: 502 });
      }
      return codePage({ email, returnTo: back, notice: 'Code sent. Enter it below.' });
    }

    if (path === '/auth/otp/verify') {
      if (method !== 'POST') return page({ title: 'Method not allowed', heading: 'Enter the code from your email.', status: 405 });
      if (!sameOrigin(request, env.APP_ORIGIN)) {
        return page({ title: 'Refused', heading: 'That request came from another site.', status: 403 });
      }
      const form = await formParams(request);
      if (!form) return page({ title: 'Too large', heading: 'That form was too large.', status: 413 });
      const email = cleanEmail(form.get('email'));
      const code = String(form.get('code') || '').replace(/\D/g, '').slice(0, 6);
      const back = safeReturn(form.get('returnTo'));
      if (!email || code.length !== 6) {
        return page({ title: 'Enter your code', heading: 'That code is not complete.', status: 400 });
      }
      if (await overLimit(env, `auth|verify|${caller(request)}`, SIGNIN_LIMIT)) {
        return codePage({ email, returnTo: back, error: 'Too many attempts. Try again in a few minutes.', status: 429 });
      }

      const result = await verifySignInCode(env, email, code);
      if (result !== 'ok') {
        const message = result === 'too-many'
          ? 'Too many wrong codes. Ask for a new one.'
          : result === 'expired'
            ? 'That code has expired. Ask for a new one.'
            : 'That code is not right. Check the digits and try again.';
        return codePage({ email, returnTo: back, error: message, status: result === 'expired' ? 410 : 401 });
      }

      let row = await byEmail(env, email);
      if (!row) {
        const id = await createAccount(env, { email });
        if (!id) row = await byEmail(env, email);
        else row = { id };
      } else if (!row.email_verified_at) {
        /* Left by the removed one-step sign-up: the code now proves the
           address, and the password set before that proof is dropped because it
           may not have been set by the person who owns the inbox. */
        const now = new Date().toISOString();
        await env.DB.prepare('UPDATE accounts SET email_verified_at = ?, password_hash = NULL WHERE id = ?')
          .bind(now, row.id).run();
        row = { ...row, email_verified_at: now, password_hash: null };
      }
      if (!row) return codePage({ email, returnTo: back, error: 'The account could not be created. Try again.', status: 500 });
      await touchSignin(env, row.id);
      const session = await newSession(env, row.id, url);
      return redirect(back, session.cookie);
    }

    if (path === '/auth/password') {
      const user = await getUser(request, env);
      if (!user) return redirect(`/auth/signin?returnTo=${encodeURIComponent('/auth/password')}`);
      const row = await passwordRow(env, user.sub);
      const hasPassword = !!row?.password_hash;
      if (method === 'GET' || method === 'HEAD') return passwordPage({ hasPassword });
      if (method !== 'POST') return page({ title: 'Method not allowed', heading: 'Use the password form.', status: 405 });
      if (!sameOrigin(request, env.APP_ORIGIN)) {
        return passwordPage({ hasPassword, error: 'That request came from another site.', status: 403 });
      }
      const form = await formParams(request);
      if (!form) return passwordPage({ hasPassword, error: 'That form was too large.', status: 413 });
      const current = String(form.get('current') || '');
      const password = String(form.get('password') || '');
      const confirm = String(form.get('confirm') || '');
      if (password.length < 8) return passwordPage({ hasPassword, error: 'Use a password of at least 8 characters.', status: 400 });
      if (password.length > 200) return passwordPage({ hasPassword, error: 'That password is too long.', status: 400 });
      if (password !== confirm) return passwordPage({ hasPassword, error: 'The two passwords do not match.', status: 400 });
      if (await overLimit(env, `auth|password|${user.sub}`, SIGNIN_LIMIT)) {
        return passwordPage({ hasPassword, error: 'Too many attempts. Try again in a few minutes.', status: 429 });
      }
      if (hasPassword && !await verifyPassword(current, row.password_hash)) {
        return passwordPage({ hasPassword, error: 'That current password is not right.', status: 401 });
      }

      /* A new password ends every other session; this browser is handed a new
         cookie in the same answer so it stays signed in. */
      await endAllSessions(env, user.sub);
      await setPassword(env, user.sub, password);
      const session = await newSession(env, user.sub, url);
      return passwordPage({
        hasPassword: true,
        notice: hasPassword ? 'Your password is changed.' : 'Your password is set. You can sign in with it next time.',
        cookie: session.cookie,
      });
    }

    if (path === '/auth/reset') {
      if (method === 'GET' || method === 'HEAD') return resetPage({ returnTo });
      if (method !== 'POST') return page({ title: 'Method not allowed', heading: 'Use the reset form.', status: 405 });
      if (!sameOrigin(request, env.APP_ORIGIN)) {
        return resetPage({ returnTo, error: 'That request came from another site.', status: 403 });
      }
      const form = await formParams(request);
      if (!form) return resetPage({ returnTo, error: 'That form was too large.', status: 413 });
      const email = cleanEmail(form.get('email'));
      const back = safeReturn(form.get('returnTo'));
      if (!email) return resetPage({ email, returnTo: back, error: 'Enter a valid email address.', status: 400 });
      /* Counted before the lookup, so a 404 cannot be used to probe addresses
         for free: a registered and an unregistered address cost the same. */
      if (await overLimit(env, `auth|reset|${caller(request)}`, OTP_LIMIT)) {
        return resetPage({ email, returnTo: back, error: 'Too many codes requested. Try again in a few minutes.', status: 429 });
      }
      if (await overLimit(env, `auth|reset|${email}`, EMAIL_CODE_LIMIT)) {
        return resetPage({ email, returnTo: back, error: 'A code was just sent. Wait a few minutes before asking again.', status: 429 });
      }
      if (!await byEmail(env, email)) {
        return resetPage({
          email,
          returnTo: back,
          error: 'There is no Astraea account with that email address.',
          status: 404,
        });
      }
      if (!env.RESEND_API_KEY) {
        return resetPage({ email, returnTo: back, error: 'Email sending is not configured on this deployment.', status: 503 });
      }
      if (!await mailCode(env, email, 'reset')) {
        return resetPage({ email, returnTo: back, error: 'The code could not be emailed. Try again in a moment.', status: 502 });
      }
      return resetCodePage({ email, returnTo: back, notice: 'Code sent. Enter it below with a new password.' });
    }

    if (path === '/auth/reset/verify') {
      if (method !== 'POST') return page({ title: 'Method not allowed', heading: 'Enter the code from your email.', status: 405 });
      if (!sameOrigin(request, env.APP_ORIGIN)) {
        return page({ title: 'Refused', heading: 'That request came from another site.', status: 403 });
      }
      const form = await formParams(request);
      if (!form) return page({ title: 'Too large', heading: 'That form was too large.', status: 413 });
      const email = cleanEmail(form.get('email'));
      const code = String(form.get('code') || '').replace(/\D/g, '').slice(0, 6);
      const password = String(form.get('password') || '');
      const confirm = String(form.get('confirm') || '');
      const back = safeReturn(form.get('returnTo'));
      const again = (error, status) => resetCodePage({ email, returnTo: back, error, status });

      if (!email) return again('Enter a valid email address.', 400);
      if (password.length < 8) return again('Use a password of at least 8 characters.', 400);
      if (password.length > 200) return again('That password is too long.', 400);
      if (password !== confirm) return again('The two passwords do not match.', 400);
      if (code.length !== 6) return again('Enter the six-digit code from your email.', 400);
      if (await overLimit(env, `auth|verify|${caller(request)}`, SIGNIN_LIMIT)) {
        return again('Too many attempts. Try again in a few minutes.', 429);
      }

      const result = await verifySignInCode(env, email, code);
      if (result !== 'ok') {
        const message = result === 'too-many'
          ? 'Too many wrong codes. Ask for a new one.'
          : result === 'expired'
            ? 'That code has expired. Ask for a new one.'
            : 'That code is not right. Check the digits and try again.';
        return again(message, result === 'expired' ? 410 : 401);
      }

      const row = await byEmail(env, email);
      if (!row) return again('That code has expired. Ask for a new one.', 410);
      /* A reset ends every session that came before it, on this device too; the
         browser that completed it is handed a new cookie. */
      await endAllSessions(env, row.id);
      await setPassword(env, row.id, password);
      await touchSignin(env, row.id);
      const session = await newSession(env, row.id, url);
      return redirect(back, session.cookie);
    }

    if (path === '/auth/signout') {
      if (method !== 'POST') return page({ title: 'Method not allowed', heading: 'Signing out needs the button.', status: 405 });
      if (!sameOrigin(request, env.APP_ORIGIN)) {
        return page({ title: 'Refused', heading: 'That request came from another site.', status: 403 });
      }
      await endSession(request, env);
      return redirect(safeReturn(url.searchParams.get('returnTo')), cookieHeader(env, '', 0));
    }

    return page({ title: 'Not found', heading: 'No such account page.', status: 404 });
  } catch (err) {
    console.error('auth route failed', err.message);
    return page({ title: 'Account error', heading: 'Something went wrong', lede: 'The account service hit an error. Try again in a moment.', status: 500 });
  }
}
