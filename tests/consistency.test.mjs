/**
 * Cross-page consistency checks. Text grep is the cheapest way to keep five
 * different pages from describing the same behaviour differently, and to keep a
 * retired claim or label from creeping back in.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { pageFor, htmlPaths, buildSignAt } from '../worker/seo/pages.js';
import { llmsTxt } from '../worker/seo/feeds.js';
import { snapshot } from '../worker/seo/sky.js';
import { siteAt } from '../worker/seo/config.js';
import { MOON_PHASES, SIGNS } from '../src/data/content.js';
import { PHASE_NAMES } from '../src/astro/lunar.js';
import { CONTENT_STAMP } from '../src/data/content-stamp.js';
import { buildNatalChart, transitsToNatal, transitToTransit } from '../src/astro/chart.js';
import { positionsAt } from '../src/astro/astronomy.js';
import { dominance } from '../src/astro/dominance.js';
import { analysisView } from '../src/ui/analysis.js';

const ROOT = new URL('../', import.meta.url);

async function sources(dir) {
  const out = [];
  for (const entry of await readdir(new URL(dir, ROOT), { withFileTypes: true })) {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) out.push(...await sources(path));
    else if (/\.(js|mjs)$/.test(entry.name)) out.push(path);
  }
  return out;
}

const files = [...await sources('src'), ...await sources('worker')];
const text = Object.fromEntries(await Promise.all(
  files.map(async (f) => [f, await readFile(new URL(f, ROOT), 'utf8')]),
));
const all = Object.values(text).join('\n');

test('retired score labels do not appear anywhere', () => {
  for (const [file, body] of Object.entries(text)) {
    assert.ok(!/\bFairy\b/.test(body), `${file} still uses "Fairy"`);
    assert.ok(!/\bNon-attempt\b/.test(body), `${file} still uses "Non-attempt"`);
  }
  assert.match(all, /Mixed/);
  assert.match(all, /Challenging/);
});

test('the retired claims are gone', () => {
  assert.ok(!/most traditions keep/i.test(all), '"most traditions keep" is back');
  assert.ok(!/Calculated, not pre-written/i.test(all), '"Calculated, not pre-written" is back');
  assert.ok(!/not written in advance/i.test(all), '"not written in advance" is back');
  assert.ok(!/JPL DE405-derived/i.test(all), 'astronomy-engine is not DE405-derived');
  assert.ok(!/Astrae\b(?!a)/.test(all), 'the "Astrae" typo is back');
  assert.ok(!/review, not launch/i.test(all), 'the invented retrograde rule is back');
  assert.ok(!/five months/i.test(all), 'the uncomputed Pluto duration is back');
  assert.ok(!/timezone history wrong/i.test(all), 'the "more than a degree means the timezone is wrong" claim is back');
  assert.ok(!/it start\b|from mistake speed/i.test(all), 'a known template error is back');
});

test('the 15 degree claim is qualified as an average', () => {
  for (const [file, body] of Object.entries(text)) {
    if (!/fifteen degrees/i.test(body)) continue;
    assert.match(body, /on average|varies/i, `${file} states fifteen degrees without the caveat`);
  }
});

test('the daily snapshot note is identical on the three pages that make it, with no developer caching words', () => {
  const pages = ['/ephemeris', '/horoscope', '/horoscope/aries']
    .map((p) => pageFor(p, new URL(`https://astraea.test${p}`)));
  const lines = pages.map((page) => (page.body.match(/This page uses one sky snapshot[^<]+/) || [])[0]);
  assert.ok(lines.every(Boolean), 'every page carries the snapshot note');
  assert.equal(new Set(lines).size, 1, `the notes differ: ${lines.join(' | ')}`);
  for (const page of pages) {
    assert.ok(!/computed per request/i.test(page.body),
      `${page.path} still claims the sky is computed per request`);
    assert.ok(!/\bcach(?:e|ed|ing)\b/i.test(page.body),
      `${page.path} still uses developer caching language`);
  }
});

test('every public page calls the Sun, Moon and planets bodies, not ten planets', () => {
  for (const path of htmlPaths()) {
    const page = pageFor(path, new URL(`https://astraea.test${path}`));
    const text = readable(page.body);
    assert.ok(!/ten planets/i.test(text), `${path} calls the ten bodies ten planets`);
    assert.ok(!/all planets are direct/i.test(text), `${path} calls the Sun and Moon planets in the direct sentence`);
    assert.ok(!/other planets/i.test(text), `${path} counts the Sun or Moon as another planet`);
  }
});

test('the phase names have one list and one spelling', () => {
  assert.deepEqual(MOON_PHASES.map((p) => p.name), PHASE_NAMES,
    'the written phase readings and the naming module disagree');
  for (const name of PHASE_NAMES) {
    assert.ok(all.includes(name) || name === 'Waxing crescent', `${name} is never referenced`);
  }
});

test('every daily page states the instant it was computed for', () => {
  for (const path of ['/horoscope/aries', '/ephemeris', '/forecast', '/ephemeris/retrogrades']) {
    const page = pageFor(path, new URL(`https://astraea.test${path}`));
    assert.match(page.body, /Computed for \d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC/,
      `${path} does not state its computed instant`);
  }
});

test('the reviewed date names a commit, and the trust pages print it', () => {
  assert.match(CONTENT_STAMP.commit, /^[0-9a-f]{7,40}$/, 'the stamp does not name a commit');
  assert.match(CONTENT_STAMP.reviewed, /^\d{4}-\d{2}-\d{2}$/, 'the stamp has no review date');
  assert.ok(!CONTENT_STAMP.dirty, 'the stamp marks the tree as uncommitted');
  for (const path of ['/methodology', '/editorial-policy', '/contact', '/corrections', '/privacy']) {
    const page = pageFor(path, new URL(`https://astraea.test${path}`));
    assert.ok(page.body.includes(CONTENT_STAMP.label), `${path} does not show the reviewed date`);
    assert.ok(page.body.includes(CONTENT_STAMP.commit), `${path} does not show the reviewed commit`);
  }
});

test('a UTC day with a Moon ingress names both signs', () => {
  const site = siteAt('https://astraea.test');
  let found = null;
  for (let i = 0; i < 40 && !found; i += 1) {
    const at = new Date(Date.UTC(2026, 10, 1) + i * 86400000);
    const sky = snapshot(at);
    if (sky.dayIngresses.length) found = { at, sky };
  }
  assert.ok(found, 'no sampled day had a Moon ingress');
  const page = buildSignAt('aries', 0, site, found.at);
  for (const index of found.sky.moonSigns) {
    assert.ok(page.body.includes(SIGNS[index].name),
      `the page does not mention ${SIGNS[index].name}, which the Moon holds that day`);
  }
});

test('an ingress after 23:59 UTC does not change the sign printed for 23:59', () => {
  /* On this date the Moon enters Cancer at 23:59:58, inside the minute the
     page prints. The day still ends in Gemini at 23:59. */
  const site = siteAt('https://astraea.test');
  const page = buildSignAt('aries', 0, site, new Date('1984-10-15T12:00:00Z'));
  const line = (page.body.match(/The Moon is in [^<]*?\./) || [])[0];
  assert.equal(line, 'The Moon is in Gemini from 00:00 to 23:59 UTC.');
});

