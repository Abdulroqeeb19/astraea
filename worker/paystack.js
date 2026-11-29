/**
 * The Paystack side of a one-time unlock.
 *
 * The browser is sent to a hosted authorization page; the server creates the
 * transaction, and only the server's verify call or a signed webhook can grant
 * the feature. The client never tells us what it bought.
 */

const BASE = 'https://api.paystack.co';

async function call(env, path, init = {}) {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${env.PAYSTACK_SECRET_KEY}`,
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.status) {
    const message = body?.message || `Paystack answered ${res.status}`;
    throw new Error(message);
  }
  return body.data;
}

/** Create a hosted checkout and return its URL and our reference. */
export async function initializePayment(env, { email, amount, sub, feature, chartKey }) {
  const reference = `ASTRAEA-${feature}-${crypto.randomUUID()}`;
  const data = await call(env, '/transaction/initialize', {
    method: 'POST',
    body: JSON.stringify({
      email,
      amount,
      currency: 'NGN',
      reference,
      callback_url: `${String(env.APP_ORIGIN || '').replace(/\/$/, '')}/?paid=1`,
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
