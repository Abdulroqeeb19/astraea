import {
  BODIES, positionsAt, longitudeAt, signIndex, inSignParts, norm360, norm180,
  moonPhase, nextMoonIngress, nextEclipses, searchMoonPhase, houseOf, Astronomy,
} from './astronomy.js';
import { transitsToNatal, moonToNatal, transitToTransit, aspectBetween, buildNatalChart } from './chart.js';
import { SIGNS, PLANETS, HOUSES, WEEKDAY_RULER, ELEMENT_COMPAT } from '../data/content.js';
import { phaseFor, nextCardinal } from './lunar.js';
import { numerologyForDay, TONE } from './numerology.js';

const DAY = 86400000;
const HOUR = 3600000;
const MAJOR_ANGLES = [0, 60, 90, 120, 180];
const SCORED_BODIES = ['Sun', 'Moon', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Pluto'];

/* ------------------------------------------------------------------ */
/* helpers                                                            */
/* ------------------------------------------------------------------ */
export const isoDay = (d) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${dd}`;
};

export const signName = (lon) => SIGNS[signIndex(lon)].name;
export const signGlyph = (lon) => SIGNS[signIndex(lon)].glyph;

export function degString(lon) {
  const { deg, min } = inSignParts(lon);
  return `${deg}°${String(min).padStart(2, '0')}'`;
}

function localNoonUTC(y, m, d, offset) {
  return new Date(Date.UTC(y, m, d, 12, 0, 0) - offset * HOUR);
}



/* ------------------------------------------------------------------ */
/* monthly context: hourly samples for VOC + ingress                  */
/* ------------------------------------------------------------------ */
const MONTH_CACHE_MAX = 16;
const monthCache = new Map();
function monthCacheSet(key, value) {
  if (monthCache.has(key)) monthCache.delete(key);
  monthCache.set(key, value);
  if (monthCache.size > MONTH_CACHE_MAX) {
    const oldest = monthCache.keys().next().value;
    monthCache.delete(oldest);
  }
}

/* Hours between longitude samples, per body. The Moon stays at 1. */
const SAMPLE_STEP = {
  Moon: 1,
  Sun: 3, Mercury: 3, Venus: 3,
  Mars: 6, Jupiter: 6, Saturn: 6,
  Uranus: 12, Neptune: 12, Pluto: 12,
};

export function buildMonthContext(year, month, offset) {
  const key = `${year}-${month}-${offset}`;
  if (monthCache.has(key)) return monthCache.get(key);

  const ctxStart = new Date(Date.UTC(year, month, 1) - offset * HOUR - DAY);
  const ctxEnd = new Date(Date.UTC(year, month + 1, 1) - offset * HOUR + DAY);
  const hours = Math.round((ctxEnd - ctxStart) / HOUR) + 1;

  /* A body that moves a tenth of a degree a day is a straight line over half a
     day, so only the Moon needs an hourly sample: it covers 13° a day and every
     ingress and void-of-course boundary is found from its sign changes. The
     rest are sampled a few hours apart and read back through the same linear
     interpolation, which the Moon has always used between its samples. */
  const lon = {};
  const step = {};
  const sampleHours = {};
  for (const b of SCORED_BODIES) {
    const s = SAMPLE_STEP[b] || 1;
    const hs = [];
    for (let h = 0; h < hours; h += s) hs.push(h);
    if (hs[hs.length - 1] !== hours - 1) hs.push(hours - 1);
    const arr = new Float64Array(hs.length);
    for (let k = 0; k < hs.length; k++) {
      const t = Astronomy.MakeTime(new Date(ctxStart.getTime() + hs[k] * HOUR));
      arr[k] = longitudeAt(b, t);
    }
    lon[b] = arr;
    step[b] = s;
    sampleHours[b] = hs;
  }

  const atHour = (body, idx) => {
    const arr = lon[body];
    const s = step[body];
    const last = arr.length - 1;
    const i = Math.max(0, Math.min(last - 1, Math.floor(idx / s)));
    const h0 = sampleHours[body][i];
    const h1 = sampleHours[body][i + 1];
    const f = h1 > h0 ? Math.min(1, Math.max(0, (idx - h0) / (h1 - h0))) : 0;
    const a = arr[i], b2 = arr[i + 1];
    return norm360(a + norm180(b2 - a) * f);
  };

  // moon ingresses (sign changes)
  const ingresses = [];
  for (let h = 1; h < hours; h++) {
    const s0 = signIndex(atHour('Moon', h - 1));
    const s1 = signIndex(atHour('Moon', h));
    if (s0 !== s1) {
      let lo = h - 1, hi = h;
      for (let k = 0; k < 24; k++) {
        const mid = (lo + hi) / 2;
        if (signIndex(atHour('Moon', mid)) === s0) lo = mid; else hi = mid;
      }
      ingresses.push({
        hourFloat: (lo + hi) / 2,
        time: new Date(ctxStart.getTime() + ((lo + hi) / 2) * HOUR),
        sign: s1,
      });
    }
  }

  // void of course: from the last perfecting major aspect before each ingress
  const vocIntervals = [];
  for (const ing of ingresses) {
    let found = null;
    for (let h = ing.hourFloat; h > ing.hourFloat - 96; h -= 0.5) {
      const moon = atHour('Moon', h);
      for (const b of SCORED_BODIES) {
        if (b === 'Moon') continue;
        const pl = atHour(b, h);
        const plNext = atHour(b, h + 0.5);
        const diff = norm180(pl - moon);
        const diffNext = norm180(plNext - atHour('Moon', h + 0.5));
        for (const A of MAJOR_ANGLES) {
          const d0 = norm180(diff - A);
          const d1 = norm180(diffNext - A);
          if (d0 === 0 || Math.sign(d0) !== Math.sign(d1)) {
            if (Math.abs(diff) > 0.4 && Math.abs(diff) < 179.6) {
              const t = new Date(ctxStart.getTime() + h * HOUR);
              if (!found || t > found) found = t;
            }
          }
        }
      }
      if (found && h < ing.hourFloat - 6) break;
    }
    if (!found) found = new Date(ing.time.getTime() - 20 * HOUR);
    vocIntervals.push({ start: found, end: ing.time, sign: ing.sign });
  }

  const ctx = { year, month, offset, start: ctxStart, hours, lon, atHour, ingresses, vocIntervals };
  monthCacheSet(key, ctx);
  return ctx;
}

