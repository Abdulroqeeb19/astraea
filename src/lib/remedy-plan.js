/**
 * Remedies: personalised plan engine.
 *
 * Computes a transparent difficulty score per planet, matches written
 * practices to that placement with a match score and match reason, ranking
 * for one planet or all planets, and enforces the tradition and safety rules.
 * No DOM and no state are touched here.
 */

import { SIGNS, PLANETS, ordinal, dignityOf, bodyName } from '../data/content.js';
import { rulersOfSign } from '../astro/houses.js';
import {
  ALL_REMEDIES, SOURCES, TRADITIONS, evaluateRemedy,
} from './remedies.js';
import {
  FOCUS_PLANETS, TRADITION_CHOICES, PLANET_PRACTICES, SCREENING,
  CONTRAINDICATIONS, libraryFamily,
} from '../data/remedy-plan.js';

export { FOCUS_PLANETS, TRADITION_CHOICES, SCREENING };

export const DIFFICULTY_THRESHOLD = 12;
const HARD = new Set(['square', 'opposition', 'conjunction']);
const ADJUST = new Set(['quincunx', 'semisextile', 'semisquare', 'sesquiquadrate']);
const DIFFICULT_HOUSES = new Set([6, 8, 12]);
const FAITH_KEYS = new Set(['islamic', 'christian', 'yoruba', 'igbo']);
const TIME_DEPENDENT = new Set(['Ascendant', 'Midheaven', 'Fortune']);
const SKIPPED_ANGLES_NOTE = 'Birth time is unknown, so aspects to the Ascendant, Midheaven and Part of Fortune are left out of the score.';

const cap = (s) => String(s || '').charAt(0).toUpperCase() + String(s || '').slice(1);
const stripEnd = (s) => String(s || '').trim().replace(/[.\s]+$/, '');
const aspectKey = (a) => String(a.key || a.name || '').toLowerCase().replace(/[^a-z]/g, '');
const aspectWord = (a) => String(a.name || a.key || 'contact').toLowerCase();

export function placementOf(natal, planet) {
  return (natal?.placements || []).find((p) => p.body === planet) || null;
}

export function aspectsOf(natal, planet) {
  const approx = !!natal?.approx;
  return (natal?.aspects || [])
    .filter((a) => {
      if (a.a !== planet && a.b !== planet) return false;
      if (approx) {
        const other = a.a === planet ? a.b : a.a;
        if (TIME_DEPENDENT.has(other)) return false;
      }
      return true;
    })
    .slice()
    .sort((a, b) => Number(a.orb) - Number(b.orb));
}

function aspectOther(a, planet) {
  return a.a === planet ? a.b : a.a;
}

/* ---------- difficulty score ---------- */

/**
 * Difficulty score for one planet, with the criteria that produced it.
 * Weights are stated in the returned criteria so the page can show them.
 */
