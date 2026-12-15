/**
 * The Paystack side of a one-time unlock.
 *
 * The browser is sent to a hosted authorization page; the server creates the
 * transaction, and only the server's verify call or a signed webhook can grant
 * the feature. The client never tells us what it bought.
 *
 * Every call has a timeout and retries on 5xx/network with jittered backoff.
 */
const BASE = 'https://api.paystack.co';
const DEFAULT_TIMEOUT_MS = 15000;
const MAX_ATTEMPTS = 3;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function backoffMs(attempt) {
  const base = 250 * Math.pow(2, attempt);
  return Math.floor(Math.random() * base);
}

function isRetryable(status) {
  return status === 429 || status >= 500;
}

async function call(env, path, init = {}) {
  const timeoutMs = Number(env.PAYSTACK_TIMEOUT_MS) > 0 ? Number(env.PAYSTACK_TIMEOUT_MS) : DEFAULT_TIMEOUT_MS;
  let lastError = null;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`${BASE}${path}`, {
        ...init,
        headers: {
          Authorization: `Bearer ${env.PAYSTACK_SECRET_KEY}`,
          'Content-Type': 'application/json',
          ...(init.headers || {}),
        },
        signal: controller.signal,
      });
      clearTimeout(timer);
      const body = await res.json().catch(() => null);
      if (res.ok && body?.status) return body.data;
      const message = body?.message || `Paystack answered ${res.status}`;
      if (!isRetryable(res.status) || attempt === MAX_ATTEMPTS - 1) {
        throw new Error(message);
      }
      lastError = new Error(message);
    } catch (err) {
      clearTimeout(timer);
      lastError = err.name === 'AbortError' ? new Error(`Paystack timed out after ${timeoutMs}ms`) : err;
      if (attempt === MAX_ATTEMPTS - 1) throw lastError;
    }
    await sleep(backoffMs(attempt));
  }
  throw lastError || new Error('Paystack call failed');
}

/* Paystack opens its own transfer and USSD screens alongside cards, so a buyer
   without a card can pay from a Nigerian (or Ghanaian, Kenyan, South African)
   bank account and the money settles into the deployment's bank. A deployment
   can narrow or extend the list with PAYSTACK_CHANNELS=card,bank_transfer. */
const DEFAULT_CHANNELS = ['card', 'bank_transfer', 'ussd'];

function channels(env) {
  const list = String(env.PAYSTACK_CHANNELS || '')
    .split(',')
    .map((c) => c.trim().toLowerCase())
    .filter((c) => /^[a-z_]+$/.test(c));
  return list.length ? list : DEFAULT_CHANNELS;
}

/** Create a hosted checkout and return its URL and our reference. */
export async function initializePayment(env, { email, amount, sub, feature, chartKey, origin }) {
  const reference = `COSMORYTH-${feature}-${crypto.randomUUID()}`;
  /* Paystack needs an absolute address to hand the browser back to, so the
     return URL is the deployment's public origin (APP_URL) and never a relative
     path. With no origin at all the field is left out and Paystack uses its
     dashboard default. */
  const callbackUrl = origin ? `${String(origin).replace(/\/$/, '')}/?paid=1` : '';
  const data = await call(env, '/transaction/initialize', {
    method: 'POST',
    body: JSON.stringify({
      email,
      amount,
      currency: 'NGN',
      reference,
      channels: channels(env),
      ...(callbackUrl ? { callback_url: callbackUrl } : {}),
      metadata: { sub, feature, chartKey },
    }),
  });
  return { authorizationUrl: data.authorization_url, reference: data.reference || reference };
}

/** Ask Paystack what a reference actually is. */
export async function verifyPayment(env, reference) {
  const clean = String(reference || '').trim();
  if (!/^[A-Za-z0-9._-]{6,120}$/.test(clean)) return null;
  const data = await call(env, `/transaction/verify/${encodeURIComponent(clean)}`);
  return data;
}

/**
 * Prove the configured secret key is one Paystack accepts, without moving money.
 * Paystack has no "who am I" call, so this asks for the newest transaction: an
 * empty list is still a working key, while a revoked or mistyped key answers 401
 * and `call` throws before anything is charged.
 */
export async function checkKey(env) {
  const data = await call(env, '/transaction?perPage=1');
  return { transactions: Array.isArray(data) ? data.length : 0 };
}

/**
 * Ask Paystack to reverse a charge. No amount means the whole transaction, which
 * is what the owner console uses; a partial amount refunds only that much.
 */
export async function refundPayment(env, { reference, amount, note }) {
  const body = {
    transaction: String(reference),
    ...(Number(amount) > 0 ? { amount: Math.round(Number(amount)) } : {}),
    ...(note ? { merchant_note: String(note).slice(0, 200) } : {}),
  };
  return await call(env, '/refund', { method: 'POST', body: JSON.stringify(body) });
}

/** HMAC-SHA512 of the raw request body, as Paystack signs webhooks. */
export async function paystackSignature(rawBody, secret) {
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-512' }, false, ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(rawBody));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function validWebhook(rawBody, signature, secret) {
  if (!signature || !secret) return false;
  const expected = await paystackSignature(rawBody, secret);
  if (expected.length !== signature.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i += 1) diff |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  return diff === 0;
}