import {
  BODIES, positionsAt, houseCusps, wholeSignCusps, houseOf, moonPhase, meanNode,
  norm360, norm180, signIndex, longitudeAt, inSignParts, Astronomy,
} from './astronomy.js';
import { bodyName, ASPECT_MEANING } from '../data/content.js';
import { TRAD_RULERS } from './dignity.js';

export const ASPECTS = [
  { key: 'conjunction', name: 'Conjunction', glyph: '☌', angle: 0, tone: 'fusion', orb: 8, orbLight: 10, color: '#e8d6a8' },
  { key: 'opposition', name: 'Opposition', glyph: '☍', angle: 180, tone: 'hard', orb: 8, orbLight: 9, color: '#d97a7a' },
  { key: 'trine', name: 'Trine', glyph: '△', angle: 120, tone: 'easy', orb: 7, orbLight: 8, color: '#6fc9a3' },
  { key: 'square', name: 'Square', glyph: '□', angle: 90, tone: 'hard', orb: 7, orbLight: 8, color: '#e0836a' },
  { key: 'sextile', name: 'Sextile', glyph: '⚹', angle: 60, tone: 'easy', orb: 5, orbLight: 6, color: '#7fb2e0' },
  { key: 'quincunx', name: 'Quincunx', glyph: '⚻', angle: 150, tone: 'adjust', orb: 3, orbLight: 3, color: '#a99cc4' },
  { key: 'semisextile', name: 'Semi-sextile', glyph: '⚺', angle: 30, tone: 'adjust', orb: 2, orbLight: 2, color: '#8f88a6' },
  { key: 'semisquare', name: 'Semi-square', glyph: '∠', angle: 45, tone: 'hard', orb: 2, orbLight: 2, color: '#c98080' },
  { key: 'sesquiquadrate', name: 'Sesquiquadrate', glyph: '⚼', angle: 135, tone: 'hard', orb: 2, orbLight: 2, color: '#c98080' },
];

export const MAJOR_ASPECTS = ASPECTS.filter((a) =>
  ['conjunction', 'opposition', 'trine', 'square', 'sextile'].includes(a.key),
);

const LIGHTS = new Set(['Sun', 'Moon']);
/* Scored and aspect output uses the ten planets only. Chiron and Lilith stay
   on the chart as approximate points, never in aspects, scores or transits. */
