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
import { sendMail, mailConfigured } from './mail.js';
import { cleanEmail } from '../src/lib/subscriber.js';
import { rateLimit, rateLimitLeft } from './security.js';
import { siteOrigin } from './seo/config.js';

const COOKIE = 'cosmoryth_session';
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
function cookieHeader(env, value, maxAge, url) {
  /* The scheme that actually served the page decides Secure. APP_URL is the
     fallback for a caller that has no request URL to hand. */
  const secure = url ? url.protocol === 'https:' : siteOrigin(env, url).startsWith('https://');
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
    cookie: cookieHeader(env, value, Math.floor(SESSION_TTL_MS / 1000), url),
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

/**
 * The hashed id of the session cookie on this request, or '' when the cookie is
 * missing or badly signed. It lets a handler tell the reader's own session from
 * the account's other sessions without ever exposing a session id.
 */
export async function sessionKey(request, env) {
  if (!authConfigured(env)) return '';
  const raw = readCookie(request, COOKIE);
  const dot = raw.lastIndexOf('.');
  if (dot <= 0) return '';
  const id = raw.slice(0, dot);
  const given = tryFromB64url(raw.slice(dot + 1));
  if (!given) return '';
  if (!equalBytes(given, await hmac(authSecret(env), `session:${id}`))) return '';
  return sha256Hex(id);
}

/** The cookie header that clears the session on this deployment. */
export function clearSessionCookie(env, url) {
  return cookieHeader(env, '', 0, url);
}

/** Remove an account and everything that could sign in to it. */
export async function deleteAccount(env, user) {
  if (!authConfigured(env) || !user?.sub) return;
  await ensure(env.DB);
  await env.DB.prepare('DELETE FROM subscribers WHERE account_sub = ? OR email = ?')
    .bind(user.sub, user.email || '').run();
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

/**
 * The same-origin check for this deployment. Two origins are trusted and no
 * others: the host that served this request, and the configured public origin
 * (APP_URL) when the deployment names one. That keeps a form usable on a
 * preview host and on the real domain, without trusting a foreign site.
 */
export function sameOriginRequest(request, env) {
  const url = new URL(request.url);
  const allowed = [url.origin, siteOrigin(env, url)].filter(Boolean);
  return allowed.some((origin) => sameOrigin(request, origin));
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
@import url('/tokens.css');
@font-face { font-family: 'Inter'; font-style: normal; font-weight: 400 600; font-display: swap; src: url('/fonts/inter-400-normal.woff2') format('woff2'); unicode-range: U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD; }
* { box-sizing: border-box; }
[hidden] { display: none !important; }
html, body { margin: 0; padding: 0; }
body {
  --bg: #101322;
  --surface: #171a2e;
  --surface-2: #1f2340;
  --accent: #6d28d9;
  --accent-2: #7c3aed;
  --tint: rgba(139, 92, 246, 0.18);
  --tint-2: rgba(139, 92, 246, 0.26);
  --ink: #e6e8f2;
  --text: #e6e8f2;
  --muted: #9aa0b8;
  --border: rgba(255, 255, 255, 0.10);
  --success: #58c993;
  --error: #f0b2b2;
  --glow: #8b5cf6;
  margin: 0;
  min-height: 100vh;
  background: var(--bg);
  color: var(--text);
  font: 16px/1.6 'Inter', system-ui, -apple-system, 'Segoe UI', sans-serif;
  transition: background-color .5s ease, color .5s ease;
  overflow-x: hidden;
}
body.lamp-on {
  --bg: #f6f7fb;
  --surface: #f0f1f6;
  --surface-2: #ebecf1;
  --accent: #6d28d9;
  --accent-2: #7c3aed;
  --tint: #eedeff;
  --tint-2: #e3def5;
  --ink: #101322;
  --text: #4a505c;
  --muted: #5d6069;
  --border: rgba(16, 19, 34, 0.10);
  --success: #1a5a42;
  --error: #a3342b;
}
.lamp-scene { min-height: 100vh; display: flex; flex-direction: column; }
.lamp-header { display: flex; align-items: center; justify-content: space-between; padding: 20px 28px; gap: 16px; }
.brand { display: flex; align-items: center; gap: 12px; text-decoration: none; color: var(--ink); }
.brand-mark { width: 40px; height: 40px; border-radius: 50%; display: grid; place-items: center; background: var(--tint); border: 1px solid var(--border); flex: 0 0 auto; }
.brand-mark svg { width: 24px; height: 24px; }
.brand-name { font-size: 20px; letter-spacing: .26em; font-weight: 500; text-transform: uppercase; color: var(--ink); }
.theme-toggle { width: 40px; height: 40px; border-radius: 50%; border: 1px solid var(--border); background: var(--surface); color: var(--ink); display: grid; place-items: center; cursor: pointer; padding: 0; }
.theme-toggle svg { width: 18px; height: 18px; }
.theme-toggle .tt-sun { display: none; }
.theme-toggle .tt-moon { display: block; }
html[data-theme="light"] .theme-toggle .tt-sun { display: block; }
html[data-theme="light"] .theme-toggle .tt-moon { display: none; }
.skip-link { position: fixed; left: -9999px; top: 0; padding: 8px 12px; background: var(--accent); color: #fff; z-index: 1000; border-radius: 0 0 8px 0; text-decoration: none; font-size: 12px; letter-spacing: .12em; text-transform: uppercase; }
.skip-link:focus { left: 0; }
.lamp-stage { flex: 1; display: grid; grid-template-columns: 1fr 1fr; gap: 40px; align-items: center; justify-items: center; padding: 20px 40px 40px; position: relative; }
.lamp-title { grid-column: 1 / -1; text-align: center; }
.lamp-title h1 { font-size: clamp(30px, 4.5vw, 48px); font-weight: 400; letter-spacing: .01em; color: var(--ink); margin: 0; }
.lamp-subtitle { color: var(--muted); font-size: 13px; letter-spacing: .12em; text-transform: uppercase; margin-top: 8px; }
.lamp-left { position: relative; width: 100%; max-width: 380px; }
.desk-lamp { width: 100%; height: auto; display: block; }
#lamp-shade { transform-box: view-box; transform-origin: 150px 120px; transition: transform .4s ease; }
body.lamp-on #lamp-shade { transform: rotate(-34deg); }
#lamp-bulb { transition: fill .25s ease, filter .25s ease, stroke .25s ease; }
body:not(.lamp-on) #lamp-bulb { fill: #272b36; stroke: #4b5563; filter: none; }
body.lamp-on #lamp-bulb { fill: #eedeff; stroke: var(--accent-2); filter: url(#bulb-glow-filter); }
.lamp-beam { position: absolute; left: 55%; top: 28%; width: 55%; height: 44%; background: linear-gradient(90deg, rgba(139, 92, 246, 0.40), transparent); clip-path: polygon(0 45%, 100% 5%, 100% 95%, 0 55%); opacity: 0; transition: opacity .5s ease; pointer-events: none; }
body.lamp-on .lamp-beam { opacity: 1; }
.cord-handle { position: absolute; left: 62%; top: 68%; width: 38px; height: 38px; border-radius: 50%; background: var(--surface); border: 1px solid var(--border); color: var(--muted); font-size: 9px; letter-spacing: .1em; text-transform: uppercase; cursor: grab; display: grid; place-items: center; transition: transform .18s ease; padding: 0; }
.cord-handle.pulling { transform: translateY(14px); }
.lamp-right { width: 100%; max-width: 440px; }
.card { background: var(--surface); border: 1px solid var(--border); border-radius: 28px; padding: 32px; transition: opacity .3s ease, border-color .3s ease, box-shadow .3s ease; }
body:not(.lamp-on) .card { opacity: .7; }
body.lamp-on .card { border-color: rgba(109, 40, 217, 0.28); box-shadow: 0 0 0 1px rgba(109, 40, 217, 0.12), 0 20px 48px -24px rgba(109, 40, 217, 0.35); }
.card h2 { font-size: 24px; font-weight: 400; color: var(--ink); margin: 0 0 6px; }
.card .lede { color: var(--muted); font-size: 14px; margin: 0 0 18px; }
.auth-tabs { display: flex; gap: 8px; margin-bottom: 20px; }
.auth-tab { flex: 1 1 0; text-align: center; padding: 10px 12px; border-radius: 999px; border: 1px solid var(--border); background: transparent; color: var(--muted); text-decoration: none; font-size: 11px; letter-spacing: .18em; text-transform: uppercase; font-weight: 600; transition: background .2s, color .2s; }
.auth-tab:hover { background: var(--surface-2); color: var(--ink); }
.auth-tab.active { background: var(--tint); color: var(--accent); border-color: transparent; }
.field { margin: 14px 0; }
.field label { display: block; font-size: 11px; letter-spacing: .18em; text-transform: uppercase; color: var(--muted); margin-bottom: 6px; }
.input-wrap { position: relative; display: flex; align-items: center; }
.input-icon { position: absolute; left: 12px; color: var(--muted); display: grid; place-items: center; pointer-events: none; }
.input-wrap input { padding-left: 40px; }
input, select, textarea { width: 100%; min-height: 46px; padding: 0 12px; border-radius: 12px; border: 1px solid var(--border); background: var(--surface-2); color: var(--ink); font: inherit; transition: border-color .2s, box-shadow .2s; }
input:focus { outline: none; border-color: var(--accent); box-shadow: 0 0 0 3px rgba(109, 40, 217, 0.18); }
.eye-toggle { position: absolute; right: 8px; background: none; border: 0; color: var(--muted); cursor: pointer; padding: 4px 6px; font-size: 12px; letter-spacing: .1em; text-transform: uppercase; }
.field-error { font-size: 12px; color: var(--error); min-height: 16px; margin: 4px 0 0; }
.btn-primary { width: 100%; min-height: 46px; margin-top: 18px; border-radius: 999px; border: 0; background: linear-gradient(135deg, var(--accent), var(--accent-2)); color: #fff; font: 600 12px/1 inherit; letter-spacing: .18em; text-transform: uppercase; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 8px; transition: filter .2s, opacity .2s; }
.btn-primary:hover { filter: brightness(1.06); }
.btn-primary:disabled { opacity: .5; cursor: not-allowed; }
.spinner { width: 16px; height: 16px; border: 2px solid rgba(255, 255, 255, .4); border-top-color: #fff; border-radius: 50%; animation: spin .8s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
.alt { margin: 22px 0 0; padding-top: 18px; border-top: 1px solid var(--border); font-size: 14px; color: var(--muted); }
.alt b { display: block; color: var(--ink); font-weight: 600; margin-bottom: 4px; }
.fine { font-size: 12px; color: var(--muted); margin: 14px 0 0; }
.fine a { color: var(--accent); text-decoration: none; }
.fine a:hover { text-decoration: underline; }
.note { margin: 0 0 16px; padding: 11px 13px; border-radius: 12px; font-size: 14px; border: 1px solid var(--border); background: rgba(109, 40, 217, .07); color: var(--ink); }
.note.err { border-color: rgba(220, 90, 90, .45); background: rgba(220, 90, 90, .08); color: var(--error); }
.keep-lit { display: flex; align-items: center; gap: 8px; margin-top: 16px; font-size: 12px; color: var(--muted); }
.keep-lit input { width: auto; min-height: auto; accent-color: var(--accent); }
.done-here { text-align: center; margin-top: 18px; }
.done-here a { color: var(--muted); font-size: 11px; letter-spacing: .14em; text-transform: uppercase; text-decoration: none; }
.done-here a:hover { color: var(--accent); }
.lamp-footer { text-align: center; padding: 20px 24px 28px; font-size: 12px; color: var(--muted); max-width: 820px; margin: 0 auto; line-height: 1.6; }
.lamp-footer a { color: var(--accent); text-decoration: none; }
.lamp-footer a:hover { text-decoration: underline; }
@media (max-width: 760px) {
  .lamp-header { padding: 16px 18px; }
  .brand-name { font-size: 16px; letter-spacing: .2em; }
  .lamp-stage { grid-template-columns: 1fr; gap: 20px; padding: 12px 18px 28px; }
  .lamp-left { max-width: 260px; order: -1; }
  .lamp-right { max-width: 100%; }
  .card { padding: 24px 20px; border-radius: 24px; }
}
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { animation-duration: .01ms !important; animation-iteration-count: 1 !important; transition-duration: .01ms !important; }
}
`;


/*
 * The resend button on a code page is held shut for a minute, starting when the
 * page opens, because the code on that page was just sent. A second press
 * cannot spend the three sends the address is allowed, so the person never
 * meets the 429 that would tell them nothing useful.
 *
 * This is a same-origin file rather than an inline script: the site CSP allows
 * scripts from this origin only, and an inline one would need its own hash.
 */
const COOLDOWN_JS = `(function () {
  var button = document.querySelector('[data-cooldown]');
  if (!button || button.disabled) return;
  var label = button.textContent.trim();
  var left = Number(button.getAttribute('data-cooldown')) || 60;
  var timer;
  button.disabled = true;
  function clock(seconds) {
    var rest = seconds % 60;
    return Math.floor(seconds / 60) + ':' + (rest < 10 ? '0' + rest : rest);
  }
  function tick() {
    if (left <= 0) {
      clearInterval(timer);
      button.disabled = false;
      button.textContent = label;
      return;
    }
    button.textContent = label + ' (' + clock(left) + ')';
    left -= 1;
  }
  tick();
  timer = setInterval(tick, 1000);
})();`;

/** A resend button that knows how long the address must wait, and its timer. */
function resendButton(cooldown = 60) {
  const seconds = Math.max(60, Math.round(Number(cooldown) || 0));
  return `<button type="submit" data-cooldown="${seconds}" disabled>Send another code</button>
  <script src="/auth/code-timer.js" defer></script>`;
}

/* The third code in ten minutes leaves a wait longer than a minute, so the page
   says why the button stays shut. */
const waitNote = (cooldown) => (Number(cooldown) > 60
  ? 'That is the third code in ten minutes. The button below opens again when that time is up.'
  : '');

function page({ title, heading, lede = '', notice = '', error = '', body = '', status = 200, cookie = '', subtitleOn = 'Lamp lit. Sign in to continue.' }) {
  const rt = '';
  const svgLogo = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true">
    <circle cx="12" cy="12" r="4.2" />
    <ellipse cx="12" cy="12" rx="10.5" ry="4" transform="rotate(-24 12 12)" />
    <circle cx="19.6" cy="7.6" r="1.1" fill="currentColor" stroke="none" />
  </svg>`;
  const sunIcon = `<svg class="icon tt-sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true">
    <circle cx="12" cy="12" r="4.2" />
    <path d="M12 2.4v2.2M12 19.4v2.2M2.4 12h2.2M19.4 12h2.2M5.2 5.2l1.6 1.6M17.2 17.2l1.6 1.6M5.2 18.8l1.6-1.6M17.2 6.8l1.6-1.6" />
  </svg>`;
  const moonIcon = `<svg class="icon tt-moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true">
    <path d="M20 14.6A8.6 8.6 0 0 1 9.4 4a8.6 8.6 0 1 0 10.6 10.6Z" />
  </svg>`;
  const lampSvg = `<svg class="desk-lamp" viewBox="0 0 320 240" aria-hidden="true" focusable="false">
    <defs>
      <filter id="bulb-glow-filter" x="-50%" y="-50%" width="200%" height="200%">
        <feGaussianBlur stdDeviation="6" result="blur" />
        <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
      </filter>
    </defs>
    <ellipse cx="80" cy="210" rx="60" ry="12" fill="none" stroke="var(--muted)" stroke-width="2" />
    <rect x="70" y="195" width="20" height="15" rx="4" fill="var(--surface-2)" stroke="var(--border)" stroke-width="1" />
    <line x1="80" y1="195" x2="150" y2="120" stroke="var(--muted)" stroke-width="4" stroke-linecap="round" />
    <circle cx="80" cy="195" r="6" fill="var(--surface-2)" stroke="var(--muted)" stroke-width="2" />
    <circle cx="150" cy="120" r="6" fill="var(--surface-2)" stroke="var(--muted)" stroke-width="2" />
    <line x1="150" y1="120" x2="210" y2="80" stroke="var(--muted)" stroke-width="4" stroke-linecap="round" />
    <g id="lamp-shade">
      <path d="M200 70 L260 50 L260 95 L200 85 Z" fill="var(--surface-2)" stroke="var(--border)" stroke-width="2" />
    </g>
    <circle id="lamp-bulb" cx="250" cy="72" r="10" />
    <path d="M230 95 Q235 140 228 175" fill="none" stroke="var(--muted)" stroke-width="2" />
  </svg>`;
  return new Response(`<!doctype html>
<html lang="en"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${esc(title)} | Cosmoryth</title><meta name="robots" content="noindex" />
<style>${STYLE}</style></head>
<body class="lamp-on">
<a class="skip-link" href="#main-content">Skip to content</a>
<div class="lamp-scene">
  <header class="lamp-header">
    <a class="brand" href="/">
      <span class="brand-mark">${svgLogo}</span>
      <span class="brand-name">COSMORYTH</span>
    </a>
    <button class="theme-toggle" type="button" data-theme-toggle aria-label="Switch to dark mode" title="Switch to dark mode">
      ${sunIcon}${moonIcon}
    </button>
  </header>
  <div class="lamp-stage">
    <div class="lamp-title">
      <h1>Cosmoryth</h1>
      <p class="lamp-subtitle" data-off="Pull the cord to light the portal" data-on="${esc(subtitleOn)}">${esc(subtitleOn)}</p>
    </div>
    <div class="lamp-left">
      ${lampSvg}
      <div class="lamp-beam" aria-hidden="true"></div>
      <button class="cord-handle" type="button" aria-pressed="true" aria-label="Turn lamp on/off">Pull</button>
    </div>
    <div class="lamp-right">
      <main class="card" id="main-content" tabindex="-1">
        <h2>${esc(heading)}</h2>
        ${lede ? `<p class="lede">${esc(lede)}</p>` : ''}
        ${error ? `<p class="note err" role="alert">${esc(error)}</p>` : ''}
        ${notice ? `<p class="note" role="status">${esc(notice)}</p>` : ''}
        ${body}
      </main>
    </div>
  </div>
  <footer class="lamp-footer">
    Cosmoryth keeps your birth chart in this browser. An account is only needed for paid features and emails. We use your email address only to sign you in, to reset your password and, if you ask, to send the daily email. Read the <a href="/privacy">privacy page</a> and the <a href="/terms">terms</a>.
  </footer>
</div>
<script src="/auth/lamp.js"></script>
</body></html>`, {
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
  const tabs = `
<nav class="auth-tabs" role="tablist" aria-label="Account">
  <a class="auth-tab active" role="tab" aria-selected="true" href="/auth/signin?returnTo=${encodeURIComponent(returnTo)}">Login</a>
  <a class="auth-tab" role="tab" aria-selected="false" href="/auth/signup?returnTo=${encodeURIComponent(returnTo)}">Signup</a>
</nav>`;
  return page({
    title: 'Sign in',
    heading: 'Sign in',
    subtitleOn: 'Lamp lit. Sign in to continue.',
    notice,
    error,
    status,
    body: `
${tabs}
<form method="post" action="/auth/signin" class="auth-form">
  ${rt}
  <div class="field">
    <label for="email">Email</label>
    <div class="input-wrap">
      <span class="input-icon" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m4 7 8 6 8-6"/></svg></span>
      <input id="email" name="email" type="email" autocomplete="email" required maxlength="254" />
    </div>
    <p class="field-error" aria-live="polite" id="email-error"></p>
  </div>
  <div class="field">
    <label for="password">Password</label>
    <div class="input-wrap">
      <span class="input-icon" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg></span>
      <input id="password" name="password" type="password" autocomplete="current-password" required maxlength="200" />
      <button type="button" class="eye-toggle" data-eye aria-label="Show password">show</button>
    </div>
  </div>
  <button type="submit" class="btn-primary" data-submit>
    <span class="btn-label">Sign in</span>
    <span class="btn-arrow" aria-hidden="true">&rarr;</span>
    <span class="spinner" hidden></span>
  </button>
</form>
<p class="fine"><a href="/auth/reset?returnTo=${encodeURIComponent(returnTo)}">Forgot your password?</a></p>
<div class="alt">
  <b>Or sign in with a one-time code</b>
  We will email you a six-digit code. No password needed.
  <form method="post" action="/auth/otp" class="auth-form">
    ${rt}
    <div class="field">
      <label for="otp-email">Email for the code</label>
      <div class="input-wrap">
        <span class="input-icon" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m4 7 8 6 8-6"/></svg></span>
        <input id="otp-email" name="email" type="email" autocomplete="email" required maxlength="254" />
      </div>
    </div>
    <button type="submit" class="btn-primary" data-submit>
      <span class="btn-label">Email me a code</span>
      <span class="spinner" hidden></span>
    </button>
  </form>
</div>
<p class="fine">New here? <a href="/auth/signup?returnTo=${encodeURIComponent(returnTo)}">Create an account</a></p>
<div class="keep-lit">
  <input type="checkbox" id="keep-lit" data-keep-lit />
  <label for="keep-lit">Keep lamp lit for 30 days</label>
</div>
<p class="done-here"><a href="#" data-turn-off-lamp>Done here? Turn off lamp</a></p>`,
  });
}

function signUpPage({ returnTo, email = '', name = '', error, status = 200 }) {
  const rt = hidden('returnTo', returnTo);
  const tabs = `
<nav class="auth-tabs" role="tablist" aria-label="Account">
  <a class="auth-tab" role="tab" aria-selected="false" href="/auth/signin?returnTo=${encodeURIComponent(returnTo)}">Login</a>
  <a class="auth-tab active" role="tab" aria-selected="true" href="/auth/signup?returnTo=${encodeURIComponent(returnTo)}">Signup</a>
</nav>`;
  return page({
    title: 'Create an account',
    heading: 'Create an account',
    subtitleOn: 'Lamp lit. Create your account.',
    error,
    status,
    body: `
${tabs}
<form method="post" action="/auth/signup" class="auth-form">
  ${rt}
  <div class="field">
    <label for="name">Name (optional)</label>
    <div class="input-wrap">
      <span class="input-icon" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 4-6 8-6s8 2 8 6"/></svg></span>
      <input id="name" name="name" type="text" autocomplete="name" maxlength="80" value="${esc(name)}" />
    </div>
  </div>
  <div class="field">
    <label for="email">Email</label>
    <div class="input-wrap">
      <span class="input-icon" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m4 7 8 6 8-6"/></svg></span>
      <input id="email" name="email" type="email" autocomplete="email" required maxlength="254" value="${esc(email)}" />
    </div>
    <p class="field-error" aria-live="polite" id="email-error"></p>
  </div>
  <button type="submit" class="btn-primary" data-submit>
    <span class="btn-label">Email me a code</span>
    <span class="spinner" hidden></span>
  </button>
</form>
<div class="keep-lit">
  <input type="checkbox" id="keep-lit" data-keep-lit />
  <label for="keep-lit">Keep lamp lit for 30 days</label>
</div>
<p class="done-here"><a href="#" data-turn-off-lamp>Done here? Turn off lamp</a></p>`,
  });
}

/**
 * The password is typed here, after the code, so the account that is written
 * carries a password chosen by the person holding the inbox at that moment.
 */
async function signUpCodePage({ env, email, name = '', returnTo, notice = '', error = '', status = 200 }) {
  const cooldown = await codeWait(env, 'signup', email);
  const carry = `${hidden('email', email)}${hidden('name', name)}${hidden('returnTo', returnTo)}`;
  return page({
    title: 'Confirm your email',
    heading: 'Confirm your email',
    lede: `We sent a six-digit code to ${email}. It expires in ten minutes.`,
    notice: notice || waitNote(cooldown),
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
  Check spam, then send another.
  <form method="post" action="/auth/signup">
    ${carry}
    ${resendButton(cooldown)}
  </form>
</div>`,
  });
}

async function codePage({ env, email, returnTo, notice = '', error = '', status = 200 }) {
  const cooldown = await codeWait(env, 'otp', email);
  return page({
    title: 'Enter your code',
    heading: 'Check your email',
    lede: `We sent a six-digit code to ${email}. It expires in ten minutes.`,
    notice: notice || waitNote(cooldown),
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
  Check spam, then send another.
  <form method="post" action="/auth/otp">
    ${hidden('email', email)}
    ${hidden('returnTo', returnTo)}
    ${resendButton(cooldown)}
  </form>
</div>`,
  });
}

function resetPage({ email = '', returnTo = '/', notice = '', error = '', status = 200 }) {
  return page({
    title: 'Reset your password',
    heading: 'Reset your password',
    lede: 'We send a code to your account address; enter it to choose a new password.',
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

async function resetCodePage({ env, email, returnTo, notice = '', error = '', status = 200 }) {
  const cooldown = await codeWait(env, 'reset', email);
  return page({
    title: 'Choose a new password',
    heading: 'Choose a new password',
    lede: `We sent a six-digit code to ${email}. It expires in ten minutes.`,
    notice: notice || waitNote(cooldown),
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
  Check spam, then send another.
  <form method="post" action="/auth/reset">
    ${hidden('email', email)}
    ${hidden('returnTo', returnTo)}
    ${resendButton(cooldown)}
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
      ? 'Enter your current password, then the new one. Every other device is signed out.'
      : 'Set a password to sign in without waiting for a code.',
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
    : '<a href="/">Back to Cosmoryth</a>'}</p>`,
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

/* The counter each code page reads its wait from, keyed by the form that posts
   the resend. The page and the route share it, so both give the same answer. */
const CODE_KEY = { signup: 'auth|signup', otp: 'auth|otp', reset: 'auth|reset' };

/**
 * Seconds the resend button stays shut. One minute after any send, and once the
 * address has used its three codes in ten minutes, the rest of that window. The
 * page reads this itself, so every render of it gets the same answer: after a
 * send, after a wrong code, or after an expired one.
 */
async function codeWait(env, flow, email) {
  return Math.max(60, await rateLimitLeft(env.DB, `${CODE_KEY[flow]}|${email}`, EMAIL_CODE_LIMIT));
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
    : kind === 'reset' ? 'password reset'
      : kind === 'email' ? 'email change' : 'sign-in';
  return {
    subject: `Your Cosmoryth ${what} code: ${code}`,
    text: `Your Cosmoryth ${what} code is ${code}.\n\nIt expires in ten minutes. If you did not ask for it, ignore this message.\n`,
    html: `<p>Your Cosmoryth ${what} code is</p>
<p style="font:600 32px/1.2 ui-monospace,monospace;letter-spacing:.18em">${code}</p>
<p>It expires in ten minutes. If you did not ask for it, ignore this message.</p>`,
  };
}

/**
 * Sent when a sign-up with a known address sets or replaces its password. A
 * credential that changes without a word is how a quiet takeover looks, so the
 * owner is told, and told how to take it back.
 */
function passwordChangedMail(appUrl, how = 'a sign-up with this address') {
  const link = `${appUrl}/auth/reset`;
  return {
    subject: 'Your Cosmoryth password was changed',
    text: `The password on your Cosmoryth account was changed through ${how}.\n\n`
      + `Every other device was signed out.\n\n`
      + `If this was not you, take the account back now: ${link}\n`,
    html: `<p>The password on your Cosmoryth account was changed through ${esc(how)}.</p>
<p>Every other device was signed out.</p>
<p>If this was not you, <a href="${esc(link)}">take the account back now</a>.</p>`,
  };
}

/**
 * Tell the account owner that its password changed, and how to take it back.
 * The password is already written and the sessions are already gone by the time
 * this runs, so a mail failure is logged and never blocks the flow.
 */
async function mailPasswordChanged(env, { email, oldHash, url, how }) {
  try {
    await sendMail(env, {
      to: email,
      ...passwordChangedMail(siteOrigin(env, url), how),
      idempotencyKey: `cosmoryth-password-changed-${await sha256Hex(`${email}:${oldHash}`)}`,
    });
  } catch (err) {
    console.error('password change notice failed', err.message);
  }
}

/**
 * Sent to an address the account has left. A login name that moves without a
 * word is how a quiet takeover looks, and the old inbox needs to know that
 * codes no longer reach it.
 */
function emailChangedMail(appUrl, { oldEmail, newEmail }) {
  const contact = `${appUrl}/contact`;
  return {
    subject: 'Your Cosmoryth email address was changed',
    text: `The email address on your Cosmoryth account was changed from ${oldEmail} to ${newEmail}.\n\n`
      + 'Codes now go to the new address. Your password still works.\n\n'
      + `If this was not you, tell the owner: ${contact}\n`,
    html: `<p>The email address on your Cosmoryth account was changed from ${esc(oldEmail)} to ${esc(newEmail)}.</p>
<p>Codes now go to the new address. Your password still works.</p>
<p>If this was not you, <a href="${esc(contact)}">tell the owner</a>.</p>`,
  };
}

/**
 * Mail a code to the address a signed-in person wants to move to. The code is
 * the proof that they read that inbox, exactly as at sign-up.
 */
export async function mailEmailChangeCode(env, email) {
  return mailCode(env, email, 'email');
}

/**
 * Tell the address an account has left. The account is moved before this runs,
 * so a mail failure is logged and never blocks the change.
 */
export async function mailEmailChanged(env, { oldEmail, newEmail, url }) {
  try {
    await sendMail(env, {
      to: oldEmail,
      ...emailChangedMail(siteOrigin(env, url), { oldEmail, newEmail }),
      idempotencyKey: `cosmoryth-email-changed-${await sha256Hex(`${oldEmail}:${newEmail}`)}`,
    });
  } catch (err) {
    console.error('email change notice failed', err.message);
  }
}

/** Is this address free for this account? Its own address always is. */
export async function accountTakesEmail(env, user, email) {
  const row = await env.DB.prepare('SELECT id FROM accounts WHERE email = ?').bind(email).first();
  return !row || row.id === user.sub;
}

/**
 * Move an account to another address once a code sent there has been typed.
 * The address is the login name, so the row is updated in place: the sub, the
 * unlocks and the sessions stay, because none of them is keyed on the address.
 * Returns 'ok' | 'wrong' | 'expired' | 'too-many' | 'taken'.
 */
export async function moveAccountEmail(env, user, email, code) {
  const result = await verifySignInCode(env, email, code);
  if (result !== 'ok') return result;
  if (!await accountTakesEmail(env, user, email)) return 'taken';
  try {
    await env.DB.prepare('UPDATE accounts SET email = ?, email_verified_at = ? WHERE id = ?')
      .bind(email, new Date().toISOString(), user.sub).run();
  } catch (err) {
    if (/UNIQUE/i.test(err.message || '')) return 'taken';
    throw err;
  }
  return 'ok';
}

/** Issue a code and mail it. False means the message did not go out. */
async function mailCode(env, email, kind) {
  const code = await issueSignInCode(env, email);
  try {
    await sendMail(env, {
      to: email,
      ...mailFor(code, kind),
      idempotencyKey: `cosmoryth-code-${await sha256Hex(`${email}:${code}`)}`,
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

  if (path === '/auth' || path === '/auth/') return redirect('/auth/signin');

  if (path === '/auth/code-timer.js') {
    return new Response(COOLDOWN_JS, {
      headers: {
        'Content-Type': 'text/javascript; charset=utf-8',
        'Cache-Control': 'public, max-age=86400',
      },
    });
  }

  if (path === '/auth/lamp.js') {
    return new Response(LAMP_JS, {
      headers: {
        'Content-Type': 'text/javascript; charset=utf-8',
        'Cache-Control': 'public, max-age=86400',
      },
    });
  }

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
      if (!sameOriginRequest(request, env)) {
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
          error: 'Email or password is incorrect. If you have no password yet, request a code below.',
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
      if (!sameOriginRequest(request, env)) {
        return signUpPage({ returnTo, error: 'That request came from another site.', status: 403 });
      }
      const form = await formParams(request);
      if (!form) return signUpPage({ returnTo, error: 'That form was too large.', status: 413 });
      const name = cleanName(form.get('name'));
      const email = cleanEmail(form.get('email'));
      const back = safeReturn(form.get('returnTo'));
      const again = (error, status) => signUpPage({ returnTo: back, name, email, error, status });
      if (!email) return again('Enter a valid email address.', 400);
      /* The limits are counted before the lookup, so an answer about an existing
         account costs the caller the same budget as any other. */
      if (await overLimit(env, `auth|signup|${caller(request)}`, SIGNIN_LIMIT)) {
        return again('Too many attempts. Try again in a few minutes.', 429);
      }
      if (await overLimit(env, `auth|signup|${email}`, EMAIL_CODE_LIMIT)) {
        return again('Too many codes requested for this address. Try again in a few minutes.', 429);
      }
      if (!mailConfigured(env)) {
        return again('Email sending is not configured on this deployment, so a new account cannot be confirmed.', 503);
      }
      /* The answer is the same whether or not the address has an account. An
         existing account is mailed a sign-in code instead of a confirmation
         one, and only its own inbox can see that difference, so this page
         cannot be used to learn which addresses are registered. */
      const existing = await byEmail(env, email);

      /* Nothing is written yet: the code is the only state, so a sign-up for an
         address its owner does not control leaves no account behind. */
      if (!await mailCode(env, email, existing ? 'signin' : 'signup')) {
        return again('The code could not be emailed. Try again in a moment.', 502);
      }
      return signUpCodePage({ env, email, name, returnTo: back });
    }

    if (path === '/auth/signup/verify') {
      if (method !== 'POST') return page({ title: 'Method not allowed', heading: 'Enter the code from your email.', status: 405 });
      if (!sameOriginRequest(request, env)) {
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
      const again = (error, status) => signUpCodePage({ env, email, name, returnTo: back, error, status });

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

      /* The code proved this inbox. If the address already has an account, that
         account signs in here instead of dead-ending, and the password typed on
         the form is applied to it: reading the code and typing a new password is
         the same authority a reset by emailed code has. */
      const id = await createAccount(env, { email, name, password });
      if (!id) {
        const row = await byEmail(env, email);
        if (!row) return again('The account could not be created. Try again.', 500);
        if (!row.email_verified_at) {
          await env.DB.prepare('UPDATE accounts SET email_verified_at = ? WHERE id = ?')
            .bind(new Date().toISOString(), row.id).run();
        }
        await setPassword(env, row.id, password);
        /* A replaced password ends every session that came before it, exactly
           as /auth/password and /auth/reset do; this browser gets a new cookie
           in the same answer. */
        await endAllSessions(env, row.id);
        await touchSignin(env, row.id);
        await mailPasswordChanged(env, { email, oldHash: row.password_hash, url });
        const session = await newSession(env, row.id, url);
        return redirect(back, session.cookie);
      }
      const session = await newSession(env, id, url);
      return redirect(back, session.cookie);
    }

    if (path === '/auth/otp') {
      if (method !== 'POST') return page({ title: 'Method not allowed', heading: 'Use the sign-in form.', status: 405 });
      if (!sameOriginRequest(request, env)) {
        return signInPage({ returnTo, error: 'That request came from another site.', status: 403 });
      }
      const form = await formParams(request);
      if (!form) return signInPage({ returnTo, error: 'That form was too large.', status: 413 });
      const email = cleanEmail(form.get('email'));
      const back = safeReturn(form.get('returnTo'));
      if (!email) return signInPage({ returnTo: back, error: 'Enter a valid email address.', status: 400 });
      if (!mailConfigured(env)) {
        return signInPage({ returnTo: back, error: 'Email sending is not configured on this deployment.', status: 503 });
      }
      if (await overLimit(env, `auth|otp|${caller(request)}`, OTP_LIMIT)) {
        return signInPage({ returnTo: back, error: 'Too many codes requested. Try again in a few minutes.', status: 429 });
      }
      if (await overLimit(env, `auth|otp|${email}`, EMAIL_CODE_LIMIT)) {
        return signInPage({ returnTo: back, error: 'Too many codes requested for this address. Try again in a few minutes.', status: 429 });
      }

      if (!await mailCode(env, email, 'signin')) {
        return signInPage({ returnTo: back, error: 'The code could not be emailed. Try again in a moment.', status: 502 });
      }
      return codePage({ env, email, returnTo: back });
    }

    if (path === '/auth/otp/verify') {
      if (method !== 'POST') return page({ title: 'Method not allowed', heading: 'Enter the code from your email.', status: 405 });
      if (!sameOriginRequest(request, env)) {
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
        return codePage({ env, email, returnTo: back, error: 'Too many attempts. Try again in a few minutes.', status: 429 });
      }

      const result = await verifySignInCode(env, email, code);
      if (result !== 'ok') {
        const message = result === 'too-many'
          ? 'Too many wrong codes. Ask for a new one.'
          : result === 'expired'
            ? 'That code has expired. Ask for a new one.'
            : 'That code is not right. Check the digits and try again.';
        return codePage({ env, email, returnTo: back, error: message, status: result === 'expired' ? 410 : 401 });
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
      if (!row) return codePage({ env, email, returnTo: back, error: 'The account could not be created. Try again.', status: 500 });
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
      if (!sameOriginRequest(request, env)) {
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
        notice: hasPassword ? 'Your password is changed.' : 'Your password is set.',
        cookie: session.cookie,
      });
    }

    if (path === '/auth/reset') {
      if (method === 'GET' || method === 'HEAD') return resetPage({ returnTo });
      if (method !== 'POST') return page({ title: 'Method not allowed', heading: 'Use the reset form.', status: 405 });
      if (!sameOriginRequest(request, env)) {
        return resetPage({ returnTo, error: 'That request came from another site.', status: 403 });
      }
      const form = await formParams(request);
      if (!form) return resetPage({ returnTo, error: 'That form was too large.', status: 413 });
      const email = cleanEmail(form.get('email'));
      const back = safeReturn(form.get('returnTo'));
      if (!email) return resetPage({ email, returnTo: back, error: 'Enter a valid email address.', status: 400 });
      /* Counted before the lookup, so a probe costs the same whether or not the
         address has an account. */
      if (await overLimit(env, `auth|reset|${caller(request)}`, OTP_LIMIT)) {
        return resetPage({ email, returnTo: back, error: 'Too many codes requested. Try again in a few minutes.', status: 429 });
      }
      if (await overLimit(env, `auth|reset|${email}`, EMAIL_CODE_LIMIT)) {
        return resetPage({ email, returnTo: back, error: 'Too many codes requested for this address. Try again in a few minutes.', status: 429 });
      }
      if (!mailConfigured(env)) {
        return resetPage({ email, returnTo: back, error: 'Email sending is not configured on this deployment.', status: 503 });
      }
      /* An address with no account gets the same page and the same status; no
         mail goes out. A code entered from that page reads as expired, which is
         exactly what an expired code says. */
      const row = await byEmail(env, email);
      if (row && !await mailCode(env, email, 'reset')) {
        return resetPage({ email, returnTo: back, error: 'The code could not be emailed. Try again in a moment.', status: 502 });
      }
      return resetCodePage({ env, email, returnTo: back });
    }

    if (path === '/auth/reset/verify') {
      if (method !== 'POST') return page({ title: 'Method not allowed', heading: 'Enter the code from your email.', status: 405 });
      if (!sameOriginRequest(request, env)) {
        return page({ title: 'Refused', heading: 'That request came from another site.', status: 403 });
      }
      const form = await formParams(request);
      if (!form) return page({ title: 'Too large', heading: 'That form was too large.', status: 413 });
      const email = cleanEmail(form.get('email'));
      const code = String(form.get('code') || '').replace(/\D/g, '').slice(0, 6);
      const password = String(form.get('password') || '');
      const confirm = String(form.get('confirm') || '');
      const back = safeReturn(form.get('returnTo'));
      const again = (error, status) => resetCodePage({ env, email, returnTo: back, error, status });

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
      /* The same notice a sign-up sends: a password can change through either
         path, and the owner should hear about both. */
      await mailPasswordChanged(env, {
        email,
        oldHash: row.password_hash,
        url,
        how: 'a password reset',
      });
      await touchSignin(env, row.id);
      const session = await newSession(env, row.id, url);
      return redirect(back, session.cookie);
    }

    if (path === '/auth/signout') {
      if (method !== 'POST') return page({ title: 'Method not allowed', heading: 'Signing out needs the button.', status: 405 });
      if (!sameOriginRequest(request, env)) {
        return page({ title: 'Refused', heading: 'That request came from another site.', status: 403 });
      }
      await endSession(request, env);
      return redirect(safeReturn(url.searchParams.get('returnTo')), cookieHeader(env, '', 0, url));
    }

    return page({ title: 'Not found', heading: 'No such account page.', status: 404 });
  } catch (err) {
    console.error('auth route failed', err.message);
    return page({ title: 'Account error', heading: 'Something went wrong', lede: 'The account service hit an error. Try again in a moment.', status: 500 });
  }
}
const LAMP_JS = `(function () {
  var THEME_KEY = 'cosmoryth.theme.v1';
  var LAMP_KEY = 'cosmoryth.lamp.v1';
  function storedTheme() { try { var v = localStorage.getItem(THEME_KEY); return (v === 'light' || v === 'dark') ? v : null; } catch (e) { return null; } }
  function lampPref() { try { var raw = localStorage.getItem(LAMP_KEY); if (!raw) return false; var o = JSON.parse(raw); if (o && typeof o.until === 'number' && Date.now() < o.until) return true; localStorage.removeItem(LAMP_KEY); return false; } catch (e) { return false; } }
  function systemLight() { return !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches); }
  function isLight() {
    var st = storedTheme();
    if (st) return st === 'light';
    if (lampPref()) return true;
    return systemLight();
  }
  function syncToggle() {
    var light = document.body.classList.contains('lamp-on');
    var next = light ? 'dark' : 'light';
    document.querySelectorAll('[data-theme-toggle]').forEach(function (b) {
      b.setAttribute('aria-label', 'Switch to ' + next + ' mode');
      b.setAttribute('title', 'Switch to ' + next + ' mode');
    });
    var cord = document.querySelector('.cord-handle');
    if (cord) cord.setAttribute('aria-pressed', light ? 'true' : 'false');
  }
  function syncSubtitle() {
    var el = document.querySelector('.lamp-subtitle');
    if (!el) return;
    var light = document.body.classList.contains('lamp-on');
    el.textContent = light ? (el.getAttribute('data-on') || 'Lamp lit. Sign in to continue.') : (el.getAttribute('data-off') || 'Pull the cord to light the portal');
  }
  function syncKeepLit() {
    var cb = document.querySelector('[data-keep-lit]');
    if (!cb) return;
    cb.checked = lampPref();
  }
  function setTheme(next) {
    var light = next === 'light';
    document.body.classList.toggle('lamp-on', light);
    if (light) document.documentElement.dataset.theme = 'light';
    else document.documentElement.dataset.theme = 'dark';
    try {
      if (light) localStorage.setItem(THEME_KEY, 'light'); else localStorage.setItem(THEME_KEY, 'dark');
    } catch (e) {}
    syncToggle();
    syncSubtitle();
  }
  function toggle() { setTheme(document.body.classList.contains('lamp-on') ? 'dark' : 'light'); }
  setTheme(isLight() ? 'light' : 'dark');
  syncKeepLit();

  document.addEventListener('click', function (e) {
    var t = e.target && e.target.closest ? e.target.closest('[data-theme-toggle]') : null;
    if (t) { e.preventDefault(); toggle(); }
    var off = e.target && e.target.closest ? e.target.closest('[data-turn-off-lamp]') : null;
    if (off) { e.preventDefault(); setTheme('dark'); try { localStorage.removeItem(LAMP_KEY); } catch (ex) {} syncKeepLit(); }
    var eye = e.target && e.target.closest ? e.target.closest('[data-eye]') : null;
    if (eye) {
      var wrap = eye.closest('.input-wrap');
      var input = wrap ? wrap.querySelector('input') : null;
      if (input) {
        if (input.type === 'password') { input.type = 'text'; eye.setAttribute('aria-label', 'Hide password'); }
        else { input.type = 'password'; eye.setAttribute('aria-label', 'Show password'); }
      }
    }
  });

  var cord = document.querySelector('.cord-handle');
  if (cord) {
    var startY = null, dragged = false, dragToggled = false;
    cord.addEventListener('pointerdown', function (e) { startY = e.clientY; dragged = false; dragToggled = false; try { cord.setPointerCapture(e.pointerId); } catch (ex) {} });
    cord.addEventListener('pointermove', function (e) {
      if (startY === null) return;
      var dy = e.clientY - startY;
      if (dy > 4) { dragged = true; cord.style.transform = 'translateY(' + Math.min(dy, 14) + 'px)'; }
    });
    cord.addEventListener('pointerup', function (e) {
      if (startY === null) return;
      var dy = e.clientY - startY;
      cord.style.transform = '';
      if (dragged && dy > 8) { toggle(); dragToggled = true; }
      startY = null;
    });
    function reducedMotion() { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); }
    cord.addEventListener('click', function (e) {
      if (dragToggled) { dragToggled = false; return; }
      if (dragged) { dragged = false; return; }
      if (reducedMotion()) { toggle(); return; }
      cord.classList.add('pulling');
      setTimeout(function () { cord.classList.remove('pulling'); toggle(); }, 140);
    });
  }

  document.addEventListener('focusin', function (e) {
    var t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) {
      if (!document.body.classList.contains('lamp-on')) setTheme('light');
    }
  });

  document.addEventListener('change', function (e) {
    var t = e.target;
    if (t && t.getAttribute && t.getAttribute('data-keep-lit') !== null) {
      if (t.checked) {
        try { localStorage.setItem(LAMP_KEY, JSON.stringify({ until: Date.now() + 30 * 24 * 60 * 60 * 1000 })); } catch (ex) {}
        setTheme('light');
      } else {
        try { localStorage.removeItem(LAMP_KEY); } catch (ex) {}
      }
      syncKeepLit();
    }
  });

  document.addEventListener('submit', function (e) {
    var form = e.target;
    if (!form || !form.querySelector) return;
    var btn = form.querySelector('[data-submit]');
    if (!btn) return;
    btn.disabled = true;
    btn.setAttribute('aria-busy', 'true');
    var sp = btn.querySelector('.spinner');
    if (sp) sp.hidden = false;
  });
})();`;
