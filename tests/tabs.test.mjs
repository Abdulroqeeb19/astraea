/**
 * Every tab has to render, including the two views that are loaded lazily
 * (Analysis and Money and work) - those are the ones a broken dynamic import
 * would take down silently.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, click, waitFor, errors } from './helpers/app.mjs';

const PROFILE = {
  name: 'Alex Rivera',
  date: '1990-06-15',
  time: '14:32',
  offset: -4,
  lat: 40.7128,
  lon: -74.006,
  place: 'New York, NY',
  timezone: 'America/New_York',
  houseSystem: 'placidus',
  timeUnknown: false,
  sample: true,
};

const mainText = () => (document.querySelector('main')?.textContent || '').replace(/\s+/g, ' ').trim();

const TITLES = {
  today: 'Today | Cosmoryth',
  chart: 'Natal chart | Cosmoryth',
  analysis: 'Analysis | Cosmoryth',
  vocation: 'Money and work | Cosmoryth',
  calendar: 'Calendar | Cosmoryth',
  election: 'Best dates | Cosmoryth',
  playbook: 'Playbook | Cosmoryth',
  numerology: 'Numbers | Cosmoryth',
  journal: 'Journal | Cosmoryth',
  events: 'Sky events | Cosmoryth',
};

const TABS = [
  {
    view: 'today',
    ready: () => document.querySelector('.db-hero') && document.querySelectorAll('.db-page').length === 4,
    describes: 'the paginated dashboard',
  },
  {
    view: 'chart',
    ready: () => document.querySelector('.chart-head .who') && document.querySelector('.wheel-wrap svg'),
    describes: 'the natal wheel',
  },
  {
    view: 'analysis',
    ready: () => document.querySelectorAll('.an-h2').length >= 3,
    lazy: true,
    describes: 'the lazily imported analysis',
  },
  {
    view: 'vocation',
    ready: () => mainText().includes('Money, work, and the timing of both') && document.querySelector('.voc-sec-head'),
    lazy: true,
    describes: 'the lazily imported work and money view',
  },
  {
    view: 'calendar',
    ready: () => document.querySelectorAll('.cal-grid .day[data-iso]').length >= 28
      && document.querySelector('.day-detail'),
    describes: 'the month grid and the selected day',
  },
  {
    view: 'election',
    ready: () => document.querySelector('#el-form'),
    describes: 'the election search form',
  },
  {
    view: 'playbook',
    ready: () => document.querySelectorAll('.pb-card').length >= 20,
    describes: 'placement and aspect cards',
  },
  {
    view: 'numerology',
    ready: () => document.querySelectorAll('.num-card').length === 5,
    describes: 'the five number cards',
  },
  {
    view: 'journal',
    ready: () => document.querySelector('.journal-empty') || document.querySelector('#journal-view'),
    describes: 'the journal view or its empty state',
  },
  /* Last: it builds twelve months of sky, so it gets the longest allowance. */
  {
    view: 'events',
    ready: () => document.querySelectorAll('.event').length > 0,
    timeout: 180000,
    describes: 'twelve months of sky events',
  },
];

