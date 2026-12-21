/* ============================================================
   ASTRAEA - chart dominance engine
   Works out which planets, signs and houses actually run the
   chart, then explains how they combine rather than ranking
   them in a vacuum.
   ============================================================ */

import { norm360 } from './astronomy.js';
import { SIGN_RULERS } from './chart.js';
import { TRAD_RULERS, placementCondition, finalDispositors, ELEMENT_OF_SIGN, isTraditional } from './dignity.js';
import { SIGNS, HOUSES, bodyName, ordinal, ELEMENT_TEXT } from '../data/content.js';

const PLANETS = ['Sun', 'Moon', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Pluto'];
const MAJOR = new Set(['conjunction', 'opposition', 'trine', 'square', 'sextile']);
const ELEMENTS = ['fire', 'earth', 'air', 'water'];

const signOf = (lon) => Math.floor(norm360(lon) / 30);

/* ------------------------------------------------------------------ */
/* configurations                                                     */
/* ------------------------------------------------------------------ */

function aspectMap(natal) {
  const map = new Map();
  for (const a of natal.aspects) {
    if (!MAJOR.has(a.key)) continue;
    if (!PLANETS.includes(a.a) || !PLANETS.includes(a.b)) continue;
    map.set(`${a.a}|${a.b}`, a);
    map.set(`${a.b}|${a.a}`, a);
  }
  return map;
}

const has = (map, a, b, key) => {
  const x = map.get(`${a}|${b}`);
  return x && x.key === key;
};

function findConfigurations(natal) {
  const map = aspectMap(natal);
  const found = [];
  const seen = new Set();
  const add = (kind, bodies, note) => {
    const key = kind + ':' + [...bodies].sort().join(',');
    if (seen.has(key)) return;
    seen.add(key);
    found.push({ kind, bodies, note });
  };

  // Grand trine
  for (let i = 0; i < PLANETS.length; i++) {
    for (let j = i + 1; j < PLANETS.length; j++) {
      for (let k = j + 1; k < PLANETS.length; k++) {
        const [a, b, c] = [PLANETS[i], PLANETS[j], PLANETS[k]];
        if (has(map, a, b, 'trine') && has(map, b, c, 'trine') && has(map, a, c, 'trine')) {
          add('grand-trine', [a, b, c], 'Three planets in mutual trine - a closed circuit of ease that can run without effort, and therefore without growth.');
        }
      }
    }
  }

  // T-square and grand cross from oppositions
  for (const a of PLANETS) {
    for (const b of PLANETS) {
      if (a >= b || !has(map, a, b, 'opposition')) continue;
      for (const c of PLANETS) {
        if (c === a || c === b) continue;
        if (has(map, a, c, 'square') && has(map, b, c, 'square')) {
          const legs = found.some((f) => f.kind === 'grand-cross' && f.bodies.includes(a) && f.bodies.includes(b) && f.bodies.includes(c));
          if (!legs) add('t-square', [a, b, c], `Two planets oppose across the chart and both square ${c} - the tension has a release valve in ${c}, and the work is to use it rather than endure it.`);
        }
      }
    }
  }

  // Grand cross: two oppositions that square each other
  const oppos = [];
  for (const a of PLANETS) for (const b of PLANETS) if (a < b && has(map, a, b, 'opposition')) oppos.push([a, b]);
  for (let i = 0; i < oppos.length; i++) {
    for (let j = i + 1; j < oppos.length; j++) {
      const [a, b] = oppos[i], [c, d] = oppos[j];
      if (new Set([a, b, c, d]).size < 4) continue;
      if (has(map, a, c, 'square') && has(map, a, d, 'square') && has(map, b, c, 'square') && has(map, b, d, 'square')) {
        add('grand-cross', [a, b, c, d], 'A grand cross - four planets in two oppositions and four squares. High pressure, high achievement, and a life that rarely feels neutral.');
      }
    }
  }

  // Yod
  for (const apex of PLANETS) {
    const quin = PLANETS.filter((p) => p !== apex && has(map, apex, p, 'quincunx'));
    for (let i = 0; i < quin.length; i++) {
      for (let j = i + 1; j < quin.length; j++) {
        if (has(map, quin[i], quin[j], 'sextile')) {
          add('yod', [apex, quin[i], quin[j]], `A yod pointing at ${apex}: two planets in sextile both adjust toward it, so ${apex} keeps being asked to do something it was not built for.`);
        }
      }
    }
  }

  // Kite: grand trine plus a planet opposite one corner and sextile the other two
  for (const tri of found.filter((f) => f.kind === 'grand-trine')) {
    for (const p of PLANETS) {
      if (tri.bodies.includes(p)) continue;
      for (const corner of tri.bodies) {
        const others = tri.bodies.filter((x) => x !== corner);
        if (has(map, p, corner, 'opposition') && others.every((o) => has(map, p, o, 'sextile'))) {
          add('kite', [...tri.bodies, p], `A kite: the grand trine gains a handle in ${p}, which turns passive talent into something you can actually aim.`);
        }
      }
    }
  }

  return found;
}

function findStelliums(natal) {
  const out = [];
  const bodies = natal.placements.filter((p) => PLANETS.includes(p.body));
  const bySign = new Map();
  const byHouse = new Map();
  for (const p of bodies) {
    if (!bySign.has(p.sign)) bySign.set(p.sign, []);
    bySign.get(p.sign).push(p.body);
    if (!byHouse.has(p.house)) byHouse.set(p.house, []);
    byHouse.get(p.house).push(p.body);
  }
  for (const [sign, list] of bySign) {
    if (list.length >= 3) out.push({ kind: 'sign', key: sign, label: `Stellium in ${SIGNS[sign].name}`, bodies: list });
  }
  for (const [house, list] of byHouse) {
    if (list.length >= 3) out.push({ kind: 'house', key: house, label: `Stellium in the ${ordinal(house)} house`, bodies: list });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* dominance                                                          */
/* ------------------------------------------------------------------ */

export function dominance(natal) {
  const conds = Object.fromEntries(
    natal.placements
      .filter((p) => PLANETS.includes(p.body))
      .map((p) => [p.body, placementCondition(natal, p)]),
  );
  const byBody = Object.fromEntries(natal.placements.map((p) => [p.body, p]));

  // How many house cusps each planet rules.
  const houseRulerships = new Map();
  for (let i = 0; i < 12; i++) {
    const ruler = SIGN_RULERS[Math.floor(natal.cusps[i + 1] / 30)];
    houseRulerships.set(ruler, (houseRulerships.get(ruler) || 0) + 1);
  }

  const sunSign = natal.points.Sun.sign;
  const moonSign = natal.points.Moon.sign;
  const ascSign = signOf(natal.asc);
  const chartRuler = TRAD_RULERS[ascSign];

  const raw = [];
  for (const body of PLANETS) {
    const p = byBody[body];
    const c = conds[body];
    let score = 0;
    const why = [];

    if (body === chartRuler) { score += 6; why.push('rules the Ascendant'); }
    if (TRAD_RULERS[sunSign] === body) { score += 3; why.push('dispositor of the Sun'); }
    if (TRAD_RULERS[moonSign] === body) { score += 3; why.push('dispositor of the Moon'); }
    const rulings = houseRulerships.get(body) || 0;
    if (rulings) { score += rulings * 1.5; why.push(`rules ${rulings} house${rulings > 1 ? 's' : ''}`); }

    score += c.score;
    if (c.essential.length) why.push(c.essential.map((d) => d.label.toLowerCase()).join(' + '));
    if (c.angularity.key === 'angular') { score += 3; why.push('angular'); }

    const contacts = natal.aspects.filter((a) => MAJOR.has(a.key) && (a.a === body || a.b === body) && PLANETS.includes(a.a) && PLANETS.includes(a.b));
    if (contacts.length) {
      const weight = contacts.reduce((s, a) => s + a.exactness * 1.6, 0);
      score += weight;
      why.push(`${contacts.length} major contact${contacts.length > 1 ? 's' : ''}`);
    }
    if (c.receptions.length) { score += 2; why.push('mutual reception'); }

    raw.push({ body, score, why, condition: c, placement: p, contacts });
  }

  const max = Math.max(...raw.map((r) => r.score), 1);
  const planets = raw
    .map((r) => ({ ...r, weight: Math.round((Math.max(r.score, 0) / max) * 100) }))
    .sort((a, b) => b.score - a.score);

  /* signs: population counts the ten planets only. The Ascendant and Midheaven
     add weighted emphasis, and are never counted as occupants. */
  const signPopulation = new Map();
  for (const p of natal.placements) {
    if (!PLANETS.includes(p.body)) continue;
    if (!signPopulation.has(p.sign)) signPopulation.set(p.sign, []);
    signPopulation.get(p.sign).push(bodyName(p.body));
  }
  const signScore = new Map();
  const bump = (sign, w, why) => {
    if (!signScore.has(sign)) signScore.set(sign, { sign, score: 0, why: [] });
    const e = signScore.get(sign);
    e.score += w;
    if (why) e.why.push(why);
  };
  for (const p of natal.placements) {
    if (!PLANETS.includes(p.body)) continue;
    const w = p.body === 'Sun' || p.body === 'Moon' ? 1.5 : 1;
    bump(p.sign, w, bodyName(p.body));
  }
  bump(ascSign, 3, 'the Ascendant falls here');
  bump(signOf(natal.mc), 2, 'the Midheaven falls here');
  const signs = [...signScore.values()].sort((a, b) => b.score - a.score);
  const population = [...signPopulation.entries()]
    .sort((a, b) => b[1].length - a[1].length || (signScore.get(b[0])?.score || 0) - (signScore.get(a[0])?.score || 0));
  const mostPopulated = population[0] || [signs[0].sign, []];
  const topCount = mostPopulated[1].length;
  const populationTied = population.filter(([, list]) => list.length === topCount).length > 1;

  /* houses */
  const houseScore = new Map();
  for (const p of natal.placements) {
    if (!PLANETS.includes(p.body)) continue;
    const angular = [1, 4, 7, 10].includes(p.house);
    const w = (p.body === 'Sun' || p.body === 'Moon' ? 1.5 : 1) * (angular ? 1.35 : 1);
    houseScore.set(p.house, (houseScore.get(p.house) || 0) + w);
  }
  const houses = [...houseScore.entries()]
    .map(([house, score]) => ({ house, score }))
    .sort((a, b) => b.score - a.score);

  const stelliums = findStelliums(natal);
  const configurations = findConfigurations(natal);

  const elements = Object.entries(natal.balance.elements).sort((a, b) => b[1] - a[1]);
  const modalities = Object.entries(natal.balance.modalities).sort((a, b) => b[1] - a[1]);
  const missing = ELEMENTS.filter((e) => (natal.balance.elements[e] || 0) === 0);

  const strongest = [...planets].sort((a, b) => b.condition.score - a.condition.score).slice(0, 3);
  const weakest = [...planets].sort((a, b) => a.condition.score - b.condition.score).slice(0, 3);

  const dispositors = finalDispositors(natal);
  const finals = [...dispositors.byFinal.entries()].map(([final, bodies]) => ({ final, bodies }));
  const loops = [...dispositors.loops.values()].map((l) => l.chain.map((c) => c.from));

  /* narrative */
  const top = planets.slice(0, 3);
  const links = [];
  for (let i = 0; i < top.length; i++) {
    for (let j = i + 1; j < top.length; j++) {
      const a = natal.aspects.find((x) => MAJOR.has(x.key)
        && ((x.a === top[i].body && x.b === top[j].body) || (x.a === top[j].body && x.b === top[i].body)));
      if (a) links.push(`${bodyName(top[i].body)} and ${bodyName(top[j].body)} are in ${a.name.toLowerCase()} (${a.orb.toFixed(1)}° orb)`);
    }
  }

  const paragraphs = [];
  paragraphs.push(
    `${bodyName(planets[0].body)} runs this chart. It carries the most weight because it ${planets[0].why.slice(0, 4).join(', ')}. ` +
    `${bodyName(planets[1].body)} comes next, and ${bodyName(planets[2].body)} third - and the ranking matters less than the relationship between them. ` +
    (links.length
      ? `${links.join('; ')}. ${links.length > 1 ? 'Those contacts are' : 'That contact is'} where the chart\'s main negotiation happens: the functions cannot be run separately, so a decision that serves one will always be felt by the others.`
      : 'They do not aspect each other tightly, so the chart runs on parallel tracks - you can be excellent in one mode while the other stalls, and the work is to translate between them.')
  );

  const popLine = topCount
    ? `${SIGNS[mostPopulated[0]].name} ${populationTied ? 'shares the largest planet count' : 'holds the most planets'} (${topCount} of 10: ${mostPopulated[1].join(', ')}${populationTied ? ', ranked first by weighted emphasis' : ''}). `
    : '';
  paragraphs.push(
    `${popLine}Weighted emphasis, which adds the Ascendant and Midheaven, is highest in ${SIGNS[signs[0].sign].name} (${signs[0].why.join(', ')}), so the chart\'s default style is ${SIGNS[signs[0].sign].keyword}. ` +
    `The ${ordinal(houses[0].house)} house is the busiest department - ${HOUSES[houses[0].house - 1].theme} - and it keeps demanding attention whether or not you have chosen it. ` +
    `Its strongest element is ${ELEMENT_TEXT[elements[0][0]]}; the thinnest is ${elements[3][0]}${missing.length ? `, with no planets at all in ${missing.join(' or ')}` : ''}.`
  );

  const rulerCond = conds[chartRuler];
  paragraphs.push(
    `Your chart ruler is ${chartRuler}, in ${SIGNS[byBody[chartRuler].sign].name} in the ${ordinal(byBody[chartRuler].house)} house. Its condition is ${rulerCond.label.toLowerCase()} (${rulerCond.score >= 0 ? '+' : ''}${rulerCond.score})` +
    `${rulerCond.retro ? ', and it was retrograde at birth, so its business turns inward before it shows' : ''}. ` +
    (finals.length === 1
      ? `Every traditional planet funnels into a single final dispositor: ${finals[0].final}, holding ${finals[0].bodies.join(', ')}. That planet is the chart\'s last word - when you cannot decide, its sign and house describe what you actually fall back on.`
      : `The chart has ${finals.length} final dispositors (${finals.map((f) => f.final).join(', ')}), so there is no single last word: different parts of life resolve into different authorities, and they can disagree.`)
  );

  return {
    planets: planets.map((p) => ({
      body: p.body, score: Math.round(p.score), weight: p.weight, why: p.why,
      condition: p.condition, placement: p.placement,
    })),
    signs, houses, stelliums, configurations,
    elements, modalities, missing,
    strongest, weakest,
    chartRuler, rulerCond,
    finals, loops: loops.filter((l, i) => loops.findIndex((x) => x.join() === l.join()) === i),
    paragraphs,
    dominantElement: elements[0][0],
    dominantModality: modalities[0][0],
  };
}

export { SIGN_RULERS };
