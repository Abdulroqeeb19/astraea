/* ============================================================
   ASTRAEA - planetary dignity and condition
   Traditional assessment: essential dignity, triplicity, terms,
   faces, sect, solar condition, angularity, reception and
   dispositor chains.
   ============================================================ */

import { norm360 } from './astronomy.js';
import { DIGNITIES } from '../data/content.js';

/** Traditional (seven-planet) sign rulers - the basis for dispositors. */
export const TRAD_RULERS = [
  'Mars', 'Venus', 'Mercury', 'Moon', 'Sun', 'Mercury',
  'Venus', 'Mars', 'Jupiter', 'Saturn', 'Saturn', 'Jupiter',
];

export const ELEMENTS = ['fire', 'earth', 'air', 'water'];
export const ELEMENT_OF_SIGN = (sign) => ELEMENTS[sign % 4];

/* Dorothean triplicity rulers: day, night, participating. */
export const TRIPLICITY = {
  fire: { day: 'Sun', night: 'Jupiter', part: 'Saturn' },
  earth: { day: 'Venus', night: 'Moon', part: 'Mars' },
  air: { day: 'Saturn', night: 'Mercury', part: 'Jupiter' },
  water: { day: 'Venus', night: 'Mars', part: 'Moon' },
};

/* Egyptian terms: upper degree of each bound, in zodiacal order. */
const TERMS = [
  [['Jupiter', 6], ['Venus', 12], ['Mercury', 20], ['Mars', 25], ['Saturn', 30]],
  [['Venus', 8], ['Mercury', 14], ['Jupiter', 22], ['Saturn', 27], ['Mars', 30]],
  [['Mercury', 6], ['Jupiter', 12], ['Venus', 17], ['Mars', 24], ['Saturn', 30]],
  [['Mars', 7], ['Venus', 13], ['Mercury', 19], ['Jupiter', 26], ['Saturn', 30]],
  [['Jupiter', 6], ['Venus', 11], ['Saturn', 18], ['Mercury', 24], ['Mars', 30]],
  [['Mercury', 7], ['Venus', 17], ['Jupiter', 21], ['Mars', 28], ['Saturn', 30]],
  [['Saturn', 6], ['Mercury', 14], ['Jupiter', 21], ['Venus', 28], ['Mars', 30]],
  [['Mars', 7], ['Venus', 11], ['Mercury', 19], ['Jupiter', 24], ['Saturn', 30]],
  [['Jupiter', 12], ['Venus', 17], ['Mercury', 21], ['Saturn', 26], ['Mars', 30]],
  [['Mercury', 7], ['Jupiter', 14], ['Venus', 22], ['Saturn', 26], ['Mars', 30]],
  [['Mercury', 7], ['Venus', 13], ['Jupiter', 20], ['Mars', 25], ['Saturn', 30]],
  [['Venus', 12], ['Jupiter', 16], ['Mercury', 19], ['Mars', 28], ['Saturn', 30]],
];

/* Chaldean faces, repeating every 10° from 0° Aries. */
const FACES = ['Mars', 'Sun', 'Venus', 'Mercury', 'Moon', 'Saturn', 'Jupiter'];

