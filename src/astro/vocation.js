/* ============================================================
   ASTRAEA - financial, career and business intelligence
   Three readings built from the same ephemeris as the rest of
   the app: the money houses and their rulers, the career axis
   and its significators, and a business calendar that builds
   the chart of each candidate working moment.

   This is symbolic astrology. Nothing here is financial
   prediction, investment advice or a guarantee of outcome.
   ============================================================ */

import {
  longitudeAt, Astronomy, houseOf, signIndex, norm180, nextMoonIngress,
} from './astronomy.js';
import { essentialDignities, TRAD_RULERS } from './dignity.js';
import { evaluateMoment, activityByKey } from './election.js';
import { SIGNS, PLANETS, HOUSES, ordinal, bodyName } from '../data/content.js';

const HOUR = 3600000;
const DAY = 86400000;
const MAIN = ['Sun', 'Moon', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Pluto'];
const BENEFIC = new Set(['Venus', 'Jupiter']);
const MALEFIC = new Set(['Mars', 'Saturn', 'Uranus', 'Neptune', 'Pluto']);
const EASY = new Set(['trine', 'sextile']);

const ASPECTS = [
  { key: 'conjunction', name: 'conjunction', angle: 0, tone: 'fusion' },
  { key: 'sextile', name: 'sextile', angle: 60, tone: 'easy' },
  { key: 'square', name: 'square', angle: 90, tone: 'hard' },
  { key: 'trine', name: 'trine', angle: 120, tone: 'easy' },
  { key: 'opposition', name: 'opposition', angle: 180, tone: 'hard' },
];
const VERB = {
  conjunction: 'meets', sextile: 'opens', square: 'presses', trine: 'supports', opposition: 'opposes',
};

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const pad = (n) => String(n).padStart(2, '0');
const isoOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const shortDate = (d) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const longDate = (d) => d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'long' });
const MONTH_S = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function band(score) {
  if (score >= 66) return { key: 'good', label: 'Supported' };
  if (score >= 50) return { key: 'mixed', label: 'Mixed' };
  return { key: 'hold', label: 'Strained' };
}

/* ------------------------------------------------------------------ */
/* dignity and house condition                                        */
/* ------------------------------------------------------------------ */
function dignity(body, lon) {
  const sign = signIndex(lon);
  const digs = essentialDignities(body, sign);
  let points = 0;
  for (const d of digs) {
    if (d.kind === 'domicile') points += 6;
    else if (d.kind === 'exaltation') points += 4;
    else if (d.kind === 'detriment') points -= 5;
    else if (d.kind === 'fall') points -= 4;
  }
  return { sign, points, label: digs.length ? digs.map((d) => d.label.toLowerCase()).join(' + ') : 'peregrine', digs };
}

/* Where money comes from, read from the house the ruler sits in. */
const MONEY_ROUTE = {
  1: 'money arrives through presence and self-presentation',
  2: 'money is held and counted directly here',
  3: 'income comes through words, trade and local movement',
  4: 'property and family resources are the base',
  5: 'money follows creativity, risk and things you enjoy',
  6: 'income comes from service, skill and routine',
  7: 'money arrives through partnership and contract',
  8: 'money is shared, inherited or borrowed here',
  9: 'income follows study, travel and publishing',
  10: 'money follows reputation and position',
  11: 'income comes through networks and groups',
  12: 'money leaks into the invisible - care, retreat, charity',
};

const MONEY_HOUSE = {
  2: { title: 'Income and resources', role: 'what you earn, own, and believe you deserve' },
  8: { title: 'Shared money and debt', role: 'loans, investments, inheritance, other people\'s money' },
  10: { title: 'Career income and standing', role: 'what your reputation pays you' },
  11: { title: 'Networks and gains', role: 'income through groups, allies and the future you are building' },
};

function houseState(natal, trans, n) {
  const cusp = natal.cusps[n];
  const sign = signIndex(cusp);
  const ruler = TRAD_RULERS[sign];
  const rp = natal.placements.find((p) => p.body === ruler);
  const occupants = natal.placements.filter((p) => p.house === n && MAIN.includes(p.body));
  const transIn = MAIN.filter((b) => trans[b] && houseOf(trans[b].lon, natal.cusps) === n);

  let score = 50;
  const notes = [];
  if (rp) {
    const nd = dignity(ruler, rp.lon);
    score += nd.points;
    if (rp.retro) score -= 3;
    if ([1, 4, 7, 10].includes(rp.house)) score += 3;
    if (nd.label !== 'peregrine') notes.push(`${ruler} is ${nd.label} in ${SIGNS[rp.sign].name}`);
  }
  for (const p of occupants) {
    if (BENEFIC.has(p.body)) score += 5;
    else if (MALEFIC.has(p.body)) score -= 4;
    else score += 1;
  }
  const rt = trans[ruler];
  if (rt) {
    const td = dignity(ruler, rt.lon);
    score += Math.round(td.points * 0.6);
    if (rt.retro) score -= 2;
  }
  for (const b of transIn) {
    if (BENEFIC.has(b)) score += 4;
    else if (MALEFIC.has(b)) score -= 3;
  }

  const value = Math.round(clamp(score, 8, 96));
  const b = band(value);
  return {
    n,
    title: (HOUSES[n - 1].title.split('-')[1] || HOUSES[n - 1].title).trim(),
    theme: HOUSES[n - 1].theme,
    money: MONEY_HOUSE[n] || null,
    cusp,
    sign,
    signName: SIGNS[sign].name,
    glyph: SIGNS[sign].glyph,
    element: SIGNS[sign].element,
    modality: SIGNS[sign].modality,
    ruler,
    rulerPlace: rp ? {
      house: rp.house, sign: rp.sign, signName: SIGNS[rp.sign].name,
      label: dignity(ruler, rp.lon).label, retro: rp.retro,
    } : null,
    occupants: occupants.map((p) => ({ body: p.body, glyph: PLANETS[p.body]?.glyph || '', retro: p.retro })),
    transIn: transIn.map((body) => ({ body, glyph: PLANETS[body]?.glyph || '' })),
    rulerNow: rt ? {
      signName: SIGNS[signIndex(rt.lon)].name,
      retro: rt.retro,
      label: dignity(ruler, rt.lon).label,
      house: houseOf(rt.lon, natal.cusps),
    } : null,
    score: value,
    band: b.key,
    rating: b.label,
    notes,
    route: rp ? MONEY_ROUTE[rp.house] : null,
  };
}

