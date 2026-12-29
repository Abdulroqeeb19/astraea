import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { buildNatalChart } from '../src/astro/chart.js';
import { numerology } from '../src/astro/numerology.js';
import { state } from '../src/state.js';
import { renderRemedies } from '../src/ui/remedies.js';
import { buildPlan, difficultyFor, DIFFICULTY_THRESHOLD } from '../src/lib/remedy-plan.js';
import { SOURCES } from '../src/lib/remedies.js';
import { PLANET_PRACTICES } from '../src/data/remedy-plan.js';

const dateUTC = new Date('1990-06-15T18:32:00Z');

function sample() {
  const natal = buildNatalChart({
    name: 'Alex Rivera', dateUTC, lat: 40.7128, lon: -74.006, offset: -4,
    place: 'New York, NY', houseSystem: 'placidus',
  });
  natal.approx = false;
  const num = numerology({ name: 'Alex Rivera', dateUTC, offset: -4, currentDate: new Date('2026-12-29T12:00:00Z') });
  return { natal, num };
}

function renderWith({ focus = '', tradition = '', budget = 40 } = {}) {
  const { natal, num } = sample();
  state.natal = natal;
  state.num = num;
  const params = new URLSearchParams();
  if (focus) params.set('focus', focus);
  if (tradition) params.set('tradition', tradition);
  const query = params.toString();
  const dom = new JSDOM('<!doctype html>', {
    url: `https://cosmoryth.freebuff.site/chart/remedies${query ? `?${query}` : ''}`,
  });
  globalThis.window = dom.window;
  globalThis.localStorage = dom.window.localStorage;
  localStorage.setItem('cosmoryth.remedyPlan.v1', JSON.stringify({ budget }));
  return renderRemedies();
}

const priorityCards = (html) => [...html.matchAll(/<details class="rp-card rp-priority"[^>]*data-priority-planet="([^"]+)" data-remedy-id="([^"]+)"/g)].map((m) => ({ planet: m[1], id: m[2] }));
const firstCard = (html) => {
  const start = html.indexOf('<details class="rp-card rp-priority"');
  const end = html.indexOf('</details>', start);
  return html.slice(start, end + 10);
};
const planSection = (html) => (html.match(/<section class="rp-section rp-plan"[\s\S]*?<\/section>/) || [''])[0];
const trackSection = (html) => (html.match(/<section class="rp-section rp-track"[\s\S]*?<\/section>/) || [''])[0];

test('acceptance 1: Sun, Moon, Venus and Saturn sample outputs differ in top remedy, match reason and plan', () => {
  const out = {};
  for (const focus of ['sun', 'moon', 'venus', 'saturn']) {
    const html = renderWith({ focus });
    const ids = priorityCards(html).map((c) => c.id);
    const card = firstCard(html);
    const reason = (card.match(/data-match-reason>([^<]+)</) || [])[1] || '';
    out[focus] = { ids, top: ids[0], reason, track: trackSection(html), plan: planSection(html) };
  }
  assert.equal(out.sun.top, 'p-sun');
  assert.equal(out.moon.top, 'p-moon');
  assert.equal(out.venus.top, 'p-venus');
  assert.equal(out.saturn.top, 'p-saturn');
  assert.equal(new Set([out.sun.top, out.moon.top, out.venus.top, out.saturn.top]).size, 4);
  assert.equal(new Set([out.sun.reason, out.moon.reason, out.venus.reason, out.saturn.reason]).size, 4);
  assert.notEqual(out.sun.track, out.moon.track);
  assert.notEqual(out.sun.track, out.venus.track);
  assert.notEqual(out.sun.track, out.saturn.track);
  // Sun and Moon must not share the same top remedy or the same ordered other list.
  assert.notDeepEqual(out.sun.ids, out.moon.ids);
  assert.match(out.sun.reason, /Sun in Gemini/);
  assert.match(out.moon.reason, /Moon in Pisces/);
  assert.match(out.venus.reason, /Venus in Taurus/);
  assert.match(out.saturn.reason, /Saturn in Capricorn/);
});

test('acceptance 2: All options shows a deduplicated ranked plan across planets, not an empty chooser', () => {
  const html = renderWith();
  assert.doesNotMatch(html, /Choose a focus/);
  assert.match(html, /Your remedy plan/);
  assert.match(html, /Other practices from your chart/);
  const cards = priorityCards(html);
  assert.ok(cards.length >= 10, `got ${cards.length} ranked cards`);
  const ids = cards.map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length, 'no duplicate practice in the ranked plan');
  const planets = new Set(cards.map((c) => c.planet));
  assert.equal(planets.size, 10, 'every planet appears in the full ranked plan');
  const { natal, num } = sample();
  const plan = buildPlan({ natal, num, traditionChoice: 'none', budget: 40 });
  const families = plan.ranked.map((r) => r.item.family);
  assert.equal(new Set(families).size, families.length);
});

