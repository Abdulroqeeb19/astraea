/**
 * Subscriber input rules.
 *
 * The local Node service and the deployed Worker both import this, so they can
 * never disagree about what a valid sign-up is. Everything arrives from a
 * browser and is treated as untrusted.
 */

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/**
 * A normalised address. Throws "Invalid email address" when the input is not
 * a usable address: non-strings, null/undefined, empty/whitespace-only text,
 * and anything without a single "@", a non-empty local part and a domain that
 * contains a dot are all rejected. Trim and lowercase happen first.
 */
export function normalizeEmail(raw) {
  if (typeof raw !== 'string') throw new Error('Invalid email address');
  const email = raw.trim().toLowerCase();
  if (!email || /\s/.test(email)) throw new Error('Invalid email address');
  const at = email.indexOf('@');
  if (at <= 0 || at !== email.lastIndexOf('@')) throw new Error('Invalid email address');
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  if (!local || !domain.includes('.')) throw new Error('Invalid email address');
  if (email.length > 254) throw new Error('Invalid email address');
  return email;
}

/** A normalised address, or '' when it is not one. */
export function cleanEmail(raw) {
  try {
    return normalizeEmail(raw);
  } catch {
    return '';
  }
}

/** The birth profile a subscriber's digest is built from, or null when it is unusable. */
export function sanitiseProfile(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const date = String(raw.date || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const lat = Number(raw.lat);
  const lon = Number(raw.lon);
  if (!Number.isFinite(lat) || Math.abs(lat) > 89.9) return null;
  if (!Number.isFinite(lon) || Math.abs(lon) > 180) return null;
  const offset = Number(raw.offset);
  return {
    name: String(raw.name || '').slice(0, 80),
    date,
    time: /^\d{2}:\d{2}$/.test(String(raw.time || '')) ? String(raw.time) : '12:00',
    lat, lon,
    offset: Number.isFinite(offset) ? Math.max(-12, Math.min(14, offset)) : 0,
    timezone: typeof raw.timezone === 'string' ? raw.timezone.slice(0, 64) : '',
    dayTimezone: typeof raw.dayTimezone === 'string' ? raw.dayTimezone.slice(0, 64) : '',
    place: String(raw.place || '').slice(0, 120),
    houseSystem: raw.houseSystem === 'whole' ? 'whole' : 'placidus',
  };
}