export function difficultyFor(natal, planet) {
  const p = placementOf(natal, planet);
  if (!p) {
    return { planet, placement: null, missing: ['No placement for this planet in the chart.'], criteria: [], score: null, level: 'missing' };
  }
  const sign = SIGNS[p.sign] || SIGNS[0];
  const approx = !!natal.approx;
  const house = approx ? null : (p.house || null);
  const aspects = aspectsOf(natal, planet);
  const criteria = [];
  const missing = [];
  let score = 0;

  // 1. Essential dignity.
  const dignity = dignityOf(planet, p.sign);
  let dignityPoints = 0;
  let dignityDetail = 'Peregrine: no domicile, exaltation, detriment or fall.';
  if (dignity === 'Detriment') { dignityPoints = 25; dignityDetail = 'Detriment in ' + sign.name + '.'; }
  else if (dignity === 'Fall') { dignityPoints = 30; dignityDetail = 'Fall in ' + sign.name + '.'; }
  else if (dignity === 'Domicile') { dignityPoints = -10; dignityDetail = 'Domicile in ' + sign.name + ', a strong sign for ' + planet + '.'; }
  else if (dignity === 'Exaltation') { dignityPoints = -10; dignityDetail = 'Exaltation in ' + sign.name + ', a strong sign for ' + planet + '.'; }
  criteria.push({ key: 'dignity', label: 'Essential dignity', points: dignityPoints, detail: dignityDetail });
  score += dignityPoints;

  // 2. House placement.
  if (!house) {
    criteria.push({
      key: 'house', label: 'House', points: 0,
      detail: 'Birth time is unknown, so the house is left out of the score.',
    });
    if (approx) missing.push('Birth time is unknown, so the house and its ruler are not used.');
    if (approx) missing.push(SKIPPED_ANGLES_NOTE);
  } else {
    const hp = DIFFICULT_HOUSES.has(house) ? 15 : 0;
    criteria.push({
      key: 'house', label: 'House', points: hp,
      detail: hp
        ? 'In the ' + ordinal(house) + ' house, one of the three houses scored as difficult (6, 8, 12).'
        : 'In the ' + ordinal(house) + ' house, which adds no difficulty points.',
    });
    score += hp;
  }

  // 3. Hard and adjustment aspects, tightest first.
  let aspectPoints = 0;
  const aspectDetails = [];
  for (const a of aspects) {
    const k = aspectKey(a);
    const orb = Number(a.orb) || 0;
    const other = bodyName(aspectOther(a, planet));
    let pts = 0;
    if (HARD.has(k)) {
      if (orb <= 3) pts = 12;
      else if (orb <= 6) pts = 8;
    } else if (ADJUST.has(k)) {
      if (orb <= 3) pts = 6;
    }
    if (!pts) continue;
    if (aspectPoints + pts > 24) pts = Math.max(0, 24 - aspectPoints);
    if (!pts) continue;
    aspectPoints += pts;
    aspectDetails.push(aspectWord(a) + ' to ' + other + ', orb ' + orb.toFixed(1) + ' degrees');
  }
  criteria.push({
    key: 'aspects', label: 'Hard aspects', points: aspectPoints,
    detail: (aspectDetails.length
      ? aspectDetails.join('; ') + '.'
      : 'No square, opposition, conjunction or adjustment within the scored orb.')
      + (approx ? ' ' + SKIPPED_ANGLES_NOTE : ''),
  });
  score += aspectPoints;

  // 4. Retrograde state.
  const retro = !!p.retro;
  const retroPoints = retro ? 8 : 0;
  criteria.push({
    key: 'retrograde', label: 'Retrograde', points: retroPoints,
    detail: retro ? planet + ' is retrograde in the natal chart.' : planet + ' is direct.',
  });
  score += retroPoints;

  // 5. House ruler condition.
  let ruler = null;
  if (house) {
    const cusp = (natal.cusps || [])[house];
    const cuspSign = cusp != null ? Math.floor(cusp / 30) : null;
    if (cuspSign == null) {
      criteria.push({ key: 'ruler', label: 'House ruler', points: 0, detail: 'House cusp data is missing, so the ruler is not scored.' });
      missing.push('House cusp data is missing, so the house ruler is not scored.');
    } else {
      const rName = rulersOfSign(cuspSign).traditional;
      const rp = placementOf(natal, rName);
      const rDignity = rp ? dignityOf(rName, rp.sign) : null;
      let rpPts = 0;
      let detail = 'The ruler of your ' + ordinal(house) + ' house is ' + rName + ' in ' + (rp ? (SIGNS[rp.sign] || SIGNS[0]).name : 'an unknown sign');
      if (!rp) {
        detail = 'The ruler of your ' + ordinal(house) + ' house is ' + rName + ', which has no placement in the chart.';
      } else {
        if (rDignity === 'Detriment') rpPts += 10;
        if (rDignity === 'Fall') rpPts += 10;
        if (rp.retro) rpPts += 5;
        detail += (rDignity ? ', ' + rDignity.toLowerCase() : ', peregrine') + (rp.retro ? ', retrograde' : '');
      }
      detail += '.';
      ruler = { planet: rName, sign: rp ? rp.sign : null, dignity: rDignity, retro: !!(rp && rp.retro), points: rpPts };
      criteria.push({ key: 'ruler', label: 'House ruler', points: rpPts, detail });
      score += rpPts;
    }
  } else {
    criteria.push({
      key: 'ruler', label: 'House ruler', points: 0,
      detail: 'No house means no house ruler.',
    });
  }

  if (!aspects.length) missing.push('No aspects are computed for this chart.');
  score = Math.max(0, Math.min(100, Math.round(score)));
  const level = score >= 24 ? 'high' : score >= DIFFICULTY_THRESHOLD ? 'moderate' : score > 0 ? 'mild' : 'not difficult';
  return {
    planet, placement: p, sign, house, degree: Number(p.lon) % 30, retro,
    aspects, ruler, criteria, missing, score, level,
    difficult: score >= DIFFICULTY_THRESHOLD,
  };
}

