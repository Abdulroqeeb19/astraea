/**
 * Reading chart links made by older versions of the app.
 *
 * Sharing used to put the whole birth profile into the URL fragment as
 * `#chart&c=<base64url>`. The app no longer creates such links: a URL ends up in
 * browser history, in sync, in chat logs and in link previews, and base64 is
 * encoding, not secrecy. Sharing is now a PNG the reader saves from the chart
 * page (see chart-image.js).
 *
 * This decoder stays because people may already have sent one of those links,
 * and breaking them would be worse than reading them. It is read-only: nothing
 * here can build a link again.
 *
 * Everything here treats the token as untrusted. A link can be edited by hand,
 * so a decoded profile is rebuilt field by field with the same limits the birth
 * form and the subscribe API enforce.
 */
import { isValidZone } from './timezone.js';

/* `#chart&c=...`; the token is base64url, at most a few hundred characters. */
const TOKEN = /[#&]c=([A-Za-z0-9_-]{8,2000})/;
const MAX_TOKEN = 2000;

function fromBase64Url(token) {
  const padded = token.replace(/-/g, '+').replace(/_/g, '/')
    + '='.repeat((4 - (token.length % 4)) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

/** A decoded token turned back into a profile, or null if it is not one. */
function cleanProfile(raw) {
  if (!raw || typeof raw !== 'object' || raw.v !== 1) return null;

  const date = typeof raw.d === 'string' ? raw.d : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const [y, m, d] = date.split('-').map(Number);
  const probe = new Date(Date.UTC(y, m - 1, d));
  if (y < 1000 || y > 2999) return null;
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== m - 1 || probe.getUTCDate() !== d) return null;

  const offset = Number(raw.o);
  const lat = Number(raw.la);
  const lon = Number(raw.lo);
  if (!Number.isFinite(offset) || offset < -12 || offset > 14) return null;
  if (!Number.isFinite(lat) || Math.abs(lat) > 89.9) return null;
  if (!Number.isFinite(lon) || Math.abs(lon) > 180) return null;

  const time = typeof raw.t === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(raw.t) ? raw.t : '12:00';
  const timeUnknown = raw.u === true;
  const name = typeof raw.n === 'string' ? raw.n.slice(0, 80).trim() : '';
  const timezone = typeof raw.tz === 'string' && isValidZone(raw.tz) ? raw.tz : '';

  return {
    name: name || 'Unnamed',
    date,
    time: timeUnknown ? '12:00' : time,
    offset,
    lat,
    lon,
    place: typeof raw.p === 'string' ? raw.p.slice(0, 120) : '',
    timezone,
    houseSystem: raw.h === 'w' ? 'whole' : 'placidus',
    timeUnknown,
    // The reader did not enter this chart, so the sample-chart prompt is wrong.
    sample: false,
  };
}

/** The token in a hash, decoded to a profile; null when the hash is not a legacy link. */
export function profileFromHash(hash) {
  const match = TOKEN.exec(String(hash || ''));
  if (!match || match[1].length > MAX_TOKEN) return null;
  try {
    return cleanProfile(JSON.parse(fromBase64Url(match[1])));
  } catch {
    return null;
  }
}
