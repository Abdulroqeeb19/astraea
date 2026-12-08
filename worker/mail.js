/**
 * Mail through Resend from a Worker. A Worker has no filesystem, so unlike the
 * local service there is no outbox fallback: without a key the send is refused
 * and the API answers with a configuration error instead of pretending.
 *
 * Every call has a timeout, retries on 5xx/network with jittered backoff, and
 * an idempotency key so a retried send cannot double-deliver.
 */
const DEFAULT_TIMEOUT_MS = 15000;
const MAX_ATTEMPTS = 3;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function backoffMs(attempt) {
  // Exponential backoff with full jitter: 250ms, 500ms, 1000ms bases.
  const base = 250 * Math.pow(2, attempt);
  return Math.floor(Math.random() * base);
}

function isRetryable(status) {
  return status === 429 || status >= 500;
}

const PLACEHOLDER_FROM = /@(?:cosmoryth.example|example\.(?:com|org|net))>?\s*$/i;

/** The configured sender, or '' when it is missing or still an example. */
export function mailFrom(env) {
  const from = String(env?.MAIL_FROM || '').trim();
  return from && !PLACEHOLDER_FROM.test(from) ? from : '';
}

/** True only when a real key and a real sender are both configured. */
export function mailConfigured(env) {
  return !!env?.RESEND_API_KEY && !!mailFrom(env);
}

export async function sendMail(env, { to, subject, html, text, headers = {}, idempotencyKey } = {}) {
  const key = env.RESEND_API_KEY;
  if (!key) throw new Error('RESEND_API_KEY is not set on this deployment');
  const from = mailFrom(env);
  if (!from) throw new Error('MAIL_FROM is not set to a Resend-verified sender');

  const timeoutMs = Number(env.MAIL_TIMEOUT_MS) > 0 ? Number(env.MAIL_TIMEOUT_MS) : DEFAULT_TIMEOUT_MS;
  const idem = idempotencyKey || `cosmoryth-${crypto.randomUUID()}`;

  let lastError = null;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': idem,
          ...headers,
        },
        body: JSON.stringify({
          from,
          to: [to],
          subject,
          html,
          text,
          headers,
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);

      const body = await res.json().catch(() => ({}));
      if (res.ok) return { delivered: true, id: body.id, idempotencyKey: idem };

      const message = `resend rejected the send (${res.status}): ${body.message || 'no message'}`;
      if (!isRetryable(res.status) || attempt === MAX_ATTEMPTS - 1) {
        throw new Error(message);
      }
      lastError = new Error(message);
    } catch (err) {
      clearTimeout(timer);
      lastError = err.name === 'AbortError' ? new Error(`resend timed out after ${timeoutMs}ms`) : err;
      if (attempt === MAX_ATTEMPTS - 1) throw lastError;
    }
    await sleep(backoffMs(attempt));
  }
  throw lastError || new Error('resend send failed');
}