export const SCORED_BODIES = ['Sun', 'Moon', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Pluto'];
const APPROX_POINTS = new Set(['Chiron', 'Lilith']);

export function aspectBetween(lonA, lonB, orbScale = 1, includeMinor = true) {
  const sep = Math.abs(norm180(lonB - lonA));
  let best = null;
  for (const asp of ASPECTS) {
    if (!includeMinor && !MAJOR_ASPECTS.includes(asp)) continue;
    const orb = asp.orb * orbScale;
    const diff = Math.abs(sep - asp.angle);
    if (diff <= orb) {
      const tightness = 1 - diff / orb;
      if (!best || tightness > best.tightness) best = { ...asp, orb: diff, exactness: tightness, separation: sep };
    }
  }
  return best;
}

const CHART_CACHE_MAX = 32;
const chartCache = new Map();
function chartCacheKey(input) {
  return JSON.stringify({
    name: input?.name || '',
    dateUTC: input?.dateUTC instanceof Date ? input.dateUTC.toISOString() : input?.dateUTC,
    lat: Number(input?.lat),
    lon: Number(input?.lon),
    offset: Number(input?.offset),
    place: input?.place || '',
    houseSystem: input?.houseSystem || 'placidus',
  });
}
function chartCacheSet(key, value) {
  if (chartCache.has(key)) chartCache.delete(key);
  chartCache.set(key, value);
  if (chartCache.size > CHART_CACHE_MAX) {
    chartCache.delete(chartCache.keys().next().value);
  }
}

export function buildNatalChart(input) {
  const cacheKey = chartCacheKey(input);
  if (chartCache.has(cacheKey)) {
    const cached = chartCache.get(cacheKey);
    chartCache.delete(cacheKey);
    chartCache.set(cacheKey, cached);
    return cached;
  }
  const result = buildNatalChartImpl(input);
  chartCacheSet(cacheKey, result);
  return result;
}

function buildNatalChartImpl(input) {
  const { name, dateUTC, lat, lon, offset, place, houseSystem = 'placidus' } = input;
  const positions = positionsAt(dateUTC);
  const houses = houseCusps(dateUTC, lat, lon, houseSystem);
  const cusps = houses.system === 'whole' ? wholeSignCusps(houses.asc) : houses.cusps;

  const asc = houses.asc;
  const mc = houses.mc;
  const asPoint = (body, lon) => {
    const l = norm360(lon);
    return { body, lon: l, speed: 0, retro: false, sign: signIndex(l), ...inSignParts(l) };
  };

  const points = {
    ...positions,
    Ascendant: asPoint('Ascendant', asc),
    Midheaven: asPoint('Midheaven', mc),
  };

  /* --- lunar nodes (mean) and the Part of Fortune --- */
  const nodes = meanNode(dateUTC);
  points.NorthNode = asPoint('NorthNode', nodes.north);
  points.SouthNode = asPoint('SouthNode', nodes.south);

  // Sect: the Sun in houses 7-12 is above the horizon, so the chart is diurnal.
  // Day: Asc + Moon - Sun. Night: Asc + Sun - Moon.
  const sunAboveHorizon = houseOf(points.Sun.lon, cusps) >= 7;
  points.Fortune = asPoint(
    'Fortune',
    sunAboveHorizon
      ? asc + points.Moon.lon - points.Sun.lon
      : asc + points.Sun.lon - points.Moon.lon,
  );

  const EXTRA = ['NorthNode', 'SouthNode', 'Fortune'];
  const placements = [
    ...BODIES.map((b) => ({ ...positions[b], house: houseOf(positions[b].lon, cusps) })),
    ...EXTRA.map((b) => ({ ...points[b], house: houseOf(points[b].lon, cusps) })),
  ];

  // --- aspects among natal bodies + angles + the node axis and Fortune.
  // The south node is the north node's exact mirror, so it is not counted twice.
  const aspectBodies = [...SCORED_BODIES, 'Ascendant', 'Midheaven', 'NorthNode', 'Fortune'];
  const aspects = [];
  for (let i = 0; i < aspectBodies.length; i++) {
    for (let j = i + 1; j < aspectBodies.length; j++) {
      const a = aspectBodies[i], b = aspectBodies[j];
      const orbScale = LIGHTS.has(a) || LIGHTS.has(b) ? 1.2 : 1;
      const asp = aspectBetween(points[a].lon, points[b].lon, orbScale, true);
      if (!asp) continue;
      if (asp.key !== 'conjunction' && asp.key !== 'opposition' && asp.key !== 'square' &&
          asp.key !== 'trine' && asp.key !== 'sextile' && asp.exactness <= 0.25) continue;
      // The node axis and Fortune are read at the major aspects only; Fortune is
      // traditionally judged by what sits on its axis, so it keeps conjunctions
      // and oppositions.
      if (EXTRA.includes(a) || EXTRA.includes(b)) {
        if (!['conjunction', 'opposition', 'trine', 'square', 'sextile'].includes(asp.key)) continue;
        if ((a === 'Fortune' || b === 'Fortune') && !['conjunction', 'opposition'].includes(asp.key)) continue;
      }
      aspects.push({ a, b, ...asp });
    }
  }
  aspects.sort((x, y) => y.exactness - x.exactness);

  // --- balance
  const elementCount = { fire: 0, earth: 0, air: 0, water: 0 };
  const modalityCount = { cardinal: 0, fixed: 0, mutable: 0 };
  const SIGN_ELEMENT = ['fire', 'earth', 'air', 'water'];
  const SIGN_MOD = ['cardinal', 'fixed', 'mutable'];
  for (const p of placements) {
    if (APPROX_POINTS.has(p.body) || EXTRA.includes(p.body)) continue;
    const w = p.body === 'Sun' || p.body === 'Moon' ? 1.5 : 1;
    elementCount[SIGN_ELEMENT[p.sign % 4]] += w;
    modalityCount[SIGN_MOD[p.sign % 3]] += w;
  }

  const balance = {
    elements: elementCount,
    modalities: modalityCount,
    dominantElement: Object.entries(elementCount).sort((a, b) => b[1] - a[1])[0][0],
    dominantModality: Object.entries(modalityCount).sort((a, b) => b[1] - a[1])[0][0],
    retroCount: placements.filter((p) => p.retro && SCORED_BODIES.includes(p.body)).length,
  };

  const natalMoon = moonPhase(dateUTC);

  return {
    name, dateUTC, lat, lon, offset, place,
    positions, points, placements, cusps,
    asc, mc,
    houseSystem: houses.system === 'whole' ? 'whole' : houses.system,
    aspects,
    balance,
    birthMoon: natalMoon,
    nodes,
    fortune: points.Fortune.lon,
    dayChart: sunAboveHorizon,
    chartRuler: TRAD_RULERS[signIndex(asc)],
  };
}

export const SIGN_RULERS = [
  'Mars', 'Venus', 'Mercury', 'Moon', 'Sun', 'Mercury',
  'Venus', 'Pluto', 'Jupiter', 'Saturn', 'Uranus', 'Neptune',
];
export const RULER_OF = SIGN_RULERS;

/** Which natal points a transiting longitude hits (within orb). */
export function transitsToNatal(natal, transPositions, orb = 2.5) {
  const targets = ['Sun', 'Moon', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn',
    'Uranus', 'Neptune', 'Pluto', 'Ascendant', 'Midheaven'];
  const out = [];
  for (const body of SCORED_BODIES) {
    if (body === 'Moon') continue;
    const tp = transPositions[body];
    for (const target of targets) {
      const np = natal.points[target];
      if (!np) continue;
      const asp = aspectBetween(tp.lon, np.lon, 1, false);
      if (!asp) continue;
      const allowOrb = orb * (body === 'Sun' ? 1.3 : 1);
      if (asp.orb > allowOrb) continue;
      out.push({
        transit: body, natalPoint: target, aspect: asp,
        orb: asp.orb, allowOrb, applying: tp.speed * -1 * Math.sign(norm180(np.lon - tp.lon)) > 0,
        strength: 1 - asp.orb / allowOrb,
      });
    }
  }
  return out;
}


/** Moon-to-natal contacts for a given instant (tighter orb, faster moving). */
export function moonToNatal(natal, transPositions, orb = 4) {
  const tp = transPositions.Moon;
  const targets = ['Sun', 'Moon', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn',
    'Uranus', 'Neptune', 'Pluto', 'Ascendant', 'Midheaven'];
  const out = [];
  for (const target of targets) {
    const asp = aspectBetween(tp.lon, natal.points[target].lon, 1, true);
    if (!asp) continue;
    const allow = asp.tone === 'hard' ? orb : orb;
    if (asp.orb > allow) continue;
    out.push({ natalPoint: target, aspect: asp, orb: asp.orb, strength: 1 - asp.orb / allow });
  }
  return out;
}

/** Major aspect between two transiting planets, exactness within `orb`. */
export function transitToTransit(positions, orb = 3) {
  const out = [];
  for (let i = 0; i < SCORED_BODIES.length; i++) {
    for (let j = i + 1; j < SCORED_BODIES.length; j++) {
      const a = SCORED_BODIES[i], b = SCORED_BODIES[j];
      if (a === 'Moon' || b === 'Moon') continue;
      const asp = aspectBetween(positions[a].lon, positions[b].lon, 1, false);
      if (!asp || asp.orb > orb) continue;
      out.push({ a, b, aspect: asp, orb: asp.orb, strength: 1 - asp.orb / orb });
    }
  }
  return out;
}

/** Exact-hit time for a transiting aspect, used for the event engine. */
export function findAspectExact(bodyLonFnA, bodyLonFnB, angle, fromUTC, days = 120) {
  const sepAt = (ms) => norm180(
    bodyLonFnB(new Date(ms)) - bodyLonFnA(new Date(ms)),
  );
  const f = (ms) => {
    const d = Math.abs(sepAt(ms)) - angle;
    return d;
  };
  let prev = f(fromUTC.getTime());
  for (let d = 1; d <= days; d++) {
    const ms = fromUTC.getTime() + d * 86400000;
    const cur = f(ms);
    if (Math.sign(cur) !== Math.sign(prev) && Math.abs(sepAt(ms)) > 2) {
      let lo = ms - 86400000, hi = ms;
      for (let k = 0; k < 30; k++) {
        const mid = (lo + hi) / 2;
        if (Math.sign(f(mid)) === Math.sign(f(lo))) lo = mid; else hi = mid;
      }
      return new Date((lo + hi) / 2);
    }
    prev = cur;
  }
  return null;
}


/* ------------------------------------------------------------------ */
/* Synastry / relationship charts                                      */
/* ------------------------------------------------------------------ */

const SYNASTRY_BODIES = [...SCORED_BODIES, 'Ascendant', 'Midheaven', 'NorthNode', 'Fortune'];

function synastryBodiesFor(natal) {
  const points = natal?.points || {};
  return SYNASTRY_BODIES.filter((body) => {
    if (!points[body]) return false;
    // A birth time is needed for the angles and for the Part of Fortune.
    if (natal?.approx && (body === 'Ascendant' || body === 'Midheaven' || body === 'Fortune')) return false;
    return true;
  });
}

export function interAspects(natalA, natalB, options = {}) {
  const includeMinor = options.includeMinor !== false;
  const bodiesA = synastryBodiesFor(natalA);
  const bodiesB = synastryBodiesFor(natalB);
  const out = [];
  for (const a of bodiesA) {
    const pa = natalA.points[a];
    for (const b of bodiesB) {
      const pb = natalB.points[b];
      if (!pa || !pb) continue;
      const light = a === 'Sun' || a === 'Moon' || b === 'Sun' || b === 'Moon';
      const asp = aspectBetween(pa.lon, pb.lon, light ? 1.2 : 1, includeMinor);
      if (!asp) continue;
      const meaning = (ASPECT_MEANING[asp.key] || ASPECT_MEANING.conjunction).gift;
      out.push({
        a,
        b,
        bodyA: a,
        bodyB: b,
        labelA: bodyName(a),
        labelB: bodyName(b),
        nameA: bodyName(a),
        nameB: bodyName(b),
        oneLine: `${bodyName(a)} ${asp.name.toLowerCase()} ${bodyName(b)}: ${meaning}.`,
        meaning,
        ...asp,
      });
    }
  }
  out.sort((x, y) => x.orb - y.orb || y.exactness - x.exactness);
  return out;
}

// Aliases for callers that use a different name for the same thing.
export const synastryAspects = interAspects;
export const synastryInterAspects = interAspects;

export function houseOverlays(natalA, natalB) {
  const bodiesA = synastryBodiesFor(natalA);
  const bodiesB = synastryBodiesFor(natalB);
  const bInA = bodiesB.map((body) => ({
    body,
    label: bodyName(body),
    house: natalA?.approx ? null : houseOf(natalB.points[body].lon, natalA.cusps),
  }));
  const aInB = bodiesA.map((body) => ({
    body,
    label: bodyName(body),
    house: natalB?.approx ? null : houseOf(natalA.points[body].lon, natalB.cusps),
  }));
  return { bInA, aInB, bInAHouses: bInA, aInBHouses: aInB };
}

export const houseOverlay = houseOverlays;

export function buildSynastry(profileA, profileB, buildChart = buildNatalChart, birthUTC) {
  // Accept profiles or already-built charts. Charts are recognised by their
  // `points` property.
  const toChart = (input) => {
    if (input && input.points) return input;
    const utc = birthUTC ? birthUTC(input) : null;
    return buildChart({ name: input.name, dateUTC: utc, lat: Number(input.lat), lon: Number(input.lon), offset: Number(input.offset), place: input.place, houseSystem: input.houseSystem || 'placidus' });
  };
  const chartA = toChart(profileA);
  const chartB = toChart(profileB);
  if (profileA?.timeUnknown) chartA.approx = true;
  if (profileB?.timeUnknown) chartB.approx = true;
  return {
    a: chartA,
    b: chartB,
    chartA,
    chartB,
    natalA: chartA,
    natalB: chartB,
    aspects: interAspects(chartA, chartB),
    interAspects: interAspects(chartA, chartB),
    houses: houseOverlays(chartA, chartB),
    houseOverlays: houseOverlays(chartA, chartB),
  };
}
