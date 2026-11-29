/**
 * A stable, opaque identity for one chart.
 *
 * The same birth data always produces the same key, and any edit to the date,
 * time, place or house system produces a new one. Purchases are recorded
 * against this key so "pay as you use" means one reading, not one account.
 */
export function chartKey(profile) {
  const lat = Number(profile?.lat);
  const lon = Number(profile?.lon);
  const parts = [
    String(profile?.date || ''),
    String(profile?.time || '12:00').slice(0, 5),
    Number.isFinite(lat) ? lat.toFixed(3) : '',
    Number.isFinite(lon) ? lon.toFixed(3) : '',
    profile?.houseSystem === 'whole' ? 'whole' : 'placidus',
  ];
  return parts.join('|');
}

/** True when a key could have come from chartKey(), used to reject junk. */
export function validChartKey(value) {
  return /^[0-9A-Za-z|._:-]{8,120}$/.test(String(value || ''));
}
