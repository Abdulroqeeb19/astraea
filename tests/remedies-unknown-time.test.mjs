import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { buildNatalChart } from '../src/astro/chart.js';
import { state } from '../src/state.js';
import { renderRemedies, mergeLifePathCard } from '../src/ui/remedies.js';

function chart(approx) {
  const natal = buildNatalChart({
    name: 'Alex Rivera',
    dateUTC: new Date('1990-06-15T18:32:00Z'),
    lat: 40.7128,
    lon: -74.006,
    offset: -4,
    place: 'New York, NY',
    houseSystem: 'placidus',
  });
  natal.approx = approx;
  return natal;
}

function renderWith(natal, tradition = '', focus = 'sun', num = 1) {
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
  return renderRemedies();
}

test('a focus with no matching remedy gives a next step', () => {
  const natal = { approx: false, placements: [{ body: 'Pluto', sign: 0, lon: 0.5, house: 1, retro: false }], aspects: [], points: {}, balance: null, birthMoon: null };
  const html = renderWith(natal, '', 'pluto');
  assert.match(html, /No sourced remedy in the library matches this chart yet/);
  assert.match(html, /Try another focus planet, another faith tradition, or both/);
});

test('remedies for an unknown birth time show no house and no house-based remedy', () => {
  const html = renderWith(chart(true));
  assert.match(html, /data-remedy-focus-detail="sun"/);
  assert.match(html, /data-remedy-id=/);
  assert.match(html, /Sources \(\d+\)/);
  assert.doesNotMatch(html, /\bhouse\b/i);
  assert.doesNotMatch(html, /area of/i);
});

test('remedies for a timed chart still show the house and the sourced remedies', () => {
  const html = renderWith(chart(false));
  assert.match(html, /\bhouse\b/i);
  assert.match(html, /data-remedy-id=/);
  assert.match(html, /remedy-source-link/);
});

