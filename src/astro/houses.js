/* ============================================================
   ASTRAEA - house analysis
   For each of the twelve houses: the sign on the cusp, its
   rulers, the ruler\'s condition and aspects, occupants, a
   strength score, live transits, and a practical reading.
   ============================================================ */

import { houseOf } from './astronomy.js';
import { SIGN_RULERS } from './chart.js';
import { SIGNS, HOUSES, ordinal, aspectReading, bodyName } from '../data/content.js';
import { TRAD_RULERS, placementCondition } from './dignity.js';

const BENEFICS = new Set(['Venus', 'Jupiter']);
const MALEFICS = new Set(['Mars', 'Saturn']);
const MAJOR = new Set(['conjunction', 'opposition', 'trine', 'square', 'sextile']);

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function strengthLabel(v) {
  if (v >= 72) return { label: 'Strong', tone: 'good' };
  if (v >= 58) return { label: 'Supported', tone: 'good' };
  if (v >= 42) return { label: 'Mixed', tone: 'mid' };
  if (v >= 28) return { label: 'Strained', tone: 'hard' };
  return { label: 'Weak', tone: 'hard' };
}

const ARENA = {
  1: 'how you arrive in a room, and what people meet before they know you',
  2: 'what you own, what you are paid, and what you believe you deserve',
  3: 'the daily traffic of words, siblings, neighbours and short journeys',
  4: 'home, lineage, the private floor of your life',
  5: 'play, romance, children, and everything you make for the pleasure of making it',
  6: 'work, routine, health, and the craft of doing small things well',
  7: 'partnership, contracts, and the person who mirrors what you cannot see',
  8: 'shared money, intimacy, inheritance, and what gets said only in the dark',
  9: 'belief, study, travel, and the horizon you are aiming at',
  10: 'career, reputation, and the mark you leave in public',
  11: 'friends, networks, causes, and the future you are building with others',
  12: 'rest, dream, grief, and the work that happens out of sight',
};

const HOUSE_MONEY = {
  1: 'money arrives through presence and self-presentation', 2: 'money is held, kept and counted here directly',
  3: 'income comes through words, trade and local movement', 4: 'property and family resources are the base',
  5: 'money follows creativity, risk and things you enjoy', 6: 'income comes from service, skill and routine',
  7: 'money arrives through partnership and contract', 8: 'money is shared, inherited, or borrowed here',
  9: 'income follows study, travel and publishing', 10: 'money follows reputation and position',
  11: 'income comes through networks and groups', 12: 'money leaks into the invisible - care, retreat, charity',
};
const HOUSE_CAREER = {
  1: 'you are the product - visibility itself is the career move', 2: 'you are paid for what you can reliably produce',
  3: 'the work is communication, writing, teaching, trade', 4: 'the work is behind the scenes or built from home',
  5: 'the work needs creative risk and an audience', 6: 'the work is craft, service, health or process',
  7: 'the work happens through clients and one-to-one deals', 8: 'the work involves other people\'s money or secrets',
  9: 'the work is teaching, publishing, law, travel or belief', 10: 'the work is public and carries your name',
  11: 'the work comes through the network and collective projects', 12: 'the work is hidden, contemplative or in service',
};
const HOUSE_LOVE = {
  1: 'you attract by being unmistakably yourself', 2: 'you bond through shared resources and physical steadiness',
  3: 'you bond through conversation and daily contact', 4: 'you need a home before you can relax into love',
  5: 'romance is a creative act for you', 6: 'love grows through practical care and shared routine',
  7: 'partnership is the central classroom', 8: 'intimacy is the door - sex, trust and shared money',
  9: 'you bond through shared beliefs and travel', 10: 'partnership is public and tied to your reputation',
  11: 'friendship is the route into love', 12: 'love is private, hidden or tinged with sacrifice',
};
const HOUSE_COMM = {
  1: 'you speak before you have finished thinking', 2: 'you speak about value, cost and what lasts',
  3: 'communication is the main event', 4: 'you speak most honestly at home',
  5: 'you speak to entertain and to be remembered', 6: 'you speak in instructions and useful detail',
  7: 'you speak to the other person, and through them', 8: 'you speak rarely and mean a great deal',
  9: 'you speak in principles and large frames', 10: 'you speak with authority and for the record',
  11: 'you speak to the group and in the group\'s language', 12: 'you speak inwardly first, and sometimes not at all',
};
const HOUSE_SPIRIT = {
  1: 'the body is the temple - practice is physical', 2: 'the sacred is found in matter, craft and gratitude',
  3: 'the sacred is found in attention and everyday language', 4: 'the sacred is ancestral and domestic',
  5: 'the sacred is creative play and delight', 6: 'the sacred is service and the discipline of small acts',
  7: 'the sacred is met in another person', 8: 'the sacred is met through loss, depth and transformation',
  9: 'the sacred is doctrine, journey and study', 10: 'the sacred is duty done in public',
  11: 'the sacred is the collective and the future', 12: 'the sacred is silence, dream and dissolution',
};