test('retrograde frequency and duration are measured, not remembered', () => {
  assert.ok(!/three or four times a year/i.test(all), 'a remembered Mercury cadence is back in the copy');
  assert.ok(!/about three weeks/i.test(all), 'a remembered Mercury duration is back in the copy');
  const page = pageFor('/ephemeris/retrogrades', new URL('https://astraea.test/ephemeris/retrogrades'));
  assert.match(page.body, /Mercury completed \d+ retrogrades in the two years/, 'the Mercury cadence is not computed');
});

/* Where a reader's birth data goes has been the site's least reliable claim. The
   privacy page once led with "the chart never has to leave the browser" while the
   assistant was posting the signs and houses on screen, and both the hub FAQ and
   llms.txt called the digest the only thing that stored a profile after unlocks
   had started keeping the chart key. The assistant, the checkout and the digest
   each transmit something, so an absolute here is a false statement: these are
   the shapes that carry the old claim, and a rewrite that reaches for one fails. */
const readable = (html) => html
  .replace(/<script[\s\S]*?<\/script>/gi, ' ')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&[a-z]+;/gi, ' ')
  .replace(/\s+/g, ' ');

const OVERSTATEMENTS = [
  [/\bonly\s+(?:the\s+)?(?:optional\s+)?(?:daily\s+|email\s+)?digest\b(?!\s+and\s+[^.]{0,25}?\bunlocks\b)/i,
    'the digest is not the only thing that stores or sends birth data'],
  [/\b(?:chart|birth data|birth details|profile)\b[^.]{0,60}\bnever\s+(?:has to\s+|needs to\s+|must\s+)?leaves?\b/i,
    'the chart does leave the browser, for the assistant and for unlocks'],
  [/\b(?:chart|birth data|birth details|profile)\b[^.]{0,60}\bnever\s+(?:be\s+)?(?:uploaded|sent|transmitted)\b/i,
    'buying an unlock sends the chart key'],
  [/\bnothing\b[^.]{0,40}\bleaves?\s+(?:your|the)\s+(?:browser|device)\b/i,
    'the assistant receives the signs and houses on screen'],
  [/\bhash(?:es|ed)?\s+(?:of\s+)?(?:the|your)\s+chart\b/i,
    'the chart key is the date, time and coordinates, not a hash'],
];

