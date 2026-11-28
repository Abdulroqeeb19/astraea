/**
 * Chart share links.
 *
 * A birth profile is small enough to travel in the URL, so a chart can be
 * handed to someone else without an account or a server. The payload sits in
 * the hash as `#chart&c=<base64url>`: the hash never reaches a server and the
 * chart view reads it on boot.
 *
 * Everything here treats the token as untrusted. A link can be edited by hand,
 * so a decoded profile is rebuilt field by field with the same limits the birth
 * form and the subscribe API enforce.
 */
import { isValidZone } from './timezone.js';

/* `#chart&c=...`; the token is base64url, at most a few hundred characters. */
const TOKEN = /[#&]c=([A-Za-z0-9_-]{8,2000})/;
const MAX_TOKEN = 2000;

const round = (n, places = 4) => {
  const f = 10 ** places;
  return Math.round(n * f) / f;
};

function toBase64Url(text) {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(token) {
  const padded = token.replace(/-/g, '+').replace(/_/g, '/')
    + '='.repeat((4 - (token.length % 4)) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

/** The profile as a URL-safe token. Short keys keep the link readable. */
export function encodeShare(profile) {
  return toBase64Url(JSON.stringify({
    v: 1,
    n: String(profile.name ?? '').slice(0, 80),
    d: String(profile.date ?? ''),
    t: String(profile.time ?? '12:00').slice(0, 5),
    o: round(Number(profile.offset)),
    la: round(Number(profile.lat)),
    lo: round(Number(profile.lon)),
    p: String(profile.place ?? '').slice(0, 120),
    tz: String(profile.timezone ?? '').slice(0, 64),
    h: profile.houseSystem === 'whole' ? 'w' : 'p',
    u: !!profile.timeUnknown,
  }));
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

/** The token in a hash, decoded to a profile; null when the hash is not a share link. */
export function profileFromHash(hash) {
  const match = TOKEN.exec(String(hash || ''));
  if (!match || match[1].length > MAX_TOKEN) return null;
  try {
    return cleanProfile(JSON.parse(fromBase64Url(match[1])));
  } catch {
    return null;
  }
}

/** A full link pointing at the chart in `profile`. */
export function shareUrl(profile, href) {
  const base = String(href || '').split('#')[0];
  return `${base}#chart&c=${encodeShare(profile)}`;
}
