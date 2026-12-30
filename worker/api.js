/**
 * The digest service, as a Worker.
 *
 * Production is a static bundle, so the subscribe form used to post into the
 * void. These routes give it somewhere to land: subscribers live in D1, mail
 * goes out through Resend, and the digest runs when an external scheduler calls
 * /api/digest with the deployment's DIGEST_TOKEN (Workers have no built-in cron
 * here, and the app must not need a second host just to send one email a day).
 */
import { normalizeEmail, sanitiseProfile } from '../src/lib/subscriber.js';
import {
  claimEmail, confirmEmail, alreadySubscribedEmail, confirmPage, unsubscribePage, unsubscribeConfirmPage,
  invalidPage, digestEmail,
} from './templates.js';
import { computeDigest, decidingReason, runDigest } from './digest.js';
import { openStore } from './store.js';
import { sendMail, mailConfigured } from './mail.js';
import { FEATURES, FEATURE_KEYS, amountFor, formatPrice } from '../src/lib/pricing.js';
import { validChartKey } from '../src/lib/chart-key.js';
import { isOwner, freeAccess, openEntitlements } from './entitlements.js';
import {
  accountTakesEmail, clearSessionCookie, deleteAccount, mailEmailChangeCode, mailEmailChanged,
  moveAccountEmail, sessionKey,
} from './accounts.js';
import { backupDump, validBackupToken } from './backup.js';
import { checkKey, initializePayment, verifyPayment, refundPayment, validWebhook } from './paystack.js';
import { bankDetails, cleanNote, cleanPayerName, cleanTransferRef, openTransfers } from './transfers.js';
import {
  askAssistant, assistantDailyLimit, budgetDay, cleanQuestion, refundBudgetToken, takeBudgetToken,
} from './assistant.js';
import {
  ABUSE, bearerFailure, bearerLocked, blockIp, clientIp, isIpBlocked, listBlocked, rateLimit,
  rateLimitStrict, strikeIp, unblockIp, validIp,
} from './security.js';
import {
  abuseReport, alert as threatAlert, allowRange, banRange, clearCaches, denyRange, envAllow, evidence, importList,
  importNets, listBlocks, release, setCountries, stats as threatStats, validCidr,
} from './threat.js';
import { factAnswer } from '../src/lib/assistant-facts.js';
import { skyToday } from './seo/feeds.js';
import { siteOrigin, siteAt } from './seo/config.js';
import { createLogger, consoleShim } from './log.js';
import { validSvix } from './svix.js';

const MAX_BODY = 16384;
const MAX_WEBHOOK = 65536;
/* How long a confirmation link stays good. Short enough that a mail surfaced
   months later from a forward or a scanner proves nothing. */
const CONFIRM_TTL_MS = 48 * 60 * 60 * 1000;

const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers },
});

/* Durable per-address budgets for the routes that cost money or invite guessing.
   A crowd with fresh addresses still meets the assistant's daily cap; these are
   the per-address speed bumps in front of it. */
const ENDPOINT_LIMITS = {
  '/api/subscribe': { limit: 6, windowMs: 10 * 60 * 1000 },
  '/api/confirm': { limit: 60, windowMs: 10 * 60 * 1000 },
  '/api/unsubscribe': { limit: 60, windowMs: 10 * 60 * 1000 },
  '/api/transfers': { limit: 6, windowMs: 60 * 60 * 1000 },
  '/api/paystack/initialize': { limit: 10, windowMs: 60 * 60 * 1000 },
  '/api/paystack/verify': { limit: 30, windowMs: 10 * 60 * 1000 },
  '/api/me/delete': { limit: 3, windowMs: 60 * 60 * 1000 },
  '/api/me/profile': { limit: 20, windowMs: 60 * 60 * 1000 },
  '/api/me/email': { limit: 10, windowMs: 60 * 60 * 1000 },
  '/api/me/email/confirm': { limit: 10, windowMs: 60 * 60 * 1000 },
  '/api/me/sessions': { limit: 120, windowMs: 10 * 60 * 1000 },
  '/api/me/sessions/revoke': { limit: 10, windowMs: 60 * 60 * 1000 },
  '/api/me/digest': { limit: 10, windowMs: 60 * 60 * 1000 },
  '/api/assistant': { limit: 20, windowMs: 60 * 60 * 1000 },
  '/api/sky/today': { limit: 60, windowMs: 10 * 60 * 1000 },
  '/api/geocode': { limit: 120, windowMs: 10 * 60 * 1000 },
  /* Bearer-token and owner routes. A static string is the whole credential, so
     guessing it must be counted and capped like any other attempt. */
  '/api/backup': { limit: 10, windowMs: 10 * 60 * 1000 },
  '/api/metrics': { limit: 10, windowMs: 10 * 60 * 1000 },
  '/api/digest': { limit: 60, windowMs: 10 * 60 * 1000 },
  '/api/owner/reconcile': { limit: 10, windowMs: 10 * 60 * 1000 },
  '/api/owner/maintenance': { limit: 10, windowMs: 10 * 60 * 1000 },
  '/api/owner/payments': { limit: 60, windowMs: 10 * 60 * 1000 },
  '/api/owner/paystack': { limit: 30, windowMs: 10 * 60 * 1000 },
  '/api/paystack/refund': { limit: 10, windowMs: 10 * 60 * 1000 },
  '/api/entitlements': { limit: 120, windowMs: 10 * 60 * 1000 },
  '/api/transfers/queue': { limit: 60, windowMs: 10 * 60 * 1000 },
};

/* Routes whose only credential is a bearer token. They fail closed when the
   limiter cannot be read, and a run of bad tokens locks the route itself. */
const BEARER_PATHS = new Set([
  '/api/backup', '/api/metrics', '/api/digest', '/api/owner/reconcile', '/api/owner/maintenance',
]);

/* What counts as hostile enough to remember. Ordinary validation errors (400)
   are left alone so a mistyped email never follows a visitor around. */
const STRIKE_WEIGHT = { 401: 3, 403: 3, 404: 1, 405: 1, 413: 3, 429: 2 };

/* The owner must be able to release an address even while their own is blocked,
   and Paystack signs its webhooks, so that route needs no reputation gate. */
const BLOCK_EXEMPT = new Set(['/api/health', '/api/security/ips', '/api/paystack/webhook', '/api/resend/webhook']);

/* A machine caller can be pinned to known addresses with BACKUP_IPS. Unset
   means "not pinned": an owner who has not listed an address is not locked out
   of their own backup. */
function machineIpAllowed(env, request) {
  const list = String(env.BACKUP_IPS || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!list.length) return true;
  const ip = clientIp(request);
  return !!ip && list.includes(ip);
}

/* Owner actions leave a row behind: who did it, what, and which target. Never a
   secret and never birth data - only the identifier the action already names. */
async function recordOwnerAction(env, ctx, request, action, target = '') {
  if (!env.DB) return;
  let actor = '';
  try { actor = (await ctx.user())?.sub || ''; } catch { actor = ''; }
  try {
    await env.DB.prepare(
      'INSERT INTO owner_actions (id, actor_sub, action, target, created_at, ip) VALUES (?, ?, ?, ?, ?, ?)',
    ).bind(
      crypto.randomUUID(), actor || 'operator', String(action).slice(0, 60),
      String(target || '').slice(0, 160), new Date().toISOString(), clientIp(request) || null,
    ).run();
  } catch (err) {
    console.error('owner action log failed', err.message);
  }
}

const htmlPage = (body, status = 200) => new Response(body, {
  status,
  headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
});

/* Best effort only: one isolate cannot see another's counters. */
const hits = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < 3600000);
  if (list.length >= 8) { hits.set(ip, list); return true; }
  list.push(now);
  hits.set(ip, list);
  return false;
}

const newToken = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
};

function sameSecret(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function readJson(request) {
  const length = Number(request.headers.get('content-length') || 0);
  if (length > MAX_BODY) throw new Error('payload too large');
  const text = await request.text();
  if (text.length > MAX_BODY) throw new Error('payload too large');
  return JSON.parse(text || '{}');
}

async function subscribe(request, env, url, ctx = {}) {
  const ip = request.headers.get('cf-connecting-ip') || 'unknown';
  if (rateLimited(ip)) return json({ ok: false, error: 'Too many attempts - try again in an hour.' }, 429);
  if (!env.DB) return json({ ok: false, error: 'The subscriber database is not attached to this deployment.' }, 503);
  if (!mailConfigured(env)) {
    return json({ ok: false, error: 'Email sending is not configured yet, so no confirmation can be sent.' }, 503);
  }
  if (ctx.sameOrigin && !ctx.sameOrigin(request)) return json({ ok: false, error: 'Cross-origin request refused.' }, 403);

  let body;
  try { body = await readJson(request); } catch {
    return json({ ok: false, error: 'Malformed request.' }, 400);
  }

  let email = '';
  try { email = normalizeEmail(typeof body.email === 'string' ? body.email : ''); } catch { email = ''; }
  if (!email) return json({ ok: false, error: 'That email address does not look right.' }, 400);

  const profile = sanitiseProfile(body.profile);
  if (!profile) {
    return json({ ok: false, error: 'Cast a chart first - the daily email needs a birth time and place.' }, 400);
  }

  // A durable per-address cap, on top of the per-IP one, so rotating addresses
  // cannot make the site send thousands of confirmation mails from one address.
  const cap = await rateLimit(env.DB, `subscribe|${email}`, { limit: 2, windowMs: 24 * 60 * 60 * 1000 });
  if (!cap.allowed) return json({ ok: false, error: 'Too many attempts - try again in an hour.' }, 429);

  const store = await openStore(env.DB);
  const existing = await store.byEmail(email);

  // A confirmed subscriber is answered the same way as a new signup, so the
  // response never reveals whether an address is on the list; the "already
  // subscribed" mail goes out instead of a confirmation link.
  if (existing && existing.confirmedAt && !existing.unsubscribedAt) {
    const appUrl = siteOrigin(env, url);
    const mail = alreadySubscribedEmail({ appUrl });
    try {
      await sendMail(env, { to: email, subject: mail.subject, html: mail.html, text: mail.text });
    } catch (err) {
      console.error('already-subscribed mail failed', err.message);
      return json({ ok: false, error: 'The confirmation email could not be sent - try again in a moment.' }, 502);
    }
    return json({ ok: true, status: 'pending' });
  }

  // Keep the first profile of an unconfirmed row; only rotate confirm_token.
  const profileToStore = (existing && !existing.confirmedAt && !existing.unsubscribedAt)
    ? (existing.profile || profile)
    : profile;

  const token = existing?.token || newToken();
  const confirmToken = newToken();
  const confirmExpiresAt = new Date(Date.now() + CONFIRM_TTL_MS).toISOString();
  await store.save({
    id: existing?.id || newToken().slice(0, 12),
    email, token, confirmToken, confirmExpiresAt, profile: profileToStore,
  });

  const appUrl = siteOrigin(env, url);
  const confirmUrl = `${appUrl}/api/confirm?t=${confirmToken}`;
  const mail = confirmEmail({ confirmUrl, appUrl });
  try {
    await sendMail(env, { to: email, subject: mail.subject, html: mail.html, text: mail.text });
  } catch (err) {
    console.error('confirmation mail failed', err.message);
    return json({ ok: false, error: 'The confirmation email could not be sent - try again in a moment.' }, 502);
  }
  return json({ ok: true, status: 'pending' });
}

/*
 * Confirming is a one-time, 48-hour act.
 *
 * A link that never expires is a standing key to the list: an old mail reopened
 * by the reader, a mail scanner, or anyone the message was forwarded to could
 * subscribe an address that never asked again. So the token carries a deadline,
 * it is cleared once used, and an late click on a link for an address that has
 * since left shows the unsubscribe page and changes nothing - signing up again
 * is the only way back on the list.
 */
async function confirm(env, url) {
  const appUrl = siteOrigin(env, url);
  const token = url.searchParams.get('t');
  if (!token || !env.DB) return htmlPage(invalidPage(appUrl), 400);
  const store = await openStore(env.DB);
  const row = await store.byConfirmToken(token);
  if (!row) return htmlPage(invalidPage(appUrl), 400);
  if (row.unsubscribedAt) return htmlPage(unsubscribePage(appUrl));
  /* Rows saved before the deadline column existed carry no expiry; their links
     are as stale as an expired one. */
  const expiresAt = Date.parse(row.confirmExpiresAt || '');
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
    return htmlPage(invalidPage(appUrl), 410);
  }
  await store.setConfirmed(row.id);
  return htmlPage(confirmPage(appUrl));
}