function publicDocuments() {
  const site = siteAt('https://astraea.test');
  const docs = htmlPaths().map((path) => {
    const body = pageFor(path, new URL(`https://astraea.test${path}`), site).body;
    /* The changelog quotes past commit subjects verbatim, and one of them names
       the claim this test retired. A quoted commit is history, not something the
       page says today, so its table is left out of the scan. */
    const text = readable(path === '/corrections'
      ? body.replace(/<table>[\s\S]*?<\/table>/i, ' ')
      : body);
    return { path, text };
  });
  return [...docs, { path: '/llms.txt', text: llmsTxt(site) }];
}

test('no page overstates where birth data goes', () => {
  for (const { path, text } of publicDocuments()) {
    for (const [pattern, why] of OVERSTATEMENTS) {
      const hit = pattern.exec(text);
      assert.ok(!hit, `${path} says "${hit && hit[0]}" (${why})`);
    }
  }
});

test('the privacy page still names every channel that transmits birth data', () => {
  const page = publicDocuments().find((doc) => doc.path === '/privacy');
  assert.ok(page, '/privacy did not render');
  assert.match(page.text, /assistant[^.]*signs and houses/i, 'the assistant disclosure is gone');
  assert.match(page.text, /digest/i, 'the digest is no longer described');
  assert.match(page.text, /unlocks/i, 'the one-time unlocks are no longer described');
  assert.match(page.text, /date, time and coordinates/i, 'the checkout key is no longer described');
});

test('numerology copy calls the score a composite wherever it is folded in', () => {
  const pages = pageFor('/numerology', new URL('https://astraea.test/numerology'));
  assert.match(pages.body, /composite/i, 'the numerology page does not label the score composite');
  assert.match(pages.body, /component/i);
});