/** Ruler(s) of a cusp sign, traditional and modern. */
export function rulersOfSign(sign) {
  return { traditional: TRAD_RULERS[sign], modern: SIGN_RULERS[sign] };
}

export function houseReport(natal, sky) {
  const cusps = natal.cusps;
  const placements = natal.placements;
  const out = [];

  for (let i = 0; i < 12; i++) {
    const house = i + 1;
    const cusp = cusps[house];
    const sign = Math.floor(cusp / 30);
    const signInfo = SIGNS[sign];
    const rulers = rulersOfSign(sign);
    const ruler = rulers.traditional;
    const rulerP = placements.find((p) => p.body === ruler);
    const coRulerP = rulers.modern !== rulers.traditional
      ? placements.find((p) => p.body === rulers.modern)
      : null;

    const occupants = placements.filter((p) => p.house === house);
    const rulerCond = rulerP ? placementCondition(natal, rulerP) : null;

    const rulerAspects = natal.aspects
      .filter((a) => (a.a === ruler || a.b === ruler) && MAJOR.has(a.key))
      .slice(0, 5)
      .map((a) => {
        const other = a.a === ruler ? a.b : a.a;
        return { other, key: a.key, name: a.name, glyph: a.glyph, orb: a.orb, color: a.color, tone: a.tone };
      });

    // Live transits: contacts to the ruler, planets currently in the house,
    // and contacts to the cusp itself.
    const transits = [];
    for (const h of sky?.hits || []) {
      if (h.natalPoint === ruler) transits.push({ label: `transiting ${h.transit} ${h.aspect.name.toLowerCase()} your ${bodyName(ruler)}`, tone: h.aspect.tone });
      if (house === 1 && h.natalPoint === 'Ascendant') transits.push({ label: `transiting ${h.transit} ${h.aspect.name.toLowerCase()} your Ascendant`, tone: h.aspect.tone });
      if (house === 10 && h.natalPoint === 'Midheaven') transits.push({ label: `transiting ${h.transit} ${h.aspect.name.toLowerCase()} your Midheaven`, tone: h.aspect.tone });
    }
    if (sky?.trans) {
      for (const body of ['Sun', 'Moon', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Pluto']) {
        const tp = sky.trans[body];
        if (!tp) continue;
        if (houseOf(tp.lon, cusps) === house) {
          transits.push({ label: `${body} is passing through this house now`, tone: 'fusion' });
        }
      }
    }

    /* strength */
    let score = 50;
    for (const p of occupants) {
      const c = placementCondition(natal, p);
      score += clamp(c.score * 2, -10, 10);
      if (BENEFICS.has(p.body)) score += 5;
      if (MALEFICS.has(p.body)) score -= 5;
      if (p.body === 'Sun' || p.body === 'Moon') score += 3;
    }
    if (rulerCond) {
      score += clamp(rulerCond.score * 1.5, -9, 9);
      if (rulerCond.angularity.key === 'angular') score += 6;
      if (rulerCond.angularity.key === 'cadent') score -= 4;
      if (rulerCond.retro) score -= 3;
    }
    if (house === 1 || house === 10) score += 4; // the angles carry the chart
    score = Math.round(clamp(score, 6, 96));
    const strength = strengthLabel(score);

    const occupantText = occupants.length
      ? occupants.map((p) => bodyName(p.body)).join(', ')
      : 'no planets';

    // Practical reading, composed from the factors actually present.
    const pieces = [];
    pieces.push(`${signInfo.name} on the cusp colours this department with ${signInfo.keyword}: ${ARENA[house]}.`);
    if (occupants.length) {
      pieces.push(`${occupantText} ${occupants.length > 1 ? 'sit' : 'sits'} here, so this is a busy department rather than a background one.`);
    } else {
      pieces.push('Nothing sits here natally, so this department runs through its ruler rather than through a tenant.');
    }
    if (rulerP) {
      pieces.push(`The ruler ${ruler} is in ${SIGNS[rulerP.sign].name} in the ${ordinal(rulerP.house)} house (${rulerCond.label.toLowerCase()}), which is where the business of this house is actually transacted.`);
    }
    pieces.push(`Its condition scores ${score}/100 - ${strength.label.toLowerCase()}.`);

    out.push({
      house, cusp, sign, signName: signInfo.name, signGlyph: signInfo.glyph,
      rulers, ruler, rulerP, coRulerP, rulerCond, rulerAspects,
      occupants, occupantText, transits, score, strength, reading: pieces.join(' '),
      arena: ARENA[house],
      money: HOUSE_MONEY[house], career: HOUSE_CAREER[house],
      love: HOUSE_LOVE[house], comm: HOUSE_COMM[house], spirit: HOUSE_SPIRIT[house],
      theme: HOUSES[i].theme,
    });
  }
  return out;
}

export { aspectReading };
