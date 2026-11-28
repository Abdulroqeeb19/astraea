/**
 * Timezone helpers built on the Intl database that ships with the browser (and
 * with Node). No dependencies, no network, correct historical DST because the
 * tz database is the same one every OS uses.
 */

const fmtCache = new Map();

function formatter(tz, withName = false) {
  const key = `${tz}|${withName}`;
  let f = fmtCache.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
      ...(withName ? { timeZoneName: 'short' } : {}),
    });
    fmtCache.set(key, f);
  }
  return f;
}

export function isValidZone(tz) {
  if (!tz) return false;
  try { formatter(tz); return true; } catch { return false; }
}

/** Wall clock and UTC offset (minutes east of UTC) for a zone at an instant. */
export function zoneMetrics(tz, instant) {
  const stamp = Math.floor(instant.getTime() / 1000) * 1000;
  const parts = {};
  for (const part of formatter(tz).formatToParts(new Date(stamp))) {
    if (part.type !== 'literal') parts[part.type] = part.value;
  }
  const wall = Date.UTC(
    Number(parts.year), Number(parts.month) - 1, Number(parts.day),
    Number(parts.hour) % 24, Number(parts.minute), Number(parts.second),
  );
  return {
    offsetMinutes: Math.round((wall - stamp) / 60000),
    wall: {
      year: Number(parts.year), month: Number(parts.month), day: Number(parts.day),
      hour: Number(parts.hour) % 24, minute: Number(parts.minute),
    },
  };
}

/**
 * Offset in hours east of UTC for a *wall clock* time in `tz`.
 * Two refinement passes settle the DST boundary cases where the first guess
 * lands on the wrong side of a transition.
 */
export function offsetForLocal(tz, year, month, day, hour = 12, minute = 0) {
  const naive = Date.UTC(year, month - 1, day, hour, minute);
  let off = zoneMetrics(tz, new Date(naive)).offsetMinutes;
  for (let i = 0; i < 2; i++) {
    off = zoneMetrics(tz, new Date(naive - off * 60000)).offsetMinutes;
  }
  return off / 60;
}

/** Short zone abbreviation ("EST", "BST") as it applied at a given instant. */
export function zoneAbbr(tz, instant) {
  try {
    const name = formatter(tz, true)
      .formatToParts(instant)
      .find((p) => p.type === 'timeZoneName');
    const value = name ? name.value : '';
    // "GMT+2" adds nothing next to the UTC offset we already print.
    return /^(GMT|UTC)([+\-\d]|$)/.test(value) ? '' : value;
  } catch {
    return '';
  }
}

/** The IANA zone of the device running the app, or '' when none can be named. */
export function deviceZone() {
  try {
    const tz = new Intl.DateTimeFormat().resolvedOptions().timeZone;
    return tz && isValidZone(tz) ? tz : '';
  } catch {
    return '';
  }
}

/**
 * The zone days are counted in: the device first, the birth place second, the
 * saved UTC offset last. Someone born in Lagos who lives in London should get
 * London midnight for today, the colours and the calendar, not Lagos midnight.
 */
export function dayZone(profile, device = deviceZone()) {
  if (device && isValidZone(device)) return { tz: device, source: 'device' };
  const birth = profile && profile.timezone;
  if (birth && isValidZone(birth)) return { tz: birth, source: 'birthplace' };
  return { tz: '', source: 'offset' };
}

/** One line naming the zone in use, for the dashboard and the calendar. */
export function dayZoneNote(zone) {
  if (!zone || !zone.tz) return 'Day starts at midnight in your saved UTC offset.';
  if (zone.source === 'birthplace') {
    return `Day starts at midnight in ${zone.tz} - your birth place, because this device reported no timezone.`;
  }
  return `Day starts at midnight in ${zone.tz} - your device's timezone.`;
}

/** Today's calendar date in a zone, as {year, month, day, hour, minute}. */
export function todayIn(tz, now = new Date()) {
  if (isValidZone(tz)) return zoneMetrics(tz, now).wall;
  const shifted = new Date(now.getTime() + (now.getTimezoneOffset() * 60000));
  return {
    year: shifted.getFullYear(), month: shifted.getMonth() + 1, day: shifted.getDate(),
    hour: shifted.getHours(), minute: shifted.getMinutes(),
  };
}