test('the remedies page has a page-level scope and safety note with tradition source links', () => {
  const all = renderWith(chart(false), '', '');
  assert.match(all, /data-remedy-scope-note/);
  assert.match(all, /Remedies are reflection prompts/);
  assert.match(all, /not medical or financial advice/);
  const allScope = all.match(/<section class="rp-scope" data-remedy-scope-note[\s\S]*?<\/section>/);
  assert.ok(allScope, 'scope note section is present');
  assert.match(allScope[0], /href="https:\/\/quran\.com\/al-baqarah\/153"/);
  assert.match(allScope[0], /href="https:\/\/www\.biblegateway\.com/);
  const focus = renderWith(chart(false), '', 'sun');
  const focusScope = focus.match(/<section class="rp-scope" data-remedy-scope-note[\s\S]*?<\/section>/);
  assert.ok(focusScope, 'scope note section is present');
  assert.doesNotMatch(focusScope[0], /href="https:\/\/quran\.com/);
  assert.doesNotMatch(focusScope[0], /href="https:\/\/www\.biblegateway\.com/);
  const christianOnly = renderWith(chart(false), 'christian');
  assert.match(christianOnly, /href="https:\/\/www\.biblegateway\.com/);
  assert.doesNotMatch(christianOnly, /href="https:\/\/quran\.com/);
});

test('faith-based remedies from module D appear by default and follow the tradition selector', () => {
  const all = renderWith(chart(false));
  assert.match(all, /id="remedy-tradition-select"/);
  assert.match(all, /data-remedy-id="d-islamic-dua"/);
  assert.match(all, /data-remedy-id="d-islamic-dua"[\s\S]*?data-remedy-tradition="islamic"/);
  assert.match(all, /Faith-based remedies &middot; Islamic/);
  const christian = renderWith(chart(false), 'christian');
  assert.doesNotMatch(christian, /data-remedy-id="d-islamic-dua"/);
  const islamic = renderWith(chart(false), 'islamic');
  assert.match(islamic, /data-remedy-id="d-islamic-dua"/);
});

test('the remedies page states the review status and offers a copy link button', () => {
  const html = renderWith(chart(false));
  assert.match(html, /data-remedy-review-note/);
  assert.match(html, /Sources marked Needs review are linked for reference/);
  assert.match(html, /data-remedy-copy-link/);
  assert.match(html, /data-remedy-copy-status/);
});

test('the page follows the set order and the reading text uses planet, sign, house and aspect', () => {
  const html = renderWith(chart(false));
  const order = ['Why it applies', 'Daily life', '3 actions', 'One thing to avoid', 'Reflection question', 'Other practices from your chart', 'Calculation details'];
  let last = -1;
  for (const heading of order) {
    const at = html.indexOf(`>${heading}<`);
    assert.ok(at > last, `${heading} comes after the section before it`);
    last = at;
  }
  assert.match(html, /Your Sun in Gemini sits in your 9th house/);
  assert.match(html, /Your tightest aspect is your quincunx to Saturn/);
  assert.match(html, /<ol class="rp-steps">(<li>[^<]+<\/li>){3}<\/ol>/);
  assert.match(html, /Where are you ready to let your Sun in Gemini be fully seen in your 9th house/);
  assert.doesNotMatch(html, /area of life/i);
  assert.doesNotMatch(html, /\. [a-z]/);
});

test('aspects are listed from the smallest orb and main remedies match the focus planet', () => {
  const natal = chart(false);
  const html = renderWith(natal);
  const small = html.indexOf('Sun quincunx Saturn');
  const wide = html.indexOf('Sun square Moon');
  assert.ok(small >= 0 && wide > small, 'the tighter quincunx comes before the square');
  assert.match(html, /No practice in the library matches your Sun directly yet/);
  const forSun = html.match(/data-remedy-group="focus"[\s\S]*?data-remedy-group="other"/)[0];
  assert.doesNotMatch(forSun, /data-remedy-id=/);
  const mars = renderWith(natal, '', 'mars');
  const marsFocus = mars.match(/data-remedy-group="focus">([\s\S]*?)<\/div>\s*<\/div>\s*<div class="rp-group">/)[1];
  assert.match(marsFocus, /data-remedy-id="b-house-6"/);
});

test('raw trigger values use plain words', () => {
  const html = renderWith(chart(false));
  assert.match(html, /Strong water and earth/);
  assert.match(html, /Cardinal and fixed emphasis/);
  assert.doesNotMatch(html, /dominantElement|dominantModality|personalYear|lifePath/);
});

test('Life Path cards with the same number are merged into one card', () => {
  const natal = { approx: false, placements: [{ body: 'Sun', sign: 2, lon: 3.2, house: 1, retro: false }], aspects: [], points: {}, balance: null, birthMoon: null };
  const html = renderWith(natal, '', 'sun', { lifePath: 7 });
  assert.match(html, /data-remedy-id="life-path-7"/);
  assert.match(html, /data-remedy-merged="[^"]*a-life-path-7[^"]*c-life-path-7/);
  assert.doesNotMatch(html, /data-remedy-id="a-life-path-7"/);
  assert.doesNotMatch(html, /data-remedy-id="c-life-path-7"/);
  assert.match(html, /Life Path 7 practice/);
});

test('a merged Life Path card drops stale step_index values but keeps quotes', () => {
  const a = {
    id: 'a-life-path-7',
    source_refs: [
      { source_id: 'src-1', supports: 'step', step_index: 0, trigger_id: null, claim_note: null, quote: 'Kept quote A' },
      { source_id: 'src-2', supports: 'trigger', step_index: 2, trigger_id: 0, claim_note: 'note B', quote: null },
    ],
    steps: ['Step one'],
    safety_notes: 'note',
    duration: '5 minutes',
    summary: 'Summary A.',
  };
  const b = {
    id: 'c-life-path-7',
    source_refs: [
      { source_id: 'src-1', supports: 'step', step_index: 1, trigger_id: null, claim_note: null, quote: 'Kept quote B' },
    ],
    steps: ['Step two'],
    safety_notes: null,
    duration: '7 minutes',
    summary: 'Summary B.',
  };
  const merged = mergeLifePathCard(7, [a, b]);
  assert.equal(merged.id, 'life-path-7');
  for (const ref of merged.refs) {
    if (ref.supports === 'step') assert.equal(ref.step_index, null);
  }
  const quotes = merged.refs.map((r) => r.quote).filter(Boolean);
  assert.ok(quotes.includes('Kept quote A'));
  assert.ok(quotes.includes('Kept quote B'));
});

test('the first card is open, headers are tappable and the calculation details start closed', () => {
  const html = renderWith(chart(false));
  const cards = [...html.matchAll(/<details class="rp-card"[\s\S]*?<summary class="rp-card-head">/g)];
  assert.ok(cards.length > 1);
  assert.match(cards[0][0], /^<details[^>]* open>/);
  for (const card of cards.slice(1)) assert.doesNotMatch(card[0], / open>/);
  assert.match(html, /<details class="rp-calc">/);
  assert.doesNotMatch(html, /<details class="rp-calc" open>/);
  assert.match(html, /data-remedy-back>All options<\/button>/);
});