const TRADITIONAL = ['Sun', 'Moon', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn'];
const DIURNAL = new Set(['Sun', 'Jupiter', 'Saturn']);
const NOCTURNAL = new Set(['Moon', 'Venus', 'Mars']);
const BENEFICS = new Set(['Venus', 'Jupiter']);
const MALEFICS = new Set(['Mars', 'Saturn']);

export const isTraditional = (body) => TRADITIONAL.includes(body);

export function signOfLon(lon) {
  return Math.floor(norm360(lon) / 30);
}

export function degInSign(lon) {
  return norm360(lon) % 30;
}

export function essentialDignities(body, sign) {
  const d = DIGNITIES[body];
  if (!d) return [];
  const out = [];
  if (d.domicile.includes(sign)) out.push({ kind: 'domicile', label: 'Domicile' });
  if (d.exalt.includes(sign)) out.push({ kind: 'exaltation', label: 'Exaltation' });
  if (d.detriment.includes(sign)) out.push({ kind: 'detriment', label: 'Detriment' });
  if (d.fall.includes(sign)) out.push({ kind: 'fall', label: 'Fall' });
  return out;
}

export function triplicityFor(sign, isDay, body) {
  const set = TRIPLICITY[ELEMENT_OF_SIGN(sign)];
  const day = set.day, night = set.night, part = set.part;
  const role = isDay ? 'day' : 'night';
  const ruler = isDay ? day : night;
  return {
    rulers: set,
    role,
    ruler,
    holds: ruler === body,
    participating: part,
    participates: part === body,
    label: `${ruler} by ${role}${part === body ? ` (also participating)` : ''}`,
  };
}

export function termFor(sign, lon, body) {
  const deg = degInSign(lon);
  const row = TERMS[sign];
  let start = 0;
  for (const [ruler, end] of row) {
    if (deg < end) {
      return { ruler, start, end, holds: ruler === body, label: `${ruler} ${start}-${end}°` };
    }
    start = end;
  }
  return null;
}

export function faceFor(sign, lon, body) {
  const deg = degInSign(lon);
  const idx = sign * 3 + Math.floor(deg / 10);
  const ruler = FACES[idx % 7];
  return { ruler, holds: ruler === body, label: `${ruler} ${Math.floor(deg / 10) * 10}-${Math.floor(deg / 10) * 10 + 10}°` };
}

/** Distance from the Sun and the resulting solar condition. */
export function solarState(body, lon, sunLon) {
  if (body === 'Sun' || !isTraditional(body)) return null;
  const dist = Math.abs(((norm360(lon - sunLon) + 540) % 360) - 180);
  if (dist <= 0.283) return { key: 'cazimi', label: 'Cazimi', dist, weight: 5, note: 'in the heart of the Sun - unusually empowered' };
  if (dist <= 8.5) return { key: 'combust', label: 'Combust', dist, weight: -4, note: 'burned by the Sun - the planet acts through the ego' };
  if (dist <= 17) return { key: 'beams', label: 'Under the beams', dist, weight: -2, note: 'hidden in the Sun\'s light - the function works below the surface' };
  return { key: 'free', label: 'Free of the Sun', dist, weight: 0, note: '' };
}

export function angularity(house) {
  if ([1, 4, 7, 10].includes(house)) return { key: 'angular', label: 'Angular', weight: 3 };
  if ([2, 5, 8, 11].includes(house)) return { key: 'succedent', label: 'Succedent', weight: 1 };
  return { key: 'cadent', label: 'Cadent', weight: -2 };
}

/** Morning star = oriental of the Sun; Mercury takes the sect of its phase. */
export function orientation(body, lon, sunLon) {
  if (!['Mercury', 'Venus'].includes(body)) return null;
  const diff = norm360(lon - sunLon);
  return diff < 180
    ? { key: 'oriental', label: 'Oriental (rising before the Sun)' }
    : { key: 'occidental', label: 'Occidental (setting after the Sun)' };
}

export function sectStatus(body, isDay) {
  if (body === 'Mercury') return 'neutral';
  if (DIURNAL.has(body)) return isDay ? 'in sect' : 'out of sect';
  if (NOCTURNAL.has(body)) return isDay ? 'out of sect' : 'in sect';
  return 'neutral';
}

/* ------------------------------------------------------------------ */
/* reception and dispositors                                          */
/* ------------------------------------------------------------------ */

export function receptionsFor(natal, body) {
  const p = natal.points[body];
  if (!p) return [];
  const out = [];
  const mySign = signOfLon(p.lon);
  for (const other of TRADITIONAL) {
    if (other === body) continue;
    const q = natal.points[other];
    if (!q) continue;
    const theirSign = signOfLon(q.lon);
    const byDomicile = TRAD_RULERS[mySign] === other && TRAD_RULERS[theirSign] === body;
    const myExalt = DIGNITIES[body]?.exalt || [];
    const theirExalt = DIGNITIES[other]?.exalt || [];
    const byExalt = myExalt.includes(theirSign) && theirExalt.includes(mySign);
    if (byDomicile) out.push({ with: other, kind: 'domicile', label: `mutual reception with ${other} by domicile` });
    else if (byExalt) out.push({ with: other, kind: 'exaltation', label: `mutual reception with ${other} by exaltation` });
  }
  return out;
}

export function dispositorOf(body, lon) {
  return TRAD_RULERS[signOfLon(lon)];
}

export function dispositorChain(natal, body) {
  const chain = [];
  let current = body;
  const seen = new Set();
  for (let i = 0; i < 12; i++) {
    const p = natal.points[current];
    if (!p) break;
    const next = dispositorOf(current, p.lon);
    chain.push({ from: current, to: next });
    if (next === current) return { chain, final: current, loop: false, self: true };
    if (seen.has(next)) return { chain, final: next, loop: true, self: false };
    seen.add(next);
    current = next;
  }
  return { chain, final: current, loop: true, self: false };
}

export function finalDispositors(natal) {
  const finals = new Map();
  const loops = new Map();
  for (const body of TRADITIONAL) {
    const r = dispositorChain(natal, body);
    if (r.loop) loops.set(body, r);
    else finals.set(body, r.final);
  }
  const byFinal = new Map();
  for (const [body, final] of finals) {
    if (!byFinal.has(final)) byFinal.set(final, []);
    byFinal.get(final).push(body);
  }
  return { byFinal, loops };
}

/* ------------------------------------------------------------------ */
/* condition                                                          */
/* ------------------------------------------------------------------ */

const ESSENTIAL_POINTS = { domicile: 5, exaltation: 4, detriment: -5, fall: -4 };
const ESSENTIAL_RANK = ['domicile', 'exaltation', 'detriment', 'fall'];

export function labelForScore(score) {
  if (score >= 8) return { key: 'strong', label: 'Strong', tone: 'good' };
  if (score >= 4) return { key: 'good', label: 'Sound', tone: 'good' };
  if (score >= -3) return { key: 'mixed', label: 'Mixed', tone: 'mid' };
  if (score >= -8) return { key: 'weak', label: 'Compromised', tone: 'hard' };
  return { key: 'difficult', label: 'Difficult', tone: 'hard' };
}

/**
 * Everything the traditional and modern toolkit can say about one point:
 * essential dignity, triplicity, term, face, sect, solar phase, angularity,
 * retrogradation, receptions and dispositor.
 */
export function placementCondition(natal, p) {
  const body = p.body;
  const sign = p.sign;
  const lon = p.lon;
  const sunLon = natal.points.Sun.lon;
  const isDay = natal.dayChart;
  const trads = isTraditional(body);

  // The modern outer planets keep their own rulership dignities; only the
  // traditional toolkit (triplicity, terms, faces, sect, solar phase) is
  // restricted to the seven classical planets.
  const table = DIGNITIES[body];
  const hasDignityTable = !!table && ['domicile', 'exalt', 'detriment', 'fall'].some((k) => (table[k] || []).length > 0);
  const ess = hasDignityTable ? essentialDignities(body, sign) : [];
  const tri = trads ? triplicityFor(sign, isDay, body) : null;
  const term = trads ? termFor(sign, lon, body) : null;
  const face = trads ? faceFor(sign, lon, body) : null;
  const solar = solarState(body, lon, sunLon);
  const angle = angularity(p.house);
  const sect = trads ? sectStatus(body, isDay) : 'neutral';
  const orient = orientation(body, lon, sunLon);
  const receptions = trads ? receptionsFor(natal, body) : [];

  const notes = [];
  let score = 0;

  for (const d of ess) {
    score += ESSENTIAL_POINTS[d.kind] || 0;
    if (d.kind === 'domicile') notes.push('at home in its own sign - operates on its own terms');
    if (d.kind === 'exaltation') notes.push('honoured here - a guest with unusual authority');
    if (d.kind === 'detriment') notes.push('in the sign of its opposite - the function is asked to work against its grain');
    if (d.kind === 'fall') notes.push('in fall - the function is humbled and learns by being underestimated');
  }
  if (hasDignityTable && !ess.length) notes.push('peregrine - no essential dignity, so it borrows its power from placement and aspects');

  if (tri?.holds) { score += 3; notes.push(`triplicity ruler by ${tri.role} - a supporting hand in this element`); }
  else if (tri?.participates) { score += 1; notes.push('participating triplicity ruler - a secondary support'); }
  if (term?.holds) score += 2;
  if (face?.holds) score += 1;

  if (sect === 'in sect') { score += 2; notes.push('in sect - working with the chart\'s natural light'); }
  if (sect === 'out of sect') { score -= 2; notes.push('out of sect - effective, but it has to work harder to be heard'); }

  if (solar) {
    score += solar.weight;
    if (solar.key !== 'free') notes.push(`${solar.label.toLowerCase()} - ${solar.note}`);
  }

  score += angle.weight;
  if (angle.key === 'angular') notes.push('angular - its business is visible and consequential');
  if (angle.key === 'cadent') notes.push('cadent - it works behind the scenes rather than on the main stage');

  if (p.retro) { score -= 2; notes.push('retrograde at birth - the function turns inward before it turns outward'); }

  if (receptions.length) {
    score += 3;
    notes.push(receptions.map((r) => r.label).join('; '));
  }

  const disp = dispositorOf(body, lon);
  const chain = dispositorChain(natal, body);

  return {
    body, sign, house: p.house,
    essential: ess,
    essentialLabel: ess.length ? ess.map((d) => d.label).join(' + ') : (hasDignityTable ? 'Peregrine' : 'Not applicable'),
    triplicity: tri,
    term,
    face,
    solar,
    angularity: angle,
    sect,
    orientation: orient,
    retro: p.retro,
    receptions,
    dispositor: disp,
    chain,
    score,
    ...labelForScore(score),
    notes,
  };
}

/** Table of every placement plus the dispositor summary. */
export function dignityReport(natal) {
  const rows = natal.placements.map((p) => placementCondition(natal, p));
  const dispositors = finalDispositors(natal);
  return { rows, dispositors };
}