function vocFractionOfDay(ctx, dayStart, dayEnd) {
  let ms = 0;
  for (const v of ctx.vocIntervals) {
    const a = Math.max(dayStart.getTime(), v.start.getTime());
    const b = Math.min(dayEnd.getTime(), v.end.getTime());
    if (b > a) ms += b - a;
  }
  return Math.min(1, ms / DAY);
}

function vocAt(ctx, when) {
  const t = when.getTime();
  for (const v of ctx.vocIntervals) {
    if (t >= v.start.getTime() && t <= v.end.getTime()) return v;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* scoring                                                            */
/* ------------------------------------------------------------------ */
const PHASE_SCORE = [1.5, 3, -1, 2, 0.5, 0, -2.5, -1];
const MOON_HOUSE_SCORE = [3, 3, 1, 1, 4, -3, 1, -4, 1, 3, 4, -4];

const BENEFIC = new Set(['Venus', 'Jupiter']);
const MALEFIC = new Set(['Mars', 'Saturn', 'Pluto', 'Uranus', 'Neptune']);

const PLANET_FACTOR = {
  Sun: 0.75, Moon: 0.7, Mercury: 0.5, Venus: 1.05, Mars: 1.0, Jupiter: 1.15,
  Saturn: 1.1, Uranus: 0.85, Neptune: 0.8, Pluto: 1.0,
};
const POINT_FACTOR = {
  Sun: 1.35, Moon: 1.35, Ascendant: 1.2, Midheaven: 1.0, Venus: 0.9, Mars: 0.85,
  Jupiter: 0.85, Saturn: 0.8, Mercury: 0.6, Uranus: 0.5, Neptune: 0.5, Pluto: 0.6,
};

function aspectToneSign(transit, natalPoint, aspect) {
  if (aspect.tone === 'easy') return 1;
  if (aspect.tone === 'hard') return -1;
  if (aspect.tone === 'adjust') return 0;
  // conjunction: nature of the transiting body decides
  if (BENEFIC.has(transit)) return 1;
  if (MALEFIC.has(transit)) return -1;
  return 0.25;
}

function placementNature(body) {
  if (BENEFIC.has(body)) return 0.35;
  if (MALEFIC.has(body)) return -0.35;
  return 0;
}

export const SCORE_GREEN = 56;
export const SCORE_RED = 34;

export function colorFor(score) {
  if (score >= SCORE_GREEN) return 'green';
  if (score >= SCORE_RED) return 'yellow';
  return 'red';
}

export const COLOR_LABEL = {
  green: { label: 'Favorable', sub: 'green light - attempt, ask, begin' },
  yellow: { label: 'Mixed', sub: 'thin veil - mixed, proceed with care' },
  red: { label: 'Challenging', sub: 'withhold, protect, do not launch' },
};

/** Names for the components of the composite day score, in display order. */
export const COMPONENT_LABEL = {
  phase: 'Lunar phase',
  element: 'Moon element to your Sun',
  house: 'Moon house',
  voc: 'Void of course',
  moon: 'Moon to your chart',
  slow: 'Slow transits',
  retro: 'Retrogrades',
  eclipse: 'Eclipse',
  weekday: 'Weekday ruler',
  numerology: 'Personal day number',
};

/* ------------------------------------------------------------------ */
/* one day                                                            */
/* ------------------------------------------------------------------ */
export function analyseDay(natal, dateLocal, offset, num, ctx, eclipseIndex = new Map()) {
  const y = dateLocal.getFullYear(), m = dateLocal.getMonth(), d = dateLocal.getDate();
  const noon = localNoonUTC(y, m, d, offset);
  const trans = positionsAt(noon);
  const reasons = [];

  let score = 52;
  const components = { base: 52, phase: 0, element: 0, house: 0, voc: 0, moon: 0, slow: 0, retro: 0, eclipse: 0, weekday: 0, numerology: 0 };

  /* --- lunar phase --- */
  const mp = moonPhase(noon);
  const phase = phaseFor(mp.angle);
  const phaseIdx = phase.index;
  score += PHASE_SCORE[phaseIdx];
  components.phase = PHASE_SCORE[phaseIdx];
  reasons.push({ text: `${phase.name} - ${phase.reading.split('.')[0].toLowerCase()}.`, delta: PHASE_SCORE[phaseIdx] });

  /* --- moon sign / element --- */
  const moonSign = signIndex(trans.Moon.lon);
  const natalSunSign = natal.positions.Sun.sign;
  const rel = ELEMENT_COMPAT[SIGNS[moonSign].element][SIGNS[natalSunSign].element];
  const elementDelta = rel === 'same' ? 3 : rel === 'friendly' ? 2 : rel === 'steam' ? -1.5 : -3;
  score += elementDelta;
  components.element = elementDelta;
  if (Math.abs(elementDelta) >= 2) {
    reasons.push({
      text: `Moon in ${SIGNS[moonSign].name} - ${rel === 'same' || rel === 'friendly' ? 'resonant' : 'friction'} with your ${SIGNS[natalSunSign].element} Sun.`,
      delta: elementDelta,
    });
  }

  /* --- moon house --- */
  /* The cusps are a guess when the birth time is, so the house reading and its
     score are dropped rather than shown with false precision. */
  const approx = !!natal.approx;
  const moonHouse = houseOf(trans.Moon.lon, natal.cusps);
  if (!approx) {
    const houseDelta = MOON_HOUSE_SCORE[moonHouse - 1];
    score += houseDelta;
    components.house = houseDelta;
    reasons.push({ text: `Moon crosses your ${ordinal(moonHouse)} house - ${HOUSES[moonHouse - 1].theme}.`, delta: houseDelta });
  }

  /* --- void of course --- */
  const dayStart = new Date(Date.UTC(y, m, d) - offset * HOUR);
  const dayEnd = new Date(dayStart.getTime() + DAY);
  let vocPct = 0;
  if (ctx && !approx) vocPct = vocFractionOfDay(ctx, dayStart, dayEnd);
  const vocPenalty = -Math.round(vocPct * 11 * 10) / 10;
  components.voc = vocPenalty;
  if (vocPenalty < -1) {
    score += vocPenalty;
    reasons.push({
      text: `Moon void of course for ${Math.round(vocPct * 100)}% of the day - decisions made now tend not to hold.`,
      delta: vocPenalty,
    });
  }

  /* --- moon to natal --- */
  const moonHits = moonToNatal(natal, trans, 4.5);
  let moonDelta = 0;
  for (const hit of moonHits) {
    const tone = aspectToneSign('Moon', hit.natalPoint, hit.aspect);
    const f = POINT_FACTOR[hit.natalPoint] ?? 0.5;
    const mag = tone * f * hit.strength * 1.8;
    moonDelta += mag;
    if (Math.abs(mag) > 1.3) {
      reasons.push({
        text: `Luna ${hit.aspect.name.toLowerCase()} natal ${hit.natalPoint} - ${hit.aspect.tone === 'easy' ? 'a small current running your way' : 'a mood that needs managing'}.`,
        delta: mag,
      });
    }
  }
  components.moon = Math.max(-6, Math.min(6, moonDelta));
  score += components.moon;

  /* --- slow transits to natal --- */
  const slowHits = transitsToNatal(natal, trans, 2.6).filter((h) => h.transit !== 'Sun');
  let slowDelta = 0;
  const scoredSlow = [];
  for (const hit of slowHits) {
    const tone = aspectToneSign(hit.transit, hit.natalPoint, hit.aspect);
    const mag = tone * PLANET_FACTOR[hit.transit] * (POINT_FACTOR[hit.natalPoint] ?? 0.5)
      * (0.45 + hit.strength) * 2.2;
    slowDelta += mag;
    scoredSlow.push({ ...hit, mag });
  }
  slowDelta = Math.max(-14, Math.min(14, slowDelta));
  components.slow = slowDelta;
  score += slowDelta;
  scoredSlow.sort((a, b) => Math.abs(b.mag) - Math.abs(a.mag));
  for (const hit of scoredSlow.slice(0, 2)) {
    const tk = PLANETS[hit.transit]?.keyword ?? hit.transit;
    const pk = PLANETS[hit.natalPoint]?.keyword ?? hit.natalPoint.toLowerCase();
    const line = hit.aspect.tone === 'easy'
      ? `${tk} opens ${pk} - a door that is genuinely open`
      : hit.aspect.tone === 'hard'
        ? `${tk} presses on ${pk} - the pressure point of the day`
        : `${tk} asks ${pk} to adjust`;
    reasons.push({
      text: `Transiting ${hit.transit} ${hit.aspect.name.toLowerCase()} your natal ${hit.natalPoint} (${hit.orb.toFixed(1)}° orb): ${line}.`,
      delta: hit.mag,
    });
  }

  /* --- retrogrades and stations --- */
  const retroBodies = SCORED_BODIES.filter((b) => trans[b].retro);
  if (trans.Mercury.retro) {
    score -= 3.5;
    components.retro -= 3.5;
    reasons.push({ text: 'Mercury retrograde - paperwork, launches and verbal agreements are unreliable.', delta: -3.5 });
  }
  const stations = retroBodies.filter((b) => b !== 'Mercury' && Math.abs(trans[b].speed) < 0.03);
  if (stations.length) {
    score -= 2.5;
    components.retro -= 2.5;
    reasons.push({ text: `${stations.join(' and ')} stationary - a turning point with no clarity yet.`, delta: -2.5 });
  }

  /* --- eclipse window --- */
  const key = `${y}-${m + 1}-${d}`;
  const ecl = eclipseIndex.get(key);
  let eclipseNote = null;
  if (ecl) {
    score -= ecl.type === 'solar' ? 16 : 12;
    components.eclipse -= ecl.type === 'solar' ? 16 : 12;
    eclipseNote = ecl;
    reasons.push({
      text: `${ecl.type === 'solar' ? 'Solar' : 'Lunar'} eclipse in ${SIGNS[ecl.sign].name} - a fated reset; do not force outcomes.`,
      delta: ecl.type === 'solar' ? -16 : -12,
    });
  } else if (eclipseIndex.get(`near-${key}`)) {
    score -= 4;
    components.eclipse -= 4;
    eclipseNote = eclipseIndex.get(`near-${key}`);
    reasons.push({ text: `Eclipse shadow - within two days of the ${eclipseNote.type} eclipse.`, delta: -4 });
  }

  /* --- weekday ruler --- */
  const weekday = new Date(dateLocal).getDay();
  const dayRuler = WEEKDAY_RULER[weekday];
  const rulerAspect = aspectBetween(trans[dayRuler]?.lon ?? 0, natal.positions.Sun.lon, 0.6, true);
  if (rulerAspect) {
    const delta = rulerAspect.tone === 'easy' ? 1.2 : rulerAspect.tone === 'hard' ? -1.2 : 0.3;
    score += delta;
    components.weekday = delta;
  }

  /* --- numerology --- */
  let numInfo = null;
  if (num) {
    numInfo = numerologyForDay(num, dateLocal);
    const delta = (TONE[numInfo.personalDay] ?? 0) * 2.2;
    score += delta;
    components.numerology = delta;
    if (Math.abs(delta) >= 1) {
      reasons.push({
        text: `Personal day ${numInfo.personalDay} - ${numInfo.meaning.title}: ${numInfo.meaning.essence}`,
        delta,
      });
    }
  }

  /* --- major sky aspects today (context) --- */
  const sky = transitToTransit(trans, 1.6).sort((a, b) => b.strength - a.strength);
  const skyNotes = sky.slice(0, 3).map((s) => ({
    label: `${s.a} ${s.aspect.name.toLowerCase()} ${s.b}`,
    tone: s.aspect.tone,
    orb: s.orb,
  }));

  score = Math.max(4, Math.min(97, Math.round(score)));
  const color = colorFor(score);

  /* --- guidance --- */
  const houseDo = approx ? [] : HOUSES[moonHouse - 1].do.slice(0, 1);
  const houseDont = approx ? [] : HOUSES[moonHouse - 1].dont.slice(0, 1);
  const doList = [...phase.do.slice(0, 1), ...SIGNS[moonSign].do.slice(0, 2), ...houseDo];
  const dontList = [...phase.dont.slice(0, 1), ...SIGNS[moonSign].dont.slice(0, 1), ...houseDont];

  for (const hit of scoredSlow.slice(0, 3)) {
    const tk = PLANETS[hit.transit]?.keyword ?? hit.transit;
    const pk = planWord(PLANETS[hit.natalPoint]?.keyword ?? hit.natalPoint.toLowerCase());
    if (hit.mag > 0) doList.push(`Move the ${pk} plan while ${hit.transit} supports it`);
    else dontList.push(`Avoid forcing ${pk} outcomes while ${hit.transit} is exact to your ${hit.natalPoint}`);
  }
  const topMoon = moonHits.slice().sort((a, b) => b.strength - a.strength)[0];
  if (topMoon) {
    const p = PLANETS[topMoon.natalPoint] || PLANETS.Moon;
    if (topMoon.aspect.tone === 'easy') doList.push(`Lean on ${p.keyword} - the Moon is cooperating with your ${topMoon.natalPoint}`);
    else if (topMoon.aspect.tone === 'hard') dontList.push(`Expect a pull around ${p.keyword}; respond, do not react`);
  }
  if (trans.Mercury.retro) dontList.push('Sign nothing you cannot renegotiate; back up the work');
  if (numInfo) {
    doList.push(numInfo.meaning.do[0]);
    dontList.push(numInfo.meaning.dont[0]);
  }
  if (color === 'red') doList.unshift('Protect the body, the money and the silence');
  if (color === 'green') doList.unshift('Make the ask, sign the agreement, begin the thing');

  const uniq = (arr) => [...new Set(arr)].slice(0, 4);

  return {
    date: dateLocal,
    iso: isoDay(dateLocal),
    score, color, components,
    label: COLOR_LABEL[color].label,
    sub: COLOR_LABEL[color].sub,
    moon: {
      sign: moonSign, signName: SIGNS[moonSign].name, glyph: SIGNS[moonSign].glyph,
      deg: inSignParts(trans.Moon.lon), lon: trans.Moon.lon,
      house: moonHouse, phase: phase.name, phaseIdx, illum: mp.illumination, vocPct,
    },
    eclipse: eclipseNote,
    skyNotes,
    hits: scoredSlow.slice(0, 6),
    reasons: reasons.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta)).slice(0, 6),
    do: uniq(doList),
    dont: uniq(dontList),
    numerology: numInfo,
    retro: retroBodies,
  };
}