export function problemFor(profile) {
  const { planet, sign, house, score, criteria } = profile;
  const place = house ? ' in your ' + ordinal(house) + ' house' : '';
  if (!profile.difficult) {
    return 'Your ' + planet + ' in ' + sign.name + place + ' scores ' + score + ' of 100. That is below the threshold of ' + DIFFICULTY_THRESHOLD + ', so no remedy is needed.';
  }
  const causes = criteria.filter((c) => c.points > 0).map((c) => {
    if (c.key === 'dignity') return c.detail.replace(/\.$/, '');
    if (c.key === 'house') return 'the ' + ordinal(house) + ' house';
    if (c.key === 'aspects') return c.detail.replace(/\.$/, '');
    if (c.key === 'retrograde') return planet + ' is retrograde';
    if (c.key === 'ruler') return c.detail.replace(/\.$/, '').replace(/^The ruler/, 'the house ruler');
    return c.detail.replace(/\.$/, '');
  });
  return 'Your ' + planet + ' in ' + sign.name + place + ' scores ' + score + ' of 100 because of ' + causes.join('; ') + '.';
}

function evidenceSentence(profile) {
  const parts = [];
  const place = profile.house ? ' in the ' + ordinal(profile.house) + ' house' : '';
  parts.push(profile.planet + ' in ' + profile.sign.name + place + ' has a difficulty score of ' + profile.score + ' of 100.');
  let anyPoints = false;
  for (const c of profile.criteria) {
    if (c.points !== 0) anyPoints = true;
    if (c.key === 'dignity' && c.points !== 0) {
      const word = String(c.detail).split(' ')[0].toLowerCase();
      parts.push('Essential dignity ' + (c.points > 0 ? 'adds ' : 'subtracts ') + Math.abs(c.points) + ' points because ' + profile.planet + ' is in ' + word + ' in ' + profile.sign.name + '.');
    } else if (c.key === 'house' && c.points > 0) {
      parts.push('The ' + ordinal(profile.house) + ' house is one of the three houses scored as difficult, so it adds ' + c.points + ' points.');
    } else if (c.key === 'aspects' && c.points > 0) {
      parts.push('Hard aspects add ' + c.points + ' points: ' + stripEnd(c.detail) + '.');
    } else if (c.key === 'retrograde' && c.points > 0) {
      parts.push(profile.planet + ' is retrograde in the natal chart, which adds ' + c.points + ' points.');
    } else if (c.key === 'ruler' && profile.ruler) {
      parts.push(stripEnd(c.detail) + (c.points > 0 ? ', which adds ' + c.points + ' points.' : ', so it adds no points.'));
    }
  }
  if (!anyPoints) parts.push('No difficulty criteria added points.');
  for (const m of profile.missing) if (!parts.some((p) => p.includes(m))) parts.push(m);
  return parts.join(' ');
}

function libraryReason(profile, matched) {
  const hits = matched || [];
  const planet = profile.planet === 'Sun' || profile.planet === 'Moon' ? 'the ' + profile.planet : profile.planet;
  const label = hits.length > 1 ? 'these chart triggers: ' : 'this chart trigger: ';
  return evidenceSentence(profile) + ' It matches ' + planet + ' through ' + label + triggerText(null, hits) + '.';
}

/* ---------- library adaptation ---------- */

export function remedyType(r) {
  if (r.module !== 'D') return 'secular reflection';
  if (r.tradition === 'islamic' || r.tradition === 'christian') return 'religious practice';
  return 'cultural practice';
}

export function traditionAllowed(r, choice) {
  if (r.tradition == null) return true;
  if (choice === 'all') return true;
  return FAITH_KEYS.has(choice) && r.tradition === choice;
}

export function parseMinutes(duration) {
  const text = String(duration || '').toLowerCase();
  const hour = text.match(/([\d.]+)\s*hour/);
  if (hour) return Math.round(Number(hour[1]) * 60);
  const min = text.match(/([\d.]+)\s*min/);
  if (min) return Math.round(Number(min[1]));
  if (/half day/.test(text)) return 240;
  return 10;
}

