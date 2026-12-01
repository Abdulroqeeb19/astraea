import { JSDOM } from 'jsdom';
const dom = new JSDOM('<!doctype html><html><body><div id="app"></div><div id="modal-root"></div></body></html>', { url: 'http://localhost/' });
global.window = dom.window; global.document = dom.window.document;
global.localStorage = dom.window.localStorage; global.FormData = dom.window.FormData;
global.HTMLElement = dom.window.HTMLElement; global.Node = dom.window.Node;
global.requestAnimationFrame = (cb) => setTimeout(cb, 0);
dom.window.scrollTo = () => {};
const errors = [];
process.on('unhandledRejection', (e) => errors.push(e));
try {
  await import('../src/main.js');
  await new Promise((r) => setTimeout(r, 400));
  const q = (s) => document.querySelectorAll(s).length;
  console.log('render ok:', {
    tabs: q('.tab'), wheel: q('.wheel-wrap svg'), dayCells: q('.day[data-iso]'),
    detail: q('.day-detail'), placements: q('table.placements tr'),
  });
  const click = (sel) => {
    const el = document.querySelector(sel);
    if (!el) throw new Error('missing ' + sel);
    el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
  };
  for (const view of ['calendar', 'events', 'playbook', 'numerology', 'chart']) {
    click(`[data-view="${view}"]`);
    await new Promise((r) => setTimeout(r, 900));
    console.log(view, '->', document.querySelector('main')?.textContent.length, 'chars, h1/h2:', (document.querySelector('main h1,h2')?.textContent || '').slice(0, 42));
  }
  click('[data-view="calendar"]');
  await new Promise((r) => setTimeout(r, 600));
  const cells = [...document.querySelectorAll('.day[data-iso]')];
  console.log('calendar days', cells.length, 'first', cells[0]?.getAttribute('data-iso'), cells[0]?.className);
  click('[data-action="next"]'); await new Promise((r) => setTimeout(r, 600));
  console.log('after next:', document.querySelector('.cal-month')?.textContent.trim());
  const dc = [...document.querySelectorAll('.day[data-iso]')];
  dc[7]?.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 300));
  console.log('selected detail:', document.querySelector('.hero-label')?.textContent, '|', document.querySelectorAll('.reason').length, 'reasons');

  // journal: a future day cannot be marked yet
  console.log('future day:', !!document.querySelector('.journal-idle') ? 'no marking offered' : 'MISSING idle copy');

  // journal: mark a past day, then read the tally
  click('[data-action="today"]');
  await new Promise((r) => setTimeout(r, 500));
  const pastCells = [...document.querySelectorAll('.day[data-iso]')];
  pastCells[0]?.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 300));
  const jc = document.querySelector('#journal-card');
  console.log('journal card:', !!jc, '| day', jc?.dataset.iso, jc?.dataset.color, '| choices:', document.querySelectorAll('[data-journal]').length);
  document.querySelector('[data-journal="missed"]')?.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 400));
  console.log('after mark:', document.querySelectorAll('.day.journaled').length, 'marked cells |',
    document.querySelector('[data-journal-remove]')?.hasAttribute('hidden') === false ? 'remove shown' : 'no remove');
  click('[data-view="journal"]');
  await new Promise((r) => setTimeout(r, 400));
  console.log('journal view:', document.querySelector('.jh-num')?.textContent, '|',
    document.querySelector('.hero-label')?.textContent, '| rows:', document.querySelectorAll('.journal-row').length,
    '| bars:', [...document.querySelectorAll('.journal-bars .jb-value')].map((e) => e.textContent).join(' / '));
  document.querySelector('[data-journal-forget]')?.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 400));
  console.log('after remove:', document.querySelectorAll('.journal-row').length, 'rows |', !!document.querySelector('.journal-empty'), 'empty state');

  click('[data-open-birth]');
  console.log('modal:', !!document.querySelector('#birth-form'),
    '| tz:', document.querySelector('#f-timezone')?.value,
    '| manual:', !!document.querySelector('#manual-place'),
    '| chip:', (document.querySelector('#place-chosen')?.innerText || '').replace(/\s+/g, ' ').slice(0, 70));
  const f = document.querySelector('#birth-form');
  f.querySelector('#f-name').value = 'Test Person';
  f.querySelector('#f-date').value = '1985-03-02';
  f.querySelector('#f-time').value = '07:45';
  f.querySelector('#f-timezone').value = '';
  f.querySelector('#f-offset').value = '1';
  f.querySelector('#f-lat').value = '48.8566';
  f.querySelector('#f-lon').value = '2.3522';
  f.querySelector('#f-place').value = 'Paris, France';
  f.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
  await new Promise((r) => setTimeout(r, 800));
  click('[data-view="chart"]');
  await new Promise((r) => setTimeout(r, 400));
  console.log('recast:', document.querySelector('.chart-head .who')?.textContent, '|', document.querySelector('.chart-head .meta-2')?.textContent);
  console.log('errors:', errors.length ? errors : 'none');
} catch (e) {
  console.error('SMOKE FAIL', e);
  process.exit(1);
}