function ordinal(n) {
  const num = Number(n);
  if (!Number.isFinite(num)) return '';
  const s = ['th', 'st', 'nd', 'rd'];
  const v = num % 100;
  return num + (s[(v - 20) % 10] || s[v] || s[0]);
}

/** A keyword that follows "the" or "a" without repeating the article. */
const planWord = (v) => String(v ?? '').replace(/^the\s+/i, '').trim();

/* ------------------------------------------------------------------ */
/* month                                                              */
/* ------------------------------------------------------------------ */
export function buildMonth(natal, year, month, offset, num) {
  const ctx = buildMonthContext(year, month, offset);
  const eclipseIndex = new Map();
  for (const e of collectEclipses(natal, new Date(Date.UTC(year, month, 1) - 60 * DAY), offset, 3)) {
    eclipseIndex.set(`${e.local.getFullYear()}-${e.local.getMonth() + 1}-${e.local.getDate()}`, e);
    const before = new Date(e.local.getTime() - DAY);
    const after = new Date(e.local.getTime() + DAY);
    for (const dd of [before, after]) {
      eclipseIndex.set(`near-${dd.getFullYear()}-${dd.getMonth() + 1}-${dd.getDate()}`, e);
    }
  }

  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const days = [];
  for (let d = 1; d <= daysInMonth; d++) {
    const local = new Date(year, month, d, 12);
    const info = analyseDay(natal, local, offset, num, ctx, eclipseIndex);
    info.rawScore = info.score;
    // short-range events (phase exactness / ingress) for the cell badge
    info.badges = [];
    const ingress = ctx.ingresses.find((i) => i.time >= new Date(Date.UTC(year, month, d) - offset * HOUR)
      && i.time < new Date(Date.UTC(year, month, d + 1) - offset * HOUR));
    if (ingress) info.badges.push({ glyph: '☽', label: `Moon enters ${SIGNS[ingress.sign].name}` });
    for (const ev of dayPhases(local, offset)) {
      info.badges.push({ glyph: ev.glyph, label: ev.label });
    }
    days.push(info);
  }

  // Rank the month's days against each other, then place the number inside its
  // colour band so the score and the colour can never disagree.
  const sorted = days.map((d) => d.rawScore).sort((a, b) => a - b);
  const n = sorted.length;
  const pctOf = (score) => {
    let lo = 0, eq = 0;
    for (const v of sorted) { if (v < score) lo++; else if (v === score) eq++; }
    const rank = (lo + eq / 2 - 0.5) / Math.max(1, n - 1);
    return Math.max(0, Math.min(1, rank));
  };
  const GREEN_BAND = 0.62;
  const RED_BAND = 0.3;
  const GREEN_LEAD = 'Make the ask, sign the agreement, begin the thing';
  const RED_LEAD = 'Protect the body, the money and the silence';
  for (const day of days) {
    const pct = pctOf(day.rawScore);
    if (pct >= GREEN_BAND) {
      const t = (pct - GREEN_BAND) / (1 - GREEN_BAND);
      day.score = Math.round(58 + 38 * t);
      day.color = 'green';
    } else if (pct < RED_BAND) {
      const t = pct / RED_BAND;
      day.score = Math.round(6 + 27 * t);
      day.color = 'red';
    } else {
      const t = (pct - RED_BAND) / (GREEN_BAND - RED_BAND);
      day.score = Math.round(36 + 20 * t);
      day.color = 'yellow';
    }
    day.label = COLOR_LABEL[day.color].label;
    day.sub = COLOR_LABEL[day.color].sub;

    // The ranked colour is the authoritative one, so the opening "do" must follow
    // it rather than the pre-ranking threshold colour analyseDay() started from.
    const lead = day.color === 'green' ? GREEN_LEAD : day.color === 'red' ? RED_LEAD : null;
    const stripped = day.do.filter((d) => d !== GREEN_LEAD && d !== RED_LEAD);
    day.do = (lead ? [lead, ...stripped] : stripped).slice(0, 4);

    // Same reasoning for the evidence list: a red day must not open with the
    // line that says a door is open. Factors that agree with the colour lead.
    const want = day.color === 'red' ? -1 : day.color === 'green' ? 1 : 0;
    if (want && Array.isArray(day.reasons)) {
      day.reasons.sort((a, b) => {
        const sa = Math.sign(a.delta) === want ? 0 : 1;
        const sb = Math.sign(b.delta) === want ? 0 : 1;
        return sa - sb || Math.abs(b.delta) - Math.abs(a.delta);
      });
    }
  }

  return { year, month, days, ctx };
}

