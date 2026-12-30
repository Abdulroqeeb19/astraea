import { SIGNS } from '../data/content.js';
import { inSignParts, norm360, deltaTSeconds } from '../astro/astronomy.js';
import { ACCURACY } from '../data/accuracy.js';
import { instantStamp } from '../astro/lunar.js';
import { dayZone } from './timezone.js';

export const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const pad = (n) => String(n).padStart(2, '0');
export const fmtOffset = (o) => `UTC${o >= 0 ? '+' : '-'}${pad(Math.floor(Math.abs(o)))}:${pad(Math.round((Math.abs(o) % 1) * 60))}`;
export const fmtLong = (v, pos, neg) => `${Math.abs(v).toFixed(2)}° ${v >= 0 ? pos : neg}`;
export const signNameOf = (lon) => SIGNS[Math.floor(norm360(lon) / 30)].name;
export const signGlyphOf = (lon) => SIGNS[Math.floor(norm360(lon) / 30)].glyph;
export const degOf = (lon) => {
  const p = inSignParts(lon);
  return `${p.deg}°${pad(p.min)}'`;
};
export const placeLabel = (p) => (p.place ? `${p.place} | ${fmtLong(p.lat, 'N', 'S')} ${fmtLong(p.lon, 'E', 'W')}` : `${fmtLong(p.lat, 'N', 'S')} ${fmtLong(p.lon, 'E', 'W')}`);

export function localNow(offset, now = new Date()) {
  const t = new Date(now.getTime() + offset * 3600 * 1000);
  return new Date(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate(), 12, 0, 0);
}

export const localStamp = (date, offset) => date
  ? new Date(date.getTime() + offset * 3600000).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })
  : '';

export function birthUTC(profile) {
  const [y, m, d] = profile.date.split('-').map(Number);
  const [hh, mm] = (profile.time || '12:00').split(':').map(Number);
  return new Date(Date.UTC(y, m - 1, d, hh || 0, mm || 0) - profile.offset * 3600 * 1000);
}

export function prettyBirth(profile) {
  const [y, m, d] = profile.date.split('-').map(Number);
  // MONTHS not imported; inline
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  return `${d} ${MONTHS[m - 1]} ${y} | ${profile.time} | ${fmtOffset(profile.offset)}`;
}

export function ageAt(profile, now) {
  const [y, m, d] = profile.date.split('-').map(Number);
  let age = now.getFullYear() - y;
  if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) age -= 1;
  return age;
}

export function chartFactsText(profile, natal) {
  const dateUTC = birthUTC(profile);
  const zone = profile.timezone || dayZone(profile) || 'not set';
  const lines = [
    `Birth instant: ${instantStamp(dateUTC)}`,
    `Local clock: ${profile.time || '12:00'} on ${profile.date} at UTC${Number(profile.offset) >= 0 ? '+' : ''}${Number(profile.offset)}`,
    `Coordinates: ${Math.abs(Number(profile.lat)).toFixed(4)}° ${Number(profile.lat) >= 0 ? 'N' : 'S'}, ${Math.abs(Number(profile.lon)).toFixed(4)}° ${Number(profile.lon) >= 0 ? 'E' : 'W'}`,
    `Place: ${profile.place || 'not set'}`,
    `Timezone rule: ${zone} (IANA timezone database through the browser Intl API)`,
    `House system: ${natal.houseSystem === 'whole' ? 'whole sign' : 'Placidus, with Porphyry fallback above the polar circle'}${natal.approx ? '. Birth time unknown, cast for 12:00 local; the angles and houses are approximate' : ''}`,
    `Rulership: traditional seven-planet rulers (modern outer-planet rulers shown alongside in the house table)`,
    `Delta T: ${deltaTSeconds(dateUTC).toFixed(1)} s`,
    `Ephemeris: ${ACCURACY.library.name} ${ACCURACY.library.version} (VSOP87 planetary series)`,
    `Zodiac: tropical, apparent geocentric ecliptic longitude of date`,
    `Nodes: mean lunar nodes. Lilith: mean Black Moon Lilith (not scored, shown for reference only)`,
    `Orbs: conjunction 8° (10° for lights), opposition 8° (9°), trine 7° (8°), square 7° (8°), sextile 5° (6°); minor aspects 2-3°`,
    `Geocoder: place search with timezone lookup; coordinates and offset shown above`,
    `Computed timestamp: ${dateUTC.toISOString()}`,
  ];
  if (natal.moonWindow && natal.moonWindow.ambiguous) {
    lines.push(`Moon sign window: could be ${natal.moonWindow.signs.map((i) => SIGNS[i].name).join(' or ')}`);
  }
  return lines.join('\n');
}
