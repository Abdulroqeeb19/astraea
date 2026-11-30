#!/usr/bin/env node
/**
 * Builds the dense accuracy fixture: 200 instants between 1900 and 2100 for
 * every body the app plots, plus 40 charts across latitudes, hemispheres and
 * timezone edges for the angles and cusps.
 *
 * Reference: the Swiss Ephemeris (swisseph-wasm, Moshier fallback because no
 * .se1 files ship with the package). The app uses astronomy-engine and its own
 * Chiron/Lilith propagation, so the two implementations are independent.
 *
 *   node scripts/make-dense-fixture.mjs
 *
 * Deterministic: the instants come from a fixed LCG, so a regenerated fixture
 * differs only when the reference library changes.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import SwissEph from 'swisseph-wasm';

const OUT = new URL('../tests/fixtures/ephemeris-dense.json', import.meta.url);

const PLANETS = {
  Sun: 'SE_SUN', Moon: 'SE_MOON', Mercury: 'SE_MERCURY', Venus: 'SE_VENUS',
  Mars: 'SE_MARS', Jupiter: 'SE_JUPITER', Saturn: 'SE_SATURN', Uranus: 'SE_URANUS',
  Neptune: 'SE_NEPTUNE', Pluto: 'SE_PLUTO',
  Chiron: 'SE_CHIRON',
  NorthNode: 'SE_MEAN_NODE',
  Lilith: 'SE_MEAN_APOG',
};

/** 200 deterministic instants spread across 1900-2100. */
function instants() {
  let seed = 0x2f6e2b1;
  const rand = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
  const start = Date.UTC(1900, 0, 1);
  const span = Date.UTC(2100, 11, 31) - start;
  const out = [];
  for (let i = 0; i < 200; i++) {
    const ms = start + Math.floor(rand() * span);
    // Round to the minute: the reference and the app are both asked for the
    // same clock instant, with no sub-minute drift to explain.
    out.push(new Date(Math.round(ms / 60000) * 60000));
  }
  // Pin the ends of the range, where interpolation and time scales diverge most.
  out[0] = new Date('1900-01-01T00:00:00Z');
  out[1] = new Date('2100-12-31T00:00:00Z');
  return out;
}

/** Charts that exercise the angles: both hemispheres, the equator, the polar
 *  circle and beyond, the date line, and DST transitions in both directions. */
