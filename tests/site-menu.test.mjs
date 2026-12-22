/**
 * The public header menus are plain <details> elements. The inline page script
 * must close them on an outside click, on Escape and on a link press, and keep
 * only one open at a time. The script itself is allowed by the CSP hash; see
 * the header test in security.test.mjs.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { pageFor } from '../worker/seo/pages.js';
import { layout } from '../worker/seo/render.js';
import { siteAt } from '../worker/seo/config.js';

const site = siteAt('https://astraea.test');

async function load(path) {
  const html = layout(pageFor(path, new URL(`${site.url}${path}`), site));
  const dom = new JSDOM(html, {
    url: `${site.url}${path}`,
    runScripts: 'dangerously',
    pretendToBeVisual: true,
  });
  if (dom.window.document.readyState === 'loading') {
    await new Promise((resolve) => dom.window.document.addEventListener('DOMContentLoaded', resolve));
  }
  await new Promise((resolve) => setTimeout(resolve, 0));
  return dom;
}

const press = (dom, el) => el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true }));
const groupNamed = (doc, label) => [...doc.querySelectorAll('nav.site details.nav-group')]
  .find((d) => d.querySelector('summary')?.textContent.trim() === label);

test('the active public menu is marked but starts closed', async () => {
  const dom = await load('/horoscope');
  const today = groupNamed(dom.window.document, 'Today');
  assert.ok(today, 'the Today menu exists');
  assert.ok(today.classList.contains('active'), 'the active section is marked');
  assert.equal(today.hasAttribute('open'), false, 'the menu does not open by itself');
  assert.equal(today.querySelector('a[aria-current="page"]')?.textContent, 'Horoscope');
});

test('a public menu closes on an outside click, Escape and a link press', async () => {
  const dom = await load('/horoscope');
  const doc = dom.window.document;
  const today = groupNamed(doc, 'Today');

  today.setAttribute('open', '');
  press(dom, doc.querySelector('main'));
  assert.equal(today.hasAttribute('open'), false, 'an outside click closes the menu');

  today.setAttribute('open', '');
  doc.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(today.hasAttribute('open'), false, 'Escape closes the menu');
  assert.equal(doc.activeElement, today.querySelector('summary'), 'focus returns to the menu summary');

  today.setAttribute('open', '');
  const link = today.querySelector('a');
  link.addEventListener('click', (e) => e.preventDefault());
  press(dom, link);
  assert.equal(today.hasAttribute('open'), false, 'a link press closes the menu');

  const chart = groupNamed(doc, 'Chart');
  today.setAttribute('open', '');
  chart.setAttribute('open', '');
  chart.dispatchEvent(new dom.window.Event('toggle'));
  assert.equal(today.hasAttribute('open'), false, 'opening another menu closes the first');

  /* A press inside the open menu keeps it open until the summary or an
     outside press closes it. */
  chart.setAttribute('open', '');
  press(dom, chart.querySelector('.nav-sub'));
  assert.equal(chart.hasAttribute('open'), true, 'a press inside the menu keeps it open');
  press(dom, chart.querySelector('summary'));
  assert.equal(chart.hasAttribute('open'), false, 'a press on the summary toggles the menu closed');
});
