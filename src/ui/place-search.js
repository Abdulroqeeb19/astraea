/**
 * Birthplace lookup. The site's Worker proxies Open-Meteo's geocoder, which
 * returns coordinates *and* the IANA timezone name, and that is what lets us
 * resolve the offset from the birth date instead of asking the user to remember
 * whether daylight saving was in force. The proxy exists because the page's CSP
 * allows no third-party connections.
 */
const ENDPOINT = '/api/geocode';

export function placeCoords(place) {
  const lat = Number(place?.lat);
  const lon = Number(place?.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return '';
  const latLabel = `${Math.abs(lat).toFixed(2)}° ${lat >= 0 ? 'N' : 'S'}`;
  const lonLabel = `${Math.abs(lon).toFixed(2)}° ${lon >= 0 ? 'E' : 'W'}`;
  return `${latLabel}, ${lonLabel}`;
}

/** The line under a place's name: region, country and the coordinates. */
export function placeMeta(place) {
  const where = [place?.region, place?.country].filter(Boolean).join(', ');
  return [where, placeCoords(place)].filter(Boolean).join(' | ');
}

export async function searchPlaces(query, { signal } = {}) {
  const q = String(query || '').trim();
  if (q.length < 2) return [];
  const url = `${ENDPOINT}?q=${encodeURIComponent(q)}`;
  const res = await fetch(url, { signal });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data || data.ok === false) {
    throw new Error(data?.error || `place lookup failed (${res.status})`);
  }
  return (data.results || [])
    .filter((r) => r.timezone && Number.isFinite(r.lat) && Number.isFinite(r.lon))
    .map((r) => {
      const parts = [r.name, r.region, r.country].filter(Boolean);
      return {
        label: [...new Set(parts)].join(', '),
        name: r.name,
        region: r.region || '',
        country: r.country || '',
        lat: r.lat,
        lon: r.lon,
        timezone: r.timezone,
      };
    });
}
