import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { buildNatalChart } from '../src/astro/chart.js';
import { state } from '../src/state.js';
import { renderRemedies } from '../src/ui/remedies.js';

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

function renderWith(natal, tradition = '', focus = 'sun') {
  state.natal = natal;
  state.num = 1;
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
  state.natal = { approx: false, placements: [{ body: 'Pluto', sign: 0, lon: 0.5, house: 1, retro: false }], aspects: [], points: {}, balance: null, birthMoon: null };
  state.num = {};
  const dom = new JSDOM('<!doctype html>', { url: 'https://cosmoryth.freebuff.site/chart/remedies?focus=pluto' });
  globalThis.window = dom.window;
  const html = renderRemedies();
  assert.match(html, /No sourced remedy in the library matches this chart yet/);
  assert.match(html, /Try another focus planet, another faith tradition, or both/);
});

test('remedies for an unknown birth time show no house and no house-based remedy', () => {
  const html = renderWith(chart(true));
  assert.match(html, /data-remedy-focus-detail="sun"/);
  assert.match(html, /data-remedy-id=/);
  assert.match(html, /Sources \(\d+\)/);
  assert.doesNotMatch(html, /3 specific actions/);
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
  for (const focus of ['sun', '']) {
    const html = renderWith(chart(false), '', focus);
    assert.match(html, /data-remedy-scope-note/);
    assert.match(html, /Remedies are reflection prompts/);
    assert.match(html, /not medical or financial advice/);
    assert.match(html, /data-remedy-scope-note[\s\S]*href="https:\/\/quran\.com\/al-baqarah\/153"/);
    assert.match(html, /data-remedy-scope-note[\s\S]*href="https:\/\/www\.biblegateway\.com/);
  }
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