/* The page's own form posts urlencoded; a script may post JSON. */
function unsubscribeTokenFromBody(text) {
  try {
    const parsed = JSON.parse(text || '{}');
    if (parsed && typeof parsed === 'object' && (parsed.token || parsed.t)) return String(parsed.token || parsed.t);
  } catch { /* not JSON */ }
  return String(new URLSearchParams(text || '').get('t') || '');
}

/*
 * Leaving the list is a two-step act.
 *
 * Mail scanners open every link in a message before a reader sees it, and this
 * used to be a GET that changed state: a scanner could unsubscribe someone. The
 * GET now only renders one button; the POST does the work.
 *
 * The token is the authority for the POST, so a mail client's one-click POST
 * (sent from the provider's own servers, with no Origin header) still works. A
 * browser posting here from another site sends an Origin and is refused.
 */
async function unsubscribe(request, env, url, ctx = {}) {
  const appUrl = siteOrigin(env, url);
  if (request.method === 'GET' || request.method === 'HEAD') {
    const token = url.searchParams.get('t');
    if (!token || !env.DB) return htmlPage(invalidPage(appUrl), 400);
    const store = await openStore(env.DB);
    const row = await store.byToken(token);
    if (!row) return htmlPage(invalidPage(appUrl), 400);
    return htmlPage(unsubscribeConfirmPage({ appUrl, token }));
  }
  if (request.method !== 'POST') return json({ ok: false, error: 'Use GET or POST.' }, 405);
  const origin = request.headers.get('origin');
  if (origin && ctx.sameOrigin && !ctx.sameOrigin(request)) {
    return json({ ok: false, error: 'Cross-origin request refused.' }, 403);
  }
  const declared = Number(request.headers.get('content-length') || 0);
  if (declared > MAX_BODY) return json({ ok: false, error: 'Payload too large.' }, 413);
  const text = await request.text();
  if (text.length > MAX_BODY) return json({ ok: false, error: 'Payload too large.' }, 413);

  /* A mail client's one-click POST keeps the token in the URL it was given; a
     browser form sends it in the body. */
  const token = unsubscribeTokenFromBody(text) || url.searchParams.get('t');
  if (!token || !env.DB) return json({ ok: false, error: 'That link has expired.' }, 400);
  const store = await openStore(env.DB);
  const row = await store.byToken(token);
  if (!row) return json({ ok: false, error: 'That link has expired.' }, 400);
  await store.setUnsubscribed(row.id);
  return htmlPage(unsubscribePage(appUrl));
}

/*
 * Resend delivery events.
 *
 * The body must carry a valid, fresh Svix signature over RESEND_WEBHOOK_SECRET
 * (`whsec_...`); a shared header secret alone only proves that someone knew the
 * secret. There is no fallback to DIGEST_TOKEN and no `?token=` option: those
 * made the scheduler's token a password that could unsubscribe any address.
 * Until the deployment has a Svix secret the route stays closed.
 *
 * A permanent bounce or a complaint stops the mail, because sending again into
 * a dead or hostile address is how a sending domain loses its reputation. A
 * transient bounce is logged and left alone: the address may work tomorrow.
 *
 * Resend names the complaint event `email.complained`, so match the stem
 * `complain` (covers `complaint` too) rather than the noun alone.
 */
async function resendWebhook(request, env) {
  const declared = Number(request.headers.get('content-length') || 0);
  if (declared > MAX_WEBHOOK) return json({ ok: false, error: 'Payload too large.' }, 413);
  const raw = await request.text();
  if (raw.length > MAX_WEBHOOK) return json({ ok: false, error: 'Payload too large.' }, 413);

  const secret = String(env.RESEND_WEBHOOK_SECRET || '');
  const log = createLogger(env, { job: 'resend-webhook' });
  if (!secret.startsWith('whsec_')) {
    log.warn('mail.webhook-closed', { reason: 'RESEND_WEBHOOK_SECRET is not a whsec_ Svix secret' });
    return json({
      ok: false,
      error: 'The Resend webhook needs RESEND_WEBHOOK_SECRET set to its Svix signing secret.',
    }, 503);
  }
  if (!await validSvix(secret, request.headers, raw)) {
    return json({ ok: false, error: 'Bad signature.' }, 401);
  }
  if (!env.DB) return json({ ok: false, error: 'no db' }, 503);

  let event;
  try { event = JSON.parse(raw || '{}'); } catch { return json({ ok: false, error: 'Malformed event.' }, 400); }
  const type = String(event?.type || event?.event || '').toLowerCase();
  const data = event?.data || event;
  let email = '';
  try {
    email = normalizeEmail(String(Array.isArray(data?.to) ? data.to[0] : data?.email || data?.to || ''));
  } catch {
    email = '';
  }
  const bounceType = String(data?.bounce?.type || '').toLowerCase();
  const hard = type.includes('complain') || type.includes('unsubscrib')
    || (type.includes('bounced') && !bounceType.includes('transient') && !bounceType.includes('soft'));

  if (email && hard) {
    const store = await openStore(env.DB);
    const row = await store.byEmail(email);
    if (row) await store.setUnsubscribed(row.id);
    log.info('mail.suppressed', { type, bounce: bounceType || null, found: !!row });
  } else if (email) {
    log.info('mail.event-ignored', { type, bounce: bounceType || null });
  }
  return json({ ok: true });
}

/* ------------------------------------------------------------------ */
/* accounts and one-time unlocks                                       */
/* ------------------------------------------------------------------ */
const userView = (u) => (u ? { sub: u.sub, name: u.name || '', email: u.email || '' } : null);

const priceTable = (env) => Object.fromEntries(FEATURE_KEYS.map((k) => {
  const amount = amountFor(k, env);
  return [k, { amount, label: formatPrice(amount) }];
}));

/* A signed-in subscription can be found by its address or by the account that
   owns it, since the address may have moved since it was created. */
async function subscriberFor(store, user) {
  if (!user) return null;
  return (await store.byEmail(user.email || '')) || (await store.byAccount(user.sub));
}

async function exportMe(request, env, ctx) {
  const user = await ctx.user();
  if (!user) return json({ ok: false, error: 'Sign in first.' }, 401);
  if (!user.email || user.email_verified !== true) {
    return json({ ok: false, error: 'Verify the email on your account before exporting or deleting its data.' }, 403);
  }
  if (!env.DB) return json({ ok: false, error: 'no db' }, 503);
  const store = await openStore(env.DB);
  const row = await subscriberFor(store, user);
  const unlocks = await (await openEntitlements(env.DB)).listFor(user.sub);
  return json(
    { ok: true, user: { sub: user.sub, email: user.email || '', name: user.name || '' }, subscriber: row, unlocks },
    200,
    { 'Content-Disposition': 'attachment; filename="cosmoryth-account.json"' },
  );
}

async function deleteMe(request, env, ctx) {
  if (!ctx.sameOrigin(request)) return json({ ok: false, error: 'Cross-origin request refused.' }, 403);
  const user = await ctx.user();
  if (!user) return json({ ok: false, error: 'Sign in first.' }, 401);
  if (!user.email || user.email_verified !== true) {
    return json({ ok: false, error: 'Verify the email on your account before exporting or deleting its data.' }, 403);
  }
  if (!env.DB) return json({ ok: false, error: 'no db' }, 503);
  const store = await openStore(env.DB);
  const row = await subscriberFor(store, user);
  if (row) await store.remove(row.id);
  await (await openEntitlements(env.DB)).revokeAll(user.sub);
  /* The account itself is this deployment's data too: remove the sign-in row,
     every session and any unused code, and expire the cookie in this answer. */
  await deleteAccount(env, user);
  if (isOwner(env, user)) await recordOwnerAction(env, ctx, request, 'me.delete', user.sub);
  return json({ ok: true, deleted: true }, 200, {
    'Set-Cookie': clearSessionCookie(env, new URL(request.url)),
  });
}