test('every tab renders through its view engine', async () => {
  await bootApp({ profile: PROFILE });
  assert.equal(document.querySelector('[data-view="risk"]'), null, 'the Risk tab is withdrawn');
  const firstStamp = (document.querySelector('.computed-stamp')?.textContent || '').replace(/\s+/g, ' ').trim();
  assert.match(firstStamp, /^Computed for \d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC \| local time UTC/, 'the page shows one computed timestamp and timezone');
  assert.ok(!/All values on this page use this one snapshot/.test(firstStamp), 'the stamp does not claim every value uses one snapshot');
  assert.match(firstStamp, /Readings of the current sky use this snapshot\. Calendar days use local noon on each date\. Best dates and other dated values use their own printed times\.$/, 'the stamp names which values use the snapshot and which use their own times');

  for (const tab of TABS) {
    click(`[data-view="${tab.view}"]`);
    const ready = await waitFor(tab.ready, {
      timeout: tab.timeout || 30000,
      label: `${tab.describes} (${tab.view} tab)`,
    });
    assert.ok(ready, `${tab.view} rendered ${tab.describes}`);
    assert.ok(mainText().length > 200, `${tab.view} has readable content`);
    assert.equal(document.querySelector('main .loading'), null, `${tab.view} finished loading`);
    const active = document.querySelector(`[data-view="${tab.view}"].active`);
    assert.ok(active, `${tab.view} tab is marked active`);
    assert.equal(document.title, TITLES[tab.view], `${tab.view} sets the page title`);
    const stamp = (document.querySelector('.computed-stamp')?.textContent || '').replace(/\s+/g, ' ').trim();
    assert.equal(stamp, firstStamp, `${tab.view} keeps the same computed timestamp`);
  }
});

test('the header groups views into five sections and names each page', async () => {
  await bootApp({ profile: PROFILE });
  const labels = (sel) => Array.from(document.querySelectorAll(sel)).map((el) => el.textContent.trim());
  assert.deepEqual(labels('nav.primary-tabs [data-group]'), ['Today', 'Chart', 'Timing', 'Numbers', 'Journal']);
  assert.deepEqual(labels('.bottom-nav [data-group]'), ['Today', 'Chart', 'Timing', 'Numbers', 'Journal']);
  assert.equal(document.querySelector('nav.primary-tabs .active')?.dataset.group, 'today');
  assert.equal(document.querySelector('.subbar').hidden, true, 'a one-view section needs no second row');
  assert.equal(document.querySelector('[data-group-nav="chart"]').hidden, true, 'only the active section shows its views');
  assert.deepEqual(labels('[data-group-nav="chart"] [data-view]'), ['Chart', 'Analysis', 'Money and work', 'Playbook', 'Remedies', 'Synastry']);
  assert.deepEqual(labels('[data-group-nav="timing"] [data-view]'), ['Calendar', 'Sky events', 'Best dates']);
  assert.deepEqual(labels('[data-group-nav="numbers"] [data-view]'), ['Numbers']);

  click('[data-group="chart"]');
  await waitFor(() => document.querySelector('.wheel-wrap svg'), { label: 'the Chart view' });
  assert.equal(document.querySelector('nav.primary-tabs .active')?.dataset.group, 'chart');
  assert.equal(document.querySelector('.subbar').hidden, false);
  assert.equal(document.querySelector('[data-group-nav="chart"]').hidden, false);
  assert.equal(document.querySelector('[data-group-nav="timing"]').hidden, true);
  assert.equal(document.title, 'Natal chart | Cosmoryth');

  click('[data-view="analysis"]');
  await waitFor(() => document.querySelectorAll('.an-h2').length >= 3, { label: 'the Analysis view' });
  assert.equal(document.querySelector('nav.primary-tabs .active')?.dataset.group, 'chart', 'the section stays active under its views');
  assert.equal(document.title, 'Analysis | Cosmoryth');

  /* A press on the section already open returns to its first view. */
  click('[data-group="chart"]');
  await waitFor(() => document.title === 'Natal chart | Cosmoryth', { label: 'the Chart view from the section button' });
  /* Leaving the section and coming back lands on the last view used. */
  click('[data-view="analysis"]');
  await waitFor(() => document.title === 'Analysis | Cosmoryth', { label: 'the Analysis view again' });
  click('[data-group="today"]');
  await waitFor(() => document.title === 'Today | Cosmoryth', { label: 'the Today view' });
  click('[data-group="chart"]');
  await waitFor(() => document.title === 'Analysis | Cosmoryth', { label: 'the remembered Analysis view' });
  click('[data-group="timing"]');
  await waitFor(() => document.title === 'Calendar | Cosmoryth', { label: 'the Timing section' });
  assert.equal(document.querySelector('nav.primary-tabs .active')?.dataset.group, 'timing');
});

