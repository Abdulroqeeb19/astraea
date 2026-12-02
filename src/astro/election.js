/* ============================================================
   ASTRAEA - electional astrology
   Evaluates the actual chart of the proposed moment at the
   proposed place: Ascendant, its ruler, the Moon, the planetary
   hour, the activity\'s own house and significators, and the
   transits to the natal chart. A good daily colour is not
   sufficient, so this engine never consults it.
   ============================================================ */

import {
  positionsAt, moonPhase, norm360, norm180, signIndex, gast, nextMoonIngress,
} from './astronomy.js';
import { transitsToNatal } from './chart.js';
import { essentialDignities, solarState } from './dignity.js';
import { SIGNS, PLANETS, bodyName, ordinal } from '../data/content.js';
import { phaseFor } from './lunar.js';

const MAJOR = [
  { key: 'conjunction', name: 'conjunction', angle: 0, tone: 'fusion' },
  { key: 'sextile', name: 'sextile', angle: 60, tone: 'easy' },
  { key: 'square', name: 'square', angle: 90, tone: 'hard' },
  { key: 'trine', name: 'trine', angle: 120, tone: 'easy' },
  { key: 'opposition', name: 'opposition', angle: 180, tone: 'hard' },
];

const BENEFICS = new Set(['Venus', 'Jupiter']);
const MALEFICS = new Set(['Mars', 'Saturn']);
const PERSONAL = ['Mercury', 'Venus', 'Mars'];
const CHALDEAN = ['Saturn', 'Jupiter', 'Mars', 'Sun', 'Venus', 'Mercury', 'Moon'];
const DAY_RULERS = ['Sun', 'Moon', 'Mars', 'Mercury', 'Jupiter', 'Venus', 'Saturn'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const signName = (sign) => SIGNS[((sign % 12) + 12) % 12].name;

/* ------------------------------------------------------------------ */
/* activities                                                         */
/* ------------------------------------------------------------------ */

/**
 * house    - the department the matter belongs to, judged from the Ascendant
 * sig      - the planet that carries the matter (Mercury for words, Venus for love...)
 * moonGood - signs that traditionally support this kind of beginning
 * moonAvoid- signs that work against it
 * phase    - 'waxing' for beginnings, 'waning' for endings and releases
 */
export const ACTIVITIES = [
  { key: 'business-registration', label: 'Register a business', category: 'Business', house: 10, sig: ['Mercury', 'Saturn'], moonGood: [1, 9], moonAvoid: [0, 8], phase: 'waxing', contract: true, needs: 'stable structures and a clean paper trail' },
  { key: 'company-launch', label: 'Launch a company', category: 'Business', house: 10, sig: ['Sun', 'Jupiter'], moonGood: [0, 1, 4, 9], moonAvoid: [6, 11], phase: 'waxing', needs: 'visibility, momentum and a strong Midheaven' },
  { key: 'contract-signing', label: 'Sign a contract', category: 'Business', house: 7, sig: ['Mercury', 'Saturn'], moonGood: [1, 9, 10], moonAvoid: [0, 8, 11], phase: 'any', contract: true, needs: 'Mercury direct, a fixed Moon and a dignified Saturn' },
  { key: 'investment', label: 'Make an investment', category: 'Finance', house: 2, sig: ['Jupiter', 'Venus'], moonGood: [1, 5, 9], moonAvoid: [0, 7], phase: 'waxing', needs: 'a strong Venus and Jupiter and no Moon-Saturn affliction' },
  { key: 'financial-negotiation', label: 'Financial negotiation', category: 'Finance', house: 8, sig: ['Mercury', 'Jupiter'], moonGood: [1, 6, 9], moonAvoid: [0, 7], phase: 'waxing', needs: 'Mercury in good condition and a composed Moon' },
  { key: 'job-application', label: 'Submit a job application', category: 'Career', house: 10, sig: ['Mercury', 'Sun'], moonGood: [0, 2, 5], moonAvoid: [11, 7], phase: 'waxing', contract: true, needs: 'waxing Moon and direct Mercury' },
  { key: 'interview', label: 'Attend an interview', category: 'Career', house: 10, sig: ['Mercury', 'Sun'], moonGood: [0, 2, 4], moonAvoid: [11, 7], phase: 'waxing', needs: 'a dignified Ascendant ruler and a clean Mercury' },
  { key: 'engagement', label: 'Propose or get engaged', category: 'Relationships', house: 7, sig: ['Venus', 'Moon'], moonGood: [1, 6, 11], moonAvoid: [7, 0], phase: 'waxing', needs: 'a strong Venus and an unafflicted Moon' },
  { key: 'wedding', label: 'Wedding', category: 'Relationships', house: 7, sig: ['Venus', 'Moon'], moonGood: [1, 6, 11], moonAvoid: [7, 9, 0], phase: 'waxing', needs: 'fixed signs, a dignified Venus and no Mars-Moon contact' },
  { key: 'relationship-talk', label: 'Difficult relationship conversation', category: 'Relationships', house: 7, sig: ['Mercury', 'Venus'], moonGood: [1, 6, 9], moonAvoid: [7, 0, 10], phase: 'any', needs: 'Mercury direct and a Moon that is not void' },
  { key: 'school-registration', label: 'School or course registration', category: 'Education', house: 9, sig: ['Mercury', 'Jupiter'], moonGood: [2, 5, 9], moonAvoid: [11, 7], phase: 'waxing', contract: true, needs: 'Mercury direct and a supportive Jupiter' },
  { key: 'exam', label: 'Sit an examination', category: 'Education', house: 3, sig: ['Mercury', 'Moon'], moonGood: [2, 5, 9], moonAvoid: [8, 11], phase: 'waxing', needs: 'a clear, fast Moon and a strong Mercury' },
  { key: 'academic-application', label: 'Academic application', category: 'Education', house: 9, sig: ['Mercury', 'Jupiter'], moonGood: [2, 5, 9], moonAvoid: [8, 11], phase: 'waxing', contract: true, needs: 'Mercury direct and Jupiter dignified' },
  { key: 'website-launch', label: 'Launch a website', category: 'Technology', house: 3, sig: ['Mercury', 'Uranus'], moonGood: [2, 10, 1], moonAvoid: [11, 7], phase: 'waxing', contract: true, needs: 'waxing Moon and Mercury direct' },
  { key: 'software-release', label: 'Release software', category: 'Technology', house: 3, sig: ['Mercury', 'Mars'], moonGood: [2, 10, 0], moonAvoid: [11, 6], phase: 'waxing', contract: true, needs: 'Mercury direct and a Moon that is not void' },
  { key: 'travel-start', label: 'Begin a journey', category: 'Travel', house: 9, sig: ['Moon', 'Mercury'], moonGood: [2, 8, 9], moonAvoid: [3, 7], phase: 'waxing', needs: 'a Moon in a moving sign and no Moon-Mars square' },
  { key: 'relocation', label: 'Move house or relocate', category: 'Travel', house: 4, sig: ['Moon', 'Saturn'], moonGood: [1, 3, 9], moonAvoid: [0, 7], phase: 'waning', needs: 'a settled Moon and a dignified Saturn for the foundation' },
  { key: 'meeting', label: 'Important meeting', category: 'Personal', house: 7, sig: ['Mercury', 'Venus'], moonGood: [1, 2, 6], moonAvoid: [0, 7], phase: 'any', needs: 'a clean Mercury and a Moon above the horizon' },
  { key: 'presentation', label: 'Presentation or pitch', category: 'Personal', house: 10, sig: ['Mercury', 'Sun'], moonGood: [0, 2, 4], moonAvoid: [11, 7], phase: 'waxing', needs: 'a strong Midheaven and direct Mercury' },
  { key: 'personal-project', label: 'Begin a personal project', category: 'Personal', house: 5, sig: ['Sun', 'Venus'], moonGood: [0, 1, 4], moonAvoid: [6, 11], phase: 'waxing', needs: 'a waxing Moon and a dignified chart ruler' },
  /* Games of chance are judged from the fifth house, the department of
     speculation and play, with the Moon for the fluctuation of fortune and
     Jupiter for the gain. The engine still ranks a moment and a time; it does
     not predict an outcome, and the results page keeps that caveat. */
  { key: 'lottery-ticket', label: 'Buy a lottery or lotto ticket', category: 'Chance', house: 5, sig: ['Jupiter', 'Moon'], moonGood: [1, 3, 8], moonAvoid: [7, 9], phase: 'waxing', needs: 'a waxing Moon, a dignified Jupiter and a Moon that is not void of course' },
  { key: 'casino-gambling', label: 'Play casino or table games', category: 'Chance', house: 5, sig: ['Jupiter', 'Venus'], moonGood: [1, 3, 8], moonAvoid: [7, 9], phase: 'waxing', needs: 'a strong fifth-house ruler, a benefic on the Ascendant and a settled Moon' },
  { key: 'sports-betting', label: 'Place a sports bet', category: 'Chance', house: 5, sig: ['Mars', 'Jupiter'], moonGood: [0, 3, 8], moonAvoid: [7, 9], phase: 'waxing', needs: 'a direct Mars for the contest and an unafflicted Jupiter for the return' },
];

export const CATEGORIES = [...new Set(ACTIVITIES.map((a) => a.category))];
export const activityByKey = (key) => ACTIVITIES.find((a) => a.key === key) || ACTIVITIES[0];

/* ------------------------------------------------------------------ */
/* event chart                                                        */
/* ------------------------------------------------------------------ */

function obliquity(dateUTC) {
  const jd = dateUTC.getTime() / 86400000 + 2440587.5;
  const T = (jd - 2451545) / 36525;
  return 23.439291 - 0.0130042 * T;
}

/** Ascendant and Midheaven for the proposed moment and place. */
export function ascendantAt(dateUTC, lat, lon) {
  const eps = obliquity(dateUTC);
  const ramc = norm360(gast(dateUTC) * 15 + lon);
  const phi = (lat * Math.PI) / 180;
  const asc = norm360(
    Math.atan2(
      Math.cos((ramc * Math.PI) / 180),
      -(Math.sin((ramc * Math.PI) / 180) * Math.cos((eps * Math.PI) / 180) +
        Math.tan(phi) * Math.sin((eps * Math.PI) / 180)),
    ) * (180 / Math.PI),
  );
  const mc = norm360(
    Math.atan2(
      Math.sin((ramc * Math.PI) / 180),
      Math.cos((ramc * Math.PI) / 180) * Math.cos((eps * Math.PI) / 180),
    ) * (180 / Math.PI),
  );
  return { asc, mc, ramc, eps };
}

/* ------------------------------------------------------------------ */
/* sunrise, sunset, planetary hours                                   */
/* ------------------------------------------------------------------ */

function dayOfYear(y, m, d) {
  const start = Date.UTC(y, 0, 1);
  return Math.floor((Date.UTC(y, m - 1, d) - start) / 86400000) + 1;
}

/** Sunrise and sunset as decimal local hours; null in polar day/night. */
export function sunTimes(y, m, d, lat, lon, offset) {
  const N = dayOfYear(y, m, d);
  const decl = (23.44 * Math.PI) / 180 * Math.sin((2 * Math.PI * (N - 81)) / 365);
  const B = (2 * Math.PI * (N - 81)) / 364;
  const eot = 9.87 * Math.sin(2 * B) - 7.53 * Math.cos(B) - 1.5 * Math.sin(B); // minutes
  const solarNoonUtc = 12 - lon / 15 - eot / 60;
  const phi = (lat * Math.PI) / 180;
  const cosH = (Math.sin((-0.833 * Math.PI) / 180) - Math.sin(phi) * Math.sin(decl)) /
    (Math.cos(phi) * Math.cos(decl));
  if (cosH > 1 || cosH < -1) return null;
  const H = (Math.acos(cosH) * 180) / Math.PI;
  return {
    riseUtc: solarNoonUtc - H / 15,
    setUtc: solarNoonUtc + H / 15,
  };
}

/** The planetary hour in force, for the day and local time. */
export function planetaryHour(dateLocal, lat, lon, offset) {
  const y = dateLocal.getFullYear(), m = dateLocal.getMonth() + 1, d = dateLocal.getDate();
  const dayRuler = DAY_RULERS[dateLocal.getDay()];
  const st = sunTimes(y, m, d, lat, lon, offset);
  if (!st) return null;
  // Convert solar times (UTC hours) to local decimal hours.
  const rise = st.riseUtc + offset;
  const set = st.setUtc + offset;
  const h = dateLocal.getHours() + dateLocal.getMinutes() / 60;
  const dayLen = set - rise;
  const nightLen = 24 - dayLen;
  if (dayLen <= 0 || nightLen <= 0) return null;
  const startIndex = CHALDEAN.indexOf(dayRuler);
  let index;
  if (h >= rise && h < set) {
    index = Math.floor(((h - rise) / dayLen) * 12);
  } else {
    const elapsed = h >= set ? h - set : h + (24 - set);
    index = 12 + Math.floor((elapsed / nightLen) * 12);
  }
  const ruler = CHALDEAN[(startIndex + index) % 7];
  return { ruler, index, dayRuler, rise, set };
}

/* ------------------------------------------------------------------ */
/* moon condition                                                     */
/* ------------------------------------------------------------------ */

function moonAspectsAt(positions, dateUTC, ingressTime) {
  const moon = positions.Moon;
  const out = [];
  for (const body of ['Sun', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Pluto']) {
    const p = positions[body];
    if (!p) continue;
    const sep = norm180(moon.lon - p.lon);
    const rel = moon.speed - p.speed;
    if (!rel) continue;
    for (const asp of MAJOR) {
      const d = norm180(sep - asp.angle);
      const orb = asp.key === 'conjunction' ? 7 : 5;
      if (Math.abs(d) > orb) continue;
      const applying = d * rel < 0;
      const hours = applying ? Math.abs(d) / Math.abs(rel) * 24 : null;
      const beforeIngress = hours !== null && ingressTime && dateUTC.getTime() + hours * 3600000 < ingressTime;
      out.push({
        body, aspect: asp.key, name: asp.name, tone: asp.tone, orb: Math.abs(d),
        applying, hours, beforeIngress, separation: sep,
      });
    }
  }
  out.sort((a, b) => Number(b.applying) - Number(a.applying) || a.orb - b.orb);
  return out;
}



function moonState(sign) {
  const d = essentialDignities('Moon', sign);
  if (d.some((x) => x.kind === 'domicile')) return 'at home in';
  if (d.some((x) => x.kind === 'exaltation')) return 'exalted in';
  if (d.some((x) => x.kind === 'detriment')) return 'in detriment in';
  if (d.some((x) => x.kind === 'fall')) return 'in fall in';
  return 'peregrine in';
}

/* ------------------------------------------------------------------ */
/* one moment                                                         */
/* ------------------------------------------------------------------ */

export function evaluateMoment({ natal, activity, dateUTC, dateLocal, lat, lon, offset, ingress: dayIngress, positions: givenPositions }) {
  /* A month scan judges several matters at the same instant, so it computes the
     positions once and hands them in. Every other caller omits it. */
  const positions = givenPositions || positionsAt(dateUTC);
  let ingress = dayIngress;
  if (ingress && ingress.time && dateUTC.getTime() > ingress.time) {
    try { ingress = nextMoonIngress(dateUTC); } catch { ingress = dayIngress; }
  }
  const { asc, mc } = ascendantAt(dateUTC, lat, lon);
  const ascSign = signIndex(asc);
  const houseOf = (lon) => ((signIndex(lon) - ascSign + 12) % 12) + 1;
  const moon = positions.Moon;
  const moonSign = signIndex(moon.lon);
  const mp = moonPhase(dateUTC);
  const phase = phaseFor(mp.angle);
  const waxing = mp.angle < 180;
  const hour = planetaryHour(dateLocal, lat, lon, offset);
  const aspects = moonAspectsAt(positions, dateUTC, ingress?.time);
  const applying = aspects.filter((a) => a.applying);
  const voc = !applying.some((a) => a.beforeIngress);

  const parts = [];
  const flags = [];
  let score = 50;

  /* --- the Moon --- */
  const md = essentialDignities('Moon', moonSign);
  if (md.some((d) => ['domicile', 'exaltation'].includes(d.kind))) { score += 5; parts.push('Moon in dignity adds steadiness'); }
  if (md.some((d) => ['detriment', 'fall'].includes(d.kind))) { score -= 4; parts.push('Moon in a weak sign adds drift'); }

  if (activity.moonGood.includes(moonSign)) { score += 9; parts.push(`Moon in ${signName(moonSign)} suits this matter`); }
  else if (activity.moonAvoid.includes(moonSign)) { score -= 9; parts.push(`Moon in ${signName(moonSign)} works against this matter`); }

  if (activity.phase === 'waxing') {
    if (waxing) { score += 5; parts.push('waxing Moon supports a beginning'); }
    else { score -= 4; parts.push('waning Moon is better for endings than beginnings'); }
  }
  if (mp.illumination > 0.97 && mp.angle > 170 && mp.angle < 190) {
    score -= 3; parts.push('full Moon: culmination light, not starting light');
  }

  if (houseOf(moon.lon) === activity.house) { score += 4; parts.push(`Moon occupies the ${ordinal(activity.house)} house of the matter`); }

  /* --- applying Moon aspects --- */
  for (const a of applying.slice(0, 6)) {
    const other = a.body;
    if (BENEFICS.has(other)) {
      if (a.tone === 'easy' || a.key === 'conjunction') { score += 5; parts.push(`Moon ${a.name} ${other} - a supporting contact`); }
      else { score += 1; parts.push(`Moon ${a.name} ${other} - friction inside a benefit`); }
    } else if (MALEFICS.has(other)) {
      if (a.tone === 'hard' || a.key === 'conjunction') {
        score -= 7;
        parts.push(`Moon ${a.name} ${other} - pressure on the emotional tone`);
        if (a.name === 'conjunction' || a.name === 'opposition') flags.push(`Moon ${a.name} ${other}`);
      } else { score += 2; parts.push(`Moon ${a.name} ${other} - difficulty that can be worked with`); }
    } else if (a.tone === 'hard') {
      score -= 2;
      parts.push(`Moon ${a.name} ${other} - a distractor`);
    } else {
      score += 2;
    }
  }
  if (voc) { score -= 28; flags.push('Moon void of course'); parts.push('the Moon makes no applying aspect before it changes sign'); }

  /* --- Ascendant and its ruler --- */
  const ascRuler = ['Mars', 'Venus', 'Mercury', 'Moon', 'Sun', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Saturn', 'Jupiter'][ascSign];
  const rulerPos = positions[ascRuler];
  const rulerCond = planetCondition(positions, ascRuler);
  score += clamp(rulerCond.points, -8, 8);
  if (rulerCond.points) parts.push(`Ascendant ruler ${ascRuler} is ${rulerCond.label.toLowerCase()}`);
  if (rulerPos.retro) { score -= 4; parts.push(`${ascRuler} retrograde slows the outcome`); }
  if (asc % 30 > 27) { score -= 6; flags.push('late Ascendant'); parts.push('Ascendant in its last degrees: the matter may be already decided'); }
  if (asc % 30 < 1) { score += 2; parts.push('Ascendant at the first degree of a sign - a clean start'); }

  /* --- the activity house and its ruler --- */
  const houseSign = (ascSign + activity.house - 1) % 12;
  const houseRuler = ['Mars', 'Venus', 'Mercury', 'Moon', 'Sun', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Saturn', 'Jupiter'][houseSign];
  for (const body of ['Sun', 'Moon', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Pluto']) {
    if (houseOf(positions[body].lon) !== activity.house) continue;
    if (BENEFICS.has(body)) { score += 4; parts.push(`${body} occupies the ${ordinal(activity.house)} house`); }
    if (MALEFICS.has(body)) { score -= 5; parts.push(`${body} occupies the ${ordinal(activity.house)} house - heaviness there`); }
  }
  const hRulerCond = planetCondition(positions, houseRuler);
  score += clamp(Math.round(hRulerCond.points / 2), -4, 4);

  /* --- significators --- */
  for (const sig of activity.sig) {
    const c = planetCondition(positions, sig);
    score += clamp(Math.round(c.points * 0.8), -8, 8);
    if (c.points) parts.push(`${sig} is ${c.label.toLowerCase()} in ${signName(signIndex(positions[sig].lon))}`);
    if (positions[sig].retro) {
      const penalty = sig === 'Mercury' ? (activity.contract ? 24 : 8) : 7;
      score -= penalty;
      parts.push(`${sig} retrograde at the elected moment`);
      if (sig === 'Mercury' && activity.contract) flags.push('Mercury retrograde for a signed or published matter');
    }
    if (c.combust) { score -= 5; parts.push(`${sig} is combust - hidden in the Sun`); }
    if (c.cazimi) { score += 6; parts.push(`${sig} is cazimi - unusually empowered`); }
    if (houseOf(positions[sig].lon) === activity.house) { score += 3; parts.push(`${sig} sits in the house of the matter`); }
  }

  /* --- benefics and malefics generally --- */
  for (const b of ['Venus', 'Jupiter']) {
    const c = planetCondition(positions, b);
    score += clamp(Math.round(c.points / 2), -2, 3);
  }

  /* --- retrogrades --- */
  const retro = ['Mercury', 'Venus', 'Mars'].filter((b) => positions[b].retro);
  if (retro.length) { score -= retro.length * 3; parts.push(`${retro.join(', ')} retrograde`); }

  /* --- planetary hour --- */
  if (hour) {
    if (activity.sig.includes(hour.ruler)) { score += 4; parts.push(`${hour.ruler} hour supports the significator`); }
    else if (BENEFICS.has(hour.ruler)) { score += 3; parts.push(`${hour.ruler} hour is a gentle hour`); }
    else if (MALEFICS.has(hour.ruler)) { score -= 3; parts.push(`${hour.ruler} hour is a hard hour`); }
  }

  /* --- natal transits --- */
  const hits = transitsToNatal(natal, positions, 2.2).slice(0, 5);
  const relevant = [];
  for (const h of hits) {
    const toLuminary = ['Sun', 'Moon', 'Ascendant', 'Venus'].includes(h.natalPoint);
    if (!toLuminary) continue;
    if (BENEFICS.has(h.transit)) { score += h.aspect.tone === 'hard' ? 1 : 3; relevant.push(`${h.transit} ${h.aspect.name.toLowerCase()} your natal ${bodyName(h.natalPoint)}`); }
    else if (MALEFICS.has(h.transit) && h.aspect.tone === 'hard') { score -= 5; relevant.push(`${h.transit} ${h.aspect.name.toLowerCase()} your natal ${bodyName(h.natalPoint)}`); }
  }

  score = Math.round(clamp(score, 0, 100));
  const hardVeto = flags.some((f) => /void|Mercury retrograde/i.test(f));

  return {
    dateUTC, dateLocal, asc, mc, ascSign, ascRuler, moonSign, moonLon: moon.lon,
    moonPhase: phase, illumination: mp.illumination, waxing, voc, aspects, applying,
    hour, score, parts, flags, relevant, hardVeto,
    houseSign, houseRuler, houses: { asc: ascSign + 1, moon: houseOf(moon.lon) },
  };
}

function planetCondition(positions, body) {
  const p = positions[body];
  if (!p) return { points: 0, label: 'unplaced', combust: false, cazimi: false };
  const sign = signIndex(p.lon);
  const ess = essentialDignities(body, sign);
  let points = 0;
  for (const d of ess) {
    if (d.kind === 'domicile') points += 4;
    if (d.kind === 'exaltation') points += 3;
    if (d.kind === 'detriment') points -= 4;
    if (d.kind === 'fall') points -= 3;
  }
  if (p.retro) points -= 2;
  const sun = positions.Sun;
  const solar = solarState(body, p.lon, sun.lon);
  if (solar) {
    points += solar.key === 'cazimi' ? 4 : solar.key === 'combust' ? -3 : solar.key === 'beams' ? -1 : 0;
  }
  const label = ess.length
    ? ess.map((d) => d.label.toLowerCase()).join(' + ')
    : points >= 0 ? 'free of affliction' : 'afflicted';
  return {
    points, label, dignity: ess,
    combust: solar?.key === 'combust',
    cazimi: solar?.key === 'cazimi',
  };
}

/* ------------------------------------------------------------------ */
/* the search                                                         */
/* ------------------------------------------------------------------ */

function suitability(score) {
  if (score >= 72) return 'High';
  if (score >= 60) return 'Good';
  if (score >= 48) return 'Workable';
  return 'Weak';
}

const fmtTime = (d) => d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
const fmtAtPlace = (utc, offset) => new Date(utc.getTime() + offset * 3600000)
  .toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'UTC' });
const fmtDate = (d) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
const fmtDateShort = (d) => d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });

/**
 * Scan a range and return ranked windows. Times are local to the place.
 */
export function findWindows(opts) {
  const {
    natal, activity, lat, lon, offset, tz,
    fromDate, toDate, startHour = 9, endHour = 18,
    stepMinutes = 20, skipWeekends = false, strictVoid = true,
  } = opts;

  const act = typeof activity === 'string' ? activityByKey(activity) : activity;
  const slots = [];
  let cursor = new Date(fromDate.getFullYear(), fromDate.getMonth(), fromDate.getDate());
  const end = new Date(toDate.getFullYear(), toDate.getMonth(), toDate.getDate());
  let dayCount = 0;

  while (cursor <= end && dayCount < 62) {
    dayCount++;
    const y = cursor.getFullYear(), m = cursor.getMonth(), d = cursor.getDate();
    if (skipWeekends && (cursor.getDay() === 0 || cursor.getDay() === 6)) {
      cursor = new Date(y, m, d + 1);
      continue;
    }
    // Ingress for this local day, used to judge void-of-course.
    const noonUtc = new Date(Date.UTC(y, m, d, 12) - offset * 3600000);
    let ingress = null;
    try { ingress = nextMoonIngress(noonUtc); } catch { ingress = null; }

    for (let mins = startHour * 60; mins <= endHour * 60; mins += stepMinutes) {
      const hh = Math.floor(mins / 60), mm = mins % 60;
      const dateLocal = new Date(y, m, d, hh, mm);
      const dateUTC = new Date(Date.UTC(y, m, d, hh, mm) - offset * 3600000);
      const ev = evaluateMoment({
        natal, activity: act, dateUTC, dateLocal, lat, lon, offset, ingress,
      });
      slots.push({ ...ev, mins, hh, mm });
    }
    cursor = new Date(y, m, d + 1);
  }

  /* group contiguous qualifying slots into windows */
  const windows = [];
  let run = [];
  const flush = () => {
    if (run.length >= 2) {
      const avg = Math.round(run.reduce((s, x) => s + x.score, 0) / run.length);
      const peak = Math.max(...run.map((x) => x.score));
      windows.push({
        dayKey: run[0].dateLocal.toDateString(),
        start: run[0].dateLocal, end: new Date(run[run.length - 1].dateLocal.getTime() + stepMinutes * 60000),
        score: Math.round(avg * 0.6 + peak * 0.4), peak,
        slots: run.slice(), flags: [...new Set(run.flatMap((x) => x.flags))],
        hardVeto: run.every((x) => x.hardVeto),
      });
    }
    run = [];
  };
  for (const s of slots) {
    const ok = s.score >= 50 && !(strictVoid && s.voc);
    if (ok) {
      if (run.length && s.dateLocal - run[run.length - 1].dateLocal > 21 * 60000) flush();
      run.push(s);
    } else flush();
  }
  flush();

  // best window per day
  const byDay = new Map();
  for (const w of windows) {
    const cur = byDay.get(w.dayKey);
    if (!cur || w.score > cur.score) byDay.set(w.dayKey, w);
  }
  const moonOf = (w) => w.slots[Math.floor(w.slots.length / 2)].moonSign;
  const moonPreference = (w) =>
    (act.moonGood.includes(moonOf(w)) ? 1 : 0) - (act.moonAvoid.includes(moonOf(w)) ? 1 : 0);
  const ranked = [...byDay.values()].sort((a, b) =>
    b.score - a.score ||
    a.flags.length - b.flags.length ||
    moonPreference(b) - moonPreference(a));
  const clean = ranked.filter((w) => !w.hardVeto);
  // Prefer windows with no structural warnings at all (late Ascendant, etc.).
  const pristine = clean.filter((w) => !w.flags.includes('late Ascendant'));
  let chosen = (pristine.length ? pristine : clean.length ? clean : ranked).slice(0, 4);

  // If the strict rules left nothing, fall back to the best individual moments
  // so the answer is "here is the least bad window", never an empty screen.
  if (!chosen.length) {
    const best = [...slots].sort((a, b) => b.score - a.score).slice(0, 8);
    const byDayFallback = new Map();
    for (const s of best) {
      const k = s.dateLocal.toDateString();
      if (!byDayFallback.has(k)) byDayFallback.set(k, s);
    }
    chosen = [...byDayFallback.values()].slice(0, 4).map((s) => ({
      dayKey: s.dateLocal.toDateString(),
      start: s.dateLocal,
      end: new Date(s.dateLocal.getTime() + stepMinutes * 60000),
      score: s.score, peak: s.score, slots: [s], flags: s.flags, hardVeto: s.hardVeto,
      fallback: true,
    }));
  }

  return {
    activity: act,
    slots: slots.length,
    days: dayCount,
    windows: chosen,
    allWindows: ranked,
    recommendation: chosen[0] || null,
    alternatives: chosen.slice(1),
    searched: { fromDate, toDate, startHour, endHour },
  };
}

/* ------------------------------------------------------------------ */
/* explanations                                                       */
/* ------------------------------------------------------------------ */

export function explainWindow(w, natal, activity, offset = 0) {
  const s = w.slots[Math.floor(w.slots.length / 2)];
  const moonSign = signName(s.moonSign);
  const aspectList = s.applying.slice(0, 4).map((a) => {
    const when = a.beforeIngress && a.hours ? `exact around ${fmtAtPlace(new Date(s.dateUTC.getTime() + a.hours * 3600000), offset)}` : 'exact after the change of sign';
    return {
      text: `Moon ${a.name} ${bodyName(a.body)} (${a.orb.toFixed(1)}° orb, ${when})`,
      tone: a.tone,
    };
  });

  return {
    date: fmtDate(w.start),
    weekday: WEEKDAYS[w.start.getDay()],
    time: `${fmtTime(w.start)}-${fmtTime(w.end)}`,
    suitability: suitability(w.score),
    score: w.score,
    moon: {
      headline: `Moon in ${moonSign}, ${s.moonPhase.name.toLowerCase()}, ${Math.round(s.illumination * 100)}% lit`,
      body: `The Moon is ${moonState(s.moonSign)} ${moonSign}${s.voc ? ', and void of course - it makes no applying aspect before leaving the sign' : ', with applying contacts before it changes sign'}. ` +
        `${s.waxing ? 'It is waxing, so effort put in now is still building.' : 'It is waning, so the moment favours completion and release more than fresh starts.'}`,
    },
    aspects: aspectList.length ? aspectList.map((a) => a.text) : ['No applying Moon aspects within orb before the next sign change.'],
    natal: s.relevant.length ? s.relevant : ['No tight contacts to your Sun, Moon, Ascendant or Venus at this time.'],
    complications: [
      ...w.flags,
      ...(s.hour ? [`${s.hour.ruler} planetary hour (${s.hour.dayRuler} day)`] : []),
    ],
    ascendant: `Ascendant ${signName(s.ascSign)} at ${(s.asc % 30).toFixed(1)}°, ruled by ${s.ascRuler}; the ${ordinal(activity.house)} house of the matter falls in ${signName(s.houseSign)}.`,
    scoreParts: s.parts.slice(0, 8),
  };
}

export function whyPreferred(best, other, activity) {
  const mi = (w) => w.slots[Math.floor(w.slots.length / 2)];
  const a = mi(best), b = mi(other);
  const delta = best.score - other.score;
  const reasons = [];

  if (a.voc !== b.voc) {
    reasons.push(b.voc
      ? 'this window is not void of course, and the alternative is'
      : 'both are compromised on the Moon, but this one scores higher overall');
  }

  if (a.moonSign !== b.moonSign) {
    const goodA = activity?.moonGood?.includes(a.moonSign);
    const goodB = activity?.moonGood?.includes(b.moonSign);
    if (goodA && !goodB) {
      reasons.push(`the Moon is in ${signName(a.moonSign)}, a sign that supports this matter, rather than ${signName(b.moonSign)}`);
    } else if (!goodA && goodB) {
      reasons.push(`the alternative\'s Moon sign is the stronger one for this matter, so the difference is coming from other factors`);
    } else {
      reasons.push(`the Moon is in ${signName(a.moonSign)} rather than ${signName(b.moonSign)}, and the other factors decide it`);
    }
  }

  const onlyA = a.parts.filter((p) => !b.parts.includes(p));
  const onlyB = b.parts.filter((p) => !a.parts.includes(p));
  if (onlyA.length) reasons.push(`this moment has ${onlyA.slice(0, 2).join('; ')}`);
  if (onlyB.length) reasons.push(`the alternative has ${onlyB.slice(0, 2).join('; ')}`);
  if (!reasons.length) reasons.push('the same factors apply, and this window holds a higher average across the run');

  return `${delta >= 0 ? '+' : ''}${delta} points: ${reasons.join('; ')}.`;
}

export { fmtDate, fmtDateShort, fmtTime, suitability, signName };
