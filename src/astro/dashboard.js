/* ============================================================
   ASTRAEA - personal cosmic dashboard
   One model that answers, for the person and the moment:
   what the sky is doing, how it touches the natal chart, what
   that means for each area of life, what is coming, and where
   they are inside their own cycles.

   Everything here is computed from the same ephemeris as the
   rest of the app. Nothing is looked up or copied.
   ============================================================ */

import {
  positionsAt, longitudeAt, signIndex, norm180, norm360, houseOf, moonPhase,
  nextMoonIngress, searchMoonPhase, meanNode, Astronomy,
} from './astronomy.js';
import { transitsToNatal } from './chart.js';
import {
  buildMonth, findStations, findIngresses, collectEclipses, isoDay,
} from './forecast.js';
import { solarState } from './dignity.js';
import { evaluateMoment, activityByKey } from './election.js';
import { numerologyForDay, cycleNine, NUMBERS } from './numerology.js';
import {
  SIGNS, PLANETS, HOUSES, ASPECT_MEANING, ordinal, bodyName, dignityOf,
} from '../data/content.js';

const DAY = 86400000;
const HOUR = 3600000;

const ASPECT_LIST = [
  { key: 'conjunction', name: 'conjunction', angle: 0, tone: 'fusion' },
  { key: 'sextile', name: 'sextile', angle: 60, tone: 'easy' },
  { key: 'square', name: 'square', angle: 90, tone: 'hard' },
  { key: 'trine', name: 'trine', angle: 120, tone: 'easy' },
  { key: 'opposition', name: 'opposition', angle: 180, tone: 'hard' },
];

