const iso = (d) => {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

/** The browser's own timezone, used as the starting timezone for a new search. */
export function deviceTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  } catch { return ''; }
}

/**
 * Defaults for a new Best-dates search.
 *
 * The timezone starts from the device, not from a hard-coded city. A saved
 * chart that is not the sample chart supplies its own place and timezone,
 * because the search is judged at the place where the event happens. On the
 * sample chart the location starts empty and the timezone follows the device.
 */
export function defaultElection(profile, now = new Date(), deviceTz = '') {
  const today = new Date(now.getTime());
  const to = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 21);
  const tz = deviceTz || deviceTimeZone() || profile?.timezone || 'UTC';
  const ownPlace = !!(profile && !profile.sample && profile.place
    && profile.lat != null && profile.lon != null && Number.isFinite(Number(profile.lat)));
  return {
    activity: 'contract-signing',
    from: iso(today),
    to: iso(to),
    start: '09:00',
    end: '18:00',
    placeLabel: ownPlace ? profile.place : '',
    lat: ownPlace ? Number(profile.lat) : null,
    lon: ownPlace ? Number(profile.lon) : null,
    tz: ownPlace ? (profile.timezone || tz) : tz,
    strict: true,
    skipWeekends: false,
    results: null,
    running: false,
    error: null,
  };
}
