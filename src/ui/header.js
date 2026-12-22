import { state } from '../state.js';
import { SIGNS } from '../data/content.js';
import { moonDisc } from './wheel.js';
import { accountSlot } from '../lib/entitlements.js';

/* ------------------------------------------------------------------ */
/* theme                                                               */
/* ------------------------------------------------------------------ */
/* The OS decides the first paint. A click on the header switch writes an
   explicit choice that overrides it, and the choice is remembered here. */
const THEME_KEY = 'cosmoryth.theme.v1';
const storedTheme = (() => {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return v === 'light' || v === 'dark' ? v : null;
  } catch (e) { return null; } /* storage blocked */
})();
if (storedTheme) document.documentElement.dataset.theme = storedTheme;
export const systemTheme = () => (typeof window !== 'undefined' && window.matchMedia
  && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
export const themeNow = () => document.documentElement.dataset.theme || systemTheme();
export function syncThemeButtons() {
  const next = themeNow() === 'dark' ? 'light' : 'dark';
  for (const b of document.querySelectorAll('[data-theme-toggle]')) {
    const label = `Switch to ${next} mode`;
    b.setAttribute('aria-label', label);
    b.setAttribute('title', label);
  }
}
export function setTheme(next) {
  if (next === 'system') {
    /* No attribute and no saved key is the "follow this device" state. */
    delete document.documentElement.dataset.theme;
    try { localStorage.removeItem(THEME_KEY); } catch (e) { /* storage blocked */ }
  } else {
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem(THEME_KEY, next); } catch (e) { /* storage blocked */ }
  }
  const chrome = themeNow() === 'dark' ? '#0b1314' : '#f6f9f9';
  for (const m of document.querySelectorAll('meta[name="theme-color"]')) m.setAttribute('content', chrome);
  syncThemeButtons();
}
/** What the settings page should mark as chosen: an explicit theme, or the OS. */
export const themeChoice = () => document.documentElement.dataset.theme || 'system';
if (typeof window !== 'undefined' && window.matchMedia) {
  const mq = window.matchMedia('(prefers-color-scheme: light)');
  const follow = () => { if (!document.documentElement.dataset.theme) syncThemeButtons(); };
  if (mq.addEventListener) mq.addEventListener('change', follow);
  else if (mq.addListener) mq.addListener(follow);
}

/* ------------------------------------------------------------------ */
/* navigation                                                          */
/* ------------------------------------------------------------------ */
/* Five primary groups. The views inside a group sit in a second row that
   shows only the active group, so the header stays one row on desktop. */
export const NAV_GROUPS = [
  { key: 'today', label: 'Today', views: [['today', 'Today']] },
  {
    key: 'chart',
    label: 'Chart',
    views: [
      ['chart', 'Chart'],
      ['analysis', 'Analysis'],
      ['vocation', 'Money and work'],
      ['playbook', 'Playbook'],
      ['remedies', 'Remedies'],
      ['synastry', 'Synastry'],
    ],
  },
  {
    key: 'timing',
    label: 'Timing',
    views: [['calendar', 'Calendar'], ['events', 'Sky events'], ['election', 'Best dates']],
  },
  { key: 'numbers', label: 'Numbers', views: [['numerology', 'Numbers']] },
  { key: 'journal', label: 'Journal', views: [['journal', 'Journal']] },
];

export const groupOfView = (view) => (NAV_GROUPS.find((g) => g.views.some(([v]) => v === view)) || {}).key || '';

export const VIEW_TITLES = {
  today: 'Today',
  chart: 'Natal chart',
  synastry: 'Synastry',
  analysis: 'Analysis',
  vocation: 'Money and work',
  calendar: 'Calendar',
  events: 'Sky events',
  election: 'Best dates',
  playbook: 'Playbook',
  numerology: 'Numbers',
  remedies: 'Remedies',
  journal: 'Journal',
  settings: 'Settings',
};

export const titleForView = (view) => `${VIEW_TITLES[view] || 'Astrology'} | Cosmoryth`;