test('each view has a route that matches its section label', async () => {
  await bootApp({ profile: PROFILE });
  assert.equal(window.location.pathname, '/', 'the root is the entry point');
  click('[data-view="chart"]');
  await waitFor(() => window.location.pathname === '/chart', { label: 'the chart route' });
  click('[data-view="analysis"]');
  await waitFor(() => window.location.pathname === '/chart/analysis', { label: 'the analysis route' });
  assert.equal(document.querySelector('[data-view="vocation"]')?.getAttribute('href'), null);
  click('[data-group="timing"]');
  await waitFor(() => window.location.pathname === '/timing/calendar', { label: 'the calendar route' });
  assert.equal(document.querySelector('[data-view="events"]').tagName, 'BUTTON');
  const footer = document.querySelector('footer.site');
  assert.equal(footer.querySelectorAll('.cols > div').length, 6, 'the footer has a brand column and five link columns');
  assert.match(footer.textContent, /Everyday/);
  assert.equal(footer.querySelector('a[href="/timing/sky-events"]')?.textContent, 'Sky events');
  assert.equal(footer.querySelector('a[href="/chart/money-and-work"]')?.textContent, 'Money and work');
  assert.equal(footer.querySelector('a[href="/chart/synastry"]')?.textContent, 'Synastry');
  click('[data-group="numbers"]');
  await waitFor(() => window.location.pathname === '/numbers', { label: 'the numbers route' });
  click('[data-group="journal"]');
  await waitFor(() => window.location.pathname === '/journal', { label: 'the journal route' });
  click('[data-group="today"]');
  await waitFor(() => window.location.pathname === '/today', { label: 'the today route' });
  click('[data-dbpage="1"]');
  await waitFor(() => window.location.pathname === '/today/transits', { label: 'the transits page route' });
  assert.ok(document.querySelector('.db-page.active')?.textContent.includes('Transits'));
});

test('deep links and old links open the view they name', async () => {
  await bootApp({ profile: PROFILE, url: 'http://localhost/chart/analysis' });
  await waitFor(() => document.querySelectorAll('.an-h2').length >= 3, { label: 'the Analysis deep link' });
  assert.equal(document.title, 'Analysis | Cosmoryth');
  assert.equal(document.querySelector('nav.primary-tabs .active')?.dataset.group, 'chart');
});

test('a Today page deep link opens that page', async () => {
  await bootApp({ profile: PROFILE, url: 'http://localhost/today/guidance' });
  await waitFor(() => document.querySelector('.db-page.active'), { label: 'the Today pager' });
  assert.ok(document.querySelector('.db-page.active')?.textContent.includes('Guidance'));
  assert.equal(document.title, 'Today | Cosmoryth');
});

test('an old hash link opens its view', async () => {
  await bootApp({ profile: PROFILE, url: 'http://localhost/#vocation' });
  await waitFor(() => mainText().includes('Money, work, and the timing of both'), { label: 'the old hash view' });
  assert.equal(document.title, 'Money and work | Cosmoryth');
});

test('Calendar and Best dates label the times their values use', async () => {
  await bootApp({ profile: PROFILE });
  click('[data-view="calendar"]');
  await waitFor(() => document.querySelector('.day-detail'), { label: 'the Calendar day detail' });
  const calendar = mainText();
  assert.match(calendar, /Day values are for 12:00 local time on this date\./, 'Calendar day values state their local noon time');
  assert.match(calendar, /% lit at local noon/, 'Calendar illumination is labelled as a noon value');
  click('[data-view="election"]');
  await waitFor(() => document.querySelector('#el-form'), { label: 'the Best dates form' });
  assert.match(mainText(), /Each result uses the chart of its own printed date, time and place, not the current-sky snapshot\./, 'Best dates states that results use their own moments');
});

test('no unhandled rejections were raised while switching tabs', () => {
  assert.deepEqual(errors, []);
});
