import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { buildNatalChart } from '../src/astro/chart.js';
import { buildPlan } from '../src/lib/remedy-plan.js';
import { numerology } from '../src/astro/numerology.js';
import { state } from '../src/state.js';
import { renderRemedies } from '../src/ui/remedies.js';

const dateUTC = new Date('1990-06-15T18:32:00Z');

function chart(approx = false) {
  const natal = buildNatalChart({
    name: 'Alex Rivera', dateUTC, lat: 40.7128, lon: -74.006, offset: -4,
    place: 'New York, NY', houseSystem: 'placidus',
  });
  natal.approx = approx;
  return natal;
}

function renderWith({ natal, focus = '', tradition = '', num, budget = 40 } = {}) {
  state.natal = natal;
  state.num = num ?? numerology({ name: 'Alex Rivera', dateUTC, offset: -4, currentDate: new Date('2026-12-29T12:00:00Z') });
  const params = new URLSearchParams();
  if (focus) params.set('focus', focus);
  if (tradition) params.set('tradition', tradition);
  const query = params.toString();
  const dom = new JSDOM('<!doctype html>', {
    url: `https://cosmoryth.freebuff.site/chart/remedies${query ? `?${query}` : ''}`,
  });
  globalThis.window = dom.window;
  globalThis.localStorage = dom.window.localStorage;
  if (budget) localStorage.setItem('cosmoryth.remedyPlan.v1', JSON.stringify({ budget }));
  return renderRemedies();
}

test('a focus with no placement gives a clear next step', () => {
  const natal = { approx: false, placements: [{ body: 'Sun', sign: 2, lon: 3.2, house: 1, retro: false }], aspects: [], points: {}, balance: null, birthMoon: null, cusps: [null, 10, 40, 70, 100, 130, 160, 190, 220, 250, 280, 310, 340] };
  const html = renderWith({ natal, focus: 'pluto', num: {} });
  assert.match(html, /No placement for this focus/);
  assert.match(html, /has no placement for Pluto/);
});

test('remedies for an unknown birth time show no house and state the missing data', () => {
  const html = renderWith({ natal: chart(true), focus: 'sun' });
  assert.match(html, /data-remedy-focus-detail="sun"/);
  const placement = html.match(/data-placement>([^<]+)</)[1];
  assert.doesNotMatch(placement, /house/);
  assert.match(html, /Birth time is unknown, so the house and its ruler are not used/);
  assert.match(html, /Birth time is unknown, so the house and its ruler are not used/);
  assert.doesNotMatch(html, /in the \d+(?:st|nd|rd|th) house/);
});

test('a timed chart shows the house, a match reason with real placement data and sources', () => {
  const html = renderWith({ natal: chart(false), focus: 'sun' });
  assert.match(html, /Sun in Gemini in the 9th house/);
  assert.match(html, /data-match-reason/);
  assert.match(html, /square to Moon, orb 5\.4 degrees/);
  assert.match(html, /remedy-source-link/);
  assert.match(html, /Sources \(\d+\)/);
});

test('the page carries one scope and safety note with no medical, financial or treatment claim', () => {
  const html = renderWith({ natal: chart(false) });
  assert.equal((html.match(/data-remedy-scope-note/g) || []).length, 1);
  assert.match(html, /not medical, financial or mental health treatment/);
  assert.match(html, /Zakat is not calculated here: any zakat amount needs nisab, assets, debts and qualified guidance/);
  assert.match(html, /href="\/chart" data-view="chart"/);
  assert.match(html, /href="\/chart\/analysis" data-view="analysis"/);
});

test('the tradition consent chooser comes before practices and keeps the plan secular until a choice is made', () => {
  const html = renderWith({ natal: chart(false) });
  assert.match(html, /data-remedy-consent/);
  for (const key of ['none', 'islamic', 'christian', 'yoruba', 'igbo', 'other', 'all']) {
    assert.match(html, new RegExp(`data-remedy-tradition-choice="${key}"`));
  }
  assert.match(html, /Show all traditions/);
  assert.doesNotMatch(html, /data-remedy-tradition="(?:islamic|christian|yoruba|igbo)"/);
  const consentAt = html.indexOf('data-remedy-consent');
  const priorityAt = html.indexOf('data-priority-planet');
  assert.ok(consentAt > 0 && priorityAt > consentAt, 'consent sits before any practice');
});