function dayPhases(dateLocal, offset) {
  const out = [];
  const start = new Date(Date.UTC(dateLocal.getFullYear(), dateLocal.getMonth(), dateLocal.getDate()) - offset * HOUR);
  const end = new Date(start.getTime() + DAY);
  const targets = [
    { angle: 0, glyph: '●', label: 'New Moon' },
    { angle: 90, glyph: '◐', label: 'First Quarter' },
    { angle: 180, glyph: '○', label: 'Full Moon' },
    { angle: 270, glyph: '◑', label: 'Last Quarter' },
  ];
  for (const t of targets) {
    const found = searchMoonPhase(t.angle, start, 1.05);
    if (found && found >= start && found < end) out.push({ glyph: t.glyph, label: t.label, date: found });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* eclipses                                                           */
/* ------------------------------------------------------------------ */
export function collectEclipses(natal, fromUTC, offset, months = 14) {
  return nextEclipses(fromUTC, months).map((e) => {
    const local = new Date(e.date.getTime() + offset * HOUR);
    return {
      ...e,
      local,
      severity: e.kind === 'solar' ? 'major' : 'notable',
      label: `${e.type === 'total' ? 'Total' : e.type === 'annular' ? 'Annular' : e.type === 'partial' ? 'Partial' : 'Penumbral'} ${e.kind} eclipse`,
    };
  });
}

/* ------------------------------------------------------------------ */
/* upcoming events                                                    */
/* ------------------------------------------------------------------ */
const STATION_BODIES = ['Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Pluto'];
const OUTER = ['Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Pluto'];
const EVENT_ASPECTS = [
  { angle: 0, key: 'conjunction', name: 'conjunct' },
  { angle: 60, key: 'sextile', name: 'sextile' },
  { angle: 90, key: 'square', name: 'square' },
  { angle: 120, key: 'trine', name: 'trine' },
  { angle: 180, key: 'opposition', name: 'oppose' },
];

function speedAt(body, date) {
  const a = longitudeAt(body, Astronomy.MakeTime(new Date(date.getTime() - 12 * HOUR)));
  const b = longitudeAt(body, Astronomy.MakeTime(new Date(date.getTime() + 12 * HOUR)));
  return norm180(b - a);
}

export function findStations(body, fromUTC, months) {
  const out = [];
  const end = new Date(fromUTC.getTime() + months * 30.44 * DAY);
  let prevDate = new Date(fromUTC);
  let prevSpeed = speedAt(body, prevDate);
  for (let t = new Date(fromUTC.getTime() + DAY); t < end; t = new Date(t.getTime() + DAY)) {
    const s = speedAt(body, t);
    if (Math.sign(s) !== Math.sign(prevSpeed) && Math.abs(prevSpeed) < 1.5) {
      let lo = prevDate.getTime(), hi = t.getTime();
      for (let k = 0; k < 26; k++) {
        const mid = (lo + hi) / 2;
        if (Math.sign(speedAt(body, new Date(mid))) === Math.sign(prevSpeed)) lo = mid; else hi = mid;
      }
      const when = new Date((lo + hi) / 2);
      out.push({ body, when, toRetro: s < 0 });
    }
    prevDate = t;
    prevSpeed = s;
  }
  return out;
}

export function findOuterAspects(fromUTC, months) {
  const out = [];
  const end = new Date(fromUTC.getTime() + months * 30.44 * DAY);
  for (let i = 0; i < OUTER.length; i++) {
    for (let j = i + 1; j < OUTER.length; j++) {
      const a = OUTER[i], b = OUTER[j];
      for (const asp of EVENT_ASPECTS) {
        const sepAt = (ms) => Math.abs(norm180(
          longitudeAt(b, Astronomy.MakeTime(new Date(ms))) - longitudeAt(a, Astronomy.MakeTime(new Date(ms))),
        ));
        let prevDate = new Date(fromUTC);
        let prev = sepAt(prevDate.getTime()) - asp.angle;
        for (let t = new Date(fromUTC.getTime() + 2 * DAY); t < end; t = new Date(t.getTime() + 2 * DAY)) {
          const cur = sepAt(t.getTime()) - asp.angle;
          if (Math.sign(cur) !== Math.sign(prev) && Math.abs(cur) < 8 && Math.abs(prev) < 8) {
            let lo = prevDate.getTime(), hi = t.getTime();
            for (let k = 0; k < 24; k++) {
              const mid = (lo + hi) / 2;
              const fm = sepAt(mid) - asp.angle;
              if (Math.sign(fm) === Math.sign(prev)) lo = mid; else hi = mid;
            }
            out.push({ a, b, asp, when: new Date((lo + hi) / 2) });
          }
          prevDate = t;
          prev = cur;
        }
      }
    }
  }
  return out;
}

const INGRESS_BODIES = ['Sun', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn'];

export function findIngresses(body, fromUTC, months) {
  const out = [];
  const end = new Date(fromUTC.getTime() + months * 30.44 * DAY);
  let prevDate = new Date(fromUTC);
  let prevSign = signIndex(longitudeAt(body, Astronomy.MakeTime(prevDate)));
  for (let t = new Date(fromUTC.getTime() + DAY); t < end; t = new Date(t.getTime() + DAY)) {
    const s = signIndex(longitudeAt(body, Astronomy.MakeTime(t)));
    if (s !== prevSign) {
      let lo = prevDate.getTime(), hi = t.getTime();
      for (let k = 0; k < 24; k++) {
        const mid = (lo + hi) / 2;
        if (signIndex(longitudeAt(body, Astronomy.MakeTime(new Date(mid)))) === prevSign) lo = mid; else hi = mid;
      }
      out.push({ body, when: new Date((lo + hi) / 2), sign: s });
    }
    prevDate = t;
    prevSign = s;
  }
  return out;
}

export function collectEvents(natal, fromUTC, offset, months = 12) {
  const events = [];
  const push = (e) => events.push(e);

  /* moon phases: every new and full moon in the window. The four phases are
     about 7.4 days apart, so a 10-day search horizon always finds the next
     one. An 8-day horizon dropped the next lunation whenever it fell a few
     hours past that limit, which left new moons out of the list. */
  let cursor = fromUTC;
  for (let i = 0; i < months * 2.2 * 4 + 12; i++) {
    const targets = [
      { angle: 0, glyph: '☾', label: 'New Moon', kind: 'newmoon' },
      { angle: 90, glyph: '◐', label: 'First Quarter', kind: 'quarter' },
      { angle: 180, glyph: '☽', label: 'Full Moon', kind: 'fullmoon' },
      { angle: 270, glyph: '◑', label: 'Last Quarter', kind: 'quarter' },
    ];
    let best = null;
    for (const t of targets) {
      const f = searchMoonPhase(t.angle, cursor, 10);
      if (f && (!best || f < best.when)) best = { ...t, when: f };
    }
    if (!best) break;
    if (best.when > new Date(fromUTC.getTime() + months * 30.44 * DAY)) break;
    if (best.kind !== 'quarter') push({ type: 'phase', ...best });
    cursor = new Date(best.when.getTime() + 3 * HOUR);
  }

  /* eclipses */
  for (const e of collectEclipses(natal, fromUTC, offset, months)) {
    push({ type: 'eclipse', when: e.date, label: e.label, glyph: e.kind === 'solar' ? '☉' : '☾', kind: e.kind, sign: e.sign, severity: 'major' });
  }

  /* stations */
  for (const body of STATION_BODIES) {
    for (const s of findStations(body, fromUTC, months)) {
      push({
        type: 'station', when: s.when, body,
        label: `${body} stations ${s.toRetro ? 'retrograde' : 'direct'}`,
        glyph: s.toRetro ? 'Rx' : 'D',
      });
    }
  }

  /* outer-planet aspects */
  for (const a of findOuterAspects(fromUTC, months)) {
    push({
      type: 'aspect', when: a.when, label: `${a.a} ${a.asp.name} ${a.b}`,
      glyph: '', bodyA: a.a, bodyB: a.b, aspect: a.asp,
    });
  }

  /* ingresses */
  for (const body of INGRESS_BODIES) {
    for (const ing of findIngresses(body, fromUTC, months)) {
      push({
        type: 'ingress', when: ing.when, body, sign: ing.sign,
        label: `${body} enters ${SIGNS[ing.sign].name}`, glyph: SIGNS[ing.sign].glyph,
      });
    }
  }

  /* personal impact + guidance for each event */
  const seen = new Set();
  for (const ev of events) {
    ev.local = new Date(ev.when.getTime() + offset * HOUR);
    const trans = positionsAt(ev.when);
    ev.positions = trans;
    const hits = transitsToNatal(natal, trans, 2.2)
      .sort((x, y) => y.strength - x.strength)
      .slice(0, 3);
    ev.hits = hits;
    ev.sign = ev.sign ?? signIndex(trans.Sun.lon);
    ev.guidance = eventGuidance(ev, natal, trans, offset);
    const dedupe = `${ev.type}-${ev.label}-${ev.local.toDateString()}`;
    if (seen.has(dedupe)) ev.hidden = true;
    seen.add(dedupe);
  }

  return events.filter((e) => !e.hidden).sort((a, b) => a.when - b.when);
}

function eventGuidance(ev, natal, trans, offset) {
  const dos = [];
  const donts = [];
  let tone = 'mixed';

  if (ev.type === 'eclipse') {
    tone = 'release';
    dos.push('Let the ending happen; do not hold the old form', 'Keep the calendar light for 3 days either side', 'Note the insight - act on it in two weeks');
    donts.push('Launch, marry, sign, or start a public venture', 'Make a reactive decision from the emotional surge');
  } else if (ev.type === 'phase') {
    if (ev.kind === 'newmoon') {
      tone = 'seed';
      dos.push('Write the intention for the month', 'Begin quietly, in private');
      donts.push('Expect immediate results or public traction');
    } else {
      tone = 'culmination';
      dos.push('Complete, present, celebrate what has ripened', 'Say the thing that needs to be seen');
      donts.push('Start a long project', 'Ignore what surfaces in the relationship');
    }
  } else if (ev.type === 'station') {
    const p = PLANETS[ev.body] || {};
    tone = 'turn';
    if (ev.label.includes('retrograde')) {
      dos.push(`Review everything governed by ${p.keyword || ev.body}`, 'Re-read, repair, revisit');
      donts.push(`Launch a ${planWord(p.keyword || 'new')} initiative`, 'Force a decision while the planet is stalled');
    } else {
      dos.push(`Move the ${planWord(p.keyword || '')} plan forward again`, 'Resume what was paused');
      donts.push('Assume the whole backlog must clear this week');
    }
  } else if (ev.type === 'aspect') {
    const pa = PLANETS[ev.bodyA], pb = PLANETS[ev.bodyB];
    const hard = ['square', 'opposition'].includes(ev.aspect.key);
    tone = hard ? 'pressure' : 'opening';
    if (hard) {
      dos.push(`Work the tension between ${pa.keyword} and ${pb.keyword} deliberately`, 'Renegotiate the structure rather than the person');
      donts.push('Escalate a conflict while this is exact', 'Sign a long commitment at the peak of the friction');
    } else {
      dos.push(`Use the ${pa.keyword}-${pb.keyword} opening`, 'Ask for the bigger version while the door is open');
      donts.push('Assume ease means no effort is required');
    }
  } else if (ev.type === 'ingress') {
    const p = PLANETS[ev.body] || {};
    const s = SIGNS[ev.sign];
    tone = 'shift';
    dos.push(`Reset the ${p.keyword} agenda to ${s.keyword}`, ...s.do.slice(0, 1));
    donts.push(...s.dont.slice(0, 1), `Carry the old ${p.keyword} habits into the new sign`);
  }

  const personal = ev.hits.slice(0, 2).map((h) => `${h.transit} ${h.aspect.name.toLowerCase()} your natal ${h.natalPoint}`);
  return { dos: [...new Set(dos)].slice(0, 3), donts: [...new Set(donts)].slice(0, 3), personal, tone };
}

/* ------------------------------------------------------------------ */
/* current sky                                                        */
/* ------------------------------------------------------------------ */
export function currentSky(natal, now, offset, num) {
  const localNow = new Date(now.getTime() + offset * HOUR);
  // localNow carries the local civil time in its UTC fields. Read it that way:
  // the local-time getters shift it by the device's own zone, which at a month
  // boundary picks a different month than buildMonth() and makes the expensive
  // monthly context be built twice.
  const y = localNow.getUTCFullYear();
  const m = localNow.getUTCMonth();
  const d = localNow.getUTCDate();
  const dayCtx = buildMonthContext(y, m, offset);
  const trans = positionsAt(now);
  const mp = moonPhase(now);
  const phase = phaseFor(mp.angle);
  const moonSign = signIndex(trans.Moon.lon);
  const moonHouse = natal.approx ? null : houseOf(trans.Moon.lon, natal.cusps);
  const voc = vocAt(dayCtx, now);
  const ingress = nextMoonIngress(now);
  const hits = transitsToNatal(natal, trans, 2.4).sort((a, b) => b.strength - a.strength).slice(0, 4);

  const sky = {
    trans, mp, phase, moonSign, moonHouse, voc, ingress, hits,
    computedAt: now,
    nextQuarter: nextCardinal(now, mp.angle),
    retro: SCORED_BODIES.filter((b) => trans[b].retro),
  };
  // A full chart pass for today. The dashboard reads the same day from the month
  // it already ranks, so only the Chart page asks for it here - on demand.
  let dayCache;
  Object.defineProperty(sky, 'day', {
    enumerable: true,
    get() {
      if (dayCache === undefined) {
        dayCache = analyseDay(natal, new Date(y, m, d, 12), offset, num, dayCtx);
      }
      return dayCache;
    },
  });
  // The next eclipse is only read on the Chart page, so don't pay for the
  // six-month search on every boot. Memoise on first access instead.
  let eclipseCache;
  Object.defineProperty(sky, 'eclipse', {
    enumerable: true,
    get() {
      if (eclipseCache === undefined) {
        eclipseCache = collectEclipses(natal, now, offset, 6)[0] || null;
      }
      return eclipseCache;
    },
  });
  return sky;
}