function houseReading(h) {
  const bits = [`${h.signName} on the cusp, ruled by ${h.ruler}${h.rulerPlace ? ` in your ${ordinal(h.rulerPlace.house)} house` : ''}`];
  if (h.route) bits.push(h.route);
  if (h.occupants.length) {
    bits.push(`${h.occupants.map((o) => o.body).join(' and ')} ${h.occupants.length > 1 ? 'sit' : 'sits'} here in the natal chart`);
  }
  if (h.rulerNow) {
    bits.push(`Transiting ${h.ruler} is ${h.rulerNow.retro ? 'retrograde' : 'direct'} in ${h.rulerNow.signName}${h.transIn.length ? `, with ${h.transIn.map((t) => t.body).join(' and ')} in the house now` : ''}`);
  }
  return `${bits.map((b) => cap(b)).join('. ')}.`;
}

/* ------------------------------------------------------------------ */
/* scanning exact contacts                                           */
/* ------------------------------------------------------------------ */
function refineCross(body, targetLon, angle, msA, msB, fA) {
  let lo = msA, hi = msB, flo = fA;
  for (let i = 0; i < 14; i++) {
    const mid = (lo + hi) / 2;
    const fm = norm180(norm180(longitudeAt(body, Astronomy.MakeTime(new Date(mid))) - targetLon) - angle);
    if (Math.sign(fm) === Math.sign(flo)) { lo = mid; flo = fm; } else hi = mid;
  }
  return new Date((lo + hi) / 2);
}

function bodySeries(body, now, days, step) {
  const out = [];
  for (let d = 0; d <= days; d += step) {
    const ms = now.getTime() + d * DAY;
    out.push({ ms, lon: longitudeAt(body, Astronomy.MakeTime(new Date(ms))) });
  }
  return out;
}

/**
 * Exact contacts from slow-to-fast transiting bodies to fixed natal points.
 * Returns one first-crossing hit per body / target / aspect.
 */
