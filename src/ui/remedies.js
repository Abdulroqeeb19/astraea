import { state } from '../state.js';
import { SIGNS, HOUSES, PLANETS, ASPECT_MEANING, ordinal, bodyName } from '../data/content.js';
import { esc } from '../lib/format.js';
import { transitsToNatal } from '../astro/chart.js';
import {
  selectRemedies, TRADITIONS, SOURCES, deduplicateSources, sourceDisplayName,
} from '../lib/remedies.js';

/* Planet-focused remedies: each option maps to a natal placement. */
const FOCUS_OPTIONS = ['Sun', 'Moon', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Pluto'];

/* Reading copy per planet. The surrounding text adds the sign, house and
   closest aspect, so no sentence here is used without the chance to change. */
const PLANET_GUIDANCE = {
  Sun: {
    do1: 'show one part of who you are to someone who will look',
    avoid: 'hiding your light to keep others comfortable',
  },
  Moon: {
    do1: 'say what you feel before you decide what to do',
    avoid: 'swallowing a feeling until it leaks out sideways',
  },
  Mercury: {
    do1: 'write down the question you keep avoiding',
    avoid: 'calling overthinking wisdom',
  },
  Venus: {
    do1: 'name what you find beautiful, then make time for it',
    avoid: 'giving more than you can afford to keep the peace',
  },
  Mars: {
    do1: 'pick the one aim that matters most this week',
    avoid: 'pushing past what your body can carry',
  },
  Jupiter: {
    do1: 'take the wider view before you choose',
    avoid: 'promising more than you can carry',
  },
  Saturn: {
    do1: 'choose the next small step and put it in the calendar',
    avoid: 'carrying every responsibility alone',
  },
  Uranus: {
    do1: 'question the rule you have never tested',
    avoid: 'leaving before the work is finished',
  },
  Neptune: {
    do1: 'sit quietly and let the answer arrive in its own time',
    avoid: 'hiding in a dream instead of answering the message',
  },
  Pluto: {
    do1: 'name what you are ready to let go of',
    avoid: 'holding on to control after the lesson has passed',
  },
};

const ASPECT_WORD = /conjunction|opposition|square|trine|sextile|quincunx|semisextile|semisquare|sesquiquadrate/i;

const cap = (value) => {
  const text = String(value || '');
  return text.charAt(0).toUpperCase() + text.slice(1);
};
const lowerFirst = (value) => {
  const text = String(value || '');
  return text.charAt(0).toLowerCase() + text.slice(1);
};
const stripEnd = (value) => String(value || '').trim().replace(/[.\s]+$/, '');

function queryParam(name) {
  return new URLSearchParams(window.location.search).get(name);
}
function focusBody(value) {
  const v = String(value || '').toLowerCase();
  return FOCUS_OPTIONS.find((o) => o.toLowerCase() === v) || null;
}
function validTradition(value) {
  const v = String(value || '').toLowerCase();
  return Object.hasOwn(TRADITIONS, v) ? v : null;
}
function traditionKeys(value) {
  const t = validTradition(value);
  return t ? [t] : Object.keys(TRADITIONS);
}

/* ---------- astrological pieces ---------- */

function placementOf(natal, planet) {
  return (natal.placements || []).find((x) => x.body === planet) || null;
}

function placementAspects(natal, planet) {
  return (natal.aspects || [])
    .filter((a) => a.a === planet || a.b === planet)
    .slice()
    .sort((a, b) => Number(a.orb) - Number(b.orb));
}

function aspectOther(a, planet) {
  return a.a === planet ? a.b : a.a;
}
function aspectKey(a) {
  return String(a.key || a.name || '').toLowerCase().replace(/[^a-z]/g, '');
}
function aspectName(a) {
  return String(a.name || a.key || 'contact').toLowerCase();
}
function meaningFor(a) {
  return ASPECT_MEANING[aspectKey(a)] || ASPECT_MEANING.conjunction;
}
function tightAspectText(planet, aspects) {
  const tight = aspects[0];
  if (!tight) return '';
  const other = bodyName(aspectOther(tight, planet));
  return `your ${aspectName(tight)} to ${other} (orb ${Number(tight.orb).toFixed(1)}°): ${stripEnd(meaningFor(tight).friction)}`;
}

function whyText(planet, sign, house, houseTheme, aspects) {
  const P = PLANETS[planet] || { keyword: planet.toLowerCase() };
  const tight = aspects[0];
  const houseClause = house ? ` sits in your ${ordinal(house)} house of ${houseTheme}, and it` : '';
  const aspectText = tight
    ? ` Your tightest aspect is ${tightAspectText(planet, aspects)}.`
    : ' No major aspect touches it, so it expresses more simply.';
  return `Your ${planet} in ${sign.name}${houseClause} shapes your ${P.keyword}. This is ${stripEnd(sign.essence)}.${aspectText}`;
}

function dailyText(planet, sign, house, houseTheme, aspects) {
  const P = PLANETS[planet] || { keyword: planet.toLowerCase() };
  const tight = aspects[0];
  const place = house ? ` in your ${ordinal(house)} house, the area of ${houseTheme}` : '';
  const aspectText = tight
    ? ` When your ${aspectName(tight)} to ${bodyName(aspectOther(tight, planet))} is active, expect ${stripEnd(meaningFor(tight).gift)}.`
    : ' With no tight aspect, it shows up quietly rather than loudly.';
  const cue = house && HOUSES[house - 1]?.do?.[0] ? ` One simple cue: ${lowerFirst(stripEnd(HOUSES[house - 1].do[0]))}.` : '';
  return `Day to day, your ${planet} in ${sign.name} shows up as ${sign.keyword}: expect it to colour your ${P.keyword}${place}.${aspectText}${cue}`;
}

function actionLines(planet, sign, house, houseTheme, aspects) {
  const G = PLANET_GUIDANCE[planet] || PLANET_GUIDANCE.Sun;
  const tight = aspects[0];
  const first = `Your ${planet} in ${sign.name} asks you to ${G.do1}${house ? `, especially in your ${ordinal(house)} house of ${houseTheme}` : ''}.`;
  const second = `Let your ${planet} in ${sign.name} lead here: ${lowerFirst(stripEnd(sign.do[1] || sign.do[0]))}${house ? `, in the area of ${houseTheme}` : ''}.`;
  const third = tight
    ? `${cap(stripEnd(meaningFor(tight).do))}. Put your ${planet} to work on one task where this ${aspectName(tight)} to ${bodyName(aspectOther(tight, planet))} shows up.`
    : `With no tight aspect, let your ${planet} in ${sign.name} work quietly: ${lowerFirst(stripEnd(sign.do[2] || G.do1))}.`;
  return [first, second, third];
}

function avoidText(planet, sign, house, houseTheme, aspects) {
  const G = PLANET_GUIDANCE[planet] || PLANET_GUIDANCE.Sun;
  const tight = aspects[0];
  const place = house ? ` in your ${ordinal(house)} house of ${houseTheme}` : '';
  const caution = tight
    ? `Avoid ${G.avoid}${place}, especially when your ${aspectName(tight)} to ${bodyName(aspectOther(tight, planet))} is at work: ${stripEnd(meaningFor(tight).friction)}.`
    : `Avoid ${G.avoid}${place}.`;
  return `${caution} Your ${sign.name} side is tempted to ${lowerFirst(stripEnd(sign.dont[0]))}.`;
}

function reflectionQuestion(planet, sign, house, houseTheme, aspects) {
  const place = house ? ` in your ${ordinal(house)} house of ${houseTheme}` : '';
  const tight = aspects[0];
  const pull = tight ? ` when your ${aspectName(tight)} to ${bodyName(aspectOther(tight, planet))}` : '';
  const yourPull = tight ? ` your ${aspectName(tight)} to ${bodyName(aspectOther(tight, planet))}` : '';
  switch (planet) {
    case 'Sun': return `Where are you ready to let your Sun in ${sign.name} be fully seen${place}${tight ? `, even${pull} makes you hold back` : ''}?`;
    case 'Moon': return `What helps your Moon in ${sign.name} feel safe enough to rest${place}${tight ? `, even${pull} keeps the feeling stirred up` : ''}?`;
    case 'Mercury': return `What are you trying to say with your Mercury in ${sign.name}${place}${tight ? `, and where does${yourPull} make the message harder to hear` : ''}?`;
    case 'Venus': return `What do you truly value${place}, and how does your Venus in ${sign.name} help you ask for it${tight ? `, even${pull} is at work` : ''}?`;
    case 'Mars': return `Where are you pushing hardest${place}, and how could your Mars in ${sign.name} turn that drive into one clear move${tight ? ` instead of fighting your ${aspectName(tight)} to ${bodyName(aspectOther(tight, planet))}` : ''}?`;
    case 'Jupiter': return `Where is your Jupiter in ${sign.name} asking you to take a wider view${place}${tight ? `, even${pull} makes you doubt the opening` : ''}?`;
    case 'Saturn': return `What structure are you building${place} with your Saturn in ${sign.name}, and which limit${tight ? ` does${yourPull} ask you to respect` : ' are you ready to accept'}?`;
    case 'Uranus': return `Where do you need to break the pattern${place}, and how does your Uranus in ${sign.name} show the way${tight ? `,${pull} pulls you back` : ''}?`;
    case 'Neptune': return `Where are the edges softening${place}, and how can your Neptune in ${sign.name} help you find a clear shore${tight ? ` despite your ${aspectName(tight)} to ${bodyName(aspectOther(tight, planet))}` : ''}?`;
    case 'Pluto': return `What is your Pluto in ${sign.name} asking you to release${place}, and what are you unwilling to carry any longer${tight ? `,${pull} brings the pressure` : ''}?`;
    default: return `What is your ${planet} in ${sign.name} asking of you${place}${tight ? pull : ''}?`;
  }
}

/* ---------- remedy selection and cards ---------- */

function triggerTouchesFocus(trigger, planet, house) {
  if (!trigger) return false;
  const want = planet.toLowerCase();
  const same = (name) => String(name || '').toLowerCase() === want;
  if (trigger.type === 'aspect') return same(trigger.a) || same(trigger.b);
  if (trigger.type === 'retrograde' || trigger.type === 'dignity') return same(trigger.body);
  if (trigger.type === 'transit') return same(trigger.natalPoint) || same(trigger.transit);
  if (trigger.type === 'house_emphasis') return house != null && Number(trigger.house) === Number(house);
  return false;
}

/* An unknown birth time gives no house, so skip triggers that need one. */
function detailAllowed(detail, approx) {
  if (!approx) return true;
  const t = detail.trigger || {};
  return t.type !== 'house_emphasis' && !(t.type === 'stellium' && t.sign == null);
}

function plainDetail(detail) {
  const t = detail.trigger || {};
  const values = detail.values || [];
  const text = values.join('; ');
  const orb = text.match(/orb ([\d.]+)°/);
  const orbText = orb ? `, orb ${orb[1]}°` : '';
  switch (t.type) {
    case 'aspect': {
      const asp = (text.match(ASPECT_WORD) || [t.aspects?.[0] || 'contact'])[0].toLowerCase();
      return `${t.a} ${asp} ${t.b}${orbText}`;
    }
    case 'transit': {
      const asp = (text.match(ASPECT_WORD) || ['contact'])[0].toLowerCase();
      return `Transiting ${t.transit} ${asp} ${t.natalPoint}${orbText}`;
    }
    case 'house_emphasis': return `${ordinal(t.house)} house emphasis`;
    case 'retrograde': return `${t.body} retrograde`;
    case 'dignity': return `${t.body} dignity`;
    case 'stellium': {
      if (t.sign != null) return `Stellium in ${SIGNS[Number(t.sign)]?.name || 'one sign'}`;
      const houseHit = text.match(/house (\d+)/);
      if (houseHit) return `Stellium in the ${ordinal(houseHit[1])} house`;
      const signHit = text.match(/sign (\d+)/);
      if (signHit) return `Stellium in ${SIGNS[Number(signHit[1])]?.name || 'one sign'}`;
      return 'Stellium';
    }
    case 'balance': {
      const list = (t.values || []).join(' and ');
      if (t.field === 'dominantElement') return `Strong ${list}`;
      if (t.field === 'dominantModality') return `${cap(list)} emphasis`;
      return cap(list);
    }
    case 'element': return `Strong ${(t.values || []).join(' and ')}`;
    case 'modality': return `${cap((t.values || []).join(' and '))} emphasis`;
    case 'moon_sign': return 'Moon sign';
    case 'moon_phase': return 'Moon phase';
    case 'node': return 'Lunar nodes';
    case 'numerology': {
      const hit = values[0];
      if (hit) return String(hit).replace('Personal Year', 'Personal year').replace('Personal Month', 'Personal month').replace('Personal Day', 'Personal day');
      return `${t.field === 'lifePath' ? 'Life Path' : 'Number'} ${(t.values || []).join(', ')}`;
    }
    default: return cap(t.type || 'chart match');
  }
}

function evaluatedRemedies(natal, num, tradition) {
  const transits = state.sky?.trans ? transitsToNatal(natal, state.sky.trans, 2.5) : [];
  const result = selectRemedies({ natal, num, transits, traditions: traditionKeys(tradition), showMore: true });
  const approx = !!natal.approx;
  const rows = [];
  for (const e of result.allEvaluated) {
    const details = (e.matchedTriggerDetails || []).filter((d) => detailAllowed(d, approx));
    if (!details.length) continue;
    rows.push({
      ...e.remedy,
      matchedTriggerDetails: details,
      sourceLabel: e.sourceLabel,
      strength: e.strength,
    });
  }
  return rows;
}

/* A remedy that matches only through the Life Path number joins the other
   Life Path matches in one card, instead of one card per number. */
function lifePathNumber(r) {
  const details = r.matchedTriggerDetails || [];
  if (!details.length) return null;
  const every = details.every((d) => d.trigger?.type === 'numerology' && d.trigger.field === 'lifePath');
  if (!every) return null;
  return String(details[0].trigger.values?.[0] ?? '');
}

export function mergeLifePathCard(n, group) {
  const steps = [...new Set(group.flatMap((r) => r.steps || []))];
  const notes = [...new Set(group.flatMap((r) => (r.safety_notes ? [r.safety_notes] : [])))];
  const seen = new Set();
  const refs = [];
  for (const r of group) {
    for (const ref of (r.source_refs || [])) {
      if (!ref || typeof ref !== 'object') continue;
      const locator = ref.supports === 'step' && typeof ref.step_index === 'number'
        ? `step:${ref.step_index}`
        : ref.supports === 'trigger'
          ? `trigger:${ref.trigger_id}`
          : 'summary';
      const key = `${ref.source_id}::${locator}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const mergedRef = { ...ref };
      if (mergedRef.supports === 'step') {
        mergedRef.supports = 'summary';
        mergedRef.step_index = null;
      }
      refs.push(mergedRef);
    }
  }
  const duration = [...new Set(group.map((r) => r.duration).filter(Boolean))].join(', ');
  return {
    id: `life-path-${n}`,
    merged: group.map((r) => r.id),
    title: `Life Path ${n} practice`,
    sourceLabel: 'Numerology',
    summary: group.map((r) => stripEnd(r.summary)).filter(Boolean).join(' '),
    steps,
    safetyNotes: notes.join(' '),
    duration,
    matchedTriggerDetails: [{ trigger: { type: 'numerology', field: 'lifePath', values: [Number.isFinite(Number(n)) ? Number(n) : n] } }],
    refs,
  };
}

function mergeLifePathCards(rows) {
  const groups = new Map();
  const order = [];
  for (const r of rows) {
    const n = lifePathNumber(r);
    if (n == null) { order.push({ row: r }); continue; }
    if (!groups.has(n)) {
      groups.set(n, []);
      order.push({ lifePath: n });
    }
    groups.get(n).push(r);
  }
  return order.map((item) => {
    if (!item.lifePath) return item.row;
    const group = groups.get(item.lifePath);
    return group.length === 1 ? group[0] : mergeLifePathCard(item.lifePath, group);
  });
}

function groupPractices(rows, planet, house) {
  const byStrength = (a, b) => (b.strength - a.strength) || String(a.id).localeCompare(String(b.id));
  const focusRows = [];
  const restRows = [];
  for (const r of rows) {
    const touches = r.matchedTriggerDetails.some((d) => triggerTouchesFocus(d.trigger, planet, house));
    (touches ? focusRows : restRows).push(r);
  }
  focusRows.sort(byStrength);
  restRows.push(...focusRows.slice(3));
  restRows.sort(byStrength);
  return { main: focusRows.slice(0, 3), other: mergeLifePathCards(restRows) };
}

function sourceRowsHtml(groups) {
  return groups.map((group) => {
    const src = SOURCES.find((s) => s.id === group.source_id);
    if (!src) return '';
    const status = src.status === 'verified' ? 'Verified' : src.status === 'disputed' ? 'Disputed' : 'Needs review';
    const notes = (group.refs || []).map((ref) => {
      if (ref.quote) return `<p class="rp-note">"${esc(ref.quote)}"</p>`;
      if (ref.claim_note) return `<p class="rp-note">${esc(ref.claim_note)}</p>`;
      return '';
    }).filter(Boolean).join('');
    return `<li class="rp-source">
      <div class="rp-source-head">
        <a class="remedy-source-link" href="${esc(src.url)}" target="_blank" rel="noopener noreferrer">${esc(sourceDisplayName(src))}<span class="sr-only"> (opens in new tab)</span></a>
        <span class="rp-source-status">${esc(status)}</span>
      </div>
      ${notes}
    </li>`;
  }).filter(Boolean).join('');
}

function cardHtml(r, open) {
  const chips = [...new Set((r.matchedTriggerDetails || []).map(plainDetail).filter(Boolean))];
  const groups = r.merged ? deduplicateSources(r.refs, r) : deduplicateSources(r.source_refs, r);
  const sources = sourceRowsHtml(groups);
  const traditionLabel = r.tradition && TRADITIONS[r.tradition] ? TRADITIONS[r.tradition].label : '';
  const category = `${esc(r.sourceLabel || 'Practice')}${traditionLabel ? ` &middot; ${esc(traditionLabel)}` : ''}`;
  const safety = r.merged ? r.safetyNotes : r.safety_notes;
  const steps = (r.steps || []).map((s) => `<li>${esc(s)}</li>`).join('');
  return `
  <details class="rp-card" data-remedy-id="${esc(r.id)}"${r.merged ? ` data-remedy-merged="${esc(r.merged.join(' '))}"` : ''}${r.tradition ? ` data-remedy-tradition="${esc(r.tradition)}"` : ''}${open ? ' open' : ''}>
    <summary class="rp-card-head">
      <span class="rp-card-cat">${category}</span>
      <span class="rp-card-title">${esc(r.title)}</span>
      <span class="rp-card-duration">${esc(r.duration || '')}</span>
    </summary>
    <div class="rp-card-body">
      <p>${esc(r.summary)}</p>
      ${chips.length ? `<div class="rp-because"><p class="rp-label">Because</p><ul class="rp-chips">${chips.map((c) => `<li>${esc(c)}</li>`).join('')}</ul></div>` : ''}
      <ol class="rp-card-steps">${steps}</ol>
      ${safety ? `<p class="rp-note">${esc(safety)}</p>` : ''}
      ${sources ? `<div class="rp-card-sources"><p class="rp-label">Sources (${groups.length})</p><ul class="rp-source-list">${sources}</ul></div>` : ''}
    </div>
  </details>`;
}

function practicesHtml(planet, groups) {
  const total = groups.main.length + groups.other.length;
  if (!total) {
    return `<section class="rp-section">
      <h2>Other practices from your chart</h2>
      <p>No sourced remedy in the library matches this chart yet.</p>
      <p class="rp-note">Try another focus planet, another faith tradition, or both.</p>
    </section>`;
  }
  let first = true;
  const cards = (list) => list.map((r) => {
    const html = cardHtml(r, first);
    first = false;
    return html;
  }).join('');
  const mainCards = groups.main.length
    ? cards(groups.main)
    : `<p class="rp-note">No practice in the library matches your ${esc(planet)} directly yet. The practices below still fit the wider chart.</p>`;
  const otherCards = groups.other.length
    ? cards(groups.other)
    : '<p class="rp-note">No other practices match this chart with this tradition filter.</p>';
  return `<section class="rp-section rp-practices">
    <h2>Other practices from your chart</h2>
    <p class="rp-note">Sourced practices from the remedy library that match your chart. They are reflection prompts, not medical or financial advice.</p>
    <div class="rp-group">
      <p class="rp-label">For your ${esc(planet)}</p>
      <div class="rp-cards" data-remedy-group="focus">${mainCards}</div>
    </div>
    <div class="rp-group">
      <p class="rp-label">Other practices</p>
      <div class="rp-cards" data-remedy-group="other">${otherCards}</div>
    </div>
  </section>`;
}

/* ---------- tradition sources and calculation details ---------- */

function traditionSources(tradition) {
  return traditionKeys(tradition).map((key) => ({
    label: TRADITIONS[key].label,
    sources: SOURCES.filter((s) => s.tradition === key && (s.modules || []).includes('D')),
  })).filter((group) => group.sources.length);
}

function traditionSourcesHtml(groups) {
  if (!groups.length) return '';
  const count = groups.reduce((n, group) => n + group.sources.length, 0);
  const body = groups.map((group) => `
      <div class="rp-tradition-group">
        <p class="rp-label">${esc(group.label)}</p>
        <ul class="rp-tradition-list">${group.sources.map((s) => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(sourceDisplayName(s))}</a></li>`).join('')}</ul>
      </div>`).join('');
  return `<details class="rp-tradition-sources">
      <summary>Sources for faith-tradition practices (${count})</summary>
      <div class="rp-tradition-panel">${body}</div>
    </details>`;
}

function numbersUsed(num) {
  if (!num || typeof num !== 'object') return '';
  const parts = [];
  if (num.lifePath != null) parts.push(`Life Path ${num.lifePath}`);
  if (num.personalYear != null) parts.push(`Personal year ${num.personalYear}`);
  if (num.personalMonth != null) parts.push(`Personal month ${num.personalMonth}`);
  if (num.personalDay != null) parts.push(`Personal day ${num.personalDay}`);
  const ch = num.challenges;
  if (ch) {
    const values = [ch.first, ch.second, ch.third, ch.main].filter((v) => v != null);
    if (values.length) parts.push(`Challenge numbers ${values.join(', ')}`);
  }
  return parts.length ? `${parts.join('. ')}.` : '';
}

function calcHtml(planet, p, sign, house, degree, aspects, tradition, scopeGroups) {
  const aspectList = aspects
    .map((a) => `${planet} ${aspectName(a)} ${bodyName(aspectOther(a, planet))}, orb ${Number(a.orb).toFixed(1)}°`)
    .join('; ');
  const nums = numbersUsed(state.num);
  const hasReview = scopeGroups.some((group) => group.sources.some((s) => s.status === 'needs_review'));
  const traditionLabel = validTradition(tradition) ? TRADITIONS[validTradition(tradition)].label : 'All traditions';
  const rows = [
    ['Focus', planet],
    ['Sign', sign.name],
    ['Degree', `${degree}°`],
    ...(house ? [['House', `${ordinal(house)} house`]] : []),
    ['Motion', p.retro ? 'Retrograde' : 'Direct'],
    ['Faith tradition', traditionLabel],
  ];
  const rowHtml = rows.map(([k, v]) => `<div class="rp-calc-row"><p class="rp-note">${esc(k)}</p><p class="rp-calc-value">${esc(v)}</p></div>`).join('');
  return `<section class="rp-section">
    <details class="rp-calc">
      <summary>Calculation details</summary>
      <div class="rp-calc-body">
        ${rowHtml}
        ${aspectList ? `<div class="rp-calc-row"><p class="rp-note">Aspects, tightest first</p><p class="rp-calc-value">${esc(aspectList)}</p></div>` : ''}
        ${nums ? `<div class="rp-calc-row"><p class="rp-note">Numbers used for matching</p><p class="rp-calc-value">${esc(nums)}</p></div>` : ''}
        ${hasReview ? '<p class="rp-note" data-remedy-review-note>Sources marked Needs review are linked for reference. A reviewer has not yet checked them, and faith-tradition practices still need a reviewer from that tradition.</p>' : ''}
        ${traditionSourcesHtml(scopeGroups)}
        <p class="rp-note">Chart values use the same calculation as the rest of the app. Practices come from the built-in remedy library.</p>
      </div>
    </details>
  </section>`;
}

/* ---------- page pieces ---------- */

function controlsHtml(focusPlanet, tradition) {
  const selectedTradition = validTradition(tradition) || '';
  return `
    <div class="rp-controls">
      <div class="rp-field">
        <label for="remedy-focus-select">Focus</label>
        <select id="remedy-focus-select">
          <option value="" ${focusPlanet ? '' : 'selected'}>All options</option>
          ${FOCUS_OPTIONS.map((o) => `<option value="${esc(o.toLowerCase())}" ${o === focusPlanet ? 'selected' : ''}>${esc(o)}</option>`).join('')}
        </select>
      </div>
      <div class="rp-field">
        <label for="remedy-tradition-select">Faith tradition</label>
        <select id="remedy-tradition-select">
          <option value="" ${selectedTradition ? '' : 'selected'}>All traditions</option>
          ${Object.entries(TRADITIONS).map(([key, t]) => `<option value="${esc(key)}" ${key === selectedTradition ? 'selected' : ''}>${esc(t.label)}</option>`).join('')}
        </select>
      </div>
    </div>`;
}

function linksHtml(hasFocus) {
  return `
    <div class="rp-links">
      ${hasFocus ? '<button type="button" class="rp-link" data-remedy-back>All options</button>' : ''}
      <button type="button" class="rp-link" data-remedy-copy-link>Copy link</button>
      <span class="rp-note rp-copy-status" data-remedy-copy-status role="status" aria-live="polite"></span>
    </div>`;
}

function aspectsHtml(planet, aspects) {
  if (!aspects.length) return '';
  return `<ul class="rp-aspects">${aspects.map((a) => {
    const other = bodyName(aspectOther(a, planet));
    return `<li class="rp-aspect">
        <p class="rp-aspect-line">${esc(planet)} ${esc(aspectName(a))} ${esc(other)} <span class="rp-note">orb ${Number(a.orb).toFixed(1)}°</span></p>
        <p class="rp-note">${esc(cap(stripEnd(meaningFor(a).friction)))}.</p>
      </li>`;
  }).join('')}</ul>`;
}

const SCOPE_NOTE = 'Remedies are reflection prompts. They are not medical or financial advice. Where a practice comes from a faith tradition, the card names the source behind it.';

function scopeHtml(groups) {
  return `<section class="rp-scope" data-remedy-scope-note aria-label="Scope and safety">
      <p class="rp-note">${SCOPE_NOTE}</p>
      ${traditionSourcesHtml(groups)}
    </section>`;
}

export function renderRemedies() {
  if (!state.natal || !state.num) {
    return `<div class="remedies-view"><section class="rp-section"><h1>Remedies</h1><p class="rp-note">Cast a chart first.</p></section></div>`;
  }
  const focusPlanet = focusBody(queryParam('focus'));
  const tradition = queryParam('tradition');
  const scopeGroups = traditionSources(tradition);

  if (!focusPlanet) {
    return `<div class="remedies-view">
    <header class="rp-head">
      <div class="rp-titleblock">
        <h1>Remedies</h1>
        <p class="rp-note">Choose a planet to see its placement and the practices that match it.</p>
      </div>
      ${controlsHtml(null, tradition)}
      ${linksHtml(false)}
      ${scopeHtml(scopeGroups)}
    </header>
    <section class="rp-section">
      <h2>Choose a focus</h2>
      <div class="rp-options">${FOCUS_OPTIONS.map((o) => `<button type="button" class="rp-option" data-remedy-option="${esc(o.toLowerCase())}">${esc(o)}</button>`).join('')}</div>
    </section>
  </div>`;
  }

  const p = placementOf(state.natal, focusPlanet);
  if (!p) {
    return `<div class="remedies-view">
    <header class="rp-head">
      <div class="rp-titleblock"><h1>Remedies</h1><p class="rp-note">This chart has no placement for that focus.</p></div>
      ${controlsHtml(null, tradition)}
      ${linksHtml(false)}
      ${scopeHtml([])}
    </header>
  </div>`;
  }

  const sign = SIGNS[p.sign] || SIGNS[0];
  const approx = !!state.natal.approx;
  const house = approx ? null : (p.house || null);
  const houseTheme = house ? ((HOUSES[house - 1] || {}).theme || '') : '';
  const aspects = placementAspects(state.natal, focusPlanet);
  const degree = (Number(p.lon) % 30).toFixed(1);
  const rows = evaluatedRemedies(state.natal, state.num, tradition);
  const groups = groupPractices(rows, focusPlanet, house);
  const placementLine = `${house ? `${ordinal(house)} house, ` : ''}${degree}°${p.retro ? ', retrograde' : ''}`;
  const actions = actionLines(focusPlanet, sign, house, houseTheme, aspects);

  return `<div class="remedies-view" data-remedy-focus-detail="${esc(focusPlanet.toLowerCase())}">
    <header class="rp-head">
      <div class="rp-titleblock">
        <h1>${esc(focusPlanet)} in ${esc(sign.name)}</h1>
        <p class="rp-note">${esc(placementLine)}</p>
      </div>
      ${controlsHtml(focusPlanet, tradition)}
      ${linksHtml(true)}
      ${scopeHtml([])}
    </header>
    <section class="rp-section">
      <h2>Why it applies</h2>
      <p>${esc(whyText(focusPlanet, sign, house, houseTheme, aspects))}</p>
      ${aspectsHtml(focusPlanet, aspects)}
    </section>
    <section class="rp-section">
      <h2>Daily life</h2>
      <p>${esc(dailyText(focusPlanet, sign, house, houseTheme, aspects))}</p>
    </section>
    <section class="rp-section">
      <h2>3 actions</h2>
      <ol class="rp-steps">${actions.map((a) => `<li>${esc(a)}</li>`).join('')}</ol>
    </section>
    <section class="rp-section">
      <h2>One thing to avoid</h2>
      <p>${esc(avoidText(focusPlanet, sign, house, houseTheme, aspects))}</p>
    </section>
    <section class="rp-section">
      <h2>Reflection question</h2>
      <p>${esc(reflectionQuestion(focusPlanet, sign, house, houseTheme, aspects))}</p>
    </section>
    ${practicesHtml(focusPlanet, groups)}
    ${calcHtml(focusPlanet, p, sign, house, degree, aspects, tradition, scopeGroups)}
  </div>`;
}

export function wireRemedies(root, { onChange } = {}) {
  const navigate = (key, value) => {
    const url = new URL(window.location.href);
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
    window.history.pushState(null, '', `${url.pathname}${url.search}`);
    if (onChange) onChange();
  };

  const focusSelect = root.querySelector('#remedy-focus-select');
  if (focusSelect) focusSelect.addEventListener('change', () => navigate('focus', focusSelect.value));
  const traditionSelect = root.querySelector('#remedy-tradition-select');
  if (traditionSelect) traditionSelect.addEventListener('change', () => navigate('tradition', traditionSelect.value));
  const backBtn = root.querySelector('[data-remedy-back]');
  if (backBtn) backBtn.addEventListener('click', () => navigate('focus', ''));
  root.querySelectorAll('[data-remedy-option]').forEach((btn) => {
    btn.addEventListener('click', () => navigate('focus', btn.dataset.remedyOption));
  });

  const copyBtn = root.querySelector('[data-remedy-copy-link]');
  if (copyBtn) {
    copyBtn.addEventListener('click', async () => {
      const status = root.querySelector('[data-remedy-copy-status]');
      let ok = true;
      try { await navigator.clipboard.writeText(window.location.href); } catch { ok = false; }
      if (status) status.textContent = ok ? 'Link copied.' : 'Could not copy the link. Copy it from the address bar.';
    });
  }
}