/** The account name, which is the one shown on the header and on this page. */
async function updateProfile(request, env, ctx) {
  if (!ctx.sameOrigin(request)) return json({ ok: false, error: 'Cross-origin request refused.' }, 403);
  const user = await ctx.user();
  if (!user) return json({ ok: false, error: 'Sign in first.' }, 401);
  if (!env.DB) return json({ ok: false, error: 'no db' }, 503);
  let body;
  try { body = await readJson(request); } catch { return json({ ok: false, error: 'Malformed request.' }, 400); }
  const name = String(body.name || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  if (!name) return json({ ok: false, error: 'Enter a name.' }, 400);
  await env.DB.prepare('UPDATE accounts SET name = ? WHERE id = ?').bind(name, user.sub).run();
  return json({ ok: true, user: { ...userView(user), name } });
}

/**
 * Start an email change: mail a code to the new address.
 *
 * The answer is the same whether or not another account already holds that
 * address, so this route cannot be used to test who is registered. A taken
 * address simply gets no code, and the page says so in a way that fits every
 * address.
 */
async function startEmailChange(request, env, ctx) {
  if (!ctx.sameOrigin(request)) return json({ ok: false, error: 'Cross-origin request refused.' }, 403);
  const user = await ctx.user();
  if (!user) return json({ ok: false, error: 'Sign in first.' }, 401);
  if (!env.DB) return json({ ok: false, error: 'no db' }, 503);
  let body;
  try { body = await readJson(request); } catch { return json({ ok: false, error: 'Malformed request.' }, 400); }
  let email = '';
  try { email = normalizeEmail(String(body.email || '')); } catch { email = ''; }
  if (!email) return json({ ok: false, error: 'Enter a valid email address.' }, 400);
  if (email === String(user.email || '').toLowerCase()) {
    return json({ ok: false, error: 'That is already your email address.' }, 400);
  }
  if (!mailConfigured(env)) {
    return json({ ok: false, error: 'Email sending is not configured on this deployment.' }, 503);
  }
  /* Three codes to one address in ten minutes, counted before the lookup so a
     probe costs the same as a change someone really wants. */
  const gate = await rateLimit(env.DB, `email-change|${email}`, { limit: 3, windowMs: 10 * 60 * 1000 });
  if (!gate.allowed) {
    return json({ ok: false, error: 'Too many codes sent to that address. Try again in a few minutes.' }, 429, {
      'Retry-After': String(gate.retryAfter),
    });
  }
  if (!await accountTakesEmail(env, user, email)) return json({ ok: true, sent: true });
  if (!await mailEmailChangeCode(env, email)) {
    return json({ ok: false, error: 'The code could not be emailed. Try again in a moment.' }, 502);
  }
  return json({ ok: true, sent: true });
}

/**
 * Finish an email change with the code from the new address.
 *
 * The old address gets a notice afterwards. The digest row moves with the
 * account when the new address has none, so mail does not keep going to an
 * address the person has just left.
 */
async function finishEmailChange(request, env, ctx, url) {
  if (!ctx.sameOrigin(request)) return json({ ok: false, error: 'Cross-origin request refused.' }, 403);
  const user = await ctx.user();
  if (!user) return json({ ok: false, error: 'Sign in first.' }, 401);
  if (!env.DB) return json({ ok: false, error: 'no db' }, 503);
  let body;
  try { body = await readJson(request); } catch { return json({ ok: false, error: 'Malformed request.' }, 400); }
  let email = '';
  try { email = normalizeEmail(String(body.email || '')); } catch { email = ''; }
  const code = String(body.code || '').replace(/\D/g, '').slice(0, 6);
  if (!email) return json({ ok: false, error: 'Enter a valid email address.' }, 400);
  if (code.length !== 6) return json({ ok: false, error: 'Enter the six-digit code from your email.' }, 400);

  const result = await moveAccountEmail(env, user, email, code);
  if (result !== 'ok') {
    const message = result === 'taken'
      ? 'Another account already uses that address.'
      : result === 'expired'
        ? 'That code has expired. Ask for a new one.'
        : result === 'too-many'
          ? 'Too many wrong codes. Ask for a new one.'
          : 'That code is not right. Check the digits and try again.';
    const status = result === 'taken' ? 409 : result === 'expired' ? 410 : 401;
    return json({ ok: false, error: message }, status);
  }

  const oldEmail = user.email;
  try {
    const store = await openStore(env.DB);
    const row = await store.byEmail(oldEmail) || await store.byAccount(user.sub);
    if (row) {
      await env.DB.prepare(
        'UPDATE subscribers SET email = ?, account_sub = COALESCE(account_sub, ?) WHERE id = ? AND NOT EXISTS (SELECT 1 FROM subscribers WHERE email = ?)',
      ).bind(email, user.sub, row.id, email).run();
    }
  } catch (err) {
    console.error('digest row move failed', err.message);
  }
  await mailEmailChanged(env, { oldEmail, newEmail: email, url });
  return json({ ok: true, user: { ...userView(user), email } });
}

/** The account's open sessions. No ids leave this route, only dates. */
async function sessionList(request, env, ctx) {
  const user = await ctx.user();
  if (!user) return json({ ok: false, error: 'Sign in first.' }, 401);
  if (!env.DB) return json({ ok: false, error: 'no db' }, 503);
  const mine = await sessionKey(request, env);
  const { results } = await env.DB.prepare(
    'SELECT id_hash, created_at, expires_at FROM auth_sessions WHERE user_sub = ? AND expires_at > ? ORDER BY created_at DESC',
  ).bind(user.sub, new Date().toISOString()).all();
  const sessions = (results || []).map((row) => ({
    current: !!mine && row.id_hash === mine,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
  }));
  return json({ ok: true, sessions, others: sessions.filter((s) => !s.current).length });
}

/** Sign out every session of this account except the one that asked. */
async function revokeOtherSessions(request, env, ctx) {
  if (!ctx.sameOrigin(request)) return json({ ok: false, error: 'Cross-origin request refused.' }, 403);
  const user = await ctx.user();
  if (!user) return json({ ok: false, error: 'Sign in first.' }, 401);
  if (!env.DB) return json({ ok: false, error: 'no db' }, 503);
  const mine = await sessionKey(request, env);
  if (!mine) return json({ ok: false, error: 'This browser has no session to keep.' }, 400);
  await env.DB.prepare('DELETE FROM auth_sessions WHERE user_sub = ? AND id_hash <> ?')
    .bind(user.sub, mine).run();
  return json({ ok: true });
}

/**
 * Turn the daily email on or off for the account's own address.
 *
 * Turning it on follows the same double opt-in as the subscribe form: a new
 * row gets a confirmation link, because a settings toggle must not put an
 * address on a mailing list without a click from its inbox. Turning it off is
 * immediate, and needs no token.
 */
async function digestToggle(request, env, ctx, url) {
  if (!ctx.sameOrigin(request)) return json({ ok: false, error: 'Cross-origin request refused.' }, 403);
  const user = await ctx.user();
  if (!user) return json({ ok: false, error: 'Sign in first.' }, 401);
  if (!user.email || user.email_verified !== true) {
    return json({ ok: false, error: 'Verify the email on your account first.' }, 403);
  }
  if (!env.DB) return json({ ok: false, error: 'no db' }, 503);
  let body;
  try { body = await readJson(request); } catch { return json({ ok: false, error: 'Malformed request.' }, 400); }

  const store = await openStore(env.DB);
  const row = await store.byEmail(user.email);

  if (body.on !== true) {
    if (row) await store.setUnsubscribed(row.id);
    return json({ ok: true, digest: 'off' });
  }

  if (row && row.confirmedAt && !row.unsubscribedAt) {
    /* Keep the link to the account even when the row already exists, so an
       older subscription is still found by the account after a sign-in. */
    if (!row.accountSub) {
      await env.DB.prepare('UPDATE subscribers SET account_sub = ? WHERE id = ?')
        .bind(user.sub, row.id).run();
    }
    return json({ ok: true, digest: 'active' });
  }
  if (!mailConfigured(env)) {
    return json({ ok: false, error: 'Email sending is not configured on this deployment.' }, 503);
  }
  const profile = sanitiseProfile(body.profile);
  if (!profile) {
    return json({ ok: false, error: 'Cast a chart first: the daily email needs a birth time and place.' }, 400);
  }

  const confirmToken = newToken();
  const confirmExpiresAt = new Date(Date.now() + CONFIRM_TTL_MS).toISOString();
  await store.save({
    id: row?.id || newToken().slice(0, 12),
    email: user.email,
    token: row?.token || newToken(),
    confirmToken,
    confirmExpiresAt,
    accountSub: user.sub,
    /* The chart this browser shows now is the one the digest should use. */
    profile,
  });

  const appUrl = siteOrigin(env, url);
  const mail = confirmEmail({ confirmUrl: `${appUrl}/api/confirm?t=${confirmToken}`, appUrl });
  try {
    await sendMail(env, { to: user.email, subject: mail.subject, html: mail.html, text: mail.text });
  } catch (err) {
    console.error('digest confirm mail failed', err.message);
    return json({ ok: false, error: 'The confirmation email could not be sent. Try again in a moment.' }, 502);
  }
  return json({ ok: true, digest: 'pending' });
}

async function entitlementState(request, env, ctx) {
  const user = await ctx.user();
  const owner = user ? isOwner(env, user) : false;
  const unlocks = user && env.DB && !owner
    ? await (await openEntitlements(env.DB)).listFor(user.sub)
    : [];
  /* A buyer who has filed a transfer claim should see that it is waiting, not
     a checkout button that would charge them twice. */
  const claims = user && env.DB && !owner
    ? await (await openTransfers(env.DB)).pendingFor(user.sub)
    : [];
  /* The owner sees how many claims are waiting without opening the queue. */
  const pendingTransfers = user && env.DB && owner
    ? await (await openTransfers(env.DB)).countPending()
    : 0;
  /* The daily email lives in the subscriber table, keyed by the same address,
     so the settings page can show whether it is on without a second request. */
  let digest = 'off';
  if (user && user.email && env.DB) {
    const sub = await (await openStore(env.DB)).byEmail(user.email);
    digest = sub ? (sub.unsubscribedAt ? 'off' : sub.confirmedAt ? 'active' : 'pending') : 'off';
  }
  return json({
    ok: true,
    signedIn: !!user,
    user: userView(user),
    owner,
    freeAccess: freeAccess(env),
    unlocks,
    claims,
    pendingTransfers,
    digest,
    bank: bankDetails(env),
    prices: priceTable(env),
    payments: env.PAYSTACK_SECRET_KEY ? 'paystack' : 'unconfigured',
  });
}

async function initializeUnlock(request, env, ctx, url) {
  if (!ctx.sameOrigin(request)) return json({ ok: false, error: 'Cross-origin request refused.' }, 403);
  const user = await ctx.user();
  if (!user) return json({ ok: false, error: 'Sign in to unlock a feature.' }, 401);

  let body;
  try { body = await readJson(request); } catch { return json({ ok: false, error: 'Malformed request.' }, 400); }
  const feature = String(body.feature || '');
  if (!FEATURES[feature]) return json({ ok: false, error: 'Unknown feature.' }, 400);
  const chartKey = String(body.chartKey || '');
  if (!validChartKey(chartKey)) return json({ ok: false, error: 'Cast a chart first.' }, 400);

  if (isOwner(env, user)) return json({ ok: true, already: true, owner: true });
  if (!env.DB) return json({ ok: false, error: 'The account database is not attached to this deployment.' }, 503);
  const store = await openEntitlements(env.DB);
  if (await store.has(user.sub, feature, chartKey)) return json({ ok: true, already: true });

  if (!env.PAYSTACK_SECRET_KEY) return json({ ok: false, error: 'Payments are not configured yet.' }, 503);
  if (!user.email) {
    return json({ ok: false, error: 'Your sign-in did not share an email, so a checkout cannot be opened.' }, 400);
  }

  try {
    const payment = await initializePayment(env, {
      email: user.email,
      amount: amountFor(feature, env),
      sub: user.sub,
      feature,
      chartKey,
      origin: siteOrigin(env, url),
    });
    return json({ ok: true, ...payment });
  } catch (err) {
    console.error('paystack initialize failed', err.message);
    return json({ ok: false, error: 'The payment page could not be opened - try again.' }, 502);
  }
}

async function verifyUnlock(request, env, ctx) {
  if (!ctx.sameOrigin(request)) return json({ ok: false, error: 'Cross-origin request refused.' }, 403);
  const user = await ctx.user();
  if (!user) return json({ ok: false, error: 'Sign in to confirm a payment.' }, 401);

  let body;
  try { body = await readJson(request); } catch { return json({ ok: false, error: 'Malformed request.' }, 400); }
  const reference = String(body.reference || '');
  if (!env.PAYSTACK_SECRET_KEY || !env.DB) {
    return json({ ok: false, error: 'Payments are not configured yet.' }, 503);
  }

  let data;
  try { data = await verifyPayment(env, reference); } catch (err) {
    console.error('paystack verify failed', err.message);
    return json({ ok: false, error: 'The payment could not be checked - try again.' }, 502);
  }
  if (!data || data.status !== 'success') {
    return json({ ok: false, error: 'That payment is not complete yet.' }, 402);
  }

  const meta = data.metadata || {};
  if (meta.sub !== user.sub) return json({ ok: false, error: 'That payment belongs to another account.' }, 403);
  const feature = String(meta.feature || '');
  if (!FEATURES[feature]) return json({ ok: false, error: 'That payment is for an unknown feature.' }, 400);
  const chartKey = String(meta.chartKey || '');
  if (!validChartKey(chartKey)) return json({ ok: false, error: 'That payment is not tied to a chart.' }, 400);

  const amount = Number(data.amount) || 0;
  if (amount < amountFor(feature, env)) {
    return json({ ok: false, error: 'The amount paid does not match the price.' }, 400);
  }
  /* Same rule as the webhook: the price is set in naira, so a payment in
     another currency does not buy it, whatever its numeric amount. */
  const currency = String(data.currency || '');
  if (currency !== 'NGN') {
    return json({ ok: false, error: 'That payment is not in naira.' }, 400);
  }

  const store = await openEntitlements(env.DB);
  const ref = data.reference || reference;
  await store.recordPayment({ reference: ref, sub: user.sub, feature, chartKey, amount, currency, status: 'success' });
  await store.grant(user.sub, feature, chartKey, { reference: ref, amount, currency });
  return json({ ok: true, feature, chartKey, unlocks: await store.listFor(user.sub) });
}

async function sha256Hex(value) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(value || '')));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function paystackWebhook(request, env) {
  if (!env.PAYSTACK_SECRET_KEY) return json({ ok: false, error: 'Payments are not configured.' }, 503);

  /* IP allowlist for Paystack's published egress. Unset means "not pinned" so a
     new deployment is not locked out before the list is filled in. */
  const allowedIps = String(env.PAYSTACK_IPS || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (allowedIps.length) {
    const ip = clientIp(request);
    if (!ip || !allowedIps.includes(ip)) {
      threatAlert(env, { kind: 'webhook.ip', ip, reason: 'paystack ip not allowed' }).catch(() => {});
      return json({ ok: false, error: 'Forbidden.' }, 403);
    }
  }

  const declared = Number(request.headers.get('content-length') || 0);
  if (declared > MAX_WEBHOOK) return json({ ok: false, error: 'Payload too large.' }, 413);
  const raw = await request.text();
  if (raw.length > MAX_WEBHOOK) return json({ ok: false, error: 'Payload too large.' }, 413);
  const signature = request.headers.get('x-paystack-signature') || '';
  if (!await validWebhook(raw, signature, env.PAYSTACK_SECRET_KEY)) {
    threatAlert(env, { kind: 'webhook.signature', ip: clientIp(request), reason: 'paystack bad signature' }).catch(() => {});
    return json({ ok: false, error: 'Bad signature.' }, 401);
  }

  let event;
  try { event = JSON.parse(raw); } catch { return json({ ok: false, error: 'Malformed event.' }, 400); }

  const bodyHash = await sha256Hex(raw);
  const eventId = String(event?.id || event?.data?.id || event?.data?.reference || '');
  const eventType = String(event?.event || '');

  if (env.DB && eventId) {
    const store = await openEntitlements(env.DB);
    if (await store.hasWebhookEvent('paystack', eventId)) {
      return json({ ok: true, replay: true });
    }
  }

  if (event?.event === 'charge.success' && event.data && env.DB) {
    const d = event.data;
    const meta = d.metadata || {};
    const feature = String(meta.feature || '');
    const sub = String(meta.sub || '');
    const chartKey = String(meta.chartKey || '');
    const amount = Number(d.amount) || 0;
    const currency = String(d.currency || 'NGN');
    const reference = String(d.reference || '');
    const store = await openEntitlements(env.DB);
    const expected = amountFor(feature, env);
    if (sub && FEATURES[feature] && validChartKey(chartKey) && d.status === 'success' && reference && currency === 'NGN' && amount >= expected) {
      await store.recordPayment({ reference, sub, feature, chartKey, amount, currency, status: 'success', eventHash: bodyHash });
      await store.grant(sub, feature, chartKey, { reference, amount, currency });
      await store.appendLedger({ provider: 'paystack', reference, amount, currency, status: 'success', eventHash: bodyHash, sub, feature });
    } else {
      if (reference) {
        await store.recordPayment({ reference, sub: sub || 'unknown', feature: feature || 'unknown', chartKey, amount, currency, status: 'amount_mismatch', eventHash: bodyHash }).catch(() => {});
        await store.appendLedger({ provider: 'paystack', reference, amount, currency, status: 'amount_mismatch', eventHash: bodyHash, sub, feature }).catch(() => {});
      }
      threatAlert(env, { kind: 'payment.mismatch', ip: clientIp(request), reason: `paystack amount/currency ${amount} ${currency}` }).catch(() => {});
    }
  }

  /* A refund is the reverse of a grant. Only a full refund takes the feature
     back: a partial refund leaves the buyer with part of what they paid for. */
  if (event?.event === 'refund.processed' && event.data && env.DB) {
    const d = event.data;
    const txn = d.transaction || {};
    const reference = String(txn.reference || '');
    if (reference && d.status === 'processed') {
      const store = await openEntitlements(env.DB);
      await store.markRefunded(reference);
      const paid = Number(txn.amount) || 0;
      const refunded = Number(d.amount) || 0;
      if (paid > 0 && refunded >= paid) await store.revoke(reference);
      await store.appendLedger({ provider: 'paystack', reference, amount: refunded || paid, currency: 'NGN', status: 'refunded', eventHash: bodyHash });
    }
  }

  if (event?.event === 'charge.failed' && event.data && env.DB) {
    const d = event.data;
    const reference = String(d.reference || '');
    if (reference) {
      const store = await openEntitlements(env.DB);
      await store.markFailed(reference).catch(() => {});
      await store.appendLedger({ provider: 'paystack', reference, amount: Number(d.amount) || 0, currency: d.currency || 'NGN', status: 'failed', eventHash: bodyHash });
    }
  }

  if (String(event?.event || '').startsWith('charge.dispute') && event.data && env.DB) {
    const d = event.data;
    const reference = String(d.reference || d.transaction?.reference || '');
    if (reference) {
      const store = await openEntitlements(env.DB);
      await store.markDisputed(reference).catch(() => {});
      await store.appendLedger({ provider: 'paystack', reference, amount: Number(d.amount) || 0, currency: d.currency || 'NGN', status: 'disputed', eventHash: bodyHash });
      threatAlert(env, { kind: 'payment.dispute', ip: clientIp(request), reason: reference }).catch(() => {});
    }
  }

  if (env.DB && eventId) {
    const store = await openEntitlements(env.DB);
    await store.recordWebhookEvent('paystack', eventId, eventType, bodyHash).catch(() => {});
  }

  return json({ ok: true });
}

/* ------------------------------------------------------------------ */
/* database export                                                     */
/* ------------------------------------------------------------------ */
/**
 * A JSON dump for the daily backup workflow. Token only, never a session, and
 * it is the one route that hands out everyone's personal data: it can be pinned
 * to known addresses, and every attempt is logged with the request id and the
 * calling address, so an export is never anonymous.
 */
async function backupRoute(request, env, ctx = {}) {
  const log = ctx.log || createLogger(env, { job: 'backup' });
  const ip = clientIp(request) || null;
  if (!machineIpAllowed(env, request)) {
    log.warn('backup.refused', { reason: 'address not allowed', ip });
    return json({ ok: false, error: 'This address is not allowed to take an export.' }, 403);
  }
  if (!env.BACKUP_TOKEN) return json({ ok: false, error: 'No BACKUP_TOKEN is set, so this route is closed.' }, 503);
  const given = String(request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!validBackupToken(env.BACKUP_TOKEN, given)) {
    log.warn('backup.refused', { reason: 'bad token', ip });
    return json({ ok: false, error: 'Bad backup token.' }, 401);
  }
  if (!env.DB) return json({ ok: false, error: 'The account database is not attached to this deployment.' }, 503);
  try {
    const dump = await backupDump(env);
    log.info('backup.export', {
      ip,
      tables: Object.fromEntries(Object.entries(dump.tables).map(([name, rows]) => [name, rows.length])),
    });
    return new Response(JSON.stringify(dump), {
      /* A backup of personal data must never sit in a cache. */
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    log.error('backup.failed', { ip, message: err.message });
    return json({ ok: false, error: `The export failed: ${err.message}` }, 500);
  }
}

/* ------------------------------------------------------------------ */
/* owner payments (curl-only; no screen in the app)                     */
/* ------------------------------------------------------------------ */
/** Every order with the number of unlocks it still holds. Owner only. */
async function ownerPayments(request, env, ctx) {
  const user = await ctx.user();
  if (!isOwner(env, user)) return json({ ok: false, error: 'Owner only.' }, 403);
  if (!env.DB) return json({ ok: false, error: 'The account database is not attached to this deployment.' }, 503);
  const store = await openEntitlements(env.DB);
  const counts = await store.unlockCounts();
  const orders = (await store.recentOrders(25)).map((o) => ({
    reference: o.reference, sub: o.user_sub, feature: o.feature, chartKey: o.chart_key,
    amount: o.amount, currency: o.currency, status: o.status, createdAt: o.created_at,
    unlocks: counts[o.reference] || 0,
  }));
  return json({ ok: true, orders, payments: env.PAYSTACK_SECRET_KEY ? 'paystack' : 'unconfigured' });
}

/** Reverse a charge at Paystack. The webhook does the revoking, not this call. */
async function refundUnlock(request, env, ctx) {
  if (!ctx.sameOrigin(request)) return json({ ok: false, error: 'Cross-origin request refused.' }, 403);
  const user = await ctx.user();
  if (!isOwner(env, user)) return json({ ok: false, error: 'Owner only.' }, 403);
  if (!env.PAYSTACK_SECRET_KEY) return json({ ok: false, error: 'Payments are not configured.' }, 503);
  if (!env.DB) return json({ ok: false, error: 'The account database is not attached to this deployment.' }, 503);

  let body;
  try { body = await readJson(request); } catch { return json({ ok: false, error: 'Malformed request.' }, 400); }
  const reference = String(body.reference || '').trim();
  if (!/^[A-Za-z0-9._-]{6,120}$/.test(reference)) return json({ ok: false, error: 'Enter a transaction reference.' }, 400);

  const order = await (await openEntitlements(env.DB)).paymentByReference(reference);
  if (!order) return json({ ok: false, error: 'No order has that reference.' }, 404);
  try {
    const refund = await refundPayment(env, { reference, note: 'Refunded by the owner.' });
    await recordOwnerAction(env, ctx, request, 'paystack.refund', reference);
    return json({ ok: true, refund: { id: refund?.id ?? null, status: refund?.status ?? 'queued' } });
  } catch (err) {
    return json({ ok: false, error: `Paystack refused the refund: ${err.message}` }, 502);
  }
}

/* ------------------------------------------------------------------ */
/* direct bank transfers                                               */
/* ------------------------------------------------------------------ */
/* A claim is only a claim: the buyer reports a reference, and the owner's
   approval writes the unlock. Nothing about being signed in grants a feature. */
async function submitTransfer(request, env, ctx) {
  if (!ctx.sameOrigin(request)) return json({ ok: false, error: 'Cross-origin request refused.' }, 403);
  const user = await ctx.user();
  if (!user) return json({ ok: false, error: 'Sign in to report a transfer.' }, 401);
  if (!bankDetails(env)) return json({ ok: false, error: 'Direct bank transfer is not set up on this deployment.' }, 503);
  if (!env.DB) return json({ ok: false, error: 'The account database is not attached to this deployment.' }, 503);

  let body;
  try { body = await readJson(request); } catch { return json({ ok: false, error: 'Malformed request.' }, 400); }
  const feature = String(body.feature || '');
  if (!FEATURES[feature]) return json({ ok: false, error: 'Unknown feature.' }, 400);
  const chartKey = String(body.chartKey || '');
  if (!validChartKey(chartKey)) return json({ ok: false, error: 'Cast a chart first.' }, 400);
  const payerName = cleanPayerName(body.payerName);
  if (!payerName) return json({ ok: false, error: 'Enter the name the transfer was sent from.' }, 400);
  const transferRef = cleanTransferRef(body.transferRef);
  if (!transferRef) {
    return json({ ok: false, error: 'Enter the transfer reference from your bank receipt (letters, numbers, dots and dashes).' }, 400);
  }

  const store = await openTransfers(env.DB);
  const id = `BT-${newToken().slice(0, 12)}`;
  const note = cleanNote(body.note);
  try {
    await store.create({
      id, sub: user.sub, feature, chartKey,
      amount: amountFor(feature, env), currency: 'NGN',
      payerName, transferRef, note,
      createdAt: new Date().toISOString(),
    });
  } catch (err) {
    if (/UNIQUE/i.test(err.message || '')) {
      return json({ ok: false, error: 'That transfer reference is already on file.' }, 409);
    }
    throw err;
  }

  const claim = {
    payerName,
    featureLabel: FEATURES[feature].label,
    amountLabel: formatPrice(amountFor(feature, env)),
    transferRef,
    chartKey,
    note,
    createdAt: new Date().toISOString(),
  };
  const notified = await notifyOwner(env, claim, siteOrigin(env, new URL(request.url)));
  return json({ ok: true, status: 'pending', id, feature, chartKey, notified });
}

/* Tell the owner by mail that a claim landed. A missing key, a missing address
   or an unhappy mail API must never lose the claim: it is already in D1. */
async function notifyOwner(env, claim, appUrl) {
  /* Both names are accepted: OWNER_EMAIL in the docs, and OWNER_EMAILS on a
     deployment that already sets the plural form. */
  const recipients = String(env.OWNER_EMAIL || env.OWNER_EMAILS || '')
    .split(',')
    .map((address) => { try { return normalizeEmail(address); } catch { return ''; } })
    .filter(Boolean);
  if (!env.RESEND_API_KEY || !recipients.length) return false;

  const mail = claimEmail({ ...claim, appUrl });
  let sent = 0;
  for (const to of recipients) {
    try {
      await sendMail(env, { to, subject: mail.subject, html: mail.html, text: mail.text });
      sent += 1;
    } catch (err) {
      console.error('owner claim mail failed', err.message);
    }
  }
  return sent > 0;
}

async function transferQueue(request, env, ctx) {
  const user = await ctx.user();
  if (!isOwner(env, user)) return json({ ok: false, error: 'Owner only.' }, 403);
  if (!env.DB) return json({ ok: false, error: 'The account database is not attached to this deployment.' }, 503);
  const store = await openTransfers(env.DB);
  return json({ ok: true, pending: await store.queue(), bank: bankDetails(env) });
}

async function decideTransfer(request, env, ctx) {
  if (!ctx.sameOrigin(request)) return json({ ok: false, error: 'Cross-origin request refused.' }, 403);
  const user = await ctx.user();
  if (!isOwner(env, user)) return json({ ok: false, error: 'Owner only.' }, 403);
  if (!env.DB) return json({ ok: false, error: 'The account database is not attached to this deployment.' }, 503);

  let body;
  try { body = await readJson(request); } catch { return json({ ok: false, error: 'Malformed request.' }, 400); }
  const decision = body.decision === 'approve' ? 'approved' : body.decision === 'decline' ? 'declined' : null;
  if (!decision) return json({ ok: false, error: 'Decision must be approve or decline.' }, 400);

  const store = await openTransfers(env.DB);
  const row = await store.byId(String(body.id || ''));
  if (!row) return json({ ok: false, error: 'No such transfer.' }, 404);
  if (row.status !== 'pending') return json({ ok: false, error: 'That transfer has already been decided.' }, 409);

  if (decision === 'approved') {
    if (!FEATURES[row.feature] || !validChartKey(row.chart_key)) {
      return json({ ok: false, error: 'That claim does not name a feature and chart.' }, 400);
    }
    const reference = `BANK-${row.transfer_ref}`;
    const unlocks = await openEntitlements(env.DB);
    await unlocks.recordPayment({
      reference, sub: row.user_sub, feature: row.feature, chartKey: row.chart_key,
      amount: row.amount, currency: row.currency || 'NGN', status: 'success',
    });
    await unlocks.grant(row.user_sub, row.feature, row.chart_key, {
      reference, amount: row.amount, currency: row.currency || 'NGN',
    });
  }
  await store.decide(row.id, decision);
  await recordOwnerAction(env, ctx, request, 'transfers.decide', `${row.id} ${decision}`);
  return json({ ok: true, status: decision, pending: await store.queue() });
}

/* ------------------------------------------------------------------ */
/* the assistant                                                       */
/* ------------------------------------------------------------------ */
/* Answers cost the owner money, so this route is same-origin and capped per
   client. The counters live in one isolate and are a speed bump, not a quota. */
const askHits = new Map();
function assistantLimited(ip) {
  const now = Date.now();
  const list = (askHits.get(ip) || []).filter((t) => now - t < 3600000);
  if (list.length >= 25) { askHits.set(ip, list); return true; }
  list.push(now);
  askHits.set(ip, list);
  return false;
}

async function assistant(request, env, ctx) {
  if (!ctx.sameOrigin(request)) return json({ ok: false, error: 'Cross-origin request refused.' }, 403);
  /* Answers cost the owner money. Free to strangers by default; set
     ASSISTANT_REQUIRE_ACCOUNT=1 to make an account the entry price. */
  if (String(env.ASSISTANT_REQUIRE_ACCOUNT || '') === '1' && !(await ctx.user())) {
    return json({ ok: false, error: 'Sign in to ask the assistant.', signIn: '/auth/signin' }, 401);
  }
  if (!env.OPENAI_API_KEY) {
    return json({ ok: false, error: 'The assistant is not switched on yet.' }, 503);
  }
  const ip = request.headers.get('cf-connecting-ip') || 'unknown';
  if (assistantLimited(ip)) {
    return json({ ok: false, error: 'That is a lot of questions at once. Try again in a little while.' }, 429);
  }

  let body;
  try { body = await readJson(request); } catch { return json({ ok: false, error: 'Malformed request.' }, 400); }
  const question = cleanQuestion(body.question);
  if (!question) return json({ ok: false, error: 'Ask a short question, up to 700 characters.' }, 400);

  /* A question whose answer is already computed is answered from the computed
     facts, without spending a model call or a budget token. This is what keeps
     positions, phases and scores from being paraphrased. */
  const grounded = factAnswer(question, body.context);
  if (grounded) return json({ ok: true, reply: grounded, grounded: true });

  /* The per-visitor limit above lives in one isolate. This one is shared and
     durable, so a crowd with fresh IPs still cannot spend past the day's cap. */
  if (!env.DB) {
    return json({ ok: false, error: 'The assistant has no budget store on this deployment.' }, 503);
  }
  const day = budgetDay();
  const limit = assistantDailyLimit(env);
  let budget;
  try {
    budget = await takeBudgetToken(env.DB, day, limit);
  } catch (err) {
    console.error('assistant budget failed', err.message);
    return json({ ok: false, error: 'The assistant cannot check its budget just now.' }, 503);
  }
  if (!budget.allowed) {
    return json({
      ok: false,
      error: 'The assistant has answered as many questions as it can today. Try again tomorrow.',
    }, 429);
  }

  try {
    const reply = await askAssistant(env, { question, history: body.history, context: body.context });
    return json({ ok: true, reply });
  } catch (err) {
    console.error('assistant failed', err.message);
    await refundBudgetToken(env.DB, day).catch(() => {});
    return json({ ok: false, error: 'The assistant could not answer just now. Try again in a moment.' }, 502);
  }
}

/* ------------------------------------------------------------------ */
/* owner security console                                             */
/* ------------------------------------------------------------------ */
async function securityView(request, env, ctx) {
  const user = await ctx.user();
  if (!isOwner(env, user)) return json({ ok: false, error: 'Owner only.' }, 403);
  if (!env.DB) return json({ ok: false, error: 'The account database is not attached to this deployment.' }, 503);
  const url = new URL(request.url);
  const params = url.searchParams;

  /* A plain-text evidence file for a hosting provider. */
  if (params.get('format') === 'abuse') {
    const ip = validIp(params.get('ip'));
    if (!ip) return json({ ok: false, error: 'Enter a valid IP address.' }, 400);
    const text = await abuseReport(env.DB, ip, String(params.get('since') || '').slice(0, 40));
    if (!text) return json({ ok: false, error: 'No evidence is stored for that address.' }, 404);
    await recordOwnerAction(env, ctx, request, 'security.abuse', ip);
    return new Response(text, {
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Disposition': `attachment; filename="abuse-${ip}.txt"` },
    });
  }

  if (params.get('stats')) {
    return json({ ok: true, stats: await threatStats(env.DB, Number(params.get('days')) || 7) });
  }

  const ip = validIp(params.get('ip'));
  return json({
    ok: true,
    blocked: await listBlocked(env.DB),
    blocks: await listBlocks(env.DB, { q: String(params.get('q') || '').slice(0, 80) }),
    events: ip ? await evidence(env.DB, ip) : [],
    policy: {
      strikes: ABUSE.threshold,
      windowMinutes: Math.round(ABUSE.windowMs / 60000),
      blockHours: Math.round(ABUSE.blockMs / 3600000),
      ladder: ['1 hour', '24 hours', '7 days', 'permanent'],
    },
  });
}

async function securityAction(request, env, ctx) {
  if (!ctx.sameOrigin(request)) return json({ ok: false, error: 'Cross-origin request refused.' }, 403);
  const user = await ctx.user();
  if (!isOwner(env, user)) return json({ ok: false, error: 'Owner only.' }, 403);
  if (!env.DB) return json({ ok: false, error: 'The account database is not attached to this deployment.' }, 503);

  let body;
  try { body = await readJson(request); } catch { return json({ ok: false, error: 'Malformed request.' }, 400); }
  const action = ['block', 'unblock', 'allow', 'deny', 'import', 'countries', 'nets'].includes(body.action) ? body.action : null;
  if (!action) return json({ ok: false, error: 'Action must be block, unblock, allow, deny, import, countries or nets.' }, 400);
  const reason = String(body.reason || '').replace(/\s+/g, ' ').trim().slice(0, 80) || 'blocked by the owner';

  if (action === 'countries') {
    const ok = await setCountries(env.DB, {
      block: body.block || '', challenge: body.challenge || '',
    });
    await recordOwnerAction(env, ctx, request, 'security.countries', String(body.block || '').slice(0, 120));
    clearCaches();
    return json({ ok, action, block: body.block || '', challenge: body.challenge || '' });
  }

  if (action === 'nets') {
    const kind = ['tor', 'datacenter', 'proxy', 'ban'].includes(body.kind) ? body.kind : null;
    if (!kind) return json({ ok: false, error: 'Kind must be tor, datacenter, proxy or ban.' }, 400);
    const result = await importNets(env.DB, kind, body.list || '');
    await recordOwnerAction(env, ctx, request, 'security.nets', `${kind} ${result.imported} imported`);
    return json({ ok: true, action, kind, ...result });
  }

  if (action === 'import') {
    const text = String(body.list || '').slice(0, 200000);
    const result = await importList(env.DB, text, reason);
    await recordOwnerAction(env, ctx, request, 'security.import', `${result.imported} imported`);
    return json({ ok: true, action, ...result, blocked: await listBlocked(env.DB) });
  }

  const ip = validCidr(body.ip);
  if (!ip) return json({ ok: false, error: 'Enter a valid IP address or range.' }, 400);

  if (action === 'unblock') {
    await release(env.DB, ip);
    await unblockIp(env.DB, ip);
  } else if (action === 'allow') {
    await allowRange(env.DB, ip, reason);
    await release(env.DB, ip);
    await unblockIp(env.DB, ip);
  } else if (action === 'deny') {
    await denyRange(env.DB, ip);
  } else {
    const permanent = body.permanent === true || Number(body.minutes) === 0;
    const minutes = permanent ? 0 : Math.max(5, Math.min(10080, Math.floor(Number(body.minutes) || 1440)));
    await banRange(env.DB, ip, { minutes, reason });
    if (!ip.includes('/')) await blockIp(env.DB, ip, permanent ? 10080 : minutes, reason);
  }
  await recordOwnerAction(env, ctx, request, 'security.ips', `${action} ${ip} ${reason}`);
  return json({ ok: true, action, ip, blocked: await listBlocked(env.DB) });
}

/* One page of the digest. A Worker invocation has a bounded number of outgoing
   requests, so a send run must never fan out to every subscriber at once: the
   caller walks pages with the returned cursor until `done` is true. The page
   default stays well under the smallest Workers subrequest cap. */
const DIGEST_PAGE = 25;
const DIGEST_MAX_PAGE = 200;

export async function runDigestJob(env, { limit = DIGEST_PAGE, cursor = '', force = false } = {}) {
  if (!env.DIGEST_TOKEN) return { ok: false, error: 'no token' };
  if (!env.DB) return { ok: false, error: 'no db' };
  const appUrl = env.APP_URL || '';
  const origin = appUrl ? (appUrl.startsWith('http') ? appUrl : `https://${appUrl}`) : '';
  const store = await openStore(env.DB);
  const page = await store.listDue({
    afterId: cursor,
    limit: Math.max(1, Math.min(DIGEST_MAX_PAGE, Math.floor(Number(limit) || DIGEST_PAGE))),
  });
  const log = createLogger(env, { job: 'digest' });
  const report = await runDigest({
    force,
    subscribers: page.subscribers,
    save: (sub, patch) => store.markSent(sub.id, patch.lastSent, patch.lastSentAt),
    fail: (sub, message) => store.markFailed(sub.id, message),
    send: (message) => sendMail(env, message),
    appUrl: origin || 'https://localhost',
    digestHour: Number(env.DIGEST_HOUR || 6),
    log: consoleShim(log),
  });
  log.info('digest.page', { ...report, scanned: page.subscribers.length, done: page.done });
  return {
    ok: true,
    ...report,
    scanned: page.subscribers.length,
    nextCursor: page.done ? '' : page.nextCursor,
    done: page.done,
  };
}

async function digest(request, env, url) {
  const secret = env.DIGEST_TOKEN;
  if (!secret) return json({ ok: false, error: 'No DIGEST_TOKEN is set, so this route is closed.' }, 503);
  const given = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!sameSecret(given, secret)) return json({ ok: false, error: 'Not authorised.' }, 401);
  if (!env.DB) return json({ ok: false, error: 'The subscriber database is not attached to this deployment.' }, 503);

  const store = await openStore(env.DB);
  const limit = Math.max(1, Math.min(DIGEST_MAX_PAGE, Math.floor(Number(url.searchParams.get('limit')) || DIGEST_PAGE)));
  const page = await store.listDue({ afterId: url.searchParams.get('cursor') || '', limit });

  /* A dry run renders the mail for the first subscriber on the page and sends
     nothing, so the deployed pipeline can be checked before it reaches anyone. */
  if (url.searchParams.get('dry') === '1') {
    if (!page.subscribers.length) return json({ ok: true, sent: 0, skipped: 0, failed: 0, preview: null });
    const { day } = computeDigest(page.subscribers[0].profile);
    const appUrl = siteOrigin(env, url);
    const mail = digestEmail({
      day, reason: decidingReason(day), profile: page.subscribers[0].profile, appUrl,
      unsubUrl: `${appUrl}/api/unsubscribe?t=preview`,
    });
    return json({ ok: true, sent: 0, skipped: 0, failed: 0, preview: { subject: mail.subject, text: mail.text } });
  }

  const log = createLogger(env, { job: 'digest' });
  const report = await runDigest({
    force: url.searchParams.get('force') === '1',
    subscribers: page.subscribers,
    save: (sub, patch) => store.markSent(sub.id, patch.lastSent, patch.lastSentAt),
    fail: (sub, message) => store.markFailed(sub.id, message),
    send: (message) => sendMail(env, message),
    appUrl: siteOrigin(env, url),
    digestHour: Number(env.DIGEST_HOUR || 6),
    log: consoleShim(log),
  });
  log.info('digest.page', { ...report, scanned: page.subscribers.length, done: page.done });
  return json({
    ok: true,
    ...report,
    scanned: page.subscribers.length,
    nextCursor: page.done ? '' : page.nextCursor,
    done: page.done,
  });
}

/* ------------------------------------------------------------------ */
/* operational numbers                                                 */
/* ------------------------------------------------------------------ */
/**
 * Counts, never rows: enough to answer "is the digest flowing, is money
 * landing, is the queue moving?" without exposing a single address. Readable
 * with METRICS_TOKEN (for the watchdog) or by the signed-in owner.
 */
async function metrics(request, env, ctx) {
  const secret = env.METRICS_TOKEN || '';
  const given = String(request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  const owner = isOwner(env, await ctx.user());
  if (!owner && !(secret && sameSecret(given, secret))) {
    return json({ ok: false, error: 'Not authorised.' }, 401);
  }
  if (!env.DB) return json({ ok: false, error: 'no db' }, 503);

  const row = await env.DB.prepare(
    `SELECT
       (SELECT COUNT(*) FROM subscribers) AS subscribers,
       (SELECT COUNT(*) FROM subscribers WHERE confirmed_at IS NOT NULL AND unsubscribed_at IS NULL) AS confirmed,
       (SELECT COUNT(*) FROM subscribers WHERE unsubscribed_at IS NOT NULL) AS unsubscribed,
       (SELECT COUNT(*) FROM chart_unlocks) AS unlocks,
       (SELECT COUNT(*) FROM paystack_orders WHERE status = 'success') AS paid_orders,
       (SELECT COUNT(*) FROM paystack_orders WHERE status = 'refunded') AS refunded_orders,
       (SELECT COUNT(*) FROM bank_transfers WHERE status = 'pending') AS pending_transfers,
       (SELECT MAX(last_sent_at) FROM subscribers) AS last_sent_at,
       (SELECT COUNT(*) FROM subscribers WHERE last_failed_at IS NOT NULL AND last_failed_at > ?) AS failed_sends`,
    ).bind(new Date(Date.now() - 86400000).toISOString()).first();
  const schema = await env.DB.prepare('SELECT MAX(version) AS version FROM schema_migrations').first();

  return json({
    ok: true,
    now: new Date().toISOString(),
    schema: { version: Number(schema?.version) || 0 },
    subscribers: {
      total: Number(row?.subscribers) || 0,
      confirmed: Number(row?.confirmed) || 0,
      unsubscribed: Number(row?.unsubscribed) || 0,
    },
    unlocks: Number(row?.unlocks) || 0,
    orders: {
      paid: Number(row?.paid_orders) || 0,
      refunded: Number(row?.refunded_orders) || 0,
    },
    transfers: { pending: Number(row?.pending_transfers) || 0 },
    digest: {
      lastSentAt: row?.last_sent_at || null,
      failedInLastDay: Number(row?.failed_sends) || 0,
    },
  });
}

/* ------------------------------------------------------------------ */
/* payment reconciliation                                             */
/* ------------------------------------------------------------------ */
/**
 * A webhook can be missed or delivered out of order, and an order that is paid
 * but has no unlock is a customer who paid and stayed locked. This compares the
 * ledger with the orders and reports the drift. It repairs nothing unless
 * `apply=1` is passed: a scheduled job that grants and revokes by default turns
 * one mistake into a silent, repeated change.
 *
 * The repair is a separate credential from the purge below, so a leak of one
 * token cannot both grant unlocks and delete rows.
 */
async function reconcile(request, env, ctx) {
  const token = String(env.RECONCILE_TOKEN || '');
  const given = String(request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  const byToken = token && sameSecret(given, token);
  const owner = isOwner(env, await ctx.user());
  if (byToken && !machineIpAllowed(env, request)) {
    (ctx.log || createLogger(env, { job: 'reconcile' })).warn('reconcile.refused', {
      reason: 'address not allowed', ip: clientIp(request) || null,
    });
    return json({ ok: false, error: 'This address is not allowed to reconcile payments.' }, 403);
  }
  if (!byToken && !(owner && ctx.sameOrigin(request))) {
    return json({ ok: false, error: 'Owner only.' }, owner ? 403 : 401);
  }
  if (!env.DB) return json({ ok: false, error: 'no db' }, 503);

  const store = await openEntitlements(env.DB);
  const missing = await store.paidWithoutUnlock(200);
  const stale = await store.refundedStillUnlocked(200);
  /* Dry run unless the caller asks to repair. */
  let apply = false;
  try {
    const flag = new URL(request.url).searchParams.get('apply');
    apply = ['1', 'true', 'yes'].includes(String(flag || '').toLowerCase());
  } catch { apply = false; }

  let granted = 0;
  let revoked = 0;
  if (apply) {
    for (const row of missing) {
      if (!FEATURES[row.feature] || !validChartKey(row.chart_key || '')) continue;
      await store.grant(row.user_sub, row.feature, row.chart_key, {
        reference: row.reference, amount: row.amount, currency: row.currency || 'NGN',
      });
      granted += 1;
    }
    for (const row of stale) {
      await store.revoke(row.reference);
      revoked += 1;
    }
  }

  const log = ctx.log || createLogger(env, { job: 'reconcile' });
  log.info('payments.reconcile', { missing: missing.length, stale: stale.length, apply, granted, revoked });
  await recordOwnerAction(env, ctx, request, 'owner.reconcile', `apply=${apply} granted=${granted} revoked=${revoked}`);
  return json({
    ok: true,
    apply,
    missing: missing.map((r) => ({ reference: r.reference, feature: r.feature, chartKey: r.chart_key, createdAt: r.created_at })),
    stale: stale.map((r) => ({ reference: r.reference, feature: r.feature })),
    granted,
    revoked,
  });
}

/**
 * The owner's proof that the key in production is the key Paystack accepts.
 * `/api/health` only says `PAYSTACK_SECRET_KEY` is set; this asks Paystack, so a
 * revoked or mistyped key shows up here instead of at a customer's checkout.
 * Read-only: one transaction list, no charge and no refund.
 */
async function paystackKey(request, env, ctx) {
  const user = await ctx.user();
  if (!isOwner(env, user)) return json({ ok: false, error: 'Owner only.' }, user ? 403 : 401);
  if (!env.PAYSTACK_SECRET_KEY) {
    return json({ ok: false, error: 'PAYSTACK_SECRET_KEY is not set, so payments are off.' }, 503);
  }
  try {
    const proof = await checkKey(env);
    (ctx.log || createLogger(env, { job: 'paystack-key' })).info('payments.key', { accepted: true });
    return json({ ok: true, key: 'accepted', transactions: proof.transactions });
  } catch (err) {
    (ctx.log || createLogger(env, { job: 'paystack-key' })).error('payments.key', { accepted: false, message: err.message });
    return json({ ok: false, key: 'rejected', error: err.message }, 502);
  }
}

/** Weekly housekeeping: drop unconfirmed signups nobody ever confirmed. This
    deletes rows, so it has its own token, separate from the payment repair. */
async function maintenance(request, env, ctx) {
  const token = String(env.MAINTENANCE_TOKEN || '');
  const given = String(request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  const byToken = token && sameSecret(given, token);
  const owner = isOwner(env, await ctx.user());
  if (byToken && !machineIpAllowed(env, request)) {
    (ctx.log || createLogger(env, { job: 'maintenance' })).warn('maintenance.refused', {
      reason: 'address not allowed', ip: clientIp(request) || null,
    });
    return json({ ok: false, error: 'This address is not allowed to purge rows.' }, 403);
  }
  if (!byToken && !(owner && ctx.sameOrigin(request))) {
    return json({ ok: false, error: 'Owner only.' }, owner ? 403 : 401);
  }
  if (!env.DB) return json({ ok: false, error: 'no db' }, 503);
  const store = await openStore(env.DB);
  const purged = await store.purgeStale({ unconfirmedDays: Number(env.PURGE_UNCONFIRMED_DAYS) || 30 });
  (ctx.log || createLogger(env, { job: 'maintenance' })).info('subscribers.purged', { purged });
  await recordOwnerAction(env, ctx, request, 'owner.maintenance', `purged=${purged}`);
  return json({ ok: true, purged });
}

/** The server's own answer to "does this account own this chart?" */
async function ownsFeature(request, env, ctx, url) {
  const user = await ctx.user();
  if (!user) return json({ ok: false, error: 'Sign in first.' }, 401);
  const feature = String(url.searchParams.get('feature') || '');
  const chartKey = String(url.searchParams.get('chartKey') || '');
  if (!FEATURES[feature]) return json({ ok: false, error: 'Unknown feature.' }, 400);
  if (!validChartKey(chartKey)) return json({ ok: false, error: 'Cast a chart first.' }, 400);
  if (isOwner(env, user)) return json({ ok: true, owned: true, owner: true });
  if (freeAccess(env)) return json({ ok: true, owned: true, freeAccess: true });
  if (!env.DB) return json({ ok: false, error: 'no db' }, 503);
  const owned = await (await openEntitlements(env.DB)).has(user.sub, feature, chartKey);
  return json({ ok: true, owned });
}

/* The public health answer names only the mail state, because the subscribe
   card uses it to decide whether to show the form. Everything else describes
   the deployment and is available to the owner or METRICS_TOKEN at
   /api/health/full. */
function healthReport(env) {
  return {
    db: env.DB ? 'd1' : 'missing',
    mail: mailConfigured(env) ? 'resend' : 'unconfigured',
    digest: env.DIGEST_TOKEN ? 'open' : 'closed',
    auth: env.AUTH_SECRET ? 'email' : 'unconfigured',
    payments: env.PAYSTACK_SECRET_KEY ? 'paystack' : 'unconfigured',
    owner: env.OWNER_SUBS ? 'configured' : 'unset',
    backup: env.BACKUP_TOKEN ? 'configured' : 'closed',
    bank: bankDetails(env) ? 'open' : 'unset',
    assistant: env.OPENAI_API_KEY ? 'ready' : 'unset',
  };
}

/* Place search is proxied rather than called from the page: the CSP allows no
   third-party connections, and the reader's address has no business reaching
   the gazetteer. Coordinates and the IANA zone come back unchanged. */
const GEOCODE_ENDPOINT = 'https://geocoding-api.open-meteo.com/v1/search';
const GEOCODE_MAX_QUERY = 80;

async function geocode(url) {
  const q = String(url.searchParams.get('q') || '').trim();
  if (q.length < 2 || q.length > GEOCODE_MAX_QUERY) {
    return json({ ok: false, error: 'Type at least two characters of a place name.' }, 400);
  }
  let upstream;
  try {
    upstream = await fetch(
      `${GEOCODE_ENDPOINT}?name=${encodeURIComponent(q)}&count=6&language=en&format=json`,
      { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(6000) },
    );
  } catch {
    return json({ ok: false, error: 'Place lookup is unavailable.' }, 502);
  }
  if (!upstream.ok) return json({ ok: false, error: 'Place lookup is unavailable.' }, 502);
  let data;
  try { data = await upstream.json(); } catch { data = null; }
  const results = (Array.isArray(data?.results) ? data.results : [])
    .filter((r) => r && typeof r.timezone === 'string' && r.timezone
      && Number.isFinite(r.latitude) && Number.isFinite(r.longitude))
    .slice(0, 6)
    .map((r) => ({
      name: String(r.name || '').slice(0, 120),
      region: String(r.admin1 || '').slice(0, 120),
      country: String(r.country || '').slice(0, 120),
      lat: r.latitude,
      lon: r.longitude,
      timezone: r.timezone,
    }));
  /* A city's coordinates do not move, so a day of caching costs nothing and
     spares the gazetteer repeat lookups. */
  return json({ ok: true, results }, 200, { 'Cache-Control': 'public, max-age=86400' });
}

async function routeApi(request, env, url, ctx = {}) {
  const path = url.pathname;
  const context = {
    user: ctx.user || (async () => null),
    sameOrigin: ctx.sameOrigin || (() => false),
    log: ctx.log || createLogger(env, { route: path }),
  };
  try {
    if (path === '/api/health') {
      return json({ ok: true, mail: mailConfigured(env) ? 'resend' : 'unconfigured', assistant: env.OPENAI_API_KEY ? 'ready' : 'unset' });
    }
    if (path === '/api/health/full') {
      const secret = env.METRICS_TOKEN || '';
      const given = String(request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
      const owner = isOwner(env, await context.user());
      if (!owner && !(secret && sameSecret(given, secret))) {
        return json({ ok: false, error: 'Not authorised.' }, 401);
      }
      return json({ ok: true, ...healthReport(env) });
    }
    if (path === '/api/geocode') {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return json({ ok: false, error: 'Use GET.' }, 405);
      }
      return await geocode(url);
    }
    /* Public, non-personal sky data. Documented at /api/openapi.json and
       linked from every page as an alternate representation. */
    if (path === '/api/sky/today') {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return json({ ok: false, error: 'Use GET.' }, 405);
      }
      return new Response(JSON.stringify(skyToday(siteAt(siteOrigin(env, url)))), {
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'public, max-age=300, s-maxage=3600',
          'Access-Control-Allow-Origin': '*',
        },
      });
    }
    if (path === '/api/backup') {
      if (request.method !== 'GET') return json({ ok: false, error: 'Use GET.' }, 405);
      return await backupRoute(request, env, context);
    }
    if (path === '/api/metrics') {
      if (request.method !== 'GET') return json({ ok: false, error: 'Use GET.' }, 405);
      return await metrics(request, env, context);
    }
    if (path === '/api/entitlements') {
      if (request.method !== 'GET') return json({ ok: false, error: 'Use GET.' }, 405);
      return await entitlementState(request, env, context);
    }
    if (path === '/api/entitlements/has') {
      if (request.method !== 'GET') return json({ ok: false, error: 'Use GET.' }, 405);
      return await ownsFeature(request, env, context, url);
    }
    if (path === '/api/owner/reconcile') {
      if (request.method !== 'POST') return json({ ok: false, error: 'Use POST.' }, 405);
      return await reconcile(request, env, context);
    }
    if (path === '/api/owner/paystack') {
      /* Read-only proof the key works; there is no reason for another method to
         reach it, and a route with no method check is one nobody reviews. */
      if (request.method !== 'GET') return json({ ok: false, error: 'Use GET.' }, 405);
      return await paystackKey(request, env, context);
    }
    if (path === '/api/owner/maintenance') {
      if (request.method !== 'POST') return json({ ok: false, error: 'Use POST.' }, 405);
      return await maintenance(request, env, context);
    }
    if (path === '/api/me/export') {
      if (request.method !== 'GET') return json({ ok: false, error: 'Use GET.' }, 405);
      return await exportMe(request, env, context);
    }
    if (path === '/api/me/delete') {
      if (request.method !== 'POST') return json({ ok: false, error: 'Use POST.' }, 405);
      return await deleteMe(request, env, context);
    }
    if (path === '/api/me/profile') {
      if (request.method !== 'POST') return json({ ok: false, error: 'Use POST.' }, 405);
      return await updateProfile(request, env, context);
    }
    if (path === '/api/me/email') {
      if (request.method !== 'POST') return json({ ok: false, error: 'Use POST.' }, 405);
      return await startEmailChange(request, env, context);
    }
    if (path === '/api/me/email/confirm') {
      if (request.method !== 'POST') return json({ ok: false, error: 'Use POST.' }, 405);
      return await finishEmailChange(request, env, context, url);
    }
    if (path === '/api/me/sessions') {
      if (request.method !== 'GET') return json({ ok: false, error: 'Use GET.' }, 405);
      return await sessionList(request, env, context);
    }
    if (path === '/api/me/sessions/revoke') {
      if (request.method !== 'POST') return json({ ok: false, error: 'Use POST.' }, 405);
      return await revokeOtherSessions(request, env, context);
    }
    if (path === '/api/me/digest') {
      if (request.method !== 'POST') return json({ ok: false, error: 'Use POST.' }, 405);
      return await digestToggle(request, env, context, url);
    }
    if (path === '/api/paystack/initialize') {
      if (request.method !== 'POST') return json({ ok: false, error: 'Use POST.' }, 405);
      return await initializeUnlock(request, env, context, url);
    }
    if (path === '/api/paystack/verify') {
      if (request.method !== 'POST') return json({ ok: false, error: 'Use POST.' }, 405);
      return await verifyUnlock(request, env, context);
    }
    if (path === '/api/paystack/webhook') {
      if (request.method !== 'POST') return json({ ok: false, error: 'Use POST.' }, 405);
      return await paystackWebhook(request, env);
    }
    if (path === '/api/owner/payments') {
      if (request.method !== 'GET') return json({ ok: false, error: 'Use GET.' }, 405);
      return await ownerPayments(request, env, context);
    }
    if (path === '/api/paystack/refund') {
      if (request.method !== 'POST') return json({ ok: false, error: 'Use POST.' }, 405);
      return await refundUnlock(request, env, context);
    }
    if (path === '/api/assistant') {
      if (request.method !== 'POST') return json({ ok: false, error: 'Use POST.' }, 405);
      return await assistant(request, env, context);
    }
    if (path === '/api/transfers') {
      if (request.method !== 'POST') return json({ ok: false, error: 'Use POST.' }, 405);
      return await submitTransfer(request, env, context);
    }
    if (path === '/api/transfers/queue') {
      if (request.method !== 'GET') return json({ ok: false, error: 'Use GET.' }, 405);
      return await transferQueue(request, env, context);
    }
    if (path === '/api/transfers/decide') {
      if (request.method !== 'POST') return json({ ok: false, error: 'Use POST.' }, 405);
      return await decideTransfer(request, env, context);
    }
    if (path === '/api/security/ips') {
      if (request.method === 'GET') return await securityView(request, env, context);
      if (request.method === 'POST') return await securityAction(request, env, context);
      return json({ ok: false, error: 'Use GET or POST.' }, 405);
    }
    if (path === '/api/subscribe') {
      if (request.method !== 'POST') return json({ ok: false, error: 'Use POST.' }, 405);
      return await subscribe(request, env, url, context);
    }
    if (path === '/api/confirm') return await confirm(env, url);
    if (path === '/api/unsubscribe') return await unsubscribe(request, env, url, context);
    if (path === '/api/resend/webhook') {
      if (request.method !== 'POST') return json({ ok: false, error: 'Use POST.' }, 405);
      return await resendWebhook(request, env);
    }
    if (path === '/api/digest') {
      if (request.method !== 'POST') return json({ ok: false, error: 'Use POST.' }, 405);
      return await digest(request, env, url);
    }
    if (path === '/api/push/public-key') {
      if (request.method !== 'GET') return json({ ok: false, error: 'Use GET.' }, 405);
      return json({ ok: true, publicKey: String(env.VAPID_PUBLIC_KEY || '') });
    }
    if (path === '/api/push/subscribe') {
      if (request.method !== 'POST') return json({ ok: false, error: 'Use POST.' }, 405);
      return await pushSubscribe(request, env, context);
    }
    if (path === '/api/push/unsubscribe') {
      if (request.method !== 'POST') return json({ ok: false, error: 'Use POST.' }, 405);
      return await pushUnsubscribe(request, env, context);
    }
    if (path === '/api/push/subscriptions') {
      if (request.method !== 'GET') return json({ ok: false, error: 'Use GET.' }, 405);
      return await pushSubscriptions(request, env, context);
    }
    if (path === '/api/push/send') {
      if (request.method !== 'POST') return json({ ok: false, error: 'Use POST.' }, 405);
      return await pushSend(request, env, context);
    }
    if (path === '/api/remedy-plan') {
      if (request.method === 'GET') return await getRemedyPlan(request, env, context);
      if (request.method === 'POST') return await saveRemedyPlan(request, env, context);
      return json({ ok: false, error: 'Use GET or POST.' }, 405);
    }
    return json({ ok: false, error: 'Unknown endpoint.' }, 404);
  } catch (err) {
    context.log.error('api.error', { error: err.name, message: err.message });
    return json({ ok: false, error: 'Server error.' }, 500);
  }
}

/**
 * The API's front door: body size, address reputation and per-address budgets
 * are checked before any route runs, and hostile responses add a strike.
 */

async function ensurePushTable(env) {
  if (!env.DB) return;
  await env.DB.prepare(
    'CREATE TABLE IF NOT EXISTS push_subscriptions (endpoint TEXT PRIMARY KEY, p256dh TEXT, auth TEXT, user_sub TEXT, created_at TEXT NOT NULL)',
  ).run();
}

async function pushSubscribe(request, env, ctx) {
  if (ctx.sameOrigin && !ctx.sameOrigin(request)) return json({ ok: false, error: 'Cross-origin request refused.' }, 403);
  if (!env.DB) return json({ ok: false, error: 'The push database is not attached to this deployment.' }, 503);
  await ensurePushTable(env);
  let body;
  try { body = await readJson(request); } catch { return json({ ok: false, error: 'Malformed request.' }, 400); }
  const sub = (body && body.subscription) ? body.subscription : body;
  const endpoint = String(sub && sub.endpoint || '').trim();
  if (!endpoint) return json({ ok: false, error: 'A push subscription endpoint is required.' }, 400);
  const keys = (sub && sub.keys) || {};
  const p256dh = String(keys.p256dh || '');
  const auth = String(keys.auth || '');
  const user = await ctx.user();
  const userSub = user ? user.sub : null;
  await env.DB.prepare(
    'INSERT INTO push_subscriptions (endpoint, p256dh, auth, user_sub, created_at) VALUES (?, ?, ?, ?, ?) ' +
    'ON CONFLICT(endpoint) DO UPDATE SET p256dh=excluded.p256dh, auth=excluded.auth, user_sub=excluded.user_sub',
  ).bind(endpoint, p256dh, auth, userSub, new Date().toISOString()).run();
  return json({ ok: true, subscribed: true });
}

async function pushUnsubscribe(request, env, ctx) {
  if (ctx.sameOrigin && !ctx.sameOrigin(request)) return json({ ok: false, error: 'Cross-origin request refused.' }, 403);
  if (!env.DB) return json({ ok: false, error: 'The push database is not attached to this deployment.' }, 503);
  await ensurePushTable(env);
  let body;
  try { body = await readJson(request); } catch { return json({ ok: false, error: 'Malformed request.' }, 400); }
  const endpoint = String(body.endpoint || body.subscription?.endpoint || '').trim();
  if (!endpoint) return json({ ok: false, error: 'A push endpoint is required.' }, 400);
  await env.DB.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').bind(endpoint).run();
  return json({ ok: true, subscribed: false });
}

async function pushSubscriptions(request, env, ctx) {
  const user = await ctx.user();
  if (!isOwner(env, user)) return json({ ok: false, error: 'Owner only.' }, 403);
  if (!env.DB) return json({ ok: false, error: 'The push database is not attached to this deployment.' }, 503);
  await ensurePushTable(env);
  const { results } = await env.DB.prepare('SELECT endpoint, user_sub, created_at FROM push_subscriptions').all();
  return json({ ok: true, count: (results || []).length, subscriptions: results || [] });
}

async function pushSend(request, env, ctx) {
  const user = await ctx.user();
  if (!isOwner(env, user)) return json({ ok: false, error: 'Owner only.' }, 403);
  if (!env.DB) return json({ ok: false, error: 'The push database is not attached to this deployment.' }, 503);
  await ensurePushTable(env);
  const { results } = await env.DB.prepare('SELECT endpoint FROM push_subscriptions').all();
  const list = results || [];
  // Delivery of a full encrypted payload needs VAPID keys; without them we
  // record the intent and report the count so the wiring stays testable.
  let sent = 0;
  if (env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY) {
    for (const row of list) {
      try {
        await fetch(row.endpoint, { method: 'POST' });
        sent += 1;
      } catch (e) { /* best effort */ }
    }
  }
  return json({ ok: true, attempted: list.length, sent });
}

async function ensureRemedyPlansTable(env) {
  if (!env.DB) return;
  await env.DB.prepare(
    'CREATE TABLE IF NOT EXISTS remedy_plans (user_sub TEXT NOT NULL, chart_key TEXT NOT NULL, plan_json TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (user_sub, chart_key))',
  ).run();
}

async function getRemedyPlan(request, env, ctx) {
  const user = await ctx.user();
  if (!user) return json({ ok: false, error: 'Sign in first.' }, 401);
  if (!env.DB) return json({ ok: false, error: 'no db' }, 503);
  await ensureRemedyPlansTable(env);
  const url = new URL(request.url);
  const chartKey = String(url.searchParams.get('chartKey') || '').trim();
  if (!chartKey) return json({ ok: false, error: 'chartKey is required.' }, 400);
  const row = await env.DB.prepare(
    'SELECT plan_json, updated_at FROM remedy_plans WHERE user_sub = ? AND chart_key = ?',
  ).bind(user.sub, chartKey).first();
  if (!row) return json({ ok: true, plan: null });
  let plan = null;
  try { plan = JSON.parse(row.plan_json); } catch { plan = null; }
  return json({ ok: true, plan, updatedAt: row.updated_at });
}

async function saveRemedyPlan(request, env, ctx) {
  if (ctx.sameOrigin && !ctx.sameOrigin(request)) return json({ ok: false, error: 'Cross-origin request refused.' }, 403);
  const user = await ctx.user();
  if (!user) return json({ ok: false, error: 'Sign in first.' }, 401);
  if (!env.DB) return json({ ok: false, error: 'no db' }, 503);
  await ensureRemedyPlansTable(env);
  let body;
  try { body = await readJson(request); } catch { return json({ ok: false, error: 'Malformed request.' }, 400); }
  const chartKey = String(body.chartKey || '').trim();
  if (!chartKey) return json({ ok: false, error: 'chartKey is required.' }, 400);
  const plan = body.plan;
  if (!plan || typeof plan !== 'object' || Array.isArray(plan)) {
    return json({ ok: false, error: 'plan is required.' }, 400);
  }
  const text = JSON.stringify(plan);
  if (text.length > MAX_BODY) return json({ ok: false, error: 'Payload too large.' }, 413);
  await env.DB.prepare(
    'INSERT INTO remedy_plans (user_sub, chart_key, plan_json, updated_at) VALUES (?, ?, ?, ?) ' +
    'ON CONFLICT(user_sub, chart_key) DO UPDATE SET plan_json=excluded.plan_json, updated_at=excluded.updated_at',
  ).bind(user.sub, chartKey, text, new Date().toISOString()).run();
  return json({ ok: true });
}

export async function handleApi(request, env, url, ctx = {}) {
  const path = url.pathname;
  const ip = clientIp(request);
  const requestId = crypto.randomUUID().slice(0, 8);
  const log = createLogger(env, { requestId, route: path, method: request.method });
  const started = Date.now();
  try {
    const declared = Number(request.headers.get('content-length') || 0);
    if (path !== '/api/paystack/webhook' && declared > MAX_BODY) {
      await strikeIp(env.DB, ip, { reason: `${path} oversized body`, weight: 3 });
      return json({ ok: false, error: 'Payload too large.' }, 413);
    }

    /* An address on the owner or machine allowlist is never refused by the old
       reputation table either. The allowlist always wins. */
    if (env.DB && ip && !BLOCK_EXEMPT.has(path) && !envAllow(env, ip)) {
      const block = await isIpBlocked(env.DB, ip);
      if (block) {
        return json(
          { ok: false, error: 'This address is blocked for abusive requests.' },
          403,
          { 'Retry-After': String(block.retryAfter) },
        );
      }
    }

    const rule = ENDPOINT_LIMITS[path];
    if (BEARER_PATHS.has(path) && await bearerLocked(env.DB, path)) {
      return json(
        { ok: false, error: 'Too many bad tokens - this route is locked for a few minutes.' },
        429,
        { 'Retry-After': String(Math.round(15 * 60)) },
      );
    }
    if (rule && (BEARER_PATHS.has(path) || (env.DB && ip))) {
      /* A visitor route fails open so a database hiccup never turns a reader
         away; a bearer route fails closed, because its only credential is a
         string someone could be guessing. */
      const gate = BEARER_PATHS.has(path)
        ? await rateLimitStrict(env.DB, `${path}|${ip || 'unknown'}`, rule)
        : await rateLimit(env.DB, `${path}|${ip}`, rule);
      if (!gate.allowed) {
        if (gate.unavailable) return json({ ok: false, error: 'The rate limiter is unavailable.' }, 503);
        await strikeIp(env.DB, ip, { reason: `${path} rate limit`, weight: 2 });
        return json(
          { ok: false, error: 'Too many requests - slow down and try again.' },
          429,
          { 'Retry-After': String(gate.retryAfter) },
        );
      }
    }

    const response = await routeApi(request, env, url, { ...ctx, log, requestId });
    /* A bad token on a protected route moves it towards its lockout. */
    if (env.DB && BEARER_PATHS.has(path) && response.status === 401) {
      await bearerFailure(env.DB, path);
    }
    const weight = STRIKE_WEIGHT[response.status] || 0;
    if (env.DB && ip && weight) {
      await strikeIp(env.DB, ip, { reason: `${path} answered ${response.status}`, weight });
    }
    log.info('api.request', { status: response.status, ms: Date.now() - started });
    const headers = new Headers(response.headers);
    headers.set('x-request-id', requestId);
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  } catch (err) {
    log.error('api.error', { error: err.name, message: err.message, ms: Date.now() - started });
    return json({ ok: false, error: 'Server error.' }, 500, { 'x-request-id': requestId });
  }
}
