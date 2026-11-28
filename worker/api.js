/**
 * The digest service, as a Worker.
 *
 * Production is a static bundle, so the subscribe form used to post into the
 * void. These routes give it somewhere to land: subscribers live in D1, mail
 * goes out through Resend, and the digest runs when an external scheduler calls
 * /api/digest with the deployment's DIGEST_TOKEN (Workers have no built-in cron
 * here, and the app must not need a second host just to send one email a day).
 */
import { cleanEmail, sanitiseProfile } from '../src/lib/subscriber.js';
import { confirmEmail, confirmPage, unsubscribePage, invalidPage, digestEmail } from './templates.js';
import { computeDigest, decidingReason, runDigest } from './digest.js';
import { openStore } from './store.js';
import { sendMail } from './mail.js';

const MAX_BODY = 16384;

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
});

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

/* The public origin for links we mail. A forwarded Host could point elsewhere,
   so an explicit APP_URL wins when the deployment sets one. */
const appOrigin = (env, url) => (env.APP_URL || url.origin).replace(/\/$/, '');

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

async function subscribe(request, env, url) {
  const ip = request.headers.get('cf-connecting-ip') || 'unknown';
  if (rateLimited(ip)) return json({ ok: false, error: 'Too many attempts - try again in an hour.' }, 429);
  if (!env.DB) return json({ ok: false, error: 'The subscriber database is not attached to this deployment.' }, 503);
  if (!env.RESEND_API_KEY) {
    return json({ ok: false, error: 'Email sending is not configured yet, so no confirmation can be sent.' }, 503);
  }

  let body;
  try { body = await readJson(request); } catch {
    return json({ ok: false, error: 'Malformed request.' }, 400);
  }

  const email = cleanEmail(body.email);
  if (!email) return json({ ok: false, error: 'That email address does not look right.' }, 400);

  const profile = sanitiseProfile(body.profile);
  if (!profile) {
    return json({ ok: false, error: 'Cast a chart first - the daily email needs a birth time and place.' }, 400);
  }

  const store = await openStore(env.DB);
  const existing = await store.byEmail(email);
  if (existing && existing.confirmedAt && !existing.unsubscribedAt) {
    return json({ ok: true, status: 'already' });
  }

  const token = existing?.token || newToken();
  const confirmToken = newToken();
  await store.save({
    id: existing?.id || newToken().slice(0, 12),
    email, token, confirmToken, profile,
  });

  const appUrl = appOrigin(env, url);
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

async function confirm(env, url) {
  const appUrl = appOrigin(env, url);
  const token = url.searchParams.get('t');
  if (!token || !env.DB) return htmlPage(invalidPage(appUrl), 400);
  const store = await openStore(env.DB);
  const row = await store.byConfirmToken(token);
  if (!row) return htmlPage(invalidPage(appUrl), 400);
  if (!row.confirmedAt) await store.setConfirmed(row.id);
  return htmlPage(confirmPage(appUrl));
}

async function unsubscribe(env, url) {
  const appUrl = appOrigin(env, url);
  const token = url.searchParams.get('t');
  if (!token || !env.DB) return htmlPage(invalidPage(appUrl), 400);
  const store = await openStore(env.DB);
  const row = await store.byToken(token);
  if (!row) return htmlPage(invalidPage(appUrl), 400);
  await store.setUnsubscribed(row.id);
  return htmlPage(unsubscribePage(appUrl));
}

async function digest(request, env, url) {
  const secret = env.DIGEST_TOKEN;
  if (!secret) return json({ ok: false, error: 'No DIGEST_TOKEN is set, so this route is closed.' }, 503);
  const given = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!sameSecret(given, secret)) return json({ ok: false, error: 'Not authorised.' }, 401);
  if (!env.DB) return json({ ok: false, error: 'The subscriber database is not attached to this deployment.' }, 503);

  const store = await openStore(env.DB);
  const subscribers = await store.listConfirmed();

  /* A dry run renders the mail for the first confirmed subscriber and sends
     nothing, so the deployed pipeline can be checked before it reaches anyone. */
  if (url.searchParams.get('dry') === '1') {
    if (!subscribers.length) return json({ ok: true, sent: 0, skipped: 0, failed: 0, preview: null });
    const { day } = computeDigest(subscribers[0].profile);
    const appUrl = appOrigin(env, url);
    const mail = digestEmail({
      day, reason: decidingReason(day), profile: subscribers[0].profile, appUrl,
      unsubUrl: `${appUrl}/api/unsubscribe?t=preview`,
    });
    return json({ ok: true, sent: 0, skipped: 0, failed: 0, preview: { subject: mail.subject, text: mail.text } });
  }

  const report = await runDigest({
    force: url.searchParams.get('force') === '1',
    subscribers,
    save: (sub, patch) => store.markSent(sub.id, patch.lastSent),
    send: (message) => sendMail(env, message),
    appUrl: appOrigin(env, url),
    digestHour: Number(env.DIGEST_HOUR || 6),
    log: console,
  });
  return json({ ok: true, ...report });
}

export async function handleApi(request, env, url) {
  const path = url.pathname;
  try {
    if (path === '/api/health') {
      return json({
        ok: true,
        db: env.DB ? 'd1' : 'missing',
        mail: env.RESEND_API_KEY ? 'resend' : 'unconfigured',
        digest: env.DIGEST_TOKEN ? 'open' : 'closed',
      });
    }
    if (path === '/api/subscribe') {
      if (request.method !== 'POST') return json({ ok: false, error: 'Use POST.' }, 405);
      return await subscribe(request, env, url);
    }
    if (path === '/api/confirm') return await confirm(env, url);
    if (path === '/api/unsubscribe') return await unsubscribe(env, url);
    if (path === '/api/digest') {
      if (request.method !== 'POST') return json({ ok: false, error: 'Use POST.' }, 405);
      return await digest(request, env, url);
    }
    return json({ ok: false, error: 'Unknown endpoint.' }, 404);
  } catch (err) {
    console.error('request failed', path, err.message);
    return json({ ok: false, error: 'Server error.' }, 500);
  }
}