/* ------------------------------------------------------------------ */
/* header                                                              */
/* ------------------------------------------------------------------ */
export function header() {
  const sky = state.sky;
  const activeGroup = groupOfView(state.view);
  const showSubtabs = NAV_GROUPS.some((g) => g.key === activeGroup && g.views.length > 1);
  /* The chrome paints before the sky is computed, so the moon chip waits. */
  const phaseGlyph = sky ? moonDisc(sky.mp.angle, sky.mp.illumination) : '';
  return `
  <div id="pwa-banner" class="pwa-banner pwa-install-banner" hidden data-pwa-banner data-pwa-install data-pwa-update aria-live="polite">
    <span class="pwa-banner-text" data-pwa-text>Install Cosmoryth for offline use</span>
    <button type="button" class="btn sm" data-install-app data-pwa-install-button>Install</button>
    <button type="button" class="btn sm" data-update-app data-pwa-update-button hidden>Update</button>
    <button type="button" class="btn ghost sm" data-dismiss-pwa data-pwa-dismiss aria-label="Dismiss">Dismiss</button>
  </div>
  <a class="skip-link" href="#main-content">Skip to content</a>
  <header class="topbar">
    <div class="topbar-inner">
      <a class="brand" href="#" data-view="today">
        <span class="brand-mark">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true">
            <circle cx="12" cy="12" r="4.2" />
            <ellipse cx="12" cy="12" rx="10.5" ry="4" transform="rotate(-24 12 12)" />
            <circle cx="19.6" cy="7.6" r="1.1" fill="currentColor" stroke="none" />
          </svg>
        </span>
        <span class="brand-text">
          <span class="brand-name">COSMORYTH</span>
          <span class="brand-sub">Your Universe. Your Rhythm.</span>
        </span>
      </a>
      <nav class="tabs primary-tabs" aria-label="Sections">
        ${NAV_GROUPS.map((g) => `<button type="button" class="tab ${activeGroup === g.key ? 'active' : ''}" data-group="${g.key}"${activeGroup === g.key ? ' aria-current="page"' : ''}>${g.label}</button>`).join('')}
      </nav>
      <div class="topbar-right">
        ${sky ? `<div class="moon-chip">
          <span style="width:26px;height:26px;display:block">${phaseGlyph}</span>
          <span>Moon in <b>${SIGNS[sky.moonSign].name}</b> | <b>${Math.round(sky.mp.illumination * 100)}%</b> lit</span>
        </div>` : ''}
        <button class="icon-btn theme-toggle" type="button" data-theme-toggle aria-label="Switch to ${themeNow() === 'dark' ? 'light' : 'dark'} mode" title="Switch to ${themeNow() === 'dark' ? 'light' : 'dark'} mode">
          <svg class="icon tt-sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true">
            <circle cx="12" cy="12" r="4.2" />
            <path d="M12 2.4v2.2M12 19.4v2.2M2.4 12h2.2M19.4 12h2.2M5.2 5.2l1.6 1.6M17.2 17.2l1.6 1.6M5.2 18.8l1.6-1.6M17.2 6.8l1.6-1.6" />
          </svg>
          <svg class="icon tt-moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true">
            <path d="M20 14.6A8.6 8.6 0 0 1 9.4 4a8.6 8.6 0 1 0 10.6 10.6Z" />
          </svg>
        </button>
        ${accountSlot()}
        <button class="btn" data-open-birth>Birth data</button>
      </div>
    </div>
    <div class="subbar"${showSubtabs ? '' : ' hidden'}>
      ${NAV_GROUPS.map((g) => `<nav class="tabs subtabs" role="tablist" aria-label="${g.label} views" data-group-nav="${g.key}"${activeGroup === g.key ? '' : ' hidden'}>
        ${g.views.map(([k, label]) => `<button type="button" class="tab ${state.view === k ? 'active' : ''}" role="tab" id="tab-${k}" tabindex="${state.view === k ? '0' : '-1'}" aria-selected="${state.view === k}" data-view="${k}">${label}</button>`).join('')}
      </nav>`).join('')}
    </div>
  </header>
  <nav class="bottom-nav" aria-label="Primary sections">
    ${NAV_GROUPS.map((g) => `<button type="button" class="bn-item ${activeGroup === g.key ? 'active' : ''}" data-group="${g.key}">${g.label}</button>`).join('')}
  </nav>`;
}