export function frequencyOf(r) {
  const t = String(r.timing || '').toLowerCase();
  if (/daily|any day|as needed|as appropriate/.test(t)) return 'Daily, or as needed';
  if (/saturday/.test(t)) return 'Weekly on Saturday';
  if (/friday/.test(t)) return 'Weekly on Friday';
  if (/tuesday/.test(t)) return 'Weekly on Tuesday';
  if (/thursday/.test(t)) return 'Weekly on Thursday';
  if (/new moon|full moon|waning/.test(t)) return 'Around the new and full Moon';
  if (/evening|morning|weekend/.test(t)) return 'Daily, ' + t;
  return 'When useful';
}

export function screeningFlags(r) {
  const text = `${r.id || ''} ${r.title || ''} ${(r.steps || []).join(' ')}`;
  const flags = [];
  if (/fast/i.test(text)) flags.push('fasting');
  if (/walk|movement|exercise|stand or sit/i.test(text)) flags.push('exercise');
  if (/sunlight|daylight|outdoors|morning light/i.test(text)) flags.push('sunlight');
  if (/charity|donate|give a small amount|sadaqah/i.test(text)) flags.push('charity');
  if (/cold/i.test(text)) flags.push('cold');
  return flags;
}

function crisisFor(r) {
  const text = `${r.id || ''} ${r.title || ''} ${r.summary || ''}`;
  return r.module === 'C' || /mood|feel|grief|rest|sleep|meditat|ground|anxiet|worry|calm|quiet|restless heart|sad/i.test(text);
}

export function contraindicationsFor(r, flags) {
  const list = flags.map((f) => CONTRAINDICATIONS[f]).filter(Boolean);
  if (list.length) return list.join(' ');
  return r.safety_notes || 'No specific contraindication is recorded for this practice. Follow the source and stop if you feel unwell.';
}

function sourcesFor(ids) {
  return (ids || []).map((id) => SOURCES.find((s) => s.id === id)).filter(Boolean).map((s) => ({
    id: s.id, title: s.title, url: s.url, status: s.status, tradition: s.tradition,
  }));
}

function librarySources(r) {
  return (r.source_refs || []).map((ref) => SOURCES.find((s) => s.id === ref.source_id)).filter(Boolean).map((s) => ({
    id: s.id, title: s.title, url: s.url, status: s.status, tradition: s.tradition,
  }));
}

function libraryPlanets(r, natal) {
  const set = new Set();
  const add = (name) => { if (FOCUS_PLANETS.includes(name)) set.add(name); };
  const approx = !!natal?.approx;
  for (const t of r.triggers || []) {
    if (t.type === 'aspect') { add(t.a); add(t.b); }
    else if (t.type === 'retrograde' || t.type === 'dignity') add(t.body);
    else if (t.type === 'transit') add(t.natalPoint);
    else if (t.type === 'moon_sign' || t.type === 'moon_phase') add('Moon');
    else if (t.type === 'house_emphasis' && !approx) {
      for (const p of natal?.placements || []) if (p.house === Number(t.house)) add(p.body);
    }
  }
  return FOCUS_PLANETS.filter((p) => set.has(p));
}

/* True when every matched trigger needs a house, which an unknown birth time cannot give. */
function houseOnlyMatch(e, natal) {
  if (!natal?.approx) return false;
  const details = e.matchedTriggerDetails || [];
  if (!details.length) return false;
  return details.every((d) => d.trigger?.type === 'house_emphasis' || (d.trigger?.type === 'stellium' && d.trigger.sign == null));
}

function triggerText(r, matched) {
  if (matched && matched.length) return matched.join('; ');
  return 'a recorded chart trigger';
}

function libraryRule(r, natal) {
  const planets = libraryPlanets(r, natal);
  const family = libraryFamily(r);
  const trad = r.tradition ? TRADITIONS[r.tradition]?.label : 'no faith tradition';
  return 'Matches ' + (planets.length ? planets.join(', ') : 'the wider chart') + ' through its source-backed trigger (' + family + '). Tradition: ' + trad + '. Contraindications: ' + (stripEnd(r.safety_notes) || 'none recorded') + '.';
}

