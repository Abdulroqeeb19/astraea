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
    const stamp = (document.querySelector('.computed-stamp')?.textContent || '').replace(/\s+/g, ' ').trim();
    assert.equal(stamp, firstStamp, `${tab.view} keeps the same computed timestamp`);
  }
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
