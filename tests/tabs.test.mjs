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
    view: 'risk',
    ready: () => document.querySelectorAll('.risk-grid .risk-day[data-risk-iso]').length >= 28
      && document.querySelector('.risk-detail'),
    describes: 'the monthly risk calendar',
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
  }
});

test('no unhandled rejections were raised while switching tabs', () => {
  assert.deepEqual(errors, []);
});