const PLANET_ORDER = ['Sun', 'Moon', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Pluto'];

test('dominance claims state their counting rule and match the chart', () => {
  const charts = [
    new Date(Date.UTC(1990, 5, 15, 18, 32)),
    new Date(Date.UTC(1985, 0, 3, 9, 10)),
    new Date(Date.UTC(2001, 8, 21, 23, 45)),
  ].map((dateUTC) => buildNatalChart({
    name: 'Test', dateUTC, lat: 51.5074, lon: -0.1278, offset: 0, place: 'London', houseSystem: 'placidus',
  }));

  for (const natal of charts) {
    const dom = dominance(natal);
    const text = dom.paragraphs.join('\n');

    // The most populated sign must match the planet count in the chart.
    const counts = new Map();
    for (const p of natal.placements) {
      if (!PLANET_ORDER.includes(p.body)) continue;
      counts.set(p.sign, [...(counts.get(p.sign) || []), p.body]);
    }
    const max = Math.max(...[...counts.values()].map((l) => l.length));
    const top = [...counts.entries()].filter(([, l]) => l.length === max);
    assert.ok(text.includes(`${max} of 10`), 'the planet count is missing');
    for (const [sign] of top) {
      assert.ok(text.includes(SIGNS[sign].name), `the top sign ${SIGNS[sign].name} is missing`);
    }
    if (top.length > 1) assert.match(text, /share the largest planet count/);
    else assert.match(text, /holds the most planets/);
    assert.ok(!/ranked first by weighted emphasis/.test(text), 'the old tie-break claim is back');

    // The counting rules appear next to the claims.
    assert.match(text, /Counting rule: occupants are the ten planets only/);
    assert.match(text, /House weight uses the same planet values/);
    assert.match(text, /Element weights use the planet values only/);

    // A tie is called a tie, never a single winner.
    const topScore = dom.signs[0].score;
    const tiedSigns = dom.signs.filter((s) => s.score === topScore);
    if (tiedSigns.length > 1) assert.match(text, /Weighted emphasis is tied at the top between/);
    else assert.match(text, /Weighted emphasis is highest in/);

    const topHouse = dom.houses[0].score;
    const tiedHouses = dom.houses.filter((h) => h.score === topHouse);
    if (tiedHouses.length > 1) assert.match(text, /House weight is tied at the top between/);
    else assert.match(text, /has the highest house weight/);
    assert.ok(!/busiest department/.test(text), '"busiest department" is back');

    // Each closed loop is listed once, in zodiac order.
    const loopKeys = dom.loops.map((l) => l.slice().sort().join('|'));
    assert.equal(new Set(loopKeys).size, loopKeys.length, `loops repeat: ${JSON.stringify(dom.loops)}`);
    for (const loop of dom.loops) {
      const ordered = loop.slice().sort((a, b) => PLANET_ORDER.indexOf(a) - PLANET_ORDER.indexOf(b));
      assert.deepEqual(loop, ordered, `loop is not in zodiac order: ${loop.join(', ')}`);
    }

    // Condition scores are ordered, and every entry shows its score and a reason.
    const lowScores = dom.weakest.map((p) => p.condition.score);
    assert.deepEqual(lowScores, [...lowScores].sort((a, b) => a - b));
    const highScores = dom.strongest.map((p) => p.condition.score);
    assert.deepEqual(highScores, [...highScores].sort((a, b) => b - a));
    for (const p of [...dom.strongest, ...dom.weakest]) {
      assert.equal(typeof p.condition.score, 'number');
      assert.ok(p.condition.label, 'condition label missing');
      assert.ok(p.condition.essentialLabel || p.condition.notes.length, 'no reason beside the score');
    }
  }

  // The old superlative headings and the difficulty claim do not come back.
  const html = analysisView(charts[0], null, 'overview');
  assert.ok(!/Hardest conditions|Best conditions|Strongest and weakest/.test(html), 'a superlative heading is back');
  assert.match(html, /Highest condition scores/);
  assert.match(html, /Lowest condition scores/);
  assert.match(html, /not the difficulty of the life/);
});

test('Chiron and Lilith stay out of aspects, scores and transits', () => {
  const natal = buildNatalChart({
    name: 'Alex Rivera', dateUTC: new Date(Date.UTC(1990, 5, 15, 18, 32)),
    lat: 40.7128, lon: -74.006, offset: -4, place: 'New York, NY', houseSystem: 'placidus',
  });
  const approx = new Set(['Chiron', 'Lilith']);
  assert.ok(natal.placements.some((p) => p.body === 'Chiron'), 'Chiron stays visible as a chart point');
  assert.ok(natal.placements.some((p) => p.body === 'Lilith'), 'Lilith stays visible as a chart point');
  assert.equal(natal.aspects.some((a) => approx.has(a.a) || approx.has(a.b)), false,
    'no natal aspect uses Chiron or Lilith');
  const trans = positionsAt(new Date(Date.UTC(2026, 11, 20, 12)));
  assert.equal(transitsToNatal(natal, trans).some((h) => approx.has(h.transit) || approx.has(h.natalPoint)), false,
    'no transit uses Chiron or Lilith');
  assert.equal(transitToTransit(trans).some((h) => approx.has(h.a) || approx.has(h.b)), false,
    'no sky aspect uses Chiron or Lilith');
  assert.equal(natal.balance.retroCount,
    natal.placements.filter((p) => p.retro && !approx.has(p.body)).length,
    'the natal retrograde count covers the ten planets only');
});