const CHART_CASES = [
  ['equator-quito', '2026-03-20T15:00:00Z', -0.1807, -78.4678, 'P'],
  ['equator-singapore', '2001-09-09T01:46:00Z', 1.3521, 103.8198, 'P'],
  ['south-sydney', '2024-12-21T22:00:00Z', -33.8688, 151.2093, 'P'],
  ['south-santiago', '1973-09-11T08:30:00Z', -33.4489, -70.6693, 'P'],
  ['south-cape-town', '1994-04-27T10:00:00Z', -33.9249, 18.4241, 'P'],
  ['south-buenos-aires', '1982-06-14T03:00:00Z', -34.6037, -58.3816, 'P'],
  ['date-line-fiji', '2026-01-01T00:30:00Z', -18.1416, 178.4419, 'P'],
  ['date-line-samoa', '2011-12-29T23:00:00Z', -13.759, -172.1046, 'P'],
  ['lat66-tromso', '1991-12-21T09:30:00Z', 66.0, 18.9553, 'P'],
  ['lat66s-ushuaia', '2015-06-21T12:00:00Z', -66.0, -68.3029, 'P'],
  ['lat60-oslo', '1969-07-20T20:17:00Z', 59.9139, 10.7522, 'P'],
  ['lat60s-punta-arenas', '2008-03-08T04:00:00Z', -53.1638, -70.9171, 'P'],
  ['polar-tromso', '1991-12-21T09:30:00Z', 69.6492, 18.9553, 'O'],
  ['polar-hammerfest', '2020-06-21T12:00:00Z', 70.6634, 23.6821, 'O'],
  ['polar-antarctic', '1957-01-01T00:00:00Z', -77.85, 166.67, 'O'],
  ['polar-longyearbyen', '1985-02-14T08:00:00Z', 78.2232, 15.6267, 'O'],
  ['dst-us-gap', '2026-03-08T07:30:00Z', 40.7128, -74.006, 'P'],
  ['dst-us-overlap', '2026-11-01T05:30:00Z', 40.7128, -74.006, 'P'],
  ['dst-eu-gap', '2026-03-29T01:30:00Z', 51.5074, -0.1278, 'P'],
  ['dst-eu-overlap', '2026-10-25T00:30:00Z', 51.5074, -0.1278, 'P'],
  ['dst-australia', '2026-10-04T02:30:00Z', -33.8688, 151.2093, 'P'],
  ['pre1970-london', '1947-06-15T12:00:00Z', 51.5074, -0.1278, 'P'],
  ['pre1970-chicago', '1930-02-02T18:00:00Z', 41.8781, -87.6298, 'P'],
  ['pre1970-berlin', '1923-11-09T06:00:00Z', 52.52, 13.405, 'P'],
  ['pre1970-tokyo', '1952-05-01T00:00:00Z', 35.6762, 139.6503, 'P'],
  ['greenwich-2000', '2000-01-01T12:00:00Z', 51.4779, 0, 'P'],
  ['new-york-2026', '2026-11-28T00:00:00Z', 40.7128, -74.006, 'P'],
  ['paris-1985', '1985-07-02T05:45:00Z', 48.8566, 2.3522, 'P'],
  ['reykjavik-2024', '2024-04-08T18:18:00Z', 64.1466, -21.9426, 'P'],
  ['cape-canaveral-1969', '1969-07-20T20:17:00Z', 28.4, -80.6, 'P'],
  ['moscow-1991', '1991-08-19T06:00:00Z', 55.7558, 37.6173, 'P'],
  ['delhi-2026', '2026-06-01T04:00:00Z', 28.6139, 77.209, 'P'],
  ['lagos-1995', '1995-10-01T08:00:00Z', 6.5244, 3.3792, 'P'],
  ['nairobi-2000', '2000-02-29T12:00:00Z', -1.2921, 36.8219, 'P'],
  ['anchorage-1980', '1980-01-15T20:00:00Z', 61.2181, -149.9003, 'P'],
  ['honolulu-2026', '2026-07-04T22:00:00Z', 21.3069, -157.8583, 'P'],
  ['auckland-2026', '2026-09-30T10:00:00Z', -36.8485, 174.7633, 'P'],
  ['reykjavik-winter', '2026-12-21T12:00:00Z', 64.1466, -21.9426, 'P'],
  ['arctic-circle-porphyry', '2026-12-21T00:00:00Z', 66.5635, 25.732, 'O'],
  ['polar-night-alert', '1995-12-21T12:00:00Z', 82.5018, -62.3481, 'O'],
];

const swe = new SwissEph();
await swe.initSwissEph();

function julianDayUTC(date) {
  const hours = date.getUTCHours() + date.getUTCMinutes() / 60 +
    date.getUTCSeconds() / 3600 + date.getUTCMilliseconds() / 3600000;
  return swe.julday(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate(), hours);
}

const norm360 = (d) => ((d % 360) + 360) % 360;
const round = (deg) => Math.round(deg * 1e6) / 1e6;

function bodiesFor(date) {
  const jd = julianDayUTC(date);
  const flags = swe.SEFLG_SWIEPH | swe.SEFLG_SPEED;
  const bodies = {};
  for (const [body, constant] of Object.entries(PLANETS)) {
    const [lon, , , speed] = swe.calc_ut(jd, swe[constant], flags);
    bodies[body] = { lon: round(norm360(lon)), speed: Math.round(speed * 1e6) / 1e6 };
  }
  return bodies;
}

function chartFor([id, utc, lat, lon, system]) {
  const date = new Date(utc);
  const jd = julianDayUTC(date);
  const h = swe.houses_ex(jd, 0, lat, lon, system);
  const cusps = [];
  for (let i = 1; i <= 12; i++) cusps.push(round(norm360(h.cusps[i])));
  return {
    id, utc, lat, lon,
    houseSystem: system === 'P' ? 'placidus' : 'porphyry',
    asc: round(norm360(h.ascmc[0])),
    mc: round(norm360(h.ascmc[1])),
    cusps,
  };
}

const fixture = {
  source: `Swiss Ephemeris ${swe.version ? swe.version() : '2.10.x'} via swisseph-wasm ` +
    '(Moshier fallback); apparent geocentric ecliptic longitude of date',
  generator: 'scripts/make-dense-fixture.mjs',
  generated: new Date().toISOString().slice(0, 10),
  bodies: Object.keys(PLANETS),
  instants: instants().map((date) => ({ utc: date.toISOString(), bodies: bodiesFor(date) })),
  charts: CHART_CASES.map(chartFor),
};

await mkdir(new URL('../tests/fixtures/', import.meta.url), { recursive: true });
await writeFile(OUT, `${JSON.stringify(fixture, null, 2)}\n`);
console.log(`Wrote ${fixture.instants.length} instants and ${fixture.charts.length} charts`);
swe.close();
