const iso = (d) => {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

export function defaultElection(profile, now = new Date()) {
  const today = new Date(now.getTime());
  const to = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 21);
  return {
    activity: 'contract-signing',
    from: iso(today),
    to: iso(to),
    start: '09:00',
    end: '18:00',
    placeLabel: profile.place || '',
    lat: Number.isFinite(Number(profile.lat)) ? Number(profile.lat) : null,
    lon: Number.isFinite(Number(profile.lon)) ? Number(profile.lon) : null,
    tz: profile.timezone || 'UTC',
    strict: true,
    skipWeekends: false,
    results: null,
    running: false,
    error: null,
  };
}