function baseReview(title, profile) {
  if (!profile) return 'After 7 days, did "' + title + '" help with one area of your chart? Tick yes or no, and write one difference.';
  const place = profile.house ? ' in your ' + ordinal(profile.house) + ' house' : '';
  return 'After 7 days, did "' + title + '" help with your ' + profile.planet + ' in ' + profile.sign.name + place + '? Tick yes or no, and write one difference.';
}

function toPracticeItem(p, profile) {
  const place = profile.house ? ' in your ' + ordinal(profile.house) + ' house' : ' in your life';
  return {
    id: p.id, sourceKind: 'practice', planet: p.planet, title: p.title, family: p.family,
    type: p.type, tradition: p.tradition, summary: p.summary, steps: p.steps,
    frequency: p.frequency, durationMin: p.durationMin, days: p.days, bestTime: p.bestTime,
    avoid: p.avoid, reviewQuestion: p.review.replace('in your {place}', place.trim()).replace('{place}', place.trim()), contraindications: p.contraindications,
    screening: p.screening || [], gentler: p.gentler || '', sources: sourcesFor(p.sources),
    basis: p.basis, matchRule: p.rule, crisis: !!p.crisis,
    conditionText: p.condition,
  };
}

function toLibraryItem(r, profile) {
  const flags = screeningFlags(r);
  return {
    id: r.id, sourceKind: 'library', planet: profile ? profile.planet : null,
    title: r.title, family: libraryFamily(r),
    type: remedyType(r), tradition: r.tradition || null,
    traditionLabel: r.tradition ? TRADITIONS[r.tradition]?.label : 'No faith tradition',
    summary: r.summary, steps: r.steps,
    frequency: frequencyOf(r), durationMin: parseMinutes(r.duration), days: 7,
    bestTime: r.timing, avoid: 'There is no separate avoid note in this library entry. Keep to the steps and the safety note.',
    reviewQuestion: baseReview(r.title, profile), contraindications: contraindicationsFor(r, flags),
    screening: flags, gentler: flags.length ? 'Choose a rest or reflection practice instead. ' + (r.safety_notes || '') : '',
    sources: librarySources(r), basis: 'Astrological or reflective basis recorded in the library source list.',
    matchRule: '', crisis: crisisFor(r), conditionText: triggerText(r, []),
  };
}

/* ---------- matching ---------- */

function matchScoreFor(kind, profile, strength = 0) {
  const diff = profile?.score ?? 0;
  const fit = Math.min(20, Math.round(diff * 0.4));
  if (kind === 'practice') {
    return Math.min(100, 40 + 20 + fit + (profile?.difficult ? 10 : 0));
  }
  return Math.min(100, 30 + 20 + Math.min(20, Math.round(strength * 15)) + fit);
}

function candidateForPractice(profile, ctx, traditionChoice, dismissed) {
  void ctx; void traditionChoice;
  const p = PLANET_PRACTICES.find((x) => x.planet === profile.planet);
  if (!p) return [];
  if (dismissed.has(p.id) || dismissed.has(p.family)) return [];
  return [{
    kind: 'practice',
    item: toPracticeItem(p, profile),
    score: matchScoreFor('practice', profile),
    maintenance: !profile.difficult,
  }];
}

function candidatesForLibrary(profile, ctx, libAllowed, dismissed) {
  const out = [];
  for (const r of libAllowed) {
    if (!libraryPlanets(r, ctx.natal).includes(profile.planet)) continue;
    if (dismissed.has(r.id) || dismissed.has(libraryFamily(r))) continue;
    const e = evaluateRemedy(r, ctx);
    if (!e.ok) continue;
    if (houseOnlyMatch(e, ctx.natal)) continue;
    out.push({
      kind: 'library',
      item: toLibraryItem(r, profile),
      score: matchScoreFor('library', profile, e.strength),
      maintenance: !profile.difficult,
      matched: e.matchedTriggers,
      rule: libraryRule(r, ctx.natal),
    });
  }
  return out;
}

function reasonFor(candidate, profile) {
  const evidence = evidenceSentence(profile);
  if (candidate.kind === 'practice') return evidence + ' ' + candidate.item.matchRule;
  return libraryReason(profile, candidate.matched);
}