test('acceptance 3: secular only has zero faith practices and Islamic only has zero other traditions', () => {
  const secular = renderWith({ tradition: 'none' });
  assert.doesNotMatch(secular, /data-remedy-tradition="(?:islamic|christian|yoruba|igbo)"/);
  assert.doesNotMatch(secular, /data-tradition="(?:islamic|christian|yoruba|igbo)"/);
  assert.doesNotMatch(secular, /The Examen|Optional Gentle Fasting|Personal Du'a for Clarity/);

  const islamic = renderWith({ tradition: 'islamic' });
  assert.match(islamic, /data-remedy-tradition="islamic"/);
  assert.doesNotMatch(islamic, /data-remedy-tradition="(?:christian|yoruba|igbo)"/);
  assert.doesNotMatch(islamic, /data-tradition="(?:christian|yoruba|igbo)"/);
  assert.doesNotMatch(islamic, /The Examen|Optional Gentle Fasting|Lectio Divina|Ancestral Remembrance|Kola Nut/);
  // Islamic practice cites surah and ayah or collection and number, and states the grading gap.
  assert.match(islamic, /Quran 2:153|Quran 13:28|Quran 2:186/);
  assert.match(islamic, /Hadith grading is not recorded in this library yet/);
  assert.doesNotMatch(islamic, /33 times/);

  const { natal, num } = sample();
  const isl = buildPlan({ natal, num, traditionChoice: 'islamic', budget: 40 });
  const traditions = new Set(isl.library.map((r) => r.tradition).filter(Boolean));
  assert.deepEqual([...traditions], ['islamic']);
  const sec = buildPlan({ natal, num, traditionChoice: 'none', budget: 40 });
  assert.equal(sec.library.filter((r) => r.tradition).length, 0);
});

test('acceptance 4: a not difficult placement shows no remedy needed plus one optional maintenance practice', () => {
  const { natal, num } = sample();
  const saturn = difficultyFor(natal, 'Saturn');
  assert.ok(saturn.score < DIFFICULTY_THRESHOLD, `Saturn score ${saturn.score}`);
  assert.equal(saturn.criteria.length, 5);
  for (const c of saturn.criteria) {
    assert.ok(c.label && typeof c.points === 'number' && c.detail, 'criteria are transparent');
  }
  const html = renderWith({ focus: 'saturn' });
  assert.match(html, /No remedy needed/);
  assert.match(html, /one optional maintenance practice/);
  assert.deepEqual(priorityCards(html).map((c) => c.id), ['p-saturn']);
  const plan = buildPlan({ natal, num, focus: 'Saturn', budget: 40 });
  assert.equal(plan.priorities.length, 0);
  assert.equal(plan.maintenance.length, 1);
});

test('acceptance 5: fasting never appears without screening and contraindications above steps', () => {
  const html = renderWith({ tradition: 'christian' });
  const start = html.indexOf('data-remedy-id="d-christian-fasting"');
  assert.ok(start > 0, 'fasting practice is in the library');
  const card = html.slice(start, html.indexOf('</details>', start) + 10);
  const screenAt = card.indexOf('<fieldset class="rp-screen"');
  const contraAt = card.indexOf('<div class="rp-warn"');
  const stepsAt = card.indexOf('class="rp-card-steps"');
  assert.ok(screenAt > 0 && contraAt > screenAt && stepsAt > contraAt, 'screening and contraindications come above steps');
  assert.match(card, /Fasting screening/);
  assert.match(card, /Are you pregnant or breastfeeding\?/);
  assert.match(card, /Do you have diabetes or low blood sugar\?/);
  assert.match(card, /Have you had an eating disorder\?/);
  assert.match(card, /Prefer not to say/);
  assert.match(card, /Do not skip a meal/);
  const { natal, num } = sample();
  for (const focus of ['', 'saturn']) {
    const plan = buildPlan({ natal, num, focus: focus ? 'Saturn' : '', traditionChoice: 'christian', budget: 40 });
    for (const pr of plan.priorities) assert.notEqual(pr.item.id, 'd-christian-fasting');
  }
});

test('acceptance 6: every remedy card shows difficulty, match score, match reason, source, frequency, duration and review question', () => {
  const html = renderWith({ tradition: 'all' });
  const chunks = html.split('<details class="rp-card').slice(1);
  assert.ok(chunks.length > 30, `found ${chunks.length} cards`);
  for (const chunk of chunks) {
    const card = chunk.slice(0, chunk.indexOf('</details>') + 10);
    for (const label of ['Difficulty score', 'Match score', 'Match reason', 'Sources (', 'Frequency', 'Duration', 'Review question', 'Tradition:', 'Type:']) {
      assert.ok(card.includes(label), `missing ${label}`);
    }
    assert.match(card, /data-match-reason>/);
    assert.match(card, /data-review-question>/);
  }
});

test('acceptance 7: no invented source, scripture, repetition count or promised benefit in the rendered page', () => {
  const html = renderWith({ tradition: 'all' });
  const urls = new Set(SOURCES.map((s) => s.url));
  const links = [...html.matchAll(/href="([^"]+)" target="_blank"/g)].map((m) => m[1].replace(/&amp;/g, '&'));
  assert.ok(links.length > 20);
  for (const url of links) assert.ok(urls.has(url), `source URL not in the source list: ${url}`);
  // Every planet practice cites at least one existing source and a written match rule.
  for (const p of PLANET_PRACTICES) {
    assert.ok(p.sources.length > 0, `${p.id} has no source`);
    for (const id of p.sources) assert.ok(SOURCES.some((s) => s.id === id), `${p.id} cites missing source ${id}`);
    assert.ok(p.rule && p.condition && p.contraindications && p.review, `${p.id} needs a written rule and safety text`);
  }
  const text = html.replace(/<[^>]+>/g, ' ').replace(/&[a-z]+;/gi, ' ').replace(/\s+/g, ' ');
  assert.doesNotMatch(text, /notice what changes|one small act|keep it simple|unlock|harness|align your energy/i);
  assert.doesNotMatch(text, /[\u2014\u2013\u2018\u2019\u201c\u201d\u2026\u2192]/);
  assert.doesNotMatch(text, /\b\d+\s+times\b/i);
  assert.doesNotMatch(text, /guaranteed (?:cure|wealth|protection)|will cure|changes? your fate/i);
  assert.match(text, /promises no cure/);
});

test('remedy names are in title case and the daily budget is respected', () => {
  const small = new Set(['a', 'an', 'and', 'as', 'at', 'by', 'for', 'in', 'of', 'on', 'or', 'the', 'to', 'with', 'from', 'na']);
  for (const p of PLANET_PRACTICES) {
    const words = p.title.split(/\s+/);
    words.forEach((w, i) => {
      if (i > 0 && small.has(w.toLowerCase())) return;
      assert.match(w, /^[A-Z0-9]/, `${p.id} title word "${w}" is not title case`);
    });
  }
  const { natal, num } = sample();
  for (const budget of [10, 20, 40]) {
    const plan = buildPlan({ natal, num, traditionChoice: 'all', budget });
    assert.ok(plan.minutesPerDay <= budget, `${plan.minutesPerDay} minutes exceeds ${budget}`);
    assert.ok(plan.priorities.length <= 3);
  }
});

test('a focus with no difficult placement returns only the optional maintenance practice and other practices stay specific', () => {
  const { natal, num } = sample();
  const sun = buildPlan({ natal, num, focus: 'Sun', traditionChoice: 'none', budget: 40 });
  const moon = buildPlan({ natal, num, focus: 'Moon', traditionChoice: 'none', budget: 40 });
  assert.equal(sun.priorities[0].item.id, 'p-sun');
  assert.equal(moon.priorities[0].item.id, 'p-moon');
  assert.notDeepEqual(
    sun.otherPriorities.map((p) => p.item.id),
    moon.otherPriorities.map((p) => p.item.id),
  );
  assert.match(sun.priorities[0].item.matchRule, /Matches the Sun/);
  assert.match(moon.priorities[0].item.matchRule, /Matches the Moon/);
  assert.match(moon.priorities[0].item.matchRule, /Moon sign and Moon phase practices also match the Moon directly/);
});

test('dismissed remedies stay out of the plan and a replaced slot changes only one planet', () => {
  const { natal, num } = sample();
  const base = buildPlan({ natal, num, traditionChoice: 'none', budget: 40 });
  const firstId = base.priorities[0].item.id;
  const dismissed = buildPlan({ natal, num, traditionChoice: 'none', budget: 40, dismissed: [firstId] });
  assert.ok(!dismissed.priorities.some((p) => p.item.id === firstId));
  const mars = base.priorities.find((p) => p.planet === 'Mars');
  assert.ok(mars, 'Mars is in the top priorities');
  const replaced = buildPlan({ natal, num, traditionChoice: 'none', budget: 40, slots: { Mars: 'b-house-6' } });
  const mine = replaced.priorities.find((p) => p.planet === 'Mars');
  assert.equal(mine.item.id, 'b-house-6');
  for (const other of replaced.priorities.filter((p) => p.planet !== 'Mars')) {
    const before = base.priorities.find((p) => p.planet === other.planet);
    assert.equal(other.item.id, before.item.id, 'other slots stay the same');
  }
});