test('the page follows the plan then library order and starts with the first priority open', () => {
  const html = renderWith({ natal: chart(false) });
  const order = ['Your remedy plan', 'Top priorities', '7 day and 40 day plan', 'Full library', 'Calculation details and beginner explanations'];
  let last = -1;
  for (const heading of order) {
    const at = html.indexOf(heading);
    assert.ok(at > last, `${heading} comes after the section before it`);
    last = at;
  }
  const priority = html.match(/<details class="rp-card rp-priority"[^>]*>/);
  assert.ok(priority && /\sopen(?:\s|>)/.test(priority[0]));
  const library = html.match(/<details class="rp-card rp-lib-item"[^>]*>/);
  assert.ok(library && !/\sopen(?:\s|>)/.test(library[0]));
  assert.match(html, /<details class="rp-calc-details">/);
  assert.doesNotMatch(html, /<details class="rp-calc-details" open>/);
});

test('one focus control lists Every planet, including Venus, without a second dropdown', () => {
  const html = renderWith({ natal: chart(false) });
  for (const planet of ['All options', 'Sun', 'Moon', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Pluto']) {
    assert.match(html, new RegExp(`data-remedy-focus="[a-z]*"[^>]*>${planet}<`));
  }
  assert.equal((html.match(/data-remedy-focus=/g) || []).length, 11);
  assert.doesNotMatch(html, /id="remedy-focus-select"/);
});

test('the plan has a 7 day checklist, a 40 day tracker, reviews, budget and plan actions', () => {
  const html = renderWith({ natal: chart(false) });
  assert.match(html, /data-remedy-budget/);
  assert.match(html, /data-remedy-days="7"/);
  assert.match(html, /data-remedy-days="40"/);
  assert.match(html, />Notes</);
  assert.match(html, />Skip reason</);
  assert.match(html, /Review at day 7/);
  assert.match(html, /Review at day 40/);
  assert.match(html, /data-remedy-check=/);
  assert.match(html, /data-remedy-note=/);
  assert.match(html, /data-remedy-skip=/);
  assert.match(html, /data-remedy-review-note="7"/);
  assert.match(html, /data-remedy-review-note="40"/);
  assert.match(html, /data-remedy-save>/);
  assert.match(html, /data-remedy-dismiss=/);
  assert.match(html, /data-remedy-replace/);
  assert.match(html, /data-remedy-regenerate/);
});

test('the full library is searchable and filterable', () => {
  const html = renderWith({ natal: chart(false) });
  assert.match(html, /data-remedy-lib-search/);
  assert.match(html, /data-remedy-lib-filter="planet"/);
  assert.match(html, /data-remedy-lib-filter="tradition"/);
  assert.match(html, /data-remedy-lib-filter="type"/);
  assert.ok((html.match(/data-lib-item/g) || []).length > 20);
});

test('the page keeps the review status note and the copy link button', () => {
  const html = renderWith({ natal: chart(false) });
  assert.match(html, /data-remedy-review-note/);
  assert.match(html, /Sources marked Needs review are linked for reference/);
  assert.match(html, /data-remedy-copy-link/);
  assert.match(html, /data-remedy-copy-status/);
});

test('an unknown birth time skips aspects to the Ascendant, Midheaven and Part of Fortune and can change the ranking', () => {
  const natal = buildNatalChart({
    name: 'Jonas Weber', dateUTC: new Date('1972-02-19T11:00:00Z'), lat: 52.52, lon: 13.405,
    offset: 1, place: 'Berlin, Germany', houseSystem: 'placidus',
  });
  natal.approx = true;
  const now = new Date('2026-12-29T12:00:00Z');
  const plan = buildPlan({ natal, num: null, budget: 40, now });
  assert.deepEqual(plan.priorities.map((p) => p.planet), ['Pluto', 'Sun', 'Mercury']);
  assert.equal(plan.ranked.find((r) => r.planet === 'Jupiter').profile.score, 42);
  for (const planet of ['Pluto', 'Jupiter', 'Sun']) {
    const reason = plan.ranked.find((r) => r.planet === planet).item.matchReason;
    assert.match(reason, /Birth time is unknown, so aspects to the Ascendant, Midheaven and Part of Fortune are left out of the score\./);
    assert.doesNotMatch(reason, /(?:Ascendant|Midheaven|Fortune), orb/, 'no angle aspect is named in the reason');
  }
  // Hold houses and cusps out too, so only the angle aspects differ.
  const withAngles = {
    ...natal, approx: false, cusps: [],
    placements: natal.placements.map((p) => ({ ...p, house: null })),
  };
  const scored = buildPlan({ natal: withAngles, num: null, budget: 40, now });
  assert.deepEqual(scored.priorities.map((p) => p.planet), ['Pluto', 'Jupiter', 'Sun']);
  assert.equal(scored.ranked.find((r) => r.planet === 'Jupiter').profile.score, 54);
  assert.notDeepEqual(
    plan.priorities.map((p) => p.planet),
    scored.priorities.map((p) => p.planet),
    'the noon-cast ranking changes when the time-dependent aspects are removed',
  );
});
