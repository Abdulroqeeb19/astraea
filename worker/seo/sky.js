/**
 * The computed sky the public pages are built from.
 *
 * Every number here comes from the same astronomy-engine code the app runs in
 * the browser, so a horoscope page and the app cannot disagree. Results are
 * memoised per UTC day inside the isolate: a popular page costs one computation
 * and then a map lookup.
 */
import {
  positionsAt, moonPhase, signIndex, norm360, inSignParts, searchMoonPhase, nextEclipses,
  nextMoonIngress,
} from '../../src/astro/astronomy.js';
import { SIGNS } from '../../src/data/content.js';

export const BODY_LIST = [
  'Sun', 'Moon', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Pluto',
];

const cache = new Map();
const keep = (key, value, max = 6) => {
  cache.set(key, value);
  if (cache.size > max) cache.delete(cache.keys().next().value);
  return value;
};

export const isoDay = (d) => d.toISOString().slice(0, 10);
export const pad = (n) => String(n).padStart(2, '0');

/** The angle inside its sign, e.g. 17 deg 24 min. */
export function degreeLabel(lon) {
  const p = inSignParts(lon);
  return `${p.deg}\u00b0${pad(p.min)}'`;
}

export function signOf(lon) {
  return SIGNS[signIndex(lon)];
}

const PHASES = [
  'New Moon', 'Waxing crescent', 'First quarter', 'Waxing gibbous',
  'Full Moon', 'Waning gibbous', 'Last quarter', 'Waning crescent',
];

/** Phase name from the Sun to Moon angle, 45 degree buckets centred on exact. */
export function phaseName(angle) {
  return PHASES[Math.floor((((norm360(angle) + 22.5) % 360)) / 45)];
}

/**
 * One snapshot of the sky for a UTC day, computed at 12:00 UTC.
 * `now` is only used to pick the day, so every visitor sees a stable page and
 * the edge cache and sitemap lastmod agree with the content.
 */
export function snapshot(now = new Date()) {
  const day = isoDay(now);
  const hit = cache.get(`sky:${day}`);
  if (hit) return hit;

  const at = new Date(`${day}T12:00:00Z`);
  const pos = positionsAt(at, BODY_LIST);
  const phase = moonPhase(at);
  const ingress = nextMoonIngress(at);
  const value = {
    day,
    at,
    pos,
    phaseAngle: phase.angle,
    illumination: phase.illumination,
    phaseName: phaseName(phase.angle),
    moonSign: signIndex(pos.Moon.lon),
    sunSign: signIndex(pos.Sun.lon),
    retro: BODY_LIST.filter((b) => pos[b].retro),
    ingress,
  };
  return keep(`sky:${day}`, value);
}

/** Whole-sign house of `lon` counted from `sign`, 1 to 12. */
export function solarHouse(lon, sign) {
  return ((signIndex(lon) - sign + 12) % 12) + 1;
}

/**
 * Seven days starting today, each with the Moon's sign, phase and the day's
 * planetary longitudes. One ephemeris pass per day, memoised per week.
 */
export function week(now = new Date()) {
  const today = snapshot(now);
  const key = `week:${today.day}`;
  const hit = cache.get(key);
  if (hit) return hit;

  const start = new Date(`${today.day}T12:00:00Z`);
  const days = [];
  for (let i = 0; i < 7; i += 1) {
    const at = new Date(start.getTime() + i * 86400000);
    const pos = i === 0 ? today.pos : positionsAt(at, BODY_LIST);
    const ph = moonPhase(at);
    days.push({
      at,
      iso: isoDay(at),
      weekday: at.toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' }),
      short: at.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }),
      pos,
      moonSign: signIndex(pos.Moon.lon),
      phaseName: phaseName(ph.angle),
      illumination: ph.illumination,
    });
  }
  return keep(key, days, 4);
}

/** The calendar month that contains `now`, day by day. */
export function monthOf(now = new Date()) {
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  const key = `month:${y}-${pad(m + 1)}`;
  const hit = cache.get(key);
  if (hit) return hit;

  const days = [];
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  for (let d = 1; d <= last; d += 1) {
    const at = new Date(Date.UTC(y, m, d, 12));
    const pos = positionsAt(at, BODY_LIST);
    const ph = moonPhase(at);
    days.push({
      at,
      iso: isoDay(at),
      day: d,
      pos,
      moonSign: signIndex(pos.Moon.lon),
      sunSign: signIndex(pos.Sun.lon),
      phaseName: phaseName(ph.angle),
      illumination: ph.illumination,
      retro: BODY_LIST.filter((b) => pos[b].retro),
    });
  }

  /* The two lunations inside the month, computed from the phase search. */
  const lunations = [];
  const from = new Date(Date.UTC(y, m, 1, 0));
  for (const target of [0, 180]) {
    let t = searchMoonPhase(target, from, last + 3);
    while (t && t.getUTCMonth() === m && t.getUTCFullYear() === y) {
      lunations.push({
        kind: target === 0 ? 'New Moon' : 'Full Moon',
        at: t,
        sign: signIndex(positionsAt(t, ['Moon']).Moon.lon),
      });
      t = searchMoonPhase(target, new Date(t.getTime() + 86400000), 40);
    }
  }
  lunations.sort((a, b) => a.at - b.at);

  const eclipses = nextEclipses(from, 2).filter((e) => {
    const d = e.peak ? e.peak.date : e.when;
    return d && d.getUTCMonth() === m && d.getUTCFullYear() === y;
  });

  return keep(key, { y, m, days, lunations, eclipses }, 3);
}

/**
 * Station dates over the next `days` days: the points where a planet's daily
 * motion changes sign. Computed by sampling one value per day and bisecting the
 * day a flip happens, so the printed date is accurate to the day.
 *
 * Memoised per start day, because the scan is the most expensive computation on
 * the site and it only changes once a day.
 */
export function stations(now = new Date(), days = 150) {
  const key = `stations:${isoDay(now)}:${days}`;
  const hit = cache.get(key);
  if (hit) return hit;

  const bodies = ['Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Pluto'];
  const start = new Date(`${isoDay(now)}T00:00:00Z`);
  const speedOn = (body, at) => positionsAt(at, [body])[body].speed;
  const out = [];

  for (const body of bodies) {
    let prev = speedOn(body, start);
    for (let i = 1; i <= days; i += 1) {
      const at = new Date(start.getTime() + i * 86400000);
      const speed = speedOn(body, at);
      if (Math.sign(speed) !== Math.sign(prev)) {
        /* Narrow to the hour, then report the day. */
        let lo = at.getTime() - 86400000;
        let hi = at.getTime();
        for (let k = 0; k < 18; k += 1) {
          const mid = (lo + hi) / 2;
          if (Math.sign(speedOn(body, new Date(mid))) === Math.sign(prev)) lo = mid; else hi = mid;
        }
        out.push({ body, at: new Date(hi), direction: speed < 0 ? 'retrograde' : 'direct', sign: signIndex(positionsAt(new Date(hi), [body])[body].lon) });
      }
      prev = speed;
    }
  }
  const sorted = out.sort((a, b) => a.at - b.at);
  return keep(key, sorted, 3);
}

/** Formats a UTC instant as a readable local-independent date. */
export function dayLabel(date) {
  return date.toLocaleDateString('en-GB', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
  });
}
