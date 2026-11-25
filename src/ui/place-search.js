/**
 * Birthplace lookup. Open-Meteo's geocoder returns coordinates *and* the IANA
 * timezone name, which is what lets us resolve the offset from the birth date
 * instead of asking the user to remember whether daylight saving was in force.
 */
const ENDPOINT = 'https://geocoding-api.open-meteo.com/v1/search';

export async function searchPlaces(query, { signal } = {}) {
  const q = String(query || '').trim();
  if (q.length < 2) return [];
  const url = `${ENDPOINT}?name=${encodeURIComponent(q)}&count=6&language=en&format=json`;
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`place lookup failed (${res.status})`);
  const data = await res.json();
  return (data.results || [])
    .filter((r) => r.timezone && Number.isFinite(r.latitude) && Number.isFinite(r.longitude))
    .map((r) => {
      const parts = [r.name, r.admin1, r.country].filter(Boolean);
      return {
        label: [...new Set(parts)].join(', '),
        name: r.name,
        region: r.admin1 || '',
        country: r.country || '',
        lat: r.latitude,
        lon: r.longitude,
        timezone: r.timezone,
      };
    });
}
