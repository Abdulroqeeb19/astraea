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

function renderWith(natal, tradition = '') {
  state.natal = natal;
  state.num = 1;
  const dom = new JSDOM('<!doctype html>', {
    url: `https://cosmoryth.freebuff.site/chart/remedies?focus=sun${tradition ? `&tradition=${tradition}` : ''}`,
  });
  globalThis.window = dom.window;
  return renderRemedies();
}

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

test('faith-based remedies from module D appear by default and follow the tradition selector', () => {
  const all = renderWith(chart(false));
  assert.match(all, /id="remedy-tradition-select"/);
  assert.match(all, /data-remedy-id="d-islamic-dua"/);
  const christian = renderWith(chart(false), 'christian');
  assert.doesNotMatch(christian, /data-remedy-id="d-islamic-dua"/);
  const islamic = renderWith(chart(false), 'islamic');
  assert.match(islamic, /data-remedy-id="d-islamic-dua"/);
});