function alternativesFor(planet, profile, ctx, libAllowed, dismissed, topId) {
  const list = [
    ...candidateForPractice(profile, ctx, '', dismissed),
    ...candidatesForLibrary(profile, ctx, libAllowed, dismissed),
  ];
  list.sort((a, b) => b.score - a.score || (a.kind === 'practice' ? -1 : 1) - (b.kind === 'practice' ? -1 : 1) || String(a.item.id).localeCompare(String(b.item.id)));
  return list.filter((c) => c.item.id !== topId).map((c) => ({
    id: c.item.id,
    title: c.item.title,
    kind: c.kind,
    planet: profile.planet,
    score: c.score,
    reason: reasonFor(c, profile),
    item: c.item,
  }));
}

/* ---------- dates ---------- */

function isoDate(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function addDays(date, days) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() + days);
  return d;
}

export function planDates(now = new Date()) {
  const base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return {
    startDate: isoDate(base),
    reviewDate7: isoDate(addDays(base, 6)),
    reviewDate40: isoDate(addDays(base, 39)),
  };
}

/* ---------- plan ---------- */

export function buildPlan(input = {}) {
  const {
    natal, num, focus = '', traditionChoice = '', budget = 40, dismissed = [], slots = {}, now = new Date(), transits = [],
  } = input;
  const safeBudget = [10, 20, 40].includes(Number(budget)) ? Number(budget) : 40;
  const focusPlanet = FOCUS_PLANETS.includes(focus) ? focus : '';
  const choice = TRADITION_CHOICES.some((c) => c.key === traditionChoice) ? traditionChoice : '';
  const dismissedSet = new Set(dismissed || []);
  const ctx = { natal, num, transits: [] };
  const libAllowed = ALL_REMEDIES.filter((r) => traditionAllowed(r, choice));

  const profiles = {};
  for (const planet of FOCUS_PLANETS) profiles[planet] = difficultyFor(natal, planet);

  // Candidate sets per planet that has a placement.
  const byPlanet = {};
  for (const planet of FOCUS_PLANETS) {
    const profile = profiles[planet];
    if (!profile.placement) { byPlanet[planet] = { profile, top: null, alternatives: [], dismissedNoAlt: false, practiceTitle: '' }; continue; }
    const practice = PLANET_PRACTICES.find((x) => x.planet === planet);
    const practiceDismissed = !!(practice && (dismissedSet.has(practice.id) || dismissedSet.has(practice.family)));
    const list = [
      ...candidateForPractice(profile, ctx, choice, dismissedSet),
      ...candidatesForLibrary(profile, ctx, libAllowed, dismissedSet),
    ];
    list.sort((a, b) => b.score - a.score || (a.kind === 'practice' ? -1 : 1) - (b.kind === 'practice' ? -1 : 1) || String(a.item.id).localeCompare(String(b.item.id)));
    const slotId = slots && slots[planet];
    let chosen = list[0] || null;
    let replacedFrom = null;
    if (slotId && list.length) {
      const found = list.find((c) => c.item.id === slotId);
      if (found) { replacedFrom = list[0] ? list[0].item.id : null; chosen = found; }
    }
    const alternatives = alternativesFor(planet, profile, ctx, libAllowed, dismissedSet, chosen ? chosen.item.id : '');
    byPlanet[planet] = {
      profile, top: chosen, alternatives, replacedFrom,
      dismissedNoAlt: practiceDismissed && list.length === 0,
      practiceTitle: practice ? practice.title : '',
    };
  }

  // Build priority objects for planets with a placement.
  const buildPriority = (planet) => {
    const row = byPlanet[planet];
    if (!row || !row.top) return null;
    const { profile, top } = row;
    const item = { ...top.item };
    item.matchReason = reasonFor(top, profile, top);
    item.matchScore = top.score;
    item.matchScoreBreakdown = top.kind === 'practice'
      ? 'base 40 + planet match 20 + difficulty fit ' + Math.min(20, Math.round((profile.score ?? 0) * 0.4)) + (profile.difficult ? ' + needs support 10' : '')
      : 'base 30 + planet match 20 + trigger fit and difficulty fit';
    return {
      key: planet,
      planet,
      profile,
      item,
      maintenance: !profile.difficult,
      isMaintenance: row.top.maintenance,
      matchScore: top.score,
      alternatives: row.alternatives,
      replacedFrom: row.replacedFrom,
    };
  };

  // Full ranked list across planets, deduplicated by practice family.
  const planetOrder = new Map(FOCUS_PLANETS.map((p, i) => [p, i]));
  const rawRanked = FOCUS_PLANETS.map((p) => buildPriority(p)).filter(Boolean);
  rawRanked.sort((a, b) => {
    const da = a.profile.difficult ? 1 : 0;
    const db = b.profile.difficult ? 1 : 0;
    if (da !== db) return db - da;
    if ((b.profile.score ?? 0) !== (a.profile.score ?? 0)) return (b.profile.score ?? 0) - (a.profile.score ?? 0);
    return planetOrder.get(a.planet) - planetOrder.get(b.planet);
  });
  const seenFamilies = new Set();
  const ranked = [];
  for (const pr of rawRanked) {
    const fam = pr.item.family;
    if (seenFamilies.has(fam)) continue;
    seenFamilies.add(fam);
    ranked.push(pr);
  }
  const rankedDifficult = ranked.filter((p) => p.profile.difficult);
  const rankedMaintenance = ranked.filter((p) => !p.profile.difficult);
  const unfilled = FOCUS_PLANETS
    .filter((planet) => byPlanet[planet] && byPlanet[planet].profile.placement && byPlanet[planet].top === null && byPlanet[planet].dismissedNoAlt)
    .map((planet) => ({ planet, title: byPlanet[planet].practiceTitle || ('the practice for ' + planet) }));
  const overBudget = rankedDifficult
    .filter((pr) => pr.item.durationMin > safeBudget)
    .map((pr) => ({ planet: pr.planet, title: pr.item.title, durationMin: pr.item.durationMin }));

  let priorities = [];
  let otherPriorities = [];
  let maintenance = [];
  const budgetNotes = [];

  if (focusPlanet) {
    const pr = ranked.find((p) => p.planet === focusPlanet) || buildPriority(focusPlanet);
    if (pr) {
      if (pr.profile.difficult) {
        if (pr.item.durationMin <= safeBudget) priorities = [pr];
        else budgetNotes.push(pr.item.title + ' needs ' + pr.item.durationMin + ' minutes, which is more than your ' + safeBudget + ' minute budget. Choose a bigger budget or use the gentler alternative.');
      } else {
        maintenance = [pr];
      }
    }
    if (pr && !pr.profile.difficult) {
      // Offer one optional maintenance practice only for this placement.
      otherPriorities = [];
      const dates = planDates(now);
      const library = buildLibrary({ natal, num, libAllowed, profiles, byPlanet, transits });
      return {
        focus: focusPlanet, traditionChoice: choice, budget: safeBudget, profiles, ranked,
        priorities: [], otherPriorities: [], maintenance, unfilled, overBudget,
        budgetNotes, minutesPerDay: 0, durationDays: 40, ...dates, library,
        missing: FOCUS_PLANETS.filter((p) => !profiles[p].placement),
      };
    }
    // Other practices for the focused planet come first, then the other
    // ranked placements. This keeps every focus list specific to its planet.
    const focusRow = byPlanet[focusPlanet];
    const seenFocus = new Set(pr ? [pr.item.family] : []);
    const extras = [];
    for (const alt of (focusRow?.alternatives || [])) {
      if (!alt.item || !alt.item.family || seenFocus.has(alt.item.family)) continue;
      seenFocus.add(alt.item.family);
      extras.push({
        key: focusPlanet + ':' + alt.id,
        planet: focusPlanet,
        profile: focusRow.profile,
        item: { ...alt.item, matchReason: alt.reason, matchScore: alt.score, matchScoreBreakdown: alt.kind === 'practice' ? 'alternative planet practice' : 'alternative library match' },
        maintenance: false,
        isMaintenance: false,
        matchScore: alt.score,
        alternatives: [],
        replacedFrom: null,
      });
      if (extras.length >= 3) break;
    }
    for (const other of rankedDifficult) {
      if (other.planet === focusPlanet) continue;
      if (seenFocus.has(other.item.family)) continue;
      seenFocus.add(other.item.family);
      extras.push(other);
      if (extras.length >= 5) break;
    }
    for (const ex of extras) {
      if (ex.item.durationMin > safeBudget) {
        budgetNotes.push(ex.item.title + ' for ' + ex.planet + ' needs ' + ex.item.durationMin + ' minutes a day, which is more than your ' + safeBudget + ' minute budget.');
      }
    }
    otherPriorities = extras;
  } else {
    let remaining = safeBudget;
    for (const pr of rankedDifficult) {
      if (priorities.length >= 3) break;
      if (pr.item.durationMin > remaining) continue;
      priorities.push(pr);
      remaining -= pr.item.durationMin;
    }
    const used = new Set(priorities.map((p) => p.planet));
    otherPriorities = rankedDifficult.filter((p) => !used.has(p.planet));
    maintenance = rankedMaintenance;
    if (rankedDifficult.length > priorities.length) {
      if (priorities.length >= 3 && safeBudget >= 40) {
        budgetNotes.push(priorities.length + ' of ' + rankedDifficult.length + ' difficult placements fit in the plan. The plan holds at most 3 priority practices, so a bigger budget cannot add more. Other practices below list the rest.');
      } else {
        budgetNotes.push(priorities.length + ' of ' + rankedDifficult.length + ' difficult placements fit in ' + safeBudget + ' minutes per day. Choose a bigger budget to include more.');
      }
    }
    for (const ob of overBudget) {
      budgetNotes.push(ob.title + ' for ' + ob.planet + ' needs ' + ob.durationMin + ' minutes a day, which is more than your ' + safeBudget + ' minute budget.');
    }
  }

  const minutesPerDay = priorities.reduce((n, pr) => n + pr.item.durationMin, 0);
  const dates = planDates(now);

  const library = buildLibrary({ natal, num, libAllowed, profiles, byPlanet, transits });

  return {
    focus: focusPlanet,
    traditionChoice: choice,
    budget: safeBudget,
    profiles,
    ranked,
    priorities,
    otherPriorities,
    maintenance,
    unfilled,
    overBudget,
    budgetNotes,
    minutesPerDay,
    durationDays: 40,
    ...dates,
    library,
    missing: FOCUS_PLANETS.filter((p) => !profiles[p].placement),
  };
}