export function scanContacts({ bodies, targets, now = new Date(), days = 180, step = 1, limit = 80 }) {
  const series = Object.fromEntries(bodies.map((b) => [b, bodySeries(b, now, days, step)]));
  const hits = [];
  for (const body of bodies) {
    const list = series[body];
    for (const target of targets) {
      for (const asp of ASPECTS) {
        for (let i = 1; i < list.length; i++) {
          const p = list[i - 1], c = list[i];
          const fp = norm180(norm180(p.lon - target.lon) - asp.angle);
          const fc = norm180(norm180(c.lon - target.lon) - asp.angle);
          if (Math.abs(fp) > 8 || Math.abs(fc) > 8) continue;
          if (Math.sign(fp) === Math.sign(fc)) continue;
          hits.push({
            body, target, aspect: asp,
            when: refineCross(body, target.lon, asp.angle, p.ms, c.ms, fp),
            daysAhead: Math.max(0, Math.round((p.ms - now.getTime()) / DAY)),
          });
          break;
        }
      }
    }
  }
  const seen = new Set();
  return hits
    .sort((a, b) => a.when - b.when)
    .filter((h) => {
      const k = `${h.body}|${Math.round(h.target.lon * 10)}|${h.aspect.key}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .slice(0, limit);
}

function houseIngresses(natal, body, targetHouses, now, days) {
  const out = [];
  let prev = houseOf(longitudeAt(body, Astronomy.MakeTime(now)), natal.cusps);
  let prevMs = now.getTime();
  for (let d = 1; d <= days; d++) {
    const ms = now.getTime() + d * DAY;
    const h = houseOf(longitudeAt(body, Astronomy.MakeTime(new Date(ms))), natal.cusps);
    if (h !== prev) {
      let lo = prevMs, hi = ms;
      for (let i = 0; i < 16; i++) {
        const mid = (lo + hi) / 2;
        if (houseOf(longitudeAt(body, Astronomy.MakeTime(new Date(mid))), natal.cusps) === prev) lo = mid; else hi = mid;
      }
      if (targetHouses.includes(h)) out.push({ when: new Date((lo + hi) / 2), body, house: h, from: prev });
      prev = h;
      prevMs = ms;
    }
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* A. financial astrology                                             */
/* ------------------------------------------------------------------ */
const MONEY_ADVICE = {
  2: { easy: 'money can be asked for and raised - quote, invoice, reprice in writing', hard: 'income is being tested: audit the leak before adding anything new' },
  8: { easy: 'shared money, debt and agreements can be renegotiated cleanly', hard: 'debt and shared money come up for review - read every clause twice' },
  10: { easy: 'the public side of the work pays; pitch, publish, put the number in writing', hard: 'reputation is under pressure - protect the work rather than the image' },
  11: { easy: 'the network opens: ask for the introduction, join the room, pool the resources', hard: 'group money and promises need checking - no handshake deals' },
  value: { easy: 'value is being clarified - price what you actually do', hard: 'worth and money are tangled; separate them before deciding' },
  expansion: { easy: 'appetite for growth is high - expand what already works', hard: 'overreach risk: cap the commitment and keep a reserve' },
  discipline: { easy: 'discipline is available - build the boring system that holds', hard: 'limits are being set for you: cut before you are cut' },
};
const PARTNER_ROUTE = {
  1: 'alliances arrive through your own visibility',
  2: 'partners are found through money, value and what you can reliably deliver',
  3: 'partners come through conversation, writing and the local network',
  4: 'partnership is tied to home, family and the private base',
  5: 'partners arrive through creative work, risk and things you enjoy',
  6: 'partners arrive through service, skill and shared routine',
  7: 'partnership is the central subject - one-to-one work is the natural form',
  8: 'partnership runs through shared money, intimacy and what is not said publicly',
  9: 'partners come through study, travel, publishing or belief',
  10: 'partnership is public and tied to your reputation',
  11: 'alliances come through groups, networks and the future you are building',
  12: 'alliances form quietly, behind the scenes or in service',
};
const MONEY_CHIP = {
  2: 'income', 8: 'shared money', 10: 'career income', 11: 'networks',
  value: 'value', expansion: 'growth', discipline: 'limits',
};

const PLAN_PERIOD = {
  Jupiter: {
    2: 'a year of growth in what you earn and own - build the earning engine rather than lifestyle',
    8: 'shared money expands: investment, credit, inheritance or a partner\'s resources move',
    10: 'visibility expands and the market opens; the work gets a public audience',
    11: 'the network compounds - referrals, alliances and group ventures grow',
  },
  Saturn: {
    2: 'a slow structural rebuild of income and self-worth: consolidate, cut, save, learn the ledger',
    8: 'debt and shared obligations are restructured - fewer entanglements, clearer terms',
    10: 'the career is asked to earn its reputation through endurance; the unearned part falls away',
    11: 'the network is pruned: fewer, deeper alliances and a smaller, truer circle',
  },
};

function moneyTargets(natal) {
  const targets = [];
  for (const n of [2, 8, 10, 11]) {
    targets.push({ lon: natal.cusps[n], house: n, kind: 'cusp', label: `your ${ordinal(n)} house cusp` });
    const ruler = TRAD_RULERS[signIndex(natal.cusps[n])];
    const rp = natal.placements.find((p) => p.body === ruler);
    if (rp) targets.push({ lon: rp.lon, house: n, kind: 'ruler', label: `natal ${bodyName(ruler)}, ruler of your ${ordinal(n)}` });
  }
  targets.push({ lon: natal.points.Venus.lon, house: 2, kind: 'value', label: 'natal Venus' });
  targets.push({ lon: natal.points.Jupiter.lon, house: 2, kind: 'expansion', label: 'natal Jupiter' });
  targets.push({ lon: natal.points.Saturn.lon, house: 2, kind: 'discipline', label: 'natal Saturn' });
  return targets;
}

function moneyCategory(t) {
  if (t.kind === 'value') return 'value';
  if (t.kind === 'expansion') return 'expansion';
  if (t.kind === 'discipline') return 'discipline';
  return t.house;
}

function decorateMoneyHit(hit) {
  const cat = moneyCategory(hit.target);
  const supported = hit.aspect.key === 'conjunction'
    ? BENEFIC.has(hit.body)
    : EASY.has(hit.aspect.key);
  const adv = MONEY_ADVICE[cat]?.[supported ? 'easy' : 'hard'] || '';
  return {
    when: hit.when,
    iso: isoOf(hit.when),
    dateLabel: shortDate(hit.when),
    body: hit.body,
    bodyGlyph: PLANETS[hit.body]?.glyph || '|',
    aspect: hit.aspect.name,
    targetLabel: hit.target.label,
    chip: MONEY_CHIP[cat] || 'money',
    tone: supported ? 'easy' : 'hard',
    supported,
    text: `${cap(hit.body)} ${VERB[hit.aspect.key]} ${hit.target.label} - ${adv}.`,
    daysAhead: hit.daysAhead,
  };
}

function moneyPlanet(body, natal, trans) {
  const p = natal.placements.find((x) => x.body === body);
  const t = trans[body];
  const nd = dignity(body, p.lon);
  const hNow = houseOf(t.lon, natal.cusps);
  const cd = dignity(body, t.lon);
  const role = {
    Venus: 'what you value, what you charge for it, and what you will pay for',
    Jupiter: 'expansion, credit, and the appetite to grow',
    Saturn: 'discipline, limits and the long ledger',
  }[body];
  return {
    body,
    glyph: PLANETS[body]?.glyph || '|',
    role,
    natal: `${SIGNS[p.sign].name}, ${ordinal(p.house)} house${p.retro ? ' | retrograde at birth' : ''}${nd.label !== 'peregrine' ? ` | ${nd.label}` : ''}`,
    now: `${SIGNS[signIndex(t.lon)].name}${t.retro ? ' retrograde' : ', direct'} | ${ordinal(hNow)} house${cd.label !== 'peregrine' ? ` | ${cd.label}` : ''}`,
    natalText: `Your natal ${body} carries ${role}: it sits in ${SIGNS[p.sign].name} in the ${ordinal(p.house)} house, where ${HOUSES[p.house - 1].theme}.`,
    nowText: `Right now it is moving through your ${ordinal(hNow)} house, where ${MONEY_ROUTE[hNow]}.`,
    score: Math.round(clamp(50 + nd.points * 2 + cd.points * 2 - (t.retro ? 8 : 0) + ([2, 8, 10, 11].includes(hNow) ? 5 : 0), 10, 95)),
    retro: t.retro,
    house: hNow,
  };
}

function financialReport({ natal, sky, trans, now }) {
  const houses = [2, 8, 10, 11].map((n) => houseState(natal, trans, n));
  for (const h of houses) h.reading = houseReading(h);
  const planets = ['Venus', 'Jupiter', 'Saturn'].map((b) => moneyPlanet(b, natal, trans));

  const hits = scanContacts({
    bodies: ['Venus', 'Jupiter', 'Saturn', 'Mars', 'Pluto'],
    targets: moneyTargets(natal),
    now,
    days: 180,
    limit: 60,
  }).map(decorateMoneyHit);

  const planning = [];
  const seenPlan = new Set();
  for (const body of ['Jupiter', 'Saturn']) {
    for (const ev of houseIngresses(natal, body, [2, 8, 10, 11], now, 540)) {
      const key = `${body}|${ev.house}`;
      if (seenPlan.has(key)) continue;
      seenPlan.add(key);
      planning.push({
        when: ev.when,
        iso: isoOf(ev.when),
        dateLabel: shortDate(ev.when),
        body,
        bodyGlyph: PLANETS[body]?.glyph || '|',
        title: `${body} enters your ${ordinal(ev.house)} house`,
        text: `${cap(PLAN_PERIOD[body][ev.house])}.`,
        chip: MONEY_CHIP[ev.house],
        tone: body === 'Jupiter' ? 'easy' : 'hard',
      });
    }
  }
  planning.sort((a, b) => a.when - b.when);

  // Investment timing: benefic contacts to the 2nd, 8th and natal Jupiter.
  const open = hits
    .filter((h) => h.supported && h.body !== 'Saturn' && h.body !== 'Mars'
      && (h.chip === 'shared money' || h.chip === 'growth' || h.chip === 'income'))
    .slice(0, 3)
    .map((h) => ({ when: h.when, dateLabel: h.dateLabel, text: h.text, chip: h.chip }));
  const caution = hits
    .filter((h) => !h.supported && h.body !== 'Venus' && h.body !== 'Jupiter')
    .slice(0, 3)
    .map((h) => ({ when: h.when, dateLabel: h.dateLabel, text: h.text, chip: h.chip }));

  const debtHits = hits
    .filter((h) => h.chip === 'shared money')
    .slice(0, 3)
    .map((h) => ({ when: h.when, dateLabel: h.dateLabel, text: h.text, tone: h.tone, body: h.body }));

  const incomeHits = hits
    .filter((h) => h.chip === 'income' || h.chip === 'career income' || h.chip === 'networks')
    .slice(0, 4)
    .map((h) => ({ when: h.when, dateLabel: h.dateLabel, text: h.text, tone: h.tone, body: h.body }));

  const partnership = partnershipIndicators(natal, trans, now);

  return {
    houses,
    planets,
    activations: hits.slice(0, 16),
    planning,
    investment: {
      open,
      caution,
      mercuryRetro: sky.retro.includes('Mercury'),
      note: sky.retro.includes('Mercury')
        ? 'Mercury is retrograde now: figures, statements and term sheets deserve a second read before anything is committed.'
        : 'Mercury is direct: documents can be drafted, checked and signed in the normal way.',
    },
    debt: debtHits,
    income: incomeHits,
    partnership,
    moonWaning: sky.mp.angle > 180,
  };
}

/* ------------------------------------------------------------------ */
/* business partnership indicators                                    */
/* ------------------------------------------------------------------ */
function partnershipIndicators(natal, trans, now) {
  const sign7 = signIndex(natal.cusps[7]);
  const ruler7 = TRAD_RULERS[sign7];
  const rp7 = natal.placements.find((p) => p.body === ruler7);
  const sign8 = signIndex(natal.cusps[8]);
  const ruler8 = TRAD_RULERS[sign8];
  const rp8 = natal.placements.find((p) => p.body === ruler8);
  const venus = natal.placements.find((p) => p.body === 'Venus');
  const jupiter = natal.placements.find((p) => p.body === 'Jupiter');

  let score = 50;
  const lines = [];
  if (rp7) {
    const d = dignity(ruler7, rp7.lon);
    score += d.points;
    lines.push(`Your 7th house of partnership is ${SIGNS[sign7].name}, ruled by ${ruler7} in the ${ordinal(rp7.house)} house - ${PARTNER_ROUTE[rp7.house]}`);
    if (d.label !== 'peregrine') lines.push(`${ruler7} is ${d.label} in ${SIGNS[rp7.sign].name}, so the terms of a partnership are ${d.points > 0 ? 'usually clear and workable when put in writing' : 'easy to blur, and need to be written down early'}`);
  }
  if (rp8) {
    const d = dignity(ruler8, rp8.lon);
    score += Math.round(d.points * 0.7);
    lines.push(`Shared money sits in your ${SIGNS[sign8].name} 8th house, ruled by ${ruler8} - capital, profit splits and debt are read there, not in the 2nd`);
  }
  const vd = dignity('Venus', venus.lon);
  score += Math.round(vd.points * 0.5);
  if ([7, 8, 11].includes(venus.house)) { score += 5; lines.push(`Venus in your ${ordinal(venus.house)} house natally: goodwill is part of the business model`); }
  if ([7, 8, 11].includes(jupiter.house)) { score += 4; lines.push(`Jupiter in your ${ordinal(jupiter.house)} house: alliances tend to enlarge what you already have`); }
  if (trans.Venus.retro) { score -= 4; }
  const value = Math.round(clamp(score, 10, 94));
  const b = band(value);

  const windows = scanContacts({
    bodies: ['Venus', 'Jupiter'],
    targets: [
      { lon: natal.cusps[7], house: 7, kind: 'cusp', label: 'your 7th house cusp' },
      ...(rp7 ? [{ lon: rp7.lon, house: 7, kind: 'ruler', label: `natal ${bodyName(ruler7)}` }] : []),
      { lon: natal.cusps[8], house: 8, kind: 'cusp', label: 'your 8th house cusp' },
    ],
    now,
    days: 365,
    limit: 6,
  }).map((h) => ({
    when: h.when,
    iso: isoOf(h.when),
    dateLabel: shortDate(h.when),
    text: `${cap(h.body)} ${VERB[h.aspect.key]} ${h.target.label} - ${EASY.has(h.aspect.key) || h.aspect.key === 'conjunction'
      ? 'a clean moment to put a partnership or profit split in writing'
      : 'a partnership question is being pressed: negotiate the terms rather than the feeling'}.`,
    tone: EASY.has(h.aspect.key) || h.aspect.key === 'conjunction' ? 'easy' : 'hard',
    body: h.body,
  }));

  return {
    score: value,
    band: b.key,
    rating: b.label,
    lines,
    ruler: ruler7,
    signName: SIGNS[sign7].name,
    windows,
  };
}

/* ------------------------------------------------------------------ */
/* B. career intelligence                                             */
/* ------------------------------------------------------------------ */
const CAREER_ROUTE = {
  1: 'you are the product - visibility itself is the career move',
  2: 'you are paid for what you can reliably produce',
  3: 'the work is communication, writing, teaching or trade',
  4: 'the work is behind the scenes or built from home',
  5: 'the work needs creative risk and an audience',
  6: 'the work is craft, service, health or process',
  7: 'the work happens through clients and one-to-one deals',
  8: 'the work involves other people\'s money or secrets',
  9: 'the work is teaching, publishing, law, travel or belief',
  10: 'the work is public and carries your name',
  11: 'the work comes through the network and collective projects',
  12: 'the work is hidden, contemplative or in service',
};

const CULTURE = {
  fire: 'competitive, visible, driven by momentum and appetite - you need a stage and a scoreboard',
  earth: 'tangible and results-led - you need to see, touch and count the outcome',
  air: 'idea-led, communicative, networked - you need conversation and intellectual movement',
  water: 'relationship-led and intuitive - you need care, trust and emotional read of the room',
};
const PACE = {
  cardinal: 'you do best starting things: launches, openings, new mandates',
  fixed: 'you do best sustaining things: you build depth where others move on',
  mutable: 'you do best adapting: several projects, changing conditions, translation between worlds',
};
const DAILY_TEXTURE = {
  fire: 'speed and physical energy',
  earth: 'routine, precision and a tangible craft',
  air: 'variety, words and information',
  water: 'atmosphere, care and instinct',
};

const CAREER_TRANSIT = {
  Jupiter: {
    easy: 'doors open faster than usual - apply, pitch, ask for the bigger role, name the ambition',
    hard: 'growth outruns structure - take the opening, but write the scope down',
  },
  Saturn: {
    easy: 'a structure you can rely on is being built: commit to the long apprenticeship',
    hard: 'the career is being tested: drop what is not load-bearing and keep the craft',
  },
  Uranus: {
    easy: 'an unusual route forward becomes available - say yes to the unexpected',
    hard: 'the career container cracks: change is being forced, so choose the change',
  },
  Neptune: {
    easy: 'the work gains meaning; visibility softens - follow the image, verify the facts',
    hard: 'clarity is foggy: do not sign what you cannot read twice',
  },
  Pluto: {
    easy: 'power is being rebuilt quietly - consolidate, then re-emerge',
    hard: 'a professional death and rebirth: let the old role go before it is taken',
  },
};

function careerReport({ natal, sky, trans, now, launchDays }) {
  const mcSign = signIndex(natal.mc);
  const mcRuler = TRAD_RULERS[mcSign];
  const mcPlace = natal.placements.find((p) => p.body === mcRuler);
  const mcDignity = mcPlace ? dignity(mcRuler, mcPlace.lon) : null;
  const h10 = houseState(natal, trans, 10);
  const h6 = houseState(natal, trans, 6);
  const h2 = houseState(natal, trans, 2);
  const h11 = houseState(natal, trans, 11);

  const sun = natal.placements.find((p) => p.body === 'Sun');
  const mercury = natal.placements.find((p) => p.body === 'Mercury');
  const jupiter = natal.placements.find((p) => p.body === 'Jupiter');
  const saturn = natal.placements.find((p) => p.body === 'Saturn');
  const node = natal.placements.find((p) => p.body === 'NorthNode');

  const strengths = [];
  strengths.push({
    glyph: '♑',
    title: `The public mark: ${SIGNS[mcSign].name} Midheaven`,
    text: `Your Midheaven sits in ${SIGNS[mcSign].name} at ${(natal.mc % 30).toFixed(0)}°. That sign describes the reputation you grow into - ${SIGNS[mcSign].essence}. Its ruler ${mcRuler} is in ${SIGNS[mcPlace.sign].name} (${ordinal(mcPlace.house)} house)${mcDignity && mcDignity.label !== 'peregrine' ? `, ${mcDignity.label}` : ''}, so ${CAREER_ROUTE[mcPlace.house]}.`,
  });
  strengths.push({
    glyph: '♄',
    title: 'The craft: how the daily work gets done',
    text: `Your 6th house is ${SIGNS[signIndex(natal.cusps[6])].name}, ruled by ${h6.ruler}${h6.rulerPlace ? ` in your ${ordinal(h6.rulerPlace.house)} house` : ''}. The work you can sustain needs ${DAILY_TEXTURE[SIGNS[signIndex(natal.cusps[6])].element]} - ${h6.rulerPlace ? CAREER_ROUTE[h6.rulerPlace.house] : 'built through routine'}.`,
  });
  strengths.push({
    glyph: '☿',
    title: 'The instrument: how you think and speak',
    text: `Mercury in ${SIGNS[mercury.sign].name} (${ordinal(mercury.house)} house) is your professional instrument: it reads the world through ${SIGNS[mercury.sign].keyword}, and it is strongest when ${CAREER_ROUTE[mercury.house]}.`,
  });
  strengths.push({
    glyph: '♃',
    title: 'Where growth arrives',
    text: `Jupiter in ${SIGNS[jupiter.sign].name}, ${ordinal(jupiter.house)} house, is where opportunity tends to find you - ${HOUSES[jupiter.house - 1].theme}.`,
  });
  strengths.push({
    glyph: '☊',
    title: 'The direction of travel: North Node',
    text: `Your North Node is in ${SIGNS[node.sign].name}, ${ordinal(node.house)} house. The work that feels slightly unfamiliar - ${SIGNS[node.sign].keyword} in the arena of ${HOUSES[node.house - 1].theme} - is the work that grows you.`,
  });

  const satD = dignity('Saturn', saturn.lon);
  const themes = [
    {
      label: 'Mastery through',
      text: `Saturn in ${SIGNS[saturn.sign].name} (${ordinal(saturn.house)} house) says the professional authority you earn comes from ${SIGNS[saturn.sign].keyword} practised inside ${HOUSES[saturn.house - 1].theme}.${satD.label !== 'peregrine' ? ` Saturn is ${satD.label} there, so the lesson is ${satD.points > 0 ? 'well supported once you accept the discipline' : 'slow and repeated until it is learned'}.` : ''}`,
    },
    {
      label: 'The edge to develop',
      text: `The North Node asks you to stop over-relying on the opposite sign (${SIGNS[(node.sign + 6) % 12].name}) and to practise ${SIGNS[node.sign].keyword} deliberately. In career terms: ${CAREER_ROUTE[node.house]}.`,
    },
    {
      label: 'What the 2nd house wants',
      text: `${h2.signName} on the 2nd cusp, ruled by ${h2.ruler}${h2.rulerPlace ? ` in the ${ordinal(h2.rulerPlace.house)} house` : ''}: ${h2.route || 'income follows what you can reliably produce'}.`,
    },
  ];

  const environments = [
    { label: 'Culture', text: cap(CULTURE[SIGNS[mcSign].element]) + '.' },
    { label: 'Pace', text: cap(PACE[SIGNS[mcSign].modality]) + '.' },
    { label: 'Daily texture', text: `The daily work needs ${DAILY_TEXTURE[SIGNS[signIndex(natal.cusps[6])].element]}.` },
    { label: 'Structure', text: `Saturn in ${SIGNS[saturn.sign].name} prefers ${SIGNS[saturn.sign].element === 'earth' ? 'clear hierarchies, measurable progress and a long horizon' : SIGNS[saturn.sign].element === 'fire' ? 'autonomy with a visible result, and a leader worth following' : SIGNS[saturn.sign].element === 'air' ? 'explicit rules, fair process and room to think' : 'trust, quiet competence and a human scale'}.` },
  ];

  /* entrepreneurship: appetite and temperament, never a market forecast */
  let ent = 50;
  const drivers = [];
  if (mcPlace) {
    const md = dignity(mcRuler, mcPlace.lon);
    ent += Math.round(md.points * 1.2);
    if (md.points > 0) drivers.push(`${mcRuler}, ruler of your Midheaven, is ${md.label} - you can carry public responsibility`);
    if (md.points < 0) drivers.push(`${mcRuler} is ${md.label} - you work better with a structure around you than entirely alone`);
  }
  if ([1, 5, 10].includes(h2.rulerPlace?.house)) { ent += 7; drivers.push(`your income ruler sits in the ${ordinal(h2.rulerPlace.house)} house - resources already point at self-directed work`); }
  if ([1, 6, 10].includes(natal.placements.find((p) => p.body === 'Mars').house)) { ent += 5; drivers.push('Mars in an angular house gives you the drive to start without permission'); }
  if ([1, 2, 10, 11].includes(jupiter.house)) { ent += 6; drivers.push(`Jupiter in the ${ordinal(jupiter.house)} house enlarges what you build yourself`); }
  const uranus = natal.placements.find((p) => p.body === 'Uranus');
  const uranusToMc = natal.aspects.find((a) => (a.a === 'Uranus' && (a.b === 'Midheaven' || a.b === mcRuler)) || (a.b === 'Uranus' && (a.a === 'Midheaven' || a.a === mcRuler)));
  if (uranusToMc || [1, 10, 11].includes(uranus.house)) { ent += 8; drivers.push('Uranus touches your career axis - autonomy is not a preference, it is a requirement'); }
  if ([10, 6].includes(saturn.house) && satD.points > 0) { ent += 4; drivers.push('Saturn is dignified in a work house: you can build the boring structure a business needs'); }
  if ([6, 12].includes(h2.rulerPlace?.house)) { ent -= 4; drivers.push('your income ruler is in a house of service or retreat - a steady salary may suit you better than a solo venture'); }
  const entValue = Math.round(clamp(ent, 12, 92));
  const entBand = entValue >= 66 ? { key: 'good', label: 'Strong indicators' } : entValue >= 52 ? { key: 'mixed', label: 'Mixed indicators' } : { key: 'hold', label: 'Structured employment fits better' };
  const entrepreneurship = {
    score: entValue,
    band: entBand.key,
    rating: entBand.label,
    drivers: drivers.slice(0, 4),
    note: 'This describes appetite, temperament and tolerance for risk - not market conditions, and not a recommendation to start or leave anything.',
  };

  /* transition periods: outer planets to the career axis */
  const targets = [
    { lon: natal.mc, label: 'your Midheaven' },
    { lon: natal.cusps[10], label: 'your 10th house cusp' },
    { lon: natal.cusps[6], label: 'your 6th house cusp' },
    { lon: natal.points.Sun.lon, label: 'your natal Sun' },
    { lon: natal.points.Saturn.lon, label: 'your natal Saturn' },
  ];
  const transitions = scanContacts({
    bodies: ['Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Pluto'],
    targets,
    now,
    days: 540,
    step: 2,
    limit: 24,
  }).map((h) => {
    const supported = EASY.has(h.aspect.key) || (h.aspect.key === 'conjunction' && h.body === 'Jupiter');
    const kind = h.body === 'Jupiter' ? 'opening' : ['Saturn', 'Uranus', 'Pluto'].includes(h.body) ? 'threshold' : 'shift';
    return {
      when: h.when,
      iso: isoOf(h.when),
      dateLabel: shortDate(h.when),
      body: h.body,
      bodyGlyph: PLANETS[h.body]?.glyph || '|',
      aspect: h.aspect.name,
      target: h.target.label,
      tone: supported ? 'easy' : 'hard',
      kind,
      text: `${cap(h.body)} ${VERB[h.aspect.key]} ${h.target.label} - ${CAREER_TRANSIT[h.body][supported ? 'easy' : 'hard']}.`,
    };
  });

  /* networking periods: contacts to the 11th house, plus Jupiter's passage */
  const networkTargets = [
    { lon: natal.cusps[11], label: 'your 11th house cusp' },
    ...(h11.rulerPlace ? [{ lon: natal.points[h11.ruler].lon, label: `natal ${bodyName(h11.ruler)}` }] : []),
  ];
  const networking = scanContacts({
    bodies: ['Venus', 'Jupiter', 'Mercury'],
    targets: networkTargets,
    now,
    days: 365,
    limit: 8,
  }).map((h) => ({
    when: h.when,
    iso: isoOf(h.when),
    dateLabel: shortDate(h.when),
    body: h.body,
    bodyGlyph: PLANETS[h.body]?.glyph || '|',
    tone: EASY.has(h.aspect.key) ? 'easy' : 'hard',
    text: `${cap(h.body)} ${VERB[h.aspect.key]} ${h.target.label} - ${EASY.has(h.aspect.key)
      ? 'ask for the introduction, organise the room, make the collaboration explicit'
      : 'the group is testing you: clarify who does what before committing'}.`,
  })).slice(0, 5);

  const jupiterEleventh = houseIngresses(natal, 'Jupiter', [11], now, 540);
  const networkingLine = h11.transIn.length
    ? `${h11.transIn.map((t) => t.body).join(' and ')} in your 11th house now: the network is live.`
    : `Your 11th house is ${h11.signName}, ruled by ${h11.ruler}${h11.rulerPlace ? ` in the ${ordinal(h11.rulerPlace.house)}` : ''}; the network is built ${h11.route ? h11.route.replace('income', 'influence') : 'through the work itself'}.`;

  return {
    mc: { signName: SIGNS[mcSign].name, glyph: SIGNS[mcSign].glyph, deg: natal.mc % 30, ruler: mcRuler, rulerPlace: mcPlace, dignity: mcDignity },
    houses: { h10, h6, h2, h11 },
    placements: { sun, mercury, jupiter, saturn, node },
    strengths,
    themes,
    environments,
    entrepreneurship,
    transitions,
    networking,
    networkingLine,
    jupiterEleventh,
    launchDays: (launchDays || []).slice(0, 3),
  };
}

/* ------------------------------------------------------------------ */
/* C. business intelligence                                           */
/* ------------------------------------------------------------------ */
export const BUSINESS_ROLES = [
  { key: 'company-launch', label: 'Company launch', glyph: '', blurb: 'the moment the business becomes public' },
  { key: 'business-registration', label: 'Registration', glyph: '', blurb: 'the legal birth of the entity' },
  { key: 'contract-signing', label: 'Contract signing', glyph: '', blurb: 'agreements, terms and signature' },
  { key: 'website-launch', label: 'Product or site launch', glyph: '', blurb: 'releasing the thing into the world' },
  { key: 'presentation', label: 'Marketing and pitch', glyph: '', blurb: 'the message going out to an audience' },
  { key: 'financial-negotiation', label: 'Pricing and negotiation', glyph: '', blurb: 'money terms, quotes and terms of trade' },
  { key: 'meeting', label: 'Partnership talks', glyph: '', blurb: 'the conversation that decides an alliance' },
];

const EXPANSION = {
  Jupiter: {
    2: 'a year of growth in what the business earns and owns',
    10: 'visibility expands and the market opens',
    11: 'the network compounds - referrals and alliances expand the business',
  },
  Saturn: {
    2: 'a slow, structural rebuild of the balance sheet',
    10: 'the business is asked to earn its reputation through endurance',
    11: 'the network is pruned: fewer, deeper alliances',
  },
};

const TIMES = [10, 15];

/** Evaluate every business role at two working moments a day, for `days` days. */
export function businessScan({ natal, now = new Date(), offset = 0, lat, lon, days = 49 }) {
  const local = new Date(now.getTime() + offset * HOUR);
  const start = new Date(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
  const acts = BUSINESS_ROLES.map((r) => ({ ...r, activity: activityByKey(r.key) }));
  const dayRows = [];

  for (let i = 0; i < days; i++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const y = d.getFullYear(), m = d.getMonth(), day = d.getDate();
    const noonUtc = new Date(Date.UTC(y, m, day, 12) - offset * HOUR);
    let ingress = null;
    try { ingress = nextMoonIngress(noonUtc); } catch { ingress = null; }

    const cells = {};
    let best = -1;
    let bestKey = null;
    for (const role of acts) {
      let top = null;
      for (const hh of TIMES) {
        const dateLocal = new Date(y, m, day, hh, 0, 0);
        const dateUTC = new Date(Date.UTC(y, m, day, hh, 0, 0) - offset * HOUR);
        const ev = evaluateMoment({ natal, activity: role.activity, dateUTC, dateLocal, lat, lon, offset, ingress });
        if (!top || ev.score > top.score) top = { score: ev.score, hh, voc: ev.voc, flags: ev.flags, parts: ev.parts.slice(0, 3) };
      }
      cells[role.key] = top;
      if (top.score > best) { best = top.score; bestKey = role.key; }
    }

    const color = best >= 66 ? 'green' : best >= 52 ? 'yellow' : 'red';
    dayRows.push({
      iso: isoOf(d),
      date: d,
      dow: d.getDay(),
      day: d.getDate(),
      monthShort: MONTH_S[d.getMonth()],
      cells,
      best,
      bestKey,
      color,
    });
  }

  const roles = acts.map((role) => {
    const ranked = dayRows
      .filter((r) => r.cells[role.key])
      .slice()
      .sort((a, b) => {
        const sa = a.cells[role.key], sb = b.cells[role.key];
        return (sb.score - sa.score) || (Number(sa.voc) - Number(sb.voc));
      });
    const clean = ranked.filter((r) => !r.cells[role.key].voc);
    return {
      key: role.key,
      label: role.label,
      glyph: role.glyph,
      blurb: role.blurb,
      top: (clean.length ? clean : ranked).slice(0, 4).map((r) => ({
        iso: r.iso,
        dateLabel: `${r.day} ${r.monthShort}`,
        longDate: longDate(r.date),
        score: r.cells[role.key].score,
        hh: r.cells[role.key].hh,
        voc: r.cells[role.key].voc,
        flags: r.cells[role.key].flags,
        color: r.cells[role.key].score >= 66 ? 'green' : r.cells[role.key].score >= 52 ? 'yellow' : 'red',
      })),
    };
  });

  const expansion = [];
  const seenExp = new Set();
  for (const body of ['Jupiter', 'Saturn']) {
    for (const ev of houseIngresses(natal, body, [2, 10, 11], now, 540)) {
      const key = `${body}|${ev.house}`;
      if (seenExp.has(key)) continue;
      seenExp.add(key);
      expansion.push({
        when: ev.when,
        iso: isoOf(ev.when),
        dateLabel: shortDate(ev.when),
        body,
        bodyGlyph: PLANETS[body]?.glyph || '|',
        title: `${body} enters your ${ordinal(ev.house)} house`,
        text: `${cap(EXPANSION[body][ev.house])}.`,
        tone: body === 'Jupiter' ? 'easy' : 'hard',
      });
    }
  }
  expansion.sort((a, b) => a.when - b.when);

  const climate = dayRows.reduce((acc, r) => { acc[r.color]++; return acc; }, { green: 0, yellow: 0, red: 0 });
  const bestDays = dayRows.slice().sort((a, b) => b.best - a.best).slice(0, 5);

  return {
    days: dayRows,
    roles,
    expansion,
    climate,
    bestDays,
    span: { from: dayRows[0].date, to: dayRows[dayRows.length - 1].date },
    judgedFor: { lat, lon, offset },
  };
}

/* ------------------------------------------------------------------ */
/* the whole reading                                                  */
/* ------------------------------------------------------------------ */
export function buildVocation({ natal, sky, now = new Date(), offset = 0, lat, lon }) {
  const trans = sky.trans;
  const business = businessScan({ natal, now, offset, lat, lon, days: 49 });
  const launchDays = business.roles.find((r) => r.key === 'company-launch')?.top || [];
  const career = careerReport({ natal, sky, trans, now, launchDays });
  const financial = financialReport({ natal, sky, trans, now });
  return {
    financial,
    career,
    business,
    generatedLocal: new Date(now.getTime() + offset * HOUR),
    place: { lat, lon, offset },
  };
}