const NOW_BODIES = ['Sun', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Pluto'];
const NATAL_TARGETS = [
  'Sun', 'Moon', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn',
  'Uranus', 'Neptune', 'Pluto', 'Ascendant', 'Midheaven',
];
const BENEFIC = new Set(['Venus', 'Jupiter']);
const MALEFIC = new Set(['Mars', 'Saturn', 'Uranus', 'Neptune', 'Pluto']);

/* How loud a transiting body is against the whole chart. */
const INFLUENCE = {
  Pluto: 1.3, Neptune: 1.1, Uranus: 1.15, Saturn: 1.2, Jupiter: 1.05,
  Mars: 1.0, Sun: 0.9, Venus: 0.95, Mercury: 0.7,
};
const POINT_WEIGHT = {
  Sun: 1.4, Moon: 1.4, Ascendant: 1.3, Midheaven: 1.1, Venus: 1.0, Mars: 0.95,
  Jupiter: 0.95, Saturn: 0.9, Mercury: 0.7, Uranus: 0.55, Neptune: 0.55,
  Pluto: 0.65,
};

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const lower = (s) => (s ? s.charAt(0).toLowerCase() + s.slice(1) : s);
/* toLocaleDateString builds a fresh Intl.DateTimeFormat on every call, and the
   cycle rows ask for dates dozens of times per boot. Build each one once. */
const dateFmt = (opts) => {
  const f = new Intl.DateTimeFormat('en-GB', opts);
  return (d) => f.format(d);
};
const fmtShortDate = dateFmt({ day: 'numeric', month: 'short' });
const fmtLongDate = dateFmt({ weekday: 'long', day: 'numeric', month: 'long' });
const fmtDay = dateFmt({ day: 'numeric', month: 'short', year: 'numeric' });
const fmtDeg = (lon) => `${Math.floor(norm360(lon) % 30)}°`;
/* ------------------------------------------------------------------ */
/* crossing search                                                    */
/* ------------------------------------------------------------------ */
/**
 * The one ephemeris search in this module: sample `f(ms)` from `fromMs` to `toMs`
 * and bisect the first sign change. `guard` rejects near-180° wraparound jumps,
 * so a longitude that flips sign across the circle is not mistaken for a crossing.
 * Every dated milestone in the dashboard - cycle thresholds and transit orb
 * closures - goes through here.
 */
function findZero(f, fromMs, toMs, stepDays, guard = 20) {
  let prevMs = fromMs;
  let prev = f(fromMs);
  const step = stepDays * DAY;
  for (let ms = fromMs + step; ms <= toMs; ms += step) {
    const cur = f(ms);
    if (Math.sign(cur) !== Math.sign(prev) && Math.abs(prev) < guard && Math.abs(cur) < guard) {
      let a = prevMs;
      let b = ms;
      for (let k = 0; k < 32; k++) {
        const mid = (a + b) / 2;
        if (Math.sign(f(mid)) === Math.sign(prev)) a = mid; else b = mid;
      }
      return new Date((a + b) / 2);
    }
    prevMs = ms;
    prev = cur;
  }
  return null;
}

/** Signed separation of `body` from `targetLon`, as a function of time in ms. */
const separationFrom = (body, targetLon) => (ms) =>
  norm180(norm360(longitudeAt(body, Astronomy.MakeTime(new Date(ms))) - norm360(targetLon)));

const shortWait = (when, now) => {
  const days = Math.round((when - now) / DAY);
  if (days <= 0) return 'today';
  if (days < 60) return `in ${days} day${days === 1 ? '' : 's'}`;
  const months = Math.round(days / 30.44);
  return months < 24 ? `in ${months} months` : `in ${(days / 365.2425).toFixed(1)} years`;
};

/* ------------------------------------------------------------------ */
/* the strongest thing in the sky for you right now                   */
/* ------------------------------------------------------------------ */
function strongestInfluence(sky) {
  const rows = sky.hits.map((h) => ({
    ...h,
    mag: h.strength * (INFLUENCE[h.transit] ?? 0.6) * (POINT_WEIGHT[h.natalPoint] ?? 0.6),
  })).sort((a, b) => b.mag - a.mag);
  const top = rows[0];
  if (!top) {
    return {
      label: 'A quiet sky',
      text: 'No transiting planet is within a tight orb of a major natal point. The day is shaped by the Moon and your own choices.',
      tone: 'adjust',
      orb: null,
    };
  }
  const meaning = ASPECT_MEANING[top.aspect.key];
  const p = PLANETS[top.transit] || {};
  const np = PLANETS[top.natalPoint] || {};
  const flavour = top.aspect.tone === 'easy'
    ? `an open door: ${meaning ? meaning.gift : 'the contact is supported'}`
    : top.aspect.tone === 'hard'
      ? `the pressure point: ${meaning ? meaning.friction : 'friction that asks for a response'}`
      : `an adjustment: ${meaning ? meaning.friction : 'something has to give'}`;
  return {
    label: `Transiting ${top.transit} ${top.aspect.name.toLowerCase()} your natal ${bodyName(top.natalPoint)}`,
    text: `${cap(p.keyword || lower(top.transit))} meets ${np.keyword || lower(bodyName(top.natalPoint))} - ${flavour}. Tightest at ${top.orb.toFixed(1)}° orb.`,
    tone: top.aspect.tone,
    orb: top.orb,
    transit: top.transit,
    natalPoint: top.natalPoint,
  };
}

/* ------------------------------------------------------------------ */
/* exact aspects to the natal chart, coming up                        */
/* ------------------------------------------------------------------ */
export function upcomingExactAspects(natal, now, days = 45, limit = 6) {
  const start = positionsAt(now);
  const out = [];
  for (const body of NOW_BODIES) {
    if (!start[body]) continue;
    for (const target of NATAL_TARGETS) {
      const np = natal.points[target];
      if (!np) continue;
      for (const asp of ASPECT_LIST) {
        const dNow = norm180(norm180(start[body].lon - np.lon) - asp.angle);
        if (Math.abs(dNow) > 10) continue;
        let prevMs = now.getTime();
        let prev = dNow;
        let found = null;
        for (let d = 1; d <= days; d++) {
          const ms = now.getTime() + d * DAY;
          const lon = longitudeAt(body, Astronomy.MakeTime(new Date(ms)));
          const cur = norm180(norm180(lon - np.lon) - asp.angle);
          if (Math.sign(cur) !== Math.sign(prev) && Math.abs(prev) < 6 && Math.abs(cur) < 6) {
            let lo = prevMs, hi = ms;
            for (let k = 0; k < 24; k++) {
              const mid = (lo + hi) / 2;
              const fm = norm180(norm180(longitudeAt(body, Astronomy.MakeTime(new Date(mid))) - np.lon) - asp.angle);
              if (Math.sign(fm) === Math.sign(prev)) lo = mid; else hi = mid;
            }
            found = new Date((lo + hi) / 2);
            break;
          }
          prevMs = ms;
          prev = cur;
        }
        if (found) {
          out.push({
            body, natalPoint: target, aspect: asp, when: found,
            daysAhead: Math.round((found - now) / DAY),
            orbNow: Math.abs(dNow),
          });
        }
      }
    }
  }
  return out
    .sort((a, b) => a.when - b.when)
    .filter((row, i, arr) => arr.findIndex((r) => r.body === row.body && r.natalPoint === row.natalPoint && r.aspect.key === row.aspect.key) === i)
    .slice(0, limit);
}

/* ------------------------------------------------------------------ */
/* next suitable window per life area                                 */
/* ------------------------------------------------------------------ */
/* Each recommendation is judged by the electional engine under the activity
   that stands for the domain, so the date it offers is the date Best dates
   would give for the same question. */
export const DOMAIN_ACTIVITIES = {
  career: 'job-application',
  finance: 'financial-negotiation',
  business: 'business-registration',
  communication: 'meeting',
  relationships: 'relationship-talk',
  education: 'academic-application',
  development: 'personal-project',
};

/**
 * Judge one local day for every domain, at the two hours people actually act in.
 * Returns `{ domain: { score, hour, veto, voc } }` for the best hour of that day.
 * Kept synchronous and day-scoped so the caller can spread the work over frames.
 */
export function judgeDomainDay(natal, profile, y, m, d, offset, { hours = [10, 16], after = 0 } = {}) {
  const noonUtc = new Date(Date.UTC(y, m, d, 12) - offset * HOUR);
  let ingress = null;
  try { ingress = nextMoonIngress(noonUtc); } catch { ingress = null; }
  const lat = Number(profile.lat);
  const lon = Number(profile.lon);
  const out = {};

  for (const [domain, activityKey] of Object.entries(DOMAIN_ACTIVITIES)) {
    const activity = activityByKey(activityKey);
    let best = null;
    for (const hour of hours) {
      const dateLocal = new Date(y, m, d, hour, 0);
      const dateUTC = new Date(Date.UTC(y, m, d, hour, 0) - offset * HOUR);
      if (dateUTC.getTime() <= after) continue; // a slot that has already passed is not a window
      const ev = evaluateMoment({ natal, activity, dateUTC, dateLocal, lat, lon, offset, ingress });
      if (!best || ev.score > best.score) {
        best = { score: ev.score, hour, veto: !!ev.hardVeto, voc: !!ev.voc };
      }
    }
    out[domain] = best
      ? { ...best, activity: activityKey, label: activity.label }
      : { score: 0, hour: hours[hours.length - 1], veto: true, voc: true, activity: activityKey, label: activity.label, passed: true };
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* when a transit leaves its orb                                      */
/* ------------------------------------------------------------------ */
/**
 * The day an active transit stops being a hit: the first moment its separation
 * from the exact aspect reaches the orb limit that put it on the list. Sampled
 * from the ephemeris and bisected, with the body's own daily speed only sizing
 * the search window - a station or a retrograde loop still resolves correctly
 * because the sampling follows the real longitude.
 */
export function orbClosesAt(natal, hit, trans, now) {
  const np = natal.points[hit.natalPoint];
  if (!np) return null;
  const target = norm360(np.lon + hit.aspect.angle);
  const body = hit.transit;
  const threshold = hit.allowOrb ?? hit.orb + 0.01;
  const speed = Math.abs(trans?.[body]?.speed || 0.05) || 0.05;
  const separation = separationFrom(body, target);
  // Zero of this function is the moment the separation reaches the orb limit.
  const outsideOrb = (ms) => Math.abs(separation(ms)) - threshold;

  const estimate = (threshold + hit.orb) / speed;
  const horizon = Math.max(30, Math.min(900, Math.round(estimate * 2.5 + 40)));
  const stepDays = Math.max(1, Math.round(horizon / 90));
  const fromMs = now.getTime();
  if (outsideOrb(fromMs) >= 0) return new Date(fromMs);
  return findZero(outsideOrb, fromMs, fromMs + horizon * DAY, stepDays);
}

/**
 * Exact instant for one active transit hit: the moment the transiting body
 * reached the exact aspect to the natal point. Applying hits look forward,
 * separating hits look back, so a contact that already peaked shows the
 * time it was exact instead of an empty label.
 */
export function exactAspectAt(natal, hit, trans, now) {
  const np = natal.points[hit.natalPoint];
  if (!np) return null;
  const target = norm360(np.lon + hit.aspect.angle);
  const sep = separationFrom(hit.transit, target);
  const speed = Math.abs(trans?.[hit.transit]?.speed || 0.05) || 0.05;
  const reach = Math.max(hit.allowOrb ?? hit.orb ?? 2.5, 0.5);
  const horizon = Math.max(20, Math.min(900, Math.round((reach / speed) * 2 + 20)));
  const stepDays = Math.max(1, Math.round(horizon / 60));
  const nowMs = now.getTime();
  if (hit.applying) {
    return findZero(sep, nowMs, nowMs + horizon * DAY, stepDays);
  }
  // Separating: walk the same search backwards by negating time.
  const past = findZero((t) => sep(-t), -nowMs, -nowMs + horizon * DAY, stepDays);
  return past ? new Date(-past.getTime()) : null;
}

/* ------------------------------------------------------------------ */
/* stations and house activations                                     */
/* ------------------------------------------------------------------ */
export function stationsSoon(now, days = 45) {
  const out = [];
  for (const body of ['Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Pluto']) {
    let found = [];
    try { found = findStations(body, now, 2); } catch { found = []; }
    for (const s of found) {
      const daysAhead = Math.round((s.when - now) / DAY);
      if (daysAhead < 0 || daysAhead > days) continue;
      const pos = positionsAt(s.when)[body];
      out.push({ body, when: s.when, toRetro: s.toRetro, daysAhead, sign: pos.sign, lon: pos.lon });
    }
  }
  return out.sort((a, b) => a.when - b.when).slice(0, 4);
}

export function houseActivations(natal, trans, now, days = 45) {
  const bodies = ['Pluto', 'Neptune', 'Uranus', 'Saturn', 'Jupiter', 'Mars', 'Sun'];
  const out = [];
  for (const body of bodies) {
    if (!trans[body]) continue;
    const house = houseOf(trans[body].lon, natal.cusps);
    let next = null;
    let prevHouse = house;
    for (let d = 1; d <= days; d++) {
      const ms = now.getTime() + d * DAY;
      const lon = longitudeAt(body, Astronomy.MakeTime(new Date(ms)));
      const h = houseOf(lon, natal.cusps);
      if (h !== prevHouse) {
        let lo = ms - DAY, hi = ms;
        for (let k = 0; k < 20; k++) {
          const mid = (lo + hi) / 2;
          if (houseOf(longitudeAt(body, Astronomy.MakeTime(new Date(mid))), natal.cusps) === prevHouse) lo = mid; else hi = mid;
        }
        next = { when: new Date((lo + hi) / 2), house: h, daysAhead: Math.round(((lo + hi) / 2 - now) / DAY) };
        break;
      }
      prevHouse = h;
    }
    out.push({
      body, house,
      theme: HOUSES[house - 1].theme,
      slow: ['Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Pluto'].includes(body),
      benefic: BENEFIC.has(body),
      malefic: MALEFIC.has(body),
      next,
      weight: (INFLUENCE[body] ?? 0.7) + (next && next.daysAhead <= 21 ? 0.4 : 0),
    });
  }
  return out.sort((a, b) => b.weight - a.weight).slice(0, 4);
}

/* ------------------------------------------------------------------ */
/* personal recommendations                                           */
/* ------------------------------------------------------------------ */
const DOMAINS = [
  { key: 'career', title: 'Career and professional development', short: 'Career', house: 10, sig: ['Sun', 'Mercury'], growth: true, glyph: '♑' },
  { key: 'finance', title: 'Financial planning', short: 'Money', house: 2, sig: ['Jupiter', 'Venus'], growth: false, glyph: '♃' },
  { key: 'business', title: 'Business activities', short: 'Business', house: 10, sig: ['Mercury', 'Saturn'], growth: true, glyph: '♄' },
  { key: 'communication', title: 'Communication', short: 'Words', house: 3, sig: ['Mercury'], growth: false, glyph: '☿' },
  { key: 'relationships', title: 'Relationships', short: 'Love', house: 7, sig: ['Venus', 'Moon'], growth: false, glyph: '♀' },
  { key: 'education', title: 'Education and study', short: 'Study', house: 9, sig: ['Mercury', 'Jupiter'], growth: true, glyph: '♐' },
  { key: 'development', title: 'Personal development', short: 'Growth', house: 5, sig: ['Sun', 'Venus'], growth: true, glyph: '☉' },
];

const COPY = {
  career: {
    good: {
      why: 'the 10th house is being supported - visibility is an asset today, not a risk.',
      do: ['Put the work in front of the person who can say yes', 'Ask for the title, the budget or the introduction'],
      avoid: ['Waiting to be discovered'],
    },
    mixed: {
      why: 'nothing is blocking the career house, and nothing is carrying it either - steady work beats a big swing.',
      do: ['Finish and ship one small, visible thing', 'Book the important conversation for a stronger Moon'],
      avoid: ['Resigning or demanding a promotion on impulse'],
    },
    hold: {
      why: 'the career house is under pressure - protect the position rather than force a move.',
      do: ['Document your results quietly', 'Repair one relationship at work'],
      avoid: ['Quitting, confronting or hard negotiating today'],
    },
  },
  finance: {
    good: {
      why: 'the money significators are in good condition - a reasonable moment to review, price and commit.',
      do: ['Rebalance, price your work, make the ask', 'Pay down the most expensive debt first'],
      avoid: ['Mistaking a good day for a sure thing'],
    },
    mixed: {
      why: 'cash flow is workable but not inspired; the useful move is arithmetic, not risk.',
      do: ['Audit the subscriptions, fees and forgotten charges', 'Write down the number you actually need'],
      avoid: ['New leverage or large commitments'],
    },
    hold: {
      why: 'Venus and Jupiter are not helping - keep the wallet closed and the plan simple.',
      do: ['Track spending without judging it', 'Defer the large purchase by a week'],
      avoid: ['Lending money or taking on new debt'],
    },
  },
  business: {
    good: {
      why: 'the sky supports structure and paperwork - get the agreement right while it is easy.',
      do: ['Register, incorporate, send the contract', 'Put the process in writing'],
      avoid: ['Adding partners or terms in a hurry'],
    },
    mixed: {
      why: 'business moves are possible but need clean paperwork and a second read.',
      do: ['Draft, revise, get the second opinion', 'Fix the operational bottleneck first'],
      avoid: ['Launching before the details are checked'],
    },
    hold: {
      why: 'contracts and launches are exposed - build behind the scenes instead.',
      do: ['Back up the systems, chase the invoices', 'Interview, test, prepare'],
      avoid: ['Signing, launching or announcing'],
    },
  },
  communication: {
    good: {
      why: 'Mercury is clear - say the thing, send the draft, take the meeting.',
      do: ['Send the email you have been drafting', 'Have the conversation in person'],
      avoid: ['Over-explaining to soften the point'],
    },
    mixed: {
      why: 'the message will land, but probably not on the first try - edit before you send.',
      do: ['Write it, wait an hour, cut a third', 'Confirm what you think you heard'],
      avoid: ['Reading silence as agreement'],
    },
    hold: {
      why: 'the messenger is compromised - confirm everything in writing and say less.',
      do: ['Re-read the whole thread before replying', 'Put the agreement in writing, not verbally'],
      avoid: ['Signing or promising on the spot'],
    },
  },
  relationships: {
    good: {
      why: 'Venus is cooperating - warmth lands and the other person is reachable.',
      do: ['Say the appreciative thing out loud', 'Make the plan, not just the suggestion'],
      avoid: ['Testing them instead of asking'],
    },
    mixed: {
      why: 'affection is available but the timing is ordinary; small consistent gestures do more than a grand one.',
      do: ['Ask the question you have been circling', 'Repair with one concrete act'],
      avoid: ['Rehashing an old argument to win it'],
    },
    hold: {
      why: 'the Moon is strained - neediness and old wounds are close to the surface.',
      do: ['Listen more than you explain', 'Take the pause before the reply'],
      avoid: ['Ultimatums or the big confrontation'],
    },
  },
  education: {
    good: {
      why: 'the study houses are supported - enrol, submit, ask the teacher.',
      do: ['Send the application or the enrolment', 'Study the hardest chapter first'],
      avoid: ['Collecting courses instead of finishing one'],
    },
    mixed: {
      why: 'learning is steady rather than inspired; routine beats waiting for motivation.',
      do: ['Do twenty-five focused minutes', 'Teach someone the thing you just learned'],
      avoid: ['Changing the whole plan mid-term'],
    },
    hold: {
      why: 'Mercury is compromised - submit, but check every requirement twice.',
      do: ['Proofread the form and the deadline', 'Ask for the extension early, not late'],
      avoid: ['Relying on memory for dates or details'],
    },
  },
  development: {
    good: {
      why: 'the 5th house is lit - create, play, begin the personal project.',
      do: ['Start the thing nobody asked for', 'Book the class, buy the materials'],
      avoid: ['Waiting for the perfect idea'],
    },
    mixed: {
      why: 'creative energy comes in small doses; consistency is the practice.',
      do: ['Make something badly on purpose', 'Keep a fifteen-minute daily practice'],
      avoid: ['Comparing your beginning to someone else\'s middle'],
    },
    hold: {
      why: 'energy is inward - restore rather than perform.',
      do: ['Sleep, walk, write for no one', 'Clear one old commitment'],
      avoid: ['Forcing a breakthrough or a public reveal'],
    },
  },
};

const BAND_LABEL = { good: 'Favourable', mixed: 'Workable', hold: 'Hold' };

function domainAdvice(domain, { natal, trans, sky, today }) {
  let score = 52 + clamp((today.score - 52) * 0.18, -4, 4);
  const drivers = [];

  if (domain.growth) score += sky.mp.angle < 180 ? 3 : -2;

  for (const body of domain.sig) {
    const p = trans[body];
    if (!p) continue;
    const sign = signIndex(p.lon);
    const dig = dignityOf(body, sign);
    if (dig === 'Domicile') { score += 5; drivers.push(`${body} is at home in ${SIGNS[sign].name}`); }
    else if (dig === 'Exaltation') { score += 4; drivers.push(`${body} is exalted in ${SIGNS[sign].name}`); }
    else if (dig === 'Detriment') { score -= 4; drivers.push(`${body} is uncomfortable in ${SIGNS[sign].name}`); }
    else if (dig === 'Fall') { score -= 3; drivers.push(`${body} is in fall in ${SIGNS[sign].name}`); }
    if (p.retro) {
      score -= body === 'Mercury' ? 7 : 3;
      drivers.push(`${body} is retrograde`);
    }
    const solar = solarState(body, p.lon, trans.Sun.lon);
    if (solar?.key === 'combust') { score -= 3; drivers.push(`${body} is combust`); }
  }

  const occupants = [];
  for (const body of ['Sun', 'Moon', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Pluto']) {
    if (!trans[body]) continue;
    if (houseOf(trans[body].lon, natal.cusps) !== domain.house) continue;
    occupants.push(body);
    if (BENEFIC.has(body)) score += 6;
    else if (['Mars', 'Saturn'].includes(body)) score -= 5;
    else if (['Uranus', 'Neptune', 'Pluto'].includes(body)) score -= 2.5;
    else score += 1.5;
  }
  if (occupants.length) {
    drivers.push(`${occupants.join(' and ')} ${occupants.length > 1 ? 'sit' : 'sits'} in your ${ordinal(domain.house)} house`);
  }

  // A live transit to the domain's own significator is what makes the day usable.
  for (const h of (sky.hits || [])) {
    if (!domain.sig.includes(h.natalPoint)) continue;
    const benefit = BENEFIC.has(h.transit) && h.aspect.tone !== 'hard';
    const cost = MALEFIC.has(h.transit) && h.aspect.tone === 'hard';
    if (cost) { score -= 3; drivers.push(`${h.transit} is pressing on your natal ${bodyName(h.natalPoint)}`); }
    else if (benefit) { score += 3; drivers.push(`${h.transit} is supporting your natal ${bodyName(h.natalPoint)}`); }
    break;
  }

  score = Math.round(clamp(score, 12, 94));
  const band = score >= 62 ? 'good' : score >= 46 ? 'mixed' : 'hold';
  const copy = COPY[domain.key][band];
  const summary = drivers.length
    ? `${cap(drivers[0])}. ${cap(copy.why)}`
    : cap(copy.why);

  return {
    key: domain.key,
    title: domain.title,
    short: domain.short,
    glyph: domain.glyph,
    house: natal.approx ? null : domain.house,
    houseTheme: natal.approx ? null : HOUSES[domain.house - 1].theme,
    score,
    band,
    rating: BAND_LABEL[band],
    summary,
    drivers: drivers.slice(0, 3),
    do: copy.do,
    avoid: copy.avoid,
  };
}

export function recommend(natal, trans, sky, today) {
  return DOMAINS.map((d) => domainAdvice(d, { natal, trans, sky, today }));
}

/* ------------------------------------------------------------------ */
/* coming events: next 7 and next 30 days                             */
/* ------------------------------------------------------------------ */
function lunationEvents(now, days) {
  const out = [];
  const end = new Date(now.getTime() + days * DAY);
  let cursor = new Date(now.getTime() - 12 * HOUR);
  for (let i = 0; i < 12; i++) {
    const targets = [
      { angle: 0, label: 'New Moon', glyph: '●' },
      { angle: 90, label: 'First Quarter Moon', glyph: '◐' },
      { angle: 180, label: 'Full Moon', glyph: '○' },
      { angle: 270, label: 'Last Quarter Moon', glyph: '◑' },
    ];
    let best = null;
    for (const t of targets) {
      const f = searchMoonPhase(t.angle, cursor, 8);
      if (f && (!best || f < best.when)) best = { ...t, when: f };
    }
    if (!best || best.when > end) break;
    out.push({ when: best.when, label: best.label, glyph: best.glyph, kind: 'lunation' });
    cursor = new Date(best.when.getTime() + 3 * HOUR);
  }
  return out;
}

function moonIngressEvents(now, days) {
  const out = [];
  let cursor = new Date(now.getTime());
  const end = new Date(now.getTime() + days * DAY);
  for (let i = 0; i < 10; i++) {
    let ing = null;
    try { ing = nextMoonIngress(cursor); } catch { ing = null; }
    if (!ing || ing.time > end) break;
    out.push({ when: ing.time, label: `Moon enters ${SIGNS[ing.sign].name}`, glyph: '☽', kind: 'moon-sign' });
    cursor = new Date(ing.time.getTime() + 2 * HOUR);
  }
  return out;
}

function ingressEvents(natal, now, days) {
  const out = [];
  const end = new Date(now.getTime() + days * DAY);
  for (const body of ['Sun', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn']) {
    let found = [];
    try { found = findIngresses(body, now, 2); } catch { found = []; }
    for (const ing of found) {
      if (ing.when > end) continue;
      out.push({
        when: ing.when,
        label: `${body} enters ${SIGNS[ing.sign].name}`,
        glyph: SIGNS[ing.sign].glyph,
        kind: 'ingress',
        detail: `Your ${ordinal(houseOf(ing.sign * 30, natal.cusps))} house changes gear - ${SIGNS[ing.sign].keyword}.`,
      });
    }
  }
  return out;
}

export function upcomingEvents(natal, now, offset, days = 30) {
  const out = [...lunationEvents(now, days), ...moonIngressEvents(now, Math.min(days, 7))];

  for (const e of collectEclipses(natal, now, offset, 2)) {
    if (e.date > new Date(now.getTime() + days * DAY)) continue;
    out.push({
      when: e.date, label: e.label, glyph: e.kind === 'solar' ? '☉' : '☾', kind: 'eclipse',
      detail: `In ${SIGNS[e.sign].name} - a fated reset. Keep the calendar light around it.`,
    });
  }

  for (const s of stationsSoon(now, days)) {
    out.push({
      when: s.when,
      label: `${s.body} stations ${s.toRetro ? 'retrograde' : 'direct'}`,
      glyph: s.toRetro ? 'Rx' : 'D',
      kind: 'station',
      detail: `${s.body} ${s.toRetro ? 'turns inward' : 'moves forward again'} at ${fmtDeg(s.lon)} ${SIGNS[s.sign].name}.`,
    });
  }

  out.push(...ingressEvents(natal, now, days));

  const timed = out
    .map((e) => ({ ...e, daysAhead: Math.max(0, Math.round((e.when - now) / DAY)) }))
    .sort((a, b) => a.when - b.when);
  return {
    seven: timed.filter((e) => e.when <= new Date(now.getTime() + 7 * DAY)),
    thirty: timed.filter((e) => e.when <= new Date(now.getTime() + days * DAY)),
    all: timed,
  };
}

/* ------------------------------------------------------------------ */
/* personal cycle                                                     */
/* ------------------------------------------------------------------ */
const SATURN_MILESTONES = [
  { angle: 90, name: 'first Saturn square' },
  { angle: 180, name: 'Saturn opposition' },
  { angle: 270, name: 'second Saturn square' },
  { angle: 360, name: 'Saturn return' },
];

export function personalCycles(natal, num, sky, now, offset, options = {}) {
  const includeRows = options.rows !== false;
  const age = (now - natal.dateUTC) / (365.2425 * DAY);
  const py = num.personalYear;
  const cycleYear = ((py - 1) % 9) + 1;
  const nine = Array.from({ length: 9 }, (_, i) => ({
    year: i + 1,
    text: cycleNine(i + 1),
    active: i + 1 === cycleYear,
  }));

  const birthLocal = new Date(natal.dateUTC.getTime() + offset * HOUR);
  const todayLocal = new Date(now.getTime() + offset * HOUR);
  let monthsSince = (todayLocal.getUTCFullYear() - birthLocal.getUTCFullYear()) * 12
    + (todayLocal.getUTCMonth() - birthLocal.getUTCMonth());
  if (todayLocal.getUTCDate() < birthLocal.getUTCDate()) monthsSince -= 1;
  const solarMonth = ((monthsSince % 12) + 12) % 12 + 1;
  const sunHouse = houseOf(sky.trans.Sun.lon, natal.cusps);

  const natalSaturn = natal.placements.find((p) => p.body === 'Saturn');
  const natalJupiter = natal.placements.find((p) => p.body === 'Jupiter');
  const natalNode = natal.placements.find((p) => p.body === 'NorthNode');
  const jupiterHouse = houseOf(sky.trans.Jupiter.lon, natal.cusps);

  // Read the Saturn cycle from where the transit actually is, not from age alone.
  const saturnSep = norm360(sky.trans.Saturn.lon - natalSaturn.lon);
  const saturnNext = SATURN_MILESTONES.find((m) => m.angle > saturnSep) || SATURN_MILESTONES[3];
  const saturnDegrees = saturnNext.angle - saturnSep;
  const saturnYears = saturnDegrees / 12.46;
  const saturnNear = saturnDegrees <= 36;
  const saturnPhase = saturnSep < 90 ? 'building phase' : saturnSep < 180 ? 'testing phase'
    : saturnSep < 270 ? 'releasing phase' : 'closing phase';
  const saturnLine = saturnNear
    ? `You are inside the window of your ${saturnNext.name}${saturnNext.name === 'Saturn return' ? ' - the 29-year rebuilding' : ''}.`
    : `Your next threshold is the ${saturnNext.name}, ${saturnDegrees.toFixed(0)}° and about ${Math.max(1, Math.round(saturnYears))} year${Math.max(1, Math.round(saturnYears)) === 1 ? '' : 's'} away.`;

  // Jupiter and the nodes are read from where the transit actually stands.
  const jupSep = norm360(sky.trans.Jupiter.lon - natalJupiter.lon);
  const jupToReturn = (360 - jupSep) / 30.35; // years until the next return
  const nodeReturn = 18.6 * Math.ceil(age / 18.6);
  const nodeYears = Math.max(0, nodeReturn - age);
  const jupiterLine = `Year ${Math.min(12, Math.max(1, Math.ceil(jupSep / 30.35)))} of the twelve-year Jupiter cycle.`
    + (natal.approx ? '' : ` Jupiter is crossing your ${ordinal(jupiterHouse)} house - ${HOUSES[jupiterHouse - 1].theme}.`);
  const nodeLine = `Nodal return at about ${Math.round(nodeReturn)} - the next recalibration of direction.`;

  /* Every clock below reports not just its phase but the date it turns, and
     how far through the cycle it stands, so "about 4 years away" becomes a
     calendar entry. */
  const until = (d) => {
    const days = Math.round((d - now) / DAY);
    if (days <= 0) return 'today';
    if (days < 45) return `in ${days} day${days === 1 ? '' : 's'}`;
    const months = Math.round(days / 30.44);
    if (months < 24) return `in ${months} month${months === 1 ? '' : 's'}`;
    return `in ${(days / 365.2425).toFixed(1)} years`;
  };
  const nextBirthday = (() => {
    const bm = birthLocal.getUTCMonth();
    const bd = birthLocal.getUTCDate();
    const ty = todayLocal.getUTCFullYear();
    const thisYear = new Date(Date.UTC(ty, bm, bd, 12) - offset * HOUR);
    return thisYear > now ? thisYear : new Date(Date.UTC(ty + 1, bm, bd, 12) - offset * HOUR);
  })();
  const intoSolarYear = ((monthsSince % 12) + 12) % 12;

  /* --- the milestone dates, searched in the ephemeris -------------------
     Mean motion is used only to place the search window. The date itself is
     the bisected crossing of the body\'s real longitude, so it is computed
     the same way every other timing in the app is. When the search finds no
     crossing the mean estimate is kept and the row says "approximate". */
  const meanYears = (years) => now.getTime() + years * 365.2425 * DAY;
  const seeded = (f, seedMs, halfWindowDays, stepDays) =>
    findZero(f, seedMs - halfWindowDays * DAY, seedMs + halfWindowDays * DAY, stepDays);

  const saturnTarget = norm360(natalSaturn.lon + saturnNext.angle);
  const saturnSeed = meanYears(saturnYears);
  const saturnCross = includeRows ? seeded(separationFrom('Saturn', saturnTarget), saturnSeed, 420, 10) : null;
  const saturnDate = includeRows ? (saturnCross || new Date(saturnSeed)) : null;

  const jupSeed = meanYears(jupToReturn);
  const jupCross = includeRows ? seeded(separationFrom('Jupiter', natalJupiter.lon), jupSeed, 300, 5) : null;
  const jupReturnDate = includeRows ? (jupCross || new Date(jupSeed)) : null;

  const nodeSeed = meanYears(nodeYears);
  const nodeCross = includeRows ? seeded((ms) => norm180(norm360(meanNode(new Date(ms)).north - norm360(natalNode.lon))), nodeSeed, 420, 10) : null;
  const nodeReturnDate = includeRows ? (nodeCross || new Date(nodeSeed)) : null;

  const jupDays = includeRows ? (jupReturnDate - now) / DAY : 0;
  const nodeDays = includeRows ? (nodeReturnDate - now) / DAY : 0;
  const approx = (crossed) => (crossed ? '' : ' | approximate');
  const nodeProgress = ((age % 18.6) + 18.6) % 18.6 / 18.6;

  const rows = includeRows ? [
    {
      label: 'Solar year',
      headline: `Month ${solarMonth} of 12`,
      detail: natal.approx
        ? 'The solar month turns at your birthday. The house it is crossing needs a birth time.'
        : `The Sun is travelling through your ${ordinal(sunHouse)} house, so the annual work is ${HOUSES[sunHouse - 1].theme}. The solar month turns at your birthday.`,
      active: true,
      progress: (solarMonth - 0.5) / 12,
      next: `Solar return ${fmtDay(nextBirthday)} - ${until(nextBirthday)}`,
    },
    {
      label: 'Saturn cycle',
      headline: saturnNear ? 'Threshold now' : `${Math.max(1, Math.round(saturnYears))} years out`,
      detail: `${saturnLine} Transiting Saturn sits ${saturnSep.toFixed(0)}° past your natal Saturn in ${SIGNS[natalSaturn.sign].name} (${ordinal(natalSaturn.house)} house), in the ${saturnPhase} of the cycle.`,
      active: saturnNear,
      progress: saturnSep / 360,
      next: `${cap(saturnNext.name)} ${fmtDay(saturnDate)} - ${until(saturnDate)}${approx(saturnCross)}`,
    },
    {
      label: 'Jupiter cycle',
      headline: jupDays < 550 ? `Return ${until(jupReturnDate)}` : `${Math.max(1, Math.round(jupDays / 365.2425))} years to the return`,
      detail: jupiterLine,
      active: jupDays <= 365,
      progress: jupSep / 360,
      next: `Jupiter return ${fmtDay(jupReturnDate)} - ${until(jupReturnDate)}${approx(jupCross)}`,
    },
    {
      label: 'Lunar nodes',
      headline: `North Node in ${SIGNS[natalNode.sign].name}`,
      detail: `${nodeLine} Your nodal axis sits on the ${ordinal(natalNode.house)}/${ordinal(((natalNode.house + 5) % 12) + 1)} axis.`,
      active: nodeDays <= 365,
      progress: nodeProgress,
      next: `Nodal return ${fmtDay(nodeReturnDate)} - ${until(nodeReturnDate)}${approx(nodeCross)}`,
    },
  ] : [];

  if (includeRows && Math.abs(age - 41) <= 1.5) {
    rows.push({
      label: 'Uranus opposition',
      headline: 'The midlife square',
      detail: 'Transiting Uranus opposes its natal place: the life that fits other people gets questioned, loudly.',
      active: true,
    });
  }

  return {
    age: Math.floor(age),
    personalYear: py,
    personalMonth: num.personalMonth,
    personalDay: num.personalDay,
    year: NUMBERS[py],
    month: NUMBERS[num.personalMonth],
    day: NUMBERS[num.personalDay],
    cycleYear,
    cycleLine: cycleNine(py),
    nine,
    nineProgress: ((cycleYear - 1) * 12 + intoSolarYear) / 108,
    nineTurn: { date: fmtDay(nextBirthday), when: until(nextBirthday) },
    rows,
  };
}

/* ------------------------------------------------------------------ */
/* the whole dashboard                                                */
/* ------------------------------------------------------------------ */
export function buildDashboard({ natal, sky, num, offset, now = new Date() }, page = null) {
  const all = page === null;
  const needOverview = all || page === 0 || page === 2;
  const needAlerts = all || page === 1;
  const needRecommendations = all || page === 2;
  const needEvents = all || page === 1 || page === 3;
  const needCycles = all || page === 0 || page === 3;
  const needCyclesLong = all || page === 3;

  const todayLocal = new Date(now.getTime() + offset * HOUR);
  const dateLocal = new Date(todayLocal.getUTCFullYear(), todayLocal.getUTCMonth(), todayLocal.getUTCDate(), 12);

  let month = null;
  let today = null;
  if (needOverview || needRecommendations) {
    month = buildMonth(natal, dateLocal.getFullYear(), dateLocal.getMonth(), offset, num);
    today = month.days.find((d) => d.iso === isoDay(dateLocal)) || month.days[month.days.length - 1];
  }

  const phase = sky.phase;
  const trans = sky.trans;

  let overview;
  if (needOverview) {
    const strongest = strongestInfluence(sky);
    const retro = sky.retro.map((body) => ({
      body,
      glyph: PLANETS[body]?.glyph || 'Rx',
      sign: SIGNS[signIndex(trans[body].lon)].name,
      deg: fmtDeg(trans[body].lon),
    }));
    const aspects = [
      // 'today' is the same day currentSky() would analyse, read from the month
      // that was just built for this page instead of analysing it a second time.
      ...(today.skyNotes || []).map((n) => ({ label: n.label, tone: n.tone, orb: n.orb, scope: 'sky' })),
      ...(sky.hits || []).slice(0, 3).map((h) => ({
        label: `${h.transit} ${h.aspect.name.toLowerCase()} your ${bodyName(h.natalPoint)}`,
        tone: h.aspect.tone,
        orb: h.orb,
        scope: 'personal',
      })),
    ].slice(0, 5);
    overview = {
      score: today.score,
      color: today.color,
      label: today.label,
      sub: today.sub,
      reasons: today.reasons || [],
      do: today.do || [],
      dont: today.dont || [],
      strongest,
      moon: {
        sign: sky.moonSign,
        signName: SIGNS[sky.moonSign].name,
        glyph: SIGNS[sky.moonSign].glyph,
        phase: phase.name,
        phaseReading: phase.reading,
        illum: sky.mp.illumination,
        angle: sky.mp.angle,
        house: sky.moonHouse,
        houseTheme: sky.moonHouse ? HOUSES[sky.moonHouse - 1].theme : null,
        voc: sky.voc,
        ingress: sky.ingress,
        nextQuarter: sky.nextQuarter,
        computedAt: sky.computedAt,
        waxing: sky.mp.angle < 180,
        /** Numerology's share of the day's score, in points, so the composite
            can be shown as itself plus the sky. */
        numerologyDelta: today.components ? today.components.numerology : 0,
        components: today.components || null,
      },
      retro,
      aspects,
    };
  }

  let alerts;
  if (needAlerts) {
    alerts = {
      active: (sky.hits || []).map((h) => {
        const ends = orbClosesAt(natal, h, trans, now);
        return {
          ...h,
          label: `${h.transit} ${h.aspect.name.toLowerCase()} your natal ${bodyName(h.natalPoint)}`,
          phase: h.applying ? 'applying' : 'separating',
          ends: ends ? { date: fmtShortDate(ends), when: shortWait(ends, now) } : null,
        };
      }),
      exact: upcomingExactAspects(natal, now, 45, 6),
      stations: stationsSoon(now, 45),
      houses: natal.approx ? [] : houseActivations(natal, trans, now, 45),
    };
  }

  let recommendations;
  if (needRecommendations) {
    recommendations = recommend(natal, trans, sky, today);
  }

  let events;
  if (needEvents) {
    events = upcomingEvents(natal, now, offset, 30);
  }

  let cycles;
  if (needCycles) {
    cycles = personalCycles(natal, num, sky, now, offset, { rows: needCyclesLong });
  }

  return {
    date: dateLocal,
    dateLabel: fmtLongDate(dateLocal),
    approx: !!natal.approx,
    offset,
    today,
    overview,
    alerts,
    recommendations,
    events,
    cycles,
  };
}

export { fmtShortDate, fmtLongDate };
