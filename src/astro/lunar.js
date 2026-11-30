/**
 * The one place a Moon phase name is decided.
 *
 * A phase name is a fact about an angle, so it is derived here from the
 * elongation (Moon longitude minus Sun longitude, mod 360) and nowhere else.
 * Buckets are centred on the four exact points with a +/- 6 degree window;
 * everything outside those windows is a crescent or a gibbous, which is what
 * the illumination looks like.
 *
 * `phaseFor` returns the entry from MOON_PHASES (the written readings), so the
 * copy and the number cannot drift apart.
 */
import { MOON_PHASES } from '../data/content.js';
import { moonPhase, nextMoonIngress, searchMoonPhase } from './astronomy.js';

export const PHASE_NAMES = [
  'New Moon', 'Waxing crescent', 'First quarter', 'Waxing gibbous',
  'Full Moon', 'Waning gibbous', 'Last quarter', 'Waning crescent',
];

/** Widest deviation from the exact point that still counts as that phase. */
export const PHASE_WINDOW = 6;

const norm360 = (d) => ((d % 360) + 360) % 360;

/**
 * Phase index for an elongation in degrees.
 *
 *   0 +/- 6      New Moon
 *   84 .. 96     First quarter
 *   174 .. 186   Full Moon
 *   264 .. 276   Last quarter
 *   between them crescent / gibbous, by side
 */
export function phaseIndexFor(elongation) {
  const a = norm360(elongation);
  if (a <= PHASE_WINDOW || a >= 360 - PHASE_WINDOW) return 0;
  if (a >= 90 - PHASE_WINDOW && a <= 90 + PHASE_WINDOW) return 2;
  if (a >= 180 - PHASE_WINDOW && a <= 180 + PHASE_WINDOW) return 4;
  if (a >= 270 - PHASE_WINDOW && a <= 270 + PHASE_WINDOW) return 6;
  if (a < 90) return 1;   // waxing crescent
  if (a < 180) return 3;  // waxing gibbous
  if (a < 270) return 5;  // waning gibbous
  return 7;               // waning crescent
}

/** The phase record (name, reading, do, dont) plus its index for an angle. */
export function phaseFor(elongation) {
  const index = phaseIndexFor(elongation);
  return { ...MOON_PHASES[index], index, key: PHASE_NAMES[index] };
}

let cached = null;
/**
 * Full lunar state at an instant: elongation, illumination, phase record and
 * the exact instants of the next cardinal phase and the next sign ingress.
 * Memoised for one second so a render pass does not repeat the search.
 */
export function moonState(dateUTC) {
  const key = Math.floor(dateUTC.getTime() / 1000);
  if (cached && cached.key === key) return cached.value;
  const mp = moonPhase(dateUTC);
  const phase = phaseFor(mp.angle);
  const nextQuarter = nextCardinal(dateUTC, mp.angle);
  const ingress = nextMoonIngress(dateUTC);
  const value = {
    angle: mp.angle,
    elongation: mp.angle,
    illumination: mp.illumination,
    phase,
    nextQuarter,
    nextIngress: ingress,
  };
  cached = { key, value };
  return value;
}

/**
 * The next exact cardinal phase after `from`. The target is the next quarter
 * point in the direction of travel: new, first quarter, full, last quarter.
 */
export function nextCardinal(fromUTC, elongation) {
  const a = norm360(elongation);
  let target;
  let name;
  if (a < 90) { target = 90; name = 'First quarter'; }
  else if (a < 180) { target = 180; name = 'Full Moon'; }
  else if (a < 270) { target = 270; name = 'Last quarter'; }
  else { target = 0; name = 'New Moon'; }
  const at = searchMoonPhase(target, fromUTC, 10);
  return at ? { name, at } : null;
}

/** Two-letter sign glyph is handled elsewhere; this is the display string. */
export function formatUtc(date) {
  if (!date) return '';
  return `${date.toLocaleString('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', timeZone: 'UTC',
  })} UTC`;
}

/** The same instant in the reader's offset, for client-side display. */
export function formatLocal(date, offsetHours) {
  if (!date) return '';
  const shifted = new Date(date.getTime() + offsetHours * 3600000);
  return shifted.toLocaleString('en-GB', {
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC',
  });
}

/** ISO style stamp for the "computed for" line and the chart facts panel. */
export function instantStamp(date) {
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getUTCFullYear()}-${p(date.getUTCMonth() + 1)}-${p(date.getUTCDate())} ${p(date.getUTCHours())}:${p(date.getUTCMinutes())} UTC`;
}

/**
 * The sign the Moon held at the start and end of a +/- `hours` window. With an
 * unknown birth time the Moon can cross a sign boundary inside the window; the
 * caller says so instead of asserting one sign.
 */
export function moonSignWindow(dateUTC, hours, signIndex) {
  const at = (h) => signIndex(dateUTC.getTime() + h * 3600000);
  const before = at(-hours);
  const atBirth = at(0);
  const after = at(hours);
  const signs = [...new Set([before, atBirth, after])];
  return { signs, ambiguous: signs.length > 1 };
}
