/**
 * Svix webhook signatures, as Resend sends them.
 *
 * A shared header secret proves only that someone knew the secret; a signature
 * proves the body came from Resend, was not altered in flight, and is fresh.
 * The scheme is HMAC-SHA256 over `${id}.${timestamp}.${body}`, keyed with the
 * base64 secret after the `whsec_` prefix, compared against any of the
 * space-separated `v1,<base64>` values in svix-signature.
 *
 * A timestamp older than the tolerance is refused, so a captured request cannot
 * be replayed later.
 */
export const SVIX_TOLERANCE_SECONDS = 300;

const encoder = new TextEncoder();

function base64ToBytes(text) {
  const binary = atob(String(text));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function bytesToBase64(bytes) {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

/** The signature for a body, exposed so tests (and a debug tool) can sign. */
export async function signSvix(secret, id, timestamp, body) {
  const raw = String(secret || '').replace(/^whsec_/, '');
  const key = await crypto.subtle.importKey(
    'raw', base64ToBytes(raw), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'],
  );
  const mac = await crypto.subtle.sign('HMAC', key, encoder.encode(`${id}.${timestamp}.${body}`));
  return bytesToBase64(new Uint8Array(mac));
}

/** True when the request carries a valid, fresh Svix signature. */
export async function validSvix(secret, headers, body, now = Date.now()) {
  if (!secret || !String(secret).startsWith('whsec_')) return false;
  const id = headers.get('svix-id');
  const timestamp = headers.get('svix-timestamp');
  const header = headers.get('svix-signature');
  if (!id || !timestamp || !header) return false;

  const seconds = Number(timestamp);
  if (!Number.isFinite(seconds)) return false;
  if (Math.abs(now / 1000 - seconds) > SVIX_TOLERANCE_SECONDS) return false;

  const expected = await signSvix(secret, id, timestamp, body);
  return header.split(' ').some((part) => {
    const [version, value] = part.split(',');
    if (version !== 'v1' || !value || value.length !== expected.length) return false;
    let diff = 0;
    for (let i = 0; i < value.length; i += 1) diff |= value.charCodeAt(i) ^ expected.charCodeAt(i);
    return diff === 0;
  });
}
