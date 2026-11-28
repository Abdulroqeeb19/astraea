#!/usr/bin/env node
/**
 * Regenerates tests/fixtures/ephemeris-reference.json, the reference values the
 * accuracy harness in tests/ephemeris.test.mjs compares against.
 *
 * The reference is the Swiss Ephemeris (via the swisseph-wasm build, which falls
 * back to its Moshier series because no .se1 files are shipped). It is a
 * completely separate implementation from the astronomy-engine code under
 * src/astro, so agreement between the two is meaningful.
 *
 *   node scripts/make-ephemeris-fixture.mjs
 *   node scripts/make-ephemeris-fixture.mjs --check-horizons
 *
 * --check-horizons asks NASA/JPL Horizons (DE441) for the same geocentric
 * apparent ecliptic longitudes and prints the largest disagreement with the
 * fixture, so the reference itself can be spot-checked. It needs network access
 * and is never run by the test suite.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import SwissEph from 'swisseph-wasm';

const OUT = new URL('../tests/fixtures/ephemeris-reference.json', import.meta.url);

/** Geocentric apparent ecliptic longitude, tropical, of date. */
const PLANETS = {
  Sun: 'SE_SUN',
  Moon: 'SE_MOON',
  Mercury: 'SE_MERCURY',
  Venus: 'SE_VENUS',
  Mars: 'SE_MARS',
  Jupiter: 'SE_JUPITER',
  Saturn: 'SE_SATURN',
  Uranus: 'SE_URANUS',
  Neptune: 'SE_NEPTUNE',
  Pluto: 'SE_PLUTO',
};

/**
 * Cases span both hemispheres, a negative longitude, a pre-2000 birth and a
 * polar latitude where Placidus has no answer and the app falls back to
 * Porphyry. `houseSystem` is the system the reference used, which is also the
 * system the app must report resolving to.
 */
const CASES = [
  { id: 'j2000-greenwich', utc: '2000-01-01T12:00:00Z', lat: 51.4779, lon: 0, houseSystem: 'placidus' },
  { id: 'paris-1985', utc: '1985-07-02T05:45:00Z', lat: 48.8566, lon: 2.3522, houseSystem: 'placidus' },
  { id: 'new-york-2026', utc: '2026-11-28T00:00:00Z', lat: 40.7128, lon: -74.006, houseSystem: 'placidus' },
  { id: 'cape-canaveral-1969', utc: '1969-07-20T20:17:00Z', lat: 28.4, lon: -80.6, houseSystem: 'placidus' },
  { id: 'reykjavik-2024', utc: '2024-04-08T18:18:00Z', lat: 64.1466, lon: -21.9426, houseSystem: 'placidus' },
  { id: 'tromso-1991', utc: '1991-12-21T09:30:00Z', lat: 69.6492, lon: 18.9553, houseSystem: 'porphyry' },
];

const HOUSE_CODE = { placidus: 'P', porphyry: 'O' };

/* Horizons body numbers; Pluto is its system barycentre there. */
const HORIZONS = {
  Sun: '10', Moon: '301', Mercury: '199', Venus: '299', Mars: '499',
  Jupiter: '599', Saturn: '699', Uranus: '799', Neptune: '899', Pluto: '999',
};

const round = (deg) => Math.round(deg * 1e6) / 1e6;
const norm360 = (d) => ((d % 360) + 360) % 360;
const angleDiff = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function julianDayUTC(date) {
  const hours = date.getUTCHours() + date.getUTCMinutes() / 60 +
    date.getUTCSeconds() / 3600 + date.getUTCMilliseconds() / 3600000;
  return swe.julday(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate(), hours);
}

const swe = new SwissEph();
await swe.initSwissEph();

function referenceFor(entry) {
  const date = new Date(entry.utc);
  const jd = julianDayUTC(date);
  const flags = swe.SEFLG_SWIEPH | swe.SEFLG_SPEED;

  const planets = {};
  const retro = [];
  for (const [body, constant] of Object.entries(PLANETS)) {
    const [lon, , , speed] = swe.calc_ut(jd, swe[constant], flags);
    planets[body] = round(norm360(lon));
    if (speed < 0) retro.push(body);
  }

  const houses = swe.houses_ex(jd, 0, entry.lat, entry.lon, HOUSE_CODE[entry.houseSystem]);
  const cusps = [];
  for (let i = 1; i <= 12; i++) cusps.push(round(norm360(houses.cusps[i])));

  return {
    id: entry.id,
    utc: entry.utc,
    lat: entry.lat,
    lon: entry.lon,
    houseSystem: entry.houseSystem,
    planets,
    retro,
    asc: round(norm360(houses.ascmc[0])),
    mc: round(norm360(houses.ascmc[1])),
    cusps,
  };
}

async function horizonsLongitude(body, iso) {
  const start = new Date(iso);
  const end = new Date(start.getTime() + 60000);
  const stamp = (d) => d.toISOString().slice(0, 16).replace('T', ' ');
  const params = new URLSearchParams({
    format: 'text',
    COMMAND: `'${HORIZONS[body]}'`,
    OBJ_DATA: "'NO'",
    MAKE_EPHEM: "'YES'",
    EPHEM_TYPE: "'OBSERVER'",
    CENTER: "'500@399'",
    START_TIME: `'${stamp(start)}'`,
    STOP_TIME: `'${stamp(end)}'`,
    STEP_SIZE: "'1 m'",
    QUANTITIES: "'31'",
    ANG_FORMAT: "'DEG'",
  });
  const url = `https://ssd.jpl.nasa.gov/api/horizons.api?${params}`;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      const block = text.split('$$SOE')[1]?.split('$$EOE')[0];
      if (!block) throw new Error(text.split('\n').filter(Boolean).slice(-3).join(' '));
      // The first row is the start instant; later rows are minutes beyond it.
      const fields = block.split('\n').map((line) => line.trim()).find(Boolean).split(/\s+/);
      const lon = Number(fields[fields.length - 2]);
      if (!Number.isFinite(lon)) throw new Error(`unparsable row: ${block.trim()}`);
      return lon;
    } catch (err) {
      if (attempt === 3) throw new Error(`${body} ${iso}: ${err.message}`);
      await sleep(700 * attempt);
    }
  }
  return null;
}

async function checkHorizons(fixture) {
  let worst = { delta: 0 };
  for (const entry of fixture.cases) {
    for (const body of Object.keys(PLANETS)) {
      const ref = await horizonsLongitude(body, entry.utc);
      const delta = angleDiff(entry.planets[body], ref) * 3600;
      if (delta > worst.delta) worst = { delta, body, case: entry.id };
      await sleep(250);
    }
  }
  console.log(`Horizons cross-check: largest disagreement ${worst.delta.toFixed(2)}" ` +
    `(${worst.body}, ${worst.case})`);
  return worst;
}

const fixture = {
  source: 'Swiss Ephemeris 2.10.04 via swisseph-wasm 0.1.0 (Moshier fallback); ' +
    'planets are geocentric apparent ecliptic longitude of date',
  generator: 'scripts/make-ephemeris-fixture.mjs',
  generated: new Date().toISOString().slice(0, 10),
  cases: CASES.map(referenceFor),
};

if (process.argv.includes('--check-horizons')) {
  await checkHorizons(fixture);
} else {
  await mkdir(new URL('../tests/fixtures/', import.meta.url), { recursive: true });
  await writeFile(OUT, `${JSON.stringify(fixture, null, 2)}\n`);
  console.log(`Wrote ${fixture.cases.length} cases to tests/fixtures/ephemeris-reference.json`);
}

swe.close();