function buildLibrary({ natal, num, libAllowed, profiles, byPlanet, transits = [] }) {
  const rows = [];
  const ctx = { natal, num, transits: Array.isArray(transits) ? transits : [] };
  for (const p of PLANET_PRACTICES) {
    const profile = profiles[p.planet];
    if (!profile || !profile.placement) continue;
    const row = byPlanet[p.planet];
    const top = row?.top && row.top.item.id === p.id ? row.top : null;
    const item = toPracticeItem(p, profile);
    item.matchReason = top ? reasonFor(top, profile) : placementReasonOnly(profile) + ' ' + p.rule;
    item.matchScore = top ? top.score : matchScoreFor('practice', profile);
    item.difficultyScore = profile.score;
    item.matchScoreBreakdown = 'base 40 + planet match 20 + difficulty fit';
    item.libraryKind = 'planet practice';
    item.traditionKey = '';
    rows.push(item);
  }
  for (const r of libAllowed) {
    let best = null;
    for (const planet of libraryPlanets(r, natal)) {
      const profile = profiles[planet];
      if (!profile || !profile.placement) continue;
      const e = evaluateRemedy(r, ctx);
      if (!e.ok) continue;
      if (houseOnlyMatch(e, natal)) continue;
      const score = matchScoreFor('library', profile, e.strength);
      if (!best || score > best.score) best = { planet, profile, e, score };
    }
    const profile = best ? best.profile : null;
    const item = toLibraryItem(r, profile);
    item.matchRule = libraryRule(r, natal);
    item.difficultyScore = profile ? profile.score : null;
    if (best) {
      item.planet = best.planet;
      item.matchScore = best.score;
      item.matchReason = libraryReason(best.profile, best.e.matchedTriggers);
      item.matchScoreBreakdown = 'base 30 + planet match 20 + trigger fit and difficulty fit';
    } else {
      item.planet = '';
      item.matchScore = 0;
      item.matchReason = 'Not matched to a placement in your chart with the current filters. Listed for reference only.';
      item.matchScoreBreakdown = 'No personal match';
    }
    item.libraryKind = 'library';
    item.traditionKey = r.tradition || '';
    rows.push(item);
  }
  rows.sort((a, b) => {
    const da = a.difficultyScore ?? -1;
    const db = b.difficultyScore ?? -1;
    if (db !== da) return db - da;
    return String(a.title).localeCompare(String(b.title));
  });
  return rows;
}

function placementReasonOnly(profile) {
  return evidenceSentence(profile);
}

/* Export for tests. */
export const _internals = { aspectOther, placementReasonOnly };
export { bodyName, cap };
