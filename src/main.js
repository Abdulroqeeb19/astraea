import { buildNatalChart } from './astro/chart.js';
import { positionsAt, inSignParts, norm360, houseOf, deltaTSeconds } from './astro/astronomy.js';
import { ACCURACY } from './data/accuracy.js';
import * as F from './astro/forecast.js';
import { numerology, numerologyForDay, NUMBERS, cycleNine } from './astro/numerology.js';
import { phaseFor, nextCardinal, moonSignWindow, formatUtc, instantStamp, formatLocal } from './astro/lunar.js';
import {
  SIGNS, PLANETS, HOUSES, ASPECT_MEANING, placementReading, aspectReading, dignityOf, bodyName,
  ordinal, ELEMENT_TEXT, MODALITY_TEXT, WEEKDAY_RULER,
} from './data/content.js';
import { dignityReport } from './astro/dignity.js';
import { dashboardView, PAGES as DB_PAGES } from './ui/dashboard.js';
import { defaultElection } from './lib/election-default.js';
import { renderWheel, moonDisc } from './ui/wheel.js';
import { searchPlaces, placeMeta } from './ui/place-search.js';
import {
  offsetForLocal, zoneAbbr, isValidZone, todayIn, dayZone, dayZoneNote,
} from './lib/timezone.js';
import { profileFromHash } from './lib/share.js';
import { chartImageSvg, chartImageBlob, chartImageName, symbolFontDataUrl } from './lib/chart-image.js';
import { subscribeCard, wireSubscribe, gateSubscribe } from './ui/subscribe.js';
import { journalCard, wireJournal, entriesFor, journalView, wireJournalView, clearAll } from './ui/journal.js';
import { buildPlaybook } from './lib/playbook.js';
import { downloadPlaybookPdf } from './lib/playbook-pdf.js';
import {
  accountSlot, paywall, settleReturn, loadEntitlements, unlocked, ownershipState, wirePaywall,
  wireAccountMenu,
  current as entitlementsNow,
} from './lib/entitlements.js';
import { chartKey } from './lib/chart-key.js';
import { openTransferQueue } from './lib/transfers.js';
import { openSecurityPanel } from './lib/security-panel.js';
import { openModal, closeModal } from './lib/modal.js';
import { settingsView, wireSettings } from './ui/settings.js';
import { FEATURES, formatPrice } from './lib/pricing.js';
import { mountAssistant } from './lib/assistant.js';

/* ------------------------------------------------------------------ */
/* state                                                               */
/* ------------------------------------------------------------------ */
const STORE = 'cosmoryth.profile.v2';
/** False until this browser has saved a chart of its own. Declared before the
    state initializer, which loads the saved profile. */
let hasSavedProfile = false;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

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
const systemTheme = () => (typeof window !== 'undefined' && window.matchMedia
  && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
const themeNow = () => document.documentElement.dataset.theme || systemTheme();
function syncThemeButtons() {
  const next = themeNow() === 'dark' ? 'light' : 'dark';
  for (const b of document.querySelectorAll('[data-theme-toggle]')) {
    const label = `Switch to ${next} mode`;
    b.setAttribute('aria-label', label);
    b.setAttribute('title', label);
  }
}
function setTheme(next) {
  if (next === 'system') {
    /* No attribute and no saved key is the "follow this device" state. */
    delete document.documentElement.dataset.theme;
    try { localStorage.removeItem(THEME_KEY); } catch (e) { /* storage blocked */ }
  } else {
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem(THEME_KEY, next); } catch (e) { /* storage blocked */ }
  }
  const chrome = themeNow() === 'dark' ? '#0a0e1f' : '#f6f7fb';
  for (const m of document.querySelectorAll('meta[name="theme-color"]')) m.setAttribute('content', chrome);
  syncThemeButtons();
}

/** What the settings page should mark as chosen: an explicit theme, or the OS. */
const themeChoice = () => document.documentElement.dataset.theme || 'system';
if (typeof window !== 'undefined' && window.matchMedia) {
  const mq = window.matchMedia('(prefers-color-scheme: light)');
  const follow = () => { if (!document.documentElement.dataset.theme) syncThemeButtons(); };
  if (mq.addEventListener) mq.addEventListener('change', follow);
  else if (mq.addListener) mq.addListener(follow);
}

const DEFAULT_PROFILE = {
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

const state = {
  profile: loadProfile(),
  natal: null,
  num: null,
  sky: null,
  view: 'today',
  liveOffset: null,
  dashboardPages: null,
  vocation: null,
  vocationSub: 'financial',
  cursor: null,
  selectedIso: null,
  month: null,
  events: null,
  eventFilter: 'all',
  analysis: 'overview',
  election: null,
  risk: null,
  busy: false,
  casting: null,
  booting: false,
  dbPage: 0,
  journal: {},
  shared: false,
};

function loadProfile() {
  try {
    const raw = localStorage.getItem(STORE);
    if (raw) {
      hasSavedProfile = true;
      return { ...DEFAULT_PROFILE, ...JSON.parse(raw) };
    }
  } catch (e) { /* ignore */ }
  return { ...DEFAULT_PROFILE };
}

function saveProfile() {
  try { localStorage.setItem(STORE, JSON.stringify(state.profile)); } catch (e) { /* ignore */ }
}

/** Everything the user types in the birth form - used to skip pointless recasts. */
const profileSig = (p) => [p.name, p.date, p.time, Number(p.offset), Number(p.lat), Number(p.lon),
  p.place, p.timezone, p.houseSystem, p.timeUnknown ? 'unknown' : 'timed'].join('|');

/** Only these fields move the sky; a renamed user keeps the same chart and the same ephemeris work. */
const natalSig = (p) => [p.date, p.time, Number(p.offset), Number(p.lat), Number(p.lon),
  p.houseSystem || 'placidus'].join('|');

/* Recasts used to rebuild a month and twelve months of events on every save.
   Both are memoised by the inputs they actually depend on, so editing a name
   only re-reads the month it is standing on. */
const monthCache = new Map();
const monthFor = (p, natal, num, y, m) => {
  // A noon chart and a chart for 12:00 sharp share a natal signature but score
  // their days differently, so the flag belongs in the key. The offset does too:
  // a month scored in Lagos is not the month scored in London.
  const offset = dayOffsetFor(p);
  const key = `${natalSig(p)}|${y}-${m}|${p.name}|${p.timeUnknown ? 'noon' : 'timed'}|${offset}`;
  const hit = monthCache.get(key);
  if (hit) return hit;
  const data = F.buildMonth(natal, y, m, offset, num);
  monthCache.set(key, data);
  if (monthCache.size > 8) monthCache.delete(monthCache.keys().next().value);
  return data;
};
let eventsCache = null;
const eventsKey = (p) => `${natalSig(p)}|${dayOffsetFor(p)}|${new Date().toISOString().slice(0, 7)}`;

/* ------------------------------------------------------------------ */
/* small utilities                                                     */
/* ------------------------------------------------------------------ */
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const fmtOffset = (o) => `UTC${o >= 0 ? '+' : '-'}${pad(Math.floor(Math.abs(o)))}:${pad(Math.round((Math.abs(o) % 1) * 60))}`;
const fmtLong = (v, pos, neg) => `${Math.abs(v).toFixed(2)}° ${v >= 0 ? pos : neg}`;
const signNameOf = (lon) => SIGNS[Math.floor(norm360(lon) / 30)].name;
const signGlyphOf = (lon) => SIGNS[Math.floor(norm360(lon) / 30)].glyph;
const degOf = (lon) => {
  const p = inSignParts(lon);
  return `${p.deg}°${pad(p.min)}'`;
};
const placeLabel = (p) => (p.place ? `${p.place} | ${fmtLong(p.lat, 'N', 'S')} ${fmtLong(p.lon, 'E', 'W')}` : `${fmtLong(p.lat, 'N', 'S')} ${fmtLong(p.lon, 'E', 'W')}`);

function localNow(offset) {
  const t = new Date(Date.now() + offset * 3600 * 1000);
  return new Date(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate(), 12, 0, 0);
}

const localStamp = (date, offset) => date
  ? new Date(date.getTime() + offset * 3600000).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })
  : '';

/** The panel behind every chart number: instant, coordinates, offsets, engine. */
function chartFactsText(profile, natal) {
  const dateUTC = birthUTC(profile);
  const zone = profile.timezone || dayZone(profile) || 'not set';
  const lines = [
    `Birth instant: ${instantStamp(dateUTC)}`,
    `Local clock: ${profile.time || '12:00'} on ${profile.date} at UTC${Number(profile.offset) >= 0 ? '+' : ''}${Number(profile.offset)}`,
    `Coordinates: ${Number(profile.lat).toFixed(4)} N/S, ${Number(profile.lon).toFixed(4)} E/W`,
    `Place: ${profile.place || 'not set'}`,
    `Timezone rule: ${zone} (IANA timezone database through the browser Intl API)`,
    `House system: ${natal.houseSystem === 'whole' ? 'whole sign' : 'Placidus, with Porphyry fallback above the polar circle'}${natal.approx ? '; birth time unknown, cast for 12:00 local' : ''}`,
    `Delta T: ${deltaTSeconds(dateUTC).toFixed(1)} s`,
    `Ephemeris: ${ACCURACY.library.name} ${ACCURACY.library.version} (VSOP87 planetary series)`,
    `Zodiac: tropical, apparent geocentric ecliptic longitude of date`,
  ];
  if (natal.moonWindow && natal.moonWindow.ambiguous) {
    lines.push(`Moon sign window: could be ${natal.moonWindow.signs.map((i) => SIGNS[i].name).join(' or ')}`);
  }
  return lines.join('\n');
}

function birthUTC(profile) {
  const [y, m, d] = profile.date.split('-').map(Number);
  const [hh, mm] = (profile.time || '12:00').split(':').map(Number);
  return new Date(Date.UTC(y, m - 1, d, hh || 0, mm || 0) - profile.offset * 3600 * 1000);
}

/**
 * Offset in force *now* where the reader lives. Days follow the device's own
 * zone, so a chart cast in Lagos still turns over at London midnight; the birth
 * place is the fallback when the runtime cannot name a device zone.
 */
function dayOffsetFor(profile) {
  const zone = dayZone(profile);
  if (!zone.tz) return Number(profile.offset);
  const w = todayIn(zone.tz);
  return offsetForLocal(zone.tz, w.year, w.month, w.day, w.hour, w.minute);
}

function prettyBirth(profile) {
  const [y, m, d] = profile.date.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y} | ${profile.time} | ${fmtOffset(profile.offset)}`;
}

function ageAt(profile, now) {
  const [y, m, d] = profile.date.split('-').map(Number);
  let age = now.getFullYear() - y;
  if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) age -= 1;
  return age;
}

/* ------------------------------------------------------------------ */
/* compute                                                             */
/* ------------------------------------------------------------------ */
function compute() {
  const profile = state.profile;
  const dateUTC = birthUTC(profile);
  state.natal = buildNatalChart({
    name: profile.name,
    dateUTC,
    lat: Number(profile.lat),
    lon: Number(profile.lon),
    offset: Number(profile.offset),
    place: profile.place,
    houseSystem: profile.houseSystem || 'placidus',
  });
  // Everything that leans on the cusps is a guess when the birth time is one,
  // so the flag travels with the chart and the readers below honour it.
  state.natal.approx = !!profile.timeUnknown;
  /* With no birth time the Moon can cross a sign boundary inside the twelve
     hours either side of noon. Keep both signs so the page can say so. */
  state.natal.moonWindow = profile.timeUnknown
    ? moonSignWindow(dateUTC, 12, (ms) => Math.floor(positionsAt(new Date(ms), ['Moon']).Moon.lon / 30))
    : null;
  state.natal.conditions = Object.fromEntries(
    dignityReport(state.natal).rows.map((r) => [r.body, r]),
  );
  state.num = numerology({
    name: profile.name,
    dateUTC,
    offset: Number(profile.offset),
    currentDate: new Date(),
  });
  const liveOff = dayOffsetFor(profile);
  state.liveOffset = liveOff;
  state.dayZone = dayZone(profile);
  state.dashboardPages = null;
  state.vocation = null;
  state.sky = F.currentSky(state.natal, new Date(), liveOff, state.num);
  const today = localNow(liveOff);
  state.cursor = { y: today.getFullYear(), m: today.getMonth() };
  state.selectedIso = F.isoDay(today);
  state.month = null;
  state.events = null;
  state.nextMonth = null;
  state.journal = entriesFor(profile);
  // A recast invalidates any judged windows; keep the chosen activity, judge it again here.
  const baseElection = defaultElection(profile);
  state.election = state.election
    ? { ...baseElection, activity: state.election.activity, from: state.election.from, to: state.election.to }
    : baseElection;
  /* A new chart means the month and its place are no longer the same answer. */
  state.risk = null;
}

/* ------------------------------------------------------------------ */
/* header                                                              */
/* ------------------------------------------------------------------ */
function header() {
  const sky = state.sky;
  /* The chrome paints before the sky is computed, so the moon chip waits. */
  const phaseGlyph = sky ? moonDisc(sky.mp.angle, sky.mp.illumination) : '';
  return `
  <header class="topbar">
    <div class="topbar-inner">
      <a class="brand" href="#" data-view="today">
        <span class="brand-mark">
          <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor">
            <circle cx="12" cy="12" r="4.2" />
            <ellipse cx="12" cy="12" rx="10.5" ry="4" transform="rotate(-24 12 12)" />
            <circle cx="19.6" cy="7.6" r="1.1" fill="#a78bfa" stroke="none" />
          </svg>
        </span>
        <span class="brand-text">
          <span class="brand-name">COSMORYTH</span>
          <span class="brand-sub">Your Universe. Your Rhythm.</span>
        </span>
      </a>
      <nav class="tabs">
        ${[['today', 'Dashboard'], ['chart', 'Chart'], ['analysis', 'Analysis'], ['vocation', 'Money and work'], ['calendar', 'Calendar'], ['risk', 'Risk'], ['events', 'Sky events'], ['election', 'Best dates'], ['playbook', 'Playbook'], ['numerology', 'Numbers'], ['journal', 'Journal']]
          .map(([k, label]) => `<button class="tab ${state.view === k ? 'active' : ''}" data-view="${k}">${label}</button>`).join('')}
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
  </header>`;
}

/* ------------------------------------------------------------------ */
/* chart view                                                          */
/* ------------------------------------------------------------------ */
function chartNarrative(natal) {
  const approx = !!natal.approx;
  const sun = natal.placements.find((p) => p.body === 'Sun');
  const moon = natal.placements.find((p) => p.body === 'Moon');
  const ascSign = SIGNS[Math.floor(natal.asc / 30)];
  const ruler = natal.chartRuler;
  const rulerP = natal.placements.find((p) => p.body === ruler);
  const el = natal.balance.dominantElement;
  const mod = natal.balance.dominantModality;
  const inHouse = (p) => (approx ? '' : ` in the ${ordinal(p.house)} house`);
  return `${SIGNS[sun.sign].name} Sun${inHouse(sun)} is the engine: ${SIGNS[sun.sign].essence}. ` +
    `${SIGNS[moon.sign].name} Moon${approx ? '' : `, also in the ${ordinal(moon.house)},`} decides how that engine feels - ${SIGNS[moon.sign].moonMood}. ` +
    `With ${ascSign.name} rising${approx ? ' (approximate - cast for noon)' : ''}, the world meets you through ${ascSign.keyword}; your chart ruler is ${ruler} in ${SIGNS[rulerP.sign].name}${approx ? '' : ` (${ordinal(rulerP.house)} house)`}. ` +
    `The chart leans ${ELEMENT_TEXT[el]} and ${MODALITY_TEXT[mod]}.`;
}

/* Save the wheel as a PNG, drawn on the device. The file carries no name,
   date, time or place text, and because it is not a URL nothing is left in the
   address bar, in history or in a link preview. */
async function saveChartImage(button) {
  const status = document.getElementById('share-status');
  const label = button?.textContent || 'Save image';
  if (button) { button.disabled = true; button.textContent = 'Drawing...'; }

  try {
    const wheel = document.querySelector('.wheel-wrap svg');
    if (!wheel) throw new Error('no wheel on screen');
    const font = await symbolFontDataUrl().catch(() => '');
    const blob = await chartImageBlob(chartImageSvg(wheel.outerHTML, font));
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = chartImageName(state.profile);
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);

    if (status) {
      status.textContent = 'Image saved. It is the wheel only: no name, date or place is printed on it.';
      status.classList.remove('bad');
    }
    if (button) {
      button.textContent = 'Image saved';
      setTimeout(() => { if (button.isConnected) button.textContent = label; }, 2400);
    }
  } catch {
    if (status) {
      status.textContent = 'This browser could not draw the image. A screenshot of the wheel works just as well.';
      status.classList.add('bad');
    }
    if (button) button.textContent = label;
  } finally {
    if (button) button.disabled = false;
  }
}

function renderChart() {
  const natal = state.natal;
  const profile = state.profile;
  const sky = state.sky;
  const today = localNow(dayOffsetFor(profile));
  const birth = prettyBirth(profile);
  const sun = natal.placements.find((p) => p.body === 'Sun');
  const moon = natal.placements.find((p) => p.body === 'Moon');
  const ascSign = SIGNS[Math.floor(natal.asc / 30)];

  const balanceRows = [
    ...Object.entries(natal.balance.elements).map(([k, v]) => ({ name: k, v })),
    ...Object.entries(natal.balance.modalities).map(([k, v]) => ({ name: k, v })),
  ];
  const maxBal = Math.max(...balanceRows.map((r) => r.v), 1);

  const ascpects = natal.aspects
    .filter((a) => ['conjunction', 'opposition', 'trine', 'square', 'sextile'].includes(a.key))
    .slice(0, 18);

  const moonDay = sky.day;
  const phase = phaseFor(sky.mp.angle);

  return `
  <div class="chart-head">
    <div>
      <p class="eyebrow">Natal chart | tropical${natal.houseSystem === 'porphyry' ? ' | Porphyry fallback' : ''}${natal.approx ? ' | noon chart, angles approximate' : ''}</p>
      <h1 class="who">${esc(profile.name || 'Unnamed chart')}</h1>
      <div class="meta">${birth} | ${esc(profile.place || 'no place set')}</div>
      <div class="meta meta-2">${fmtLong(Number(profile.lat), 'N', 'S')} ${fmtLong(Number(profile.lon), 'E', 'W')} | age ${ageAt(profile, today)} | ${profile.houseSystem === 'whole' ? 'whole sign' : 'Placidus'} houses</div>
      ${state.shared ? '<p class="shared-note">Opened from a legacy share link. Its address carries the birth details, so treat the link like the chart itself. Your own saved chart stays on this device; casting a chart replaces it.</p>' : ''}
    </div>
    <div class="chart-side">
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
        ${profile.sample ? `<span class="sample-flag">Sample chart - enter your own data</span>` : ''}
        <button class="btn" data-save-image>Save image</button>
        <button class="btn" data-open-birth>Edit birth data</button>
      </div>
      <p class="share-status" id="share-status" role="status" aria-live="polite"></p>
    </div>
  </div>

  <div class="chart-layout">
    <div class="sec">
      <div class="card wheel-wrap">${renderWheel(natal)}</div>
      ${natal.approx ? '<p class="small muted wheel-note">Birth time unknown: the chart is cast for 12:00 local. The Ascendant, Midheaven and house cusps drawn here are approximate; the signs, degrees and aspects are not.</p>' : ''}

      <div class="card" style="margin-top:18px">
        <div class="card-head">
          <div class="card-title">Aspects in your chart<small>${natal.aspects.length} contacts | tighter orbs weigh heavier</small></div>
        </div>
        <div class="aspect-list">
          ${ascpects.map((a) => {
            const r = aspectReading(a.a, a.b, a);
            return `<div class="aspect-item" title="${esc(r.gift)} / ${esc(r.friction)}">
              <span class="g asp-glyph ${a.tone || 'adjust'}">${a.glyph}</span>
              <span class="t">${esc(bodyName(a.a))} ${esc(a.name.toLowerCase())} ${esc(bodyName(a.b))}</span>
              <span class="o">${a.orb.toFixed(1)}°</span>
            </div>`;
          }).join('') || '<p class="muted small">No major aspects within orb.</p>'}
        </div>
      </div>
    </div>

    <div class="sec">
      <div class="card" style="margin-bottom:18px">
        <p class="eyebrow">The signature</p>
        <div class="big-three">
          <div class="bt">
            <div class="lbl">Sun</div>
            <div class="val"><span class="gl">${SIGNS[sun.sign].glyph}</span> ${SIGNS[sun.sign].name}</div>
            <div class="sub">${degOf(sun.lon)} | ${ordinal(sun.house)} house</div>
          </div>
          <div class="bt">
            <div class="lbl">Moon</div>
            <div class="val"><span class="gl">${SIGNS[moon.sign].glyph}</span> ${SIGNS[moon.sign].name}</div>
            <div class="sub">${degOf(moon.lon)} | ${ordinal(moon.house)} house</div>
          </div>
          <div class="bt">
            <div class="lbl">Rising</div>
            <div class="val"><span class="gl">${ascSign.glyph}</span> ${ascSign.name}</div>
            <div class="sub">${degOf(natal.asc)}${natal.approx ? ' approximate' : ''} | ruler ${natal.chartRuler}</div>
          </div>
        </div>
        <p class="small" style="color:var(--body);font-family:var(--serif);font-size:16.5px;line-height:1.55">${chartNarrative(natal)}</p>
      </div>

      <div class="card" style="margin-bottom:18px">
        <div class="card-head">
          <div class="card-title">The Moon right now<small>live lunar status | your local time ${fmtOffset(dayOffsetFor(profile))}</small></div>
          <span class="pill ${moonDay.color === 'green' ? 'green' : moonDay.color === 'yellow' ? 'amber' : 'red'}">${moonDay.label} | ${moonDay.score}</span>
        </div>
        <div class="moon-card">
          <div class="moon-disc">${moonDisc(sky.mp.angle, sky.mp.illumination)}</div>
          <div>
            <div style="font-family:var(--serif);font-size:24px;line-height:1.15">${phase.name} in ${SIGNS[sky.moonSign].name}</div>
            <div class="small muted" style="margin-top:4px">${degOf(sky.trans.Moon.lon)}${sky.moonHouse ? ` | ${ordinal(sky.moonHouse)} house` : ''} | ${Math.round(sky.mp.illumination * 100)}% illuminated</div>
            <div class="small" style="margin-top:8px;color:var(--body)">${phase.reading}</div>
            ${state.natal.moonWindow && state.natal.moonWindow.ambiguous ? `<p class="small muted" style="margin-top:8px"><b>Birth time unknown:</b> across the twelve hours either side of noon the Moon moves through ${state.natal.moonWindow.signs.map((i) => SIGNS[i].name).join(' and ')}, so the Moon could be in either sign.</p>` : ''}
            <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:10px">
              ${sky.voc ? `<span class="pill red">Void of course</span>` : `<span class="pill green">Not void of course</span>`}
              <span class="pill">${sky.ingress ? `Enters ${SIGNS[sky.ingress.sign].name} ${formatLocal(sky.ingress.time, dayOffsetFor(profile))} your time (${formatUtc(sky.ingress.time)})` : ''}</span>
              ${sky.retro.length ? `<span class="pill violet">${sky.retro.length} retrograde</span>` : ''}
            </div>
            <div class="small muted" style="margin-top:8px">Computed for ${instantStamp(sky.computedAt)}.${sky.nextQuarter ? ` Next exact phase: ${sky.nextQuarter.name} ${formatUtc(sky.nextQuarter.at)} (${formatLocal(sky.nextQuarter.at, dayOffsetFor(profile))} your time).` : ''}</div>
          </div>
        </div>
        <div class="kv" style="margin-top:18px">
          <div class="item"><div class="k">Moon\'s guidance</div><div class="v">${phase.do[0]}.</div></div>
          <div class="item"><div class="k">Hold off on</div><div class="v">${phase.dont[0]}.</div></div>
          <div class="item"><div class="k">Next eclipse</div><div class="v">${sky.eclipse ? `${sky.eclipse.label} | ${sky.eclipse.local.getDate()} ${MONTHS_SHORT[sky.eclipse.local.getMonth()]}` : '-'}</div></div>
          <div class="item"><div class="k">Moon sign mood</div><div class="v">${SIGNS[sky.moonSign].moonMood}</div></div>
        </div>
      </div>

      <div class="card" style="margin-bottom:18px">
        <div class="card-head">
          <div class="card-title">Placements<small>twelve bodies | nodes | Part of Fortune</small></div>
        </div>
        <table class="placements">
          <thead><tr><th></th><th>Body</th><th>Position</th><th>House${natal.approx ? ' (approx)' : ''}</th><th>Note</th></tr></thead>
          <tbody>
            ${natal.placements.map((p) => {
              const dig = dignityOf(p.body, p.sign);
              return `<tr>
                <td class="glyph">${PLANETS[p.body].glyph}</td>
                <td>${esc(bodyName(p.body))}${p.retro ? '<span class="retro">Rx</span>' : ''}</td>
                <td class="deg">${degOf(p.lon)} ${SIGNS[p.sign].name}</td>
                <td class="deg">${natal.approx ? '~' : ''}${p.house}</td>
                <td>${dig ? `<span class="dignity">${dig}</span>` : `<span class="tiny muted">${PLANETS[p.body].keyword}</span>`}</td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>

      <details class="card chart-facts">
        <summary>Chart facts, copyable</summary>
        <pre id="chart-facts-text" class="chart-facts-text">${esc(chartFactsText(profile, natal))}</pre>
        <button type="button" class="btn ghost sm" data-copy-facts>Copy chart facts</button>
        <p class="share-status" id="facts-status" role="status" aria-live="polite"></p>
      </details>

      <div class="card">
        <div class="card-head"><div class="card-title">Balance<small>element and mode</small></div></div>
        ${balanceRows.map((r) => `
          <div class="balance-row">
            <span class="name">${r.name}</span>
            <span class="bar"><i style="width:${Math.round((r.v / maxBal) * 100)}%"></i></span>
            <span class="num">${r.v}</span>
          </div>`).join('')}
        <p class="small muted" style="margin-top:12px">${natal.balance.retroCount} natal retrogrades | ${ordinal(Math.floor(natal.birthMoon.angle / 45) + 1)} lunar phase at birth (${Math.round(natal.birthMoon.illumination * 100)}% lit)</p>
      </div>
    </div>
  </div>`;
}

/* ------------------------------------------------------------------ */
/* calendar view                                                       */
/* ------------------------------------------------------------------ */
function getMonth() {
  if (state.month) return state.month;
  const { y, m } = state.cursor;
  state.busy = true;
  state.month = monthFor(state.profile, state.natal, state.num, y, m);
  state.busy = false;
  return state.month;
}

function scoreRing(score, color) {
  const c = 2 * Math.PI * 34;
  const off = c * (1 - score / 100);
  const col = { green: '#58c993', yellow: '#e2b455', red: '#e06f6f' }[color];
  return `<svg class="score-ring" width="96" height="96" viewBox="0 0 96 96" aria-hidden="true">
    <circle class="ring-track" cx="48" cy="48" r="34" fill="none" stroke-width="4"/>
    <circle cx="48" cy="48" r="34" fill="none" stroke="${col}" stroke-width="4" stroke-linecap="round"
      stroke-dasharray="${c}" stroke-dashoffset="${off}" transform="rotate(-90 48 48)"/>
    <text class="ring-n" x="48" y="54" text-anchor="middle" font-size="25" font-family="Inter, sans-serif">${score}</text>
    <text class="ring-l" x="48" y="69" text-anchor="middle" font-size="6.5" letter-spacing="1.6" font-family="Inter,sans-serif">${color.toUpperCase()}</text>
  </svg>`;
}

function dayCell(day, iso, selected, todayIso, isCurrentMonth) {
  const cls = ['day', day.color];
  if (!isCurrentMonth) cls.push('out');
  if (iso === selected) cls.push('selected');
  if (iso === todayIso) cls.push('today');
  const badges = [];
  for (const b of day.badges.filter((x) => !x.label.startsWith('Moon enters')).slice(0, 2)) badges.push(`<span style="color:var(--amber)" title="${esc(b.label)}">${b.glyph}</span>`);
  if (day.eclipse) badges.push(`<span class="eclipse-mark" title="${esc(day.eclipse.label)}"></span>`);
  const retroShort = day.retro.filter((r) => ['Mercury', 'Venus', 'Mars'].includes(r)).map((r) => r.slice(0, 3));
  if (retroShort.length) badges.push(`<span title="${retroShort.join(', ')} retrograde" style="color:var(--gold)">Rx</span>`);
  const marked = state.journal[iso];
  if (marked) cls.push('journaled');
  return `<button class="${cls.join(' ')}" data-iso="${iso}" ${isCurrentMonth ? '' : 'disabled'} ${marked ? `title="marked in the journal: ${marked.verdict === 'played' ? 'played out' : 'did not play out'}"` : ''}>
    <span class="dhead">
      <span class="num">${day.date.getDate()}</span>
      <span class="moon" style="color:var(--el-${SIGNS[day.moon.sign].element})" title="Moon in ${SIGNS[day.moon.sign].name}">${SIGNS[day.moon.sign].glyph}</span>
    </span>
    <span class="dmid">
      <span class="score">${day.score}</span>
      <span class="state">${day.label}</span>
    </span>
    <span class="badges">${badges.join('')}</span>
    <span class="tops"></span>
  </button>`;
}

function renderDayDetail(day) {
  const hits = day.hits || [];
  const num = day.numerology;
  return `<div class="day-detail">
    <div>
      <div class="card">
        <div class="score-hero">
          ${scoreRing(day.score, day.color)}
          <div>
            <div class="hero-label">${DOW[day.date.getDay()]}, ${day.date.getDate()} ${MONTHS[day.date.getMonth()]}</div>
            <div class="hero-sub">${day.label} - ${day.sub}</div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:10px">
              <span class="pill">${SIGNS[day.moon.sign].glyph} Moon ${SIGNS[day.moon.sign].name} ${day.moon.deg.deg}°</span>
              <span class="pill">${ordinal(day.moon.house)} house</span>
              <span class="pill">${day.moon.phase}</span>
              <span class="pill">${Math.round(day.moon.illum * 100)}% lit</span>
              ${day.moon.vocPct > 0.05 ? `<span class="pill red">Void ${Math.round(day.moon.vocPct * 100)}%</span>` : ''}
            </div>
          </div>
        </div>
        <div style="margin-top:18px">
          ${day.reasons.map((r) => `<div class="reason">
            <span class="d ${r.delta > 0.2 ? 'pos' : r.delta < -0.2 ? 'neg' : 'zero'}">${r.delta > 0 ? '+' : ''}${r.delta.toFixed(1)}</span>
            <span>${esc(r.text)}</span>
          </div>`).join('')}
        </div>
        ${day.eclipse ? `<div class="notice" style="margin-top:16px">${day.eclipse.kind === 'solar' ? '☉' : '☾'} ${esc(day.eclipse.label)} at ${SIGNS[day.eclipse.sign].name} - a fated reset. Keep the day light and do not force an outcome.</div>` : ''}
        <div class="day-test">
          <button class="btn ghost sm" data-test-day="${day.iso}">Test ${day.date.getDate()} ${MONTHS_SHORT[day.date.getMonth()]} in Best dates</button>
          <span class="tiny muted">The colour ranks the whole day. The finder builds the chart of each moment inside it.</span>
        </div>
      </div>
      <div class="dodont" style="margin-top:14px">
        <div class="dd do">
          <h4>Do</h4>
          <ul>${day.do.map((d) => `<li>${esc(d)}</li>`).join('')}</ul>
        </div>
        <div class="dd dont">
          <h4>Don\'t</h4>
          <ul>${day.dont.map((d) => `<li>${esc(d)}</li>`).join('')}</ul>
        </div>
      </div>
    </div>

    <div>
      ${journalCard(day, state.journal[day.iso], day.iso <= F.isoDay(localNow(dayOffsetFor(state.profile))))}

      <div class="card" style="margin-top:14px">
        <div class="card-head"><div class="card-title">Personal transits<small>sky to your natal chart</small></div></div>
        ${hits.length ? hits.map((h) => `<div class="transit-row">
          <span>${PLANETS[h.transit]?.glyph ?? ''} ${h.transit} ${h.aspect.name.toLowerCase()} ${h.natalPoint}</span>
          <span class="tag ${h.aspect.tone}">${h.aspect.tone}</span>
          <span class="orb">${h.orb.toFixed(1)}°</span>
        </div>`).join('') : '<p class="small muted">No major contacts in tight orb - a quiet sky.</p>'}
      </div>

      <div class="card" style="margin-top:14px">
        <div class="card-head"><div class="card-title">Sky of the day<small>transiting aspects</small></div></div>
        ${(day.skyNotes || []).map((n) => `<div class="transit-row">
          <span>${esc(n.label)}</span><span class="tag ${n.tone}">${n.tone}</span><span class="orb">${n.orb.toFixed(1)}°</span>
        </div>`).join('') || '<p class="small muted">No major aspect is exact today.</p>'}
        ${num ? `<p class="small muted" style="margin-top:14px;padding-top:12px;border-top:1px solid var(--line-soft)">Personal day <b style="color:var(--gold-soft)">${num.personalDay}</b> - ${num.meaning.title}. ${num.meaning.essence}</p>` : ''}
      </div>
    </div>
  </div>`;
}

function riskPromoHtml() {
  const ent = entitlementsNow();
  const price = ent?.prices?.risk?.label || formatPrice(FEATURES.risk.amount);
  const key = chartKey(state.profile);
  const owned = unlocked('risk', key);
  return `<div class="card risk-promo" style="margin-top:18px">
    <div class="card-head">
      <div class="card-title">Risk calendar<small>month of days and hours at risk</small></div>
      <span class="pill gold">${esc(price)}</span>
    </div>
    <p class="small muted" style="margin:6px 0 10px">A month ranked for investment, lottery and lotto, casino play and sports bets, judged at your own place. One-time unlock; the rest of the app stays free.</p>
    <button class="btn ${owned ? 'ghost' : 'primary'} sm" data-view="risk">${owned ? 'Open risk calendar' : 'See the risk calendar'}</button>
  </div>`;
}

function renderCalendar() {
  const profile = state.profile;
  const { y, m } = state.cursor;
  const month = getMonth();
  const days = month.days;
  const offset = dayOffsetFor(profile);
  const firstDow = new Date(y, m, 1).getDay();
  const todayIso = F.isoDay(localNow(offset));
  if (!state.selectedIso || !state.selectedIso.startsWith(`${y}-${pad(m + 1)}`)) {
    state.selectedIso = days[Math.min(new Date().getDate() - 1, days.length - 1)].iso;
    if (!(`${y}-${pad(m + 1)}` === todayIso.slice(0, 7))) state.selectedIso = days[0].iso;
  }
  const selected = days.find((d) => d.iso === state.selectedIso) || days[0];
  const counts = { green: 0, yellow: 0, red: 0 };
  days.forEach((d) => counts[d.color]++);

  const best = days.slice().sort((a, b) => b.score - a.score)[0];
  const worst = days.slice().sort((a, b) => a.score - b.score)[0];
  if (!state.events) {
    setTimeout(() => {
      getEvents();
      if (state.view === 'calendar') render({ scroll: false });
    }, 80);
  }
  const monthEvents = (state.events || []).filter((e) => {
    const l = new Date(e.when.getTime() + offset * 3600000);
    return l.getMonth() === m && l.getFullYear() === y;
  });

  const cells = [];
  for (let i = 0; i < firstDow; i++) cells.push(`<div class="day blank" aria-hidden="true"></div>`);
  for (const d of days) cells.push(dayCell(d, d.iso, state.selectedIso, todayIso, true));
  while (cells.length % 7 !== 0) cells.push(`<div class="day blank" aria-hidden="true"></div>`);

  return `
  <p class="eyebrow">Cosmic calendar</p>
  <div class="cal-toolbar">
    <div class="cal-month">${MONTHS[m]} <span>${y}</span></div>
    <div class="nav-btns">
      <button class="icon-btn" data-action="prev" aria-label="Previous month"><</button>
      <button class="icon-btn" data-action="next" aria-label="Next month">></button>
      <button class="btn ghost sm" data-action="today" style="height:36px">Today</button>
    </div>
    <div class="legend">
      <span class="li"><i class="dot green"></i> Favorable ${counts.green}</span>
      <span class="li"><i class="dot amber"></i> Mixed ${counts.yellow}</span>
      <span class="li"><i class="dot red"></i> Challenging ${counts.red}</span>
    </div>
  </div>

  <div class="card" style="padding:16px">
    <div class="cal-grid">
      ${DOW.map((d) => `<div class="dow">${d.slice(0, 3)}</div>`).join('')}
      ${cells.join('')}
    </div>
    <p class="tiny muted" style="margin:12px 4px 0;line-height:1.7;max-width:980px">Each colour ranks the day against the rest of the month and blends the absolute sky weight: transits to your natal chart, lunar phase, sign and house, void-of-course hours, retrogrades, eclipses and your personal-day number. Favorable - attempt, ask, sign. Mixed - thin veil, proceed carefully. Challenging - protect and withhold.</p>
    <p class="cal-zone tiny muted">${esc(dayZoneNote(state.dayZone))}</p>
  </div>

  <div class="grid cols-3" style="margin-top:18px">
    <div class="card tight">
      <div class="tiny muted" style="letter-spacing:.18em;text-transform:uppercase">Best window</div>
      <div style="font-family:var(--serif);font-size:20px;margin-top:6px">${best.date.getDate()} ${MONTHS_SHORT[m]} | ${best.score}</div>
      <div class="small muted" style="margin-top:4px">${SIGNS[best.moon.sign].name} Moon - ${best.do[0]}.</div>
    </div>
    <div class="card tight">
      <div class="tiny muted" style="letter-spacing:.18em;text-transform:uppercase">Keep it small</div>
      <div style="font-family:var(--serif);font-size:20px;margin-top:6px">${worst.date.getDate()} ${MONTHS_SHORT[m]} | ${worst.score}</div>
      <div class="small muted" style="margin-top:4px">${worst.dont[0]}.</div>
    </div>
    <div class="card tight">
      <div class="tiny muted" style="letter-spacing:.18em;text-transform:uppercase">Retrograde now</div>
      <div style="font-family:var(--serif);font-size:20px;margin-top:6px">${state.sky.retro.length ? state.sky.retro.join(' | ') : 'None'}</div>
      <div class="small muted" style="margin-top:4px">${state.sky.retro.length ? 'Review, revise, repair - do not launch.' : 'Direct motion across the board: move.'}</div>
    </div>
  </div>

  ${riskPromoHtml()}

  ${subscribeCard()}

  ${monthEvents.length ? `<div class="card" style="margin-top:18px">
    <div class="card-head"><div class="card-title">Cosmic events this month</div><button class="btn ghost sm" data-view="events">All events</button></div>
    <div style="display:flex;gap:10px;flex-wrap:wrap">
      ${monthEvents.slice(0, 8).map((e) => `<span class="chip gold">${e.glyph} ${esc(e.label)} | ${new Date(e.when.getTime() + offset * 3600000).getUTCDate()}</span>`).join('')}
    </div>
  </div>` : ''}

  <div style="margin-top:26px">${renderDayDetail(selected)}</div>`;
}

/* ------------------------------------------------------------------ */
/* events view                                                         */
/* ------------------------------------------------------------------ */
function getEvents() {
  if (state.events) return state.events;
  const key = eventsKey(state.profile);
  if (eventsCache && eventsCache.key === key) {
    state.events = eventsCache.events;
    return state.events;
  }
  try {
    state.events = F.collectEvents(state.natal, new Date(), dayOffsetFor(state.profile), 12);
  } catch (err) {
    console.error('event computation failed', err);
    state.events = [];
  }
  eventsCache = { key, events: state.events };
  return state.events;
}

function eventDetailText(ev, natal) {
  const t = ev.positions || positionsAt(ev.when);
  const house = houseOf(t.Sun.lon, natal.cusps);
  if (ev.type === 'eclipse') {
    const lon = ev.kind === 'solar' ? t.Sun.lon : t.Moon.lon;
    return `${degOf(lon)} ${signNameOf(lon)} - the eclipse degree falls in your ${ordinal(houseOf(lon, natal.cusps))} house. The nodal axis is on your chart; read the house theme, not the drama.`;
  }
  if (ev.type === 'phase') {
    return `${degOf(t.Moon.lon)} ${signNameOf(t.Moon.lon)} | triggers your ${ordinal(houseOf(t.Moon.lon, natal.cusps))} house.`;
  }
  if (ev.type === 'station') {
    return `${ev.body} at ${degOf(t[ev.body].lon)} ${signNameOf(t[ev.body].lon)} | in your ${ordinal(houseOf(t[ev.body].lon, natal.cusps))} house.`;
  }
  if (ev.type === 'aspect') {
    const a = t[ev.bodyA], b = t[ev.bodyB];
    return `${ev.bodyA} in ${signNameOf(a.lon)} ${ev.aspect.name.toLowerCase()} ${ev.bodyB} in ${signNameOf(b.lon)} - exact. This is a sky-level signature that sets the tone for weeks.`;
  }
  if (ev.type === 'ingress') {
    return `${ev.body} crosses into ${SIGNS[ev.sign].name} - the themes of your ${ordinal(houseOf(ev.sign * 30, natal.cusps))} house change gear. Read an ingress as a season, not a day.`;
  }
  return '';
}

function renderEvents() {
  if (!state.events) {
    setTimeout(() => { getEvents(); render(); }, 40);
    return `<p class="eyebrow">Sky events</p>
      <div class="loading"><span class="spinner"></span><span>Reading twelve months of sky...</span></div>`;
  }
  const offset = dayOffsetFor(state.profile);
  const filters = [
    ['all', 'All'], ['eclipse', 'Eclipses'], ['phase', 'Lunations'],
    ['station', 'Retrogrades'], ['aspect', 'Major aspects'], ['ingress', 'Ingresses'],
  ];
  const list = state.events.filter((e) => state.eventFilter === 'all' || e.type === state.eventFilter);
  let lastMonth = null;
  const rows = [];
  for (const ev of list) {
    const local = new Date(ev.when.getTime() + offset * 3600000);
    const monthKey = `${local.getUTCFullYear()}-${local.getUTCMonth()}`;
    if (monthKey !== lastMonth) {
      rows.push(`<div class="eyebrow" style="margin-top:26px">${MONTHS[local.getUTCMonth()]} ${local.getUTCFullYear()}</div>`);
      lastMonth = monthKey;
    }
    rows.push(`<div class="event ${ev.severity === 'major' ? 'major' : ''}">
      <div class="when"><b>${local.getUTCDate()}</b>${MONTHS_SHORT[local.getUTCMonth()]} ${local.getUTCFullYear()}</div>
      <div class="medal">${ev.glyph || ''}</div>
      <div>
        <div class="title">${esc(ev.label)}</div>
        <div class="detail">${esc(eventDetailText(ev, state.natal))}</div>
        ${ev.hits?.length ? `<div class="personal">
          ${ev.hits.map((h) => `<span class="chip">${PLANETS[h.transit]?.glyph ?? ''} ${h.transit} ${h.aspect.name.toLowerCase()} your ${h.natalPoint}</span>`).join('')}
        </div>` : ''}
        <div class="dd-inline">
          <div class="do"><div class="h">Do</div><ul>${ev.guidance.dos.map((d) => `<li>${esc(d)}</li>`).join('')}</ul></div>
          <div class="dont"><div class="h">Don\'t</div><ul>${ev.guidance.donts.map((d) => `<li>${esc(d)}</li>`).join('')}</ul></div>
        </div>
      </div>
    </div>`);
  }

  return `
    <p class="eyebrow">Sky events | next twelve months</p>
    <h1 style="margin-bottom:8px">What the sky is about to do</h1>
    <p class="muted" style="max-width:720px;margin-bottom:22px">Every station, eclipse, lunation and exact outer-planet aspect for the coming year, read against your own chart. Dates are shown in your day timezone (${fmtOffset(offset)}${state.dayZone?.tz ? `, ${esc(state.dayZone.tz)}` : ''}).</p>
    <div class="filter-row">
      ${filters.map(([k, label]) => `<button class="filter ${state.eventFilter === k ? 'active' : ''}" data-filter="${k}">${label}</button>`).join('')}
    </div>
    <div class="card" style="padding:8px 22px 22px">${rows.join('')}</div>`;
}

/* ------------------------------------------------------------------ */
/* playbook                                                            */
/* ------------------------------------------------------------------ */
function renderPlaybook() {
  const { rules, placements, aspects } = buildPlaybook(state.natal, state.sky);

  const cards = placements.map((p) => `<div class="pb-card">
      <div class="top">
        <div class="g">${p.glyph}</div>
        <div>
          <div class="nm">${esc(p.name)} in ${p.signName}</div>
          <div class="pos">${p.pos}</div>
        </div>
      </div>
      <div class="read">${p.reading}</div>
      <div class="line">${p.gift}</div>
      ${p.now.length ? `<div class="personal" style="margin-top:0">
        ${p.now.map((n) => `<span class="chip gold">now: ${esc(n)}</span>`).join('')}
      </div>` : ''}
      <div class="pb-mini">
        <div class="do"><div class="h">Do</div><ul>${p.do.map((d) => `<li>${esc(d)}</li>`).join('')}</ul></div>
        <div class="dont"><div class="h">Don\'t</div><ul>${p.dont.map((d) => `<li>${esc(d)}</li>`).join('')}</ul></div>
      </div>
    </div>`).join('');

  const aspectCards = aspects.map((a) => `<div class="pb-card">
        <div class="top">
          <div class="g asp-glyph ${a.tone || 'adjust'}">${a.glyph}</div>
          <div><div class="nm">${esc(a.name)}</div>
          <div class="pos">${a.orb}</div></div>
        </div>
        <div class="read">${esc(a.line)} <span class="muted">Gift: ${esc(a.gift)}. Cost: ${esc(a.friction)}.</span></div>
        <div class="pb-mini">
          <div class="do"><div class="h">Do</div><ul><li>${esc(a.do)}</li></ul></div>
          <div class="dont"><div class="h">Don\'t</div><ul><li>${esc(a.dont)}</li></ul></div>
        </div>
      </div>`).join('');

  return `
    <p class="eyebrow">Cosmic playbook</p>
    <h1 style="margin-bottom:8px">Your operating manual</h1>
    <p class="muted" style="max-width:720px;margin-bottom:16px">Every placement and every alignment in your chart, with what to do and what to leave alone while it is being triggered.</p>

    <div style="display:flex;gap:12px;flex-wrap:wrap;align-items:center;margin-bottom:22px">
      <button type="button" class="btn primary" data-playbook-pdf>Download PDF</button>
      <span class="small muted">A4, ready to send to a client.</span>
    </div>

    <div class="card" style="margin-bottom:22px">
      <div class="card-head"><div class="card-title">Five rules that hold<small>derived from the chart, not the newspaper</small></div></div>
      <ul style="margin:0;padding-left:18px;display:grid;gap:8px">
        ${rules.map((r) => `<li style="font-size:13px;color:var(--body)">${esc(r)}</li>`).join('')}
      </ul>
    </div>

    <h2 style="margin-bottom:14px">Placements</h2>
    <div class="pb-grid" style="margin-bottom:34px">${cards}</div>

    <h2 style="margin-bottom:14px">Your aspects</h2>
    <div class="pb-grid">${aspectCards}</div>`;
}

/* ------------------------------------------------------------------ */
/* numerology                                                          */
/* ------------------------------------------------------------------ */
function renderNumerology() {
  const num = state.num;
  const profile = state.profile;
  const offset = dayOffsetFor(profile);
  const today = localNow(offset);
  const cycle = cycleNine(num.personalYear);

  const month = getMonth();
  const nextMonthDate = new Date(today.getFullYear(), today.getMonth() + 1, 1);
  if (!state.nextMonth
    || state.nextMonth.month !== nextMonthDate.getMonth()
    || state.nextMonth.year !== nextMonthDate.getFullYear()) {
    state.nextMonth = {
      month: nextMonthDate.getMonth(),
      year: nextMonthDate.getFullYear(),
      data: monthFor(profile, state.natal, num, nextMonthDate.getFullYear(), nextMonthDate.getMonth()),
    };
  }
  const map = new Map();
  month.days.forEach((d) => map.set(d.iso, d));
  state.nextMonth.data.days.forEach((d) => map.set(d.iso, d));

  const strip = [];
  for (let i = 0; i < 9; i++) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + i, 12);
    const iso = F.isoDay(d);
    const info = map.get(iso);
    const pd = numerologyForDay(num, d);
    strip.push({ d, iso, info, pd });
  }

  const cards = [
    ['Life path', num.lifePath, num.meanings.lifePath],
    ['Expression', num.expression, num.meanings.expression],
    ['Soul urge', num.soul, num.meanings.soul],
    ['Personality', num.personality, num.meanings.personality],
    ['Birth day', num.birthday, num.meanings.birthday],
  ];

  return `
    <p class="eyebrow">Numerology | Pythagoras</p>
    <h1 style="margin-bottom:8px">The numbers underneath</h1>
    <p class="muted" style="max-width:720px;margin-bottom:22px">Calculated from the name and birth date on file, then read alongside the calendar. The personal day number is one weighted component of each daily score, listed with the others under the score.</p>

    <div class="num-grid" style="margin-bottom:26px">
      ${cards.map(([label, n, m]) => `<div class="num-card">
        <div class="n">${n ?? '-'}</div>
        <div class="t">${label}</div>
        <div class="s">${m ? m.title : '-'}</div>
      </div>`).join('')}
    </div>

    <div class="two-col" style="margin-bottom:26px">
      <div class="card">
        <div class="card-head"><div class="card-title">The cycle you are in<small>personal year ${num.personalYear}</small></div></div>
        <p style="font-family:var(--serif);font-size:19px;line-height:1.55">${cycle}</p>
        <p class="small muted" style="margin-top:12px">${cap(num.meanings.lifePath.essence)}</p>
        <div class="pill" style="margin-top:16px">Personal month ${num.personalMonth}</div>
      </div>
      <div class="card">
        <div class="card-head"><div class="card-title">Today<small>personal day ${num.personalDay}</small></div>
          <span class="pill gold" style="color:var(--gold-soft)">${NUMBERS[num.personalDay].title}</span></div>
        <p style="font-family:var(--serif);font-size:19px;line-height:1.55">${cap(NUMBERS[num.personalDay].essence)}</p>
        <div class="dodont" style="margin-top:14px;grid-template-columns:1fr 1fr">
          <div class="dd do"><h4>Do</h4><ul>${NUMBERS[num.personalDay].do.map((d) => `<li>${esc(d)}</li>`).join('')}</ul></div>
          <div class="dd dont"><h4>Don\'t</h4><ul>${NUMBERS[num.personalDay].dont.map((d) => `<li>${esc(d)}</li>`).join('')}</ul></div>
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-head"><div class="card-title">The next nine days<small>personal day and astrology colour</small></div></div>
      <div class="nine-strip">
        ${strip.map((s) => `<div class="cell ${s.info ? s.info.color : ''}">
          <div class="d">${s.d.getDate()} ${MONTHS_SHORT[s.d.getMonth()]}</div>
          <div class="n">${s.pd.personalDay}</div>
          <div class="k">${s.pd.meaning.title.split(' ').slice(-1)[0]}</div>
        </div>`).join('')}
      </div>
      <p class="small muted" style="margin-top:12px">Numbers 1, 3, 5, 6, 9 and the master numbers lean forward; 4, 7 and 8 ask for structure and patience. The astrology colour always outranks the number.</p>
    </div>`;
}

/* ------------------------------------------------------------------ */
/* journal view                                                        */
/* ------------------------------------------------------------------ */
function renderJournal() {
  return journalView(state.profile, state.journal);
}

/* ------------------------------------------------------------------ */
/* birth modal                                                         */
/* ------------------------------------------------------------------ */

function wireBirthPlace(root) {
  const search = root.querySelector('#f-place-search');
  const results = root.querySelector('#place-results');
  const chosen = root.querySelector('#place-chosen');
  const placeField = root.querySelector('#f-place');
  const latField = root.querySelector('#f-lat');
  const lonField = root.querySelector('#f-lon');
  const offField = root.querySelector('#f-offset');
  const tzField = root.querySelector('#f-timezone');
  const dateField = root.querySelector('#f-date');
  const timeField = root.querySelector('#f-time');
  const manual = root.querySelector('#manual-place');
  const unknownField = root.querySelector('#f-unknown');

  /* An unknown birth time is cast at local noon: the clock field is frozen so
     the two cannot disagree. */
  function syncUnknown() {
    const on = unknownField.checked;
    if (on) timeField.value = '12:00';
    timeField.disabled = on;
    paint();
  }
  const form = root.querySelector('#birth-form');
  /* Coordinates typed by hand are as good as a looked-up place, so the form
     remembers that they were entered when the place lookup is unreachable or
     the city simply is not in the geocoder. */
  const manualEntry = () => form.dataset.manual === '1';
  const hasCoords = () => latField.value.trim() !== '' && lonField.value.trim() !== ''
    && Number.isFinite(Number(latField.value)) && Number.isFinite(Number(lonField.value));

  let items = [];
  let timer = null;
  let controller = null;

  const birthParts = () => {
    const [y, m, d] = (dateField.value || '').split('-').map(Number);
    const [hh, mm] = (timeField.value || '12:00').split(':').map(Number);
    return { y, m, d, hh: hh || 0, mm: mm || 0 };
  };

  /** Offset in force at the birth wall-clock time, from the place's own timezone. */
  function resolved() {
    const tz = tzField.value;
    if (!tz || !isValidZone(tz)) return null;
    const { y, m, d, hh, mm } = birthParts();
    if (!y || !m || !d) return null;
    try {
      const hours = offsetForLocal(tz, y, m, d, hh, mm);
      const instant = new Date(Date.UTC(y, m - 1, d, hh, mm) - hours * 3600000);
      return { hours, abbr: zoneAbbr(tz, instant) };
    } catch { return null; }
  }

  function paint() {
    const label = placeField.value.trim();
    const coords = `${fmtLong(Number(latField.value), 'N', 'S')} ${fmtLong(Number(lonField.value), 'E', 'W')}`;
    if (!label) {
      const typed = search.value.trim();
      chosen.innerHTML = manualEntry() && hasCoords()
        ? `<span class="place-ok">${esc(typed || 'Coordinates entered by hand')}</span><span class="place-meta">${coords} | ${fmtOffset(Number(offField.value) || 0)} entered by hand</span>`
        : '<span class="place-meta">Search for the city you were born in, or enter the coordinates below.</span>';
      return;
    }
    const r = resolved();
    if (r) {
      offField.value = String(Number(r.hours.toFixed(4)));
      chosen.innerHTML = `<span class="place-ok">${esc(label)}</span><span class="place-meta">${coords} | ${fmtOffset(r.hours)}${r.abbr ? ` ${esc(r.abbr)}` : ''} at birth</span><button type="button" class="linkish" data-clear-place>change</button>`;
    } else if (tzField.value && isValidZone(tzField.value)) {
      /* A place was picked but the birth date is still missing, so there is no
         instant to resolve the zone's offset for. Say that, rather than pass
         the stale offset off as something typed by hand. */
      chosen.innerHTML = `<span class="place-ok">${esc(label)}</span><span class="place-meta">${coords} | ${esc(tzField.value)} | offset resolves once the birth date is entered</span><button type="button" class="linkish" data-clear-place>change</button>`;
    } else {
      chosen.innerHTML = `<span class="place-ok">${esc(label)}</span><span class="place-meta">${coords} | ${fmtOffset(Number(offField.value) || 0)} entered by hand</span><button type="button" class="linkish" data-clear-place>change</button>`;
    }
  }

  function closeList() {
    results.classList.remove('open');
    results.innerHTML = '';
    search.setAttribute('aria-expanded', 'false');
    items = [];
  }

  function choose(place) {
    if (!place) return;
    form.dataset.manual = '0';
    placeField.value = place.label;
    latField.value = String(place.lat);
    lonField.value = String(place.lon);
    tzField.value = place.timezone;
    search.value = '';
    closeList();
    paint();
  }

  async function lookup(q) {
    controller?.abort();
    controller = new AbortController();
    results.innerHTML = '<div class="place-empty">Looking...</div>';
    results.classList.add('open');
    search.setAttribute('aria-expanded', 'true');
    try {
      items = await searchPlaces(q, { signal: controller.signal });
      if (!items.length) {
        results.innerHTML = '<div class="place-empty">No match. Try adding the country.</div>';
        return;
      }
      results.innerHTML = items.map((r, i) => `<button type="button" class="place-item" data-i="${i}" role="option">${esc(r.name)}<span>${esc(placeMeta(r))}</span></button>`).join('');
    } catch (err) {
      if (err.name === 'AbortError') return;
      results.innerHTML = '<div class="place-empty">Place lookup is unreachable - enter the coordinates below.</div>';
      manual.open = true;
    }
  }

  search.addEventListener('input', () => {
    clearTimeout(timer);
    const q = search.value.trim();
    if (q.length < 2) { closeList(); return; }
    timer = setTimeout(() => lookup(q), 240);
  });

  search.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { closeList(); return; }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (items[0]) choose(items[0]);
    }
  });

  // Keep focus in the input while a result is clicked.
  results.addEventListener('mousedown', (e) => e.preventDefault());
  results.addEventListener('click', (e) => {
    const hit = e.target.closest('[data-i]');
    if (hit) choose(items[Number(hit.dataset.i)]);
  });
  search.addEventListener('blur', () => closeList());

  chosen.addEventListener('click', (e) => {
    if (!e.target.closest('[data-clear-place]')) return;
    placeField.value = '';
    // The place is gone, so its timezone must not survive it.
    tzField.value = '';
    search.value = '';
    search.focus();
    paint();
  });

  // Editing coordinates or the offset by hand detaches the place's timezone and
  // makes the chart cast from those numbers instead of a looked-up place.
  for (const field of [latField, lonField, offField]) {
    field.addEventListener('input', () => {
      tzField.value = '';
      form.dataset.manual = '1';
      // Moving the coordinates detaches them from the picked place, but a
      // corrected UTC offset is still the same city, so keep its name.
      if (field !== offField) placeField.value = '';
      paint();
    });
  }
  for (const field of [dateField, timeField]) field.addEventListener('input', paint);
  unknownField.addEventListener('change', syncUnknown);

  paint();
  syncUnknown();
}

function openBirthModal() {
  /* A first visit holds only the sample chart, so the form starts empty: the
     reader should not be offered Alex Rivera's details as their own. */
  const p = state.profile.sample
    ? { ...state.profile, name: '', date: '', time: '', offset: '', lat: '', lon: '', place: '', timezone: '' }
    : state.profile;
  openModal(`
  <div class="modal-back" data-close-modal>
    <div class="modal">
      <p class="eyebrow">Birth data</p>
      <h2 style="margin-bottom:6px">The exact moment matters</h2>
      <p class="small muted" style="margin-bottom:20px">Time and place set the Ascendant, the Midheaven and the house cusps. Without them, the wheel is only approximate.</p>
      <form id="birth-form" novalidate>
        <div class="form-grid">
          <div class="field" style="grid-column:1/-1">
            <label for="f-name">Full name (for numerology)</label>
            <input id="f-name" name="name" value="${esc(p.name)}" autocomplete="name" />
          </div>
          <div class="field">
            <label for="f-date">Birth date</label>
            <input id="f-date" name="date" type="date" value="${esc(p.date)}" required />
          </div>
          <div class="field">
            <label for="f-time">Birth time (local)</label>
            <input id="f-time" name="time" type="time" value="${esc(p.time)}" required />
            <span class="hint">Clock time at the birthplace</span>
          </div>
          <div class="field" style="grid-column:1/-1">
            <label class="check" for="f-unknown">
              <input type="checkbox" id="f-unknown" name="timeUnknown" ${p.timeUnknown ? 'checked' : ''} />
              <span>I don't know my birth time</span>
            </label>
            <span class="hint">Cast for 12:00 local. Signs, aspects and the calendar stay accurate; the Ascendant, houses, Moon house and the election windows are marked approximate or left out.</span>
          </div>
          <div class="field" style="grid-column:1/-1">
            <label for="f-place-search">Birth place</label>
            <div class="place-picker">
              <input id="f-place-search" type="text" autocomplete="off" spellcheck="false" role="combobox"
                aria-expanded="false" aria-controls="place-results" aria-autocomplete="list"
                placeholder="Start typing a city..." />
              <div class="place-results" id="place-results" role="listbox" aria-label="Place results"></div>
            </div>
            <div class="place-chosen" id="place-chosen" aria-live="polite"></div>
            <input type="hidden" name="place" id="f-place" value="${esc(p.place || '')}" />
            <span class="hint">We look up that place\'s timezone and work out whether daylight saving was in force at your birth.</span>
          </div>
          <details class="manual" id="manual-place">
            <summary>Coordinates or timezone wrong?</summary>
            <div class="form-grid" style="grid-template-columns:1fr 1fr 1fr">
              <div class="field">
                <label for="f-lat">Latitude</label>
                <input id="f-lat" name="lat" type="number" step="any" min="-89.9" max="89.9" value="${p.lat}" required />
                <span class="hint">North positive</span>
              </div>
              <div class="field">
                <label for="f-lon">Longitude</label>
                <input id="f-lon" name="lon" type="number" step="any" min="-180" max="180" value="${p.lon}" required />
                <span class="hint">East positive</span>
              </div>
              <div class="field">
                <label for="f-offset">UTC offset</label>
                <input id="f-offset" name="offset" type="number" step="any" min="-12" max="14" value="${p.offset}" required />
                <span class="hint">Hours east of UTC</span>
              </div>
            </div>
          </details>
          <input type="hidden" name="timezone" id="f-timezone" value="${esc(p.timezone || '')}" />
          <div class="field">
            <label for="f-house">House system</label>
            <select id="f-house" name="houseSystem">
              <option value="placidus" ${p.houseSystem === 'placidus' ? 'selected' : ''}>Placidus (default)</option>
              <option value="whole" ${p.houseSystem === 'whole' ? 'selected' : ''}>Whole sign</option>
            </select>
          </div>
        </div>
        <div class="modal-actions">
          <button type="button" class="btn ghost" data-close-modal>Cancel</button>
          <button type="submit" class="btn primary">Cast the chart</button>
        </div>
      </form>
    </div>
  </div>`, { label: 'Birth data' });

  const root = document.getElementById('modal-root');
  wireBirthPlace(root);

  root.querySelector('#birth-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const looked = String(fd.get('place') || '').trim();
    const typed = root.querySelector('#f-place-search').value.trim();
    const hand = e.target.dataset.manual === '1';
    const place = looked || (hand ? (typed ? `${typed} (by hand)` : 'Coordinates entered by hand') : '');
    if (!place) {
      root.querySelector('#place-chosen').innerHTML = '<span class="place-err">Pick your birth place from the list, or enter its coordinates by hand - the houses depend on them.</span>';
      root.querySelector('#manual-place').open = true;
      root.querySelector('#f-place-search').focus();
      return;
    }
    // The manual fields sit inside a closed details block, where the browser
    // cannot show its own validation bubble - so check them here and say so.
    const date = String(fd.get('date') || '').trim();
    const unknown = root.querySelector('#f-unknown').checked;
    const time = unknown ? '12:00' : String(fd.get('time') || '').trim();
    // An empty number field reads as 0 through Number(), which would place the
    // chart on the equator, so reject blanks before converting.
    const num = (key) => {
      const raw = String(fd.get(key) ?? '').trim();
      return raw === '' ? NaN : Number(raw);
    };
    const lat = num('lat');
    const lon = num('lon');
    const off = num('offset');
    const missing = [];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) missing.push('a birth date');
    if (!unknown && !/^\d{2}:\d{2}/.test(time)) missing.push('a birth time');
    if (!Number.isFinite(lat) || Math.abs(lat) > 89.9) missing.push('a latitude between -89.9 and 89.9');
    if (!Number.isFinite(lon) || Math.abs(lon) > 180) missing.push('a longitude between -180 and 180');
    if (!Number.isFinite(off) || Math.abs(off) > 14) missing.push('a UTC offset between -14 and +14');
    if (missing.length) {
      root.querySelector('#place-chosen').innerHTML = `<span class="place-err">Check the birth details - we still need ${esc(missing.join(', '))}.</span>`;
      root.querySelector('#manual-place').open = true;
      return;
    }
    castProfile({
      name: String(fd.get('name') || '').trim() || 'Unnamed',
      date,
      time,
      offset: off,
      lat,
      lon,
      timezone: String(fd.get('timezone') || ''),
      place,
      houseSystem: String(fd.get('houseSystem')),
      timeUnknown: unknown,
      sample: false,
    });
  });
}

/**
 * Save edited birth data and rebuild the app.
 * The modal closes and the loader paints before any ephemeris work, so the click
 * is acknowledged in one frame instead of freezing for a few hundred milliseconds.
 */
function castProfile(next) {
  const changed = profileSig(next) !== profileSig(state.profile);
  state.profile = next;
  state.shared = false;
  saveProfile();
  closeModal();
  state.nextMonth = null;
  // A cast - first or re-cast - always lands on the personal dashboard.
  state.view = 'today';
  state.dbPage = 0;
  replacePageHash(0);
  if (!changed) {
    render({ scroll: false });
    return;
  }
  state.casting = { name: next.name };
  render({ scroll: false });
  setTimeout(() => {
    compute();
    state.casting = null;
    render({ scroll: false });
  }, 16);
}

/** A short message in the shared modal, with one way out. */
function inform(title, message) {
  openModal(`<div class="modal-back" data-close-modal>
    <div class="modal">
      <p class="eyebrow">Account</p>
      <h2 style="margin-bottom:10px">${esc(title)}</h2>
      <p class="small muted" style="margin-bottom:18px">${esc(message)}</p>
      <div class="modal-actions"><button type="button" class="btn primary" data-close-modal>Close</button></div>
    </div>
  </div>`);
}

/* ------------------------------------------------------------------ */
/* deferred views                                                      */
/* ------------------------------------------------------------------ */
/* The dashboard is the landing page, so the two view engines it never shows
   are fetched when their tab is opened instead of holding up the first paint. */
const lazyView = {
  analysis: () => import('./ui/analysis.js'),
  vocation: () => import('./ui/vocation.js'),
  election: () => import('./ui/election.js'),
  risk: () => import('./ui/risk.js'),
};
const lazyState = new Map(); // view -> module, or 'loading'

/** True once the module is in memory; starts the fetch when it is not. */
function viewReady(view) {
  const loader = lazyView[view];
  if (!loader) return true;
  const state_ = lazyState.get(view);
  if (state_ && state_ !== 'loading') return true;
  if (state_ === 'loading') return false;
  lazyState.set(view, 'loading');
  loader().then((mod) => {
    lazyState.set(view, mod);
    if (state.view === view) render({ scroll: false });
  }).catch(() => lazyState.delete(view));
  return false;
}

/* ------------------------------------------------------------------ */
/* render                                                              */
/* ------------------------------------------------------------------ */
/* These three views are the paid ones. The Worker decides who owns them; this
   map only decides which page to draw instead. */
const GATED = { analysis: 'analysis', vocation: 'vocation', election: 'election', risk: 'risk' };

function render({ scroll = true } = {}) {
  const app = document.getElementById('app');
  if (state.casting || state.booting) {
    const who = state.casting?.name ?? state.profile.name;
    app.innerHTML = header() + `<main>
      <div class="loading" role="status" aria-live="polite">
        <span class="spinner"></span>
        <span>Casting the chart${who ? ` for ${esc(who)}` : ''}...</span>
      </div>
    </main>`;
    window.scrollTo(0, 0);
    return;
  }
  const gate = GATED[state.view];
  const key = chartKey(state.profile);
  /* The Worker answers whether this account owns this view; the page only draws
     it once that answer is yes. While the check is in flight, show neither the
     view nor the paywall. */
  const ownership = gate ? ownershipState(gate, key, () => render({ scroll: false })) : 'owned';
  if (gate && ownership === 'checking') {
    app.innerHTML = header() + `<main>
      <div class="loading" role="status" aria-live="polite">
        <span class="spinner"></span>
        <span>Checking your account...</span>
      </div>
    </main>`;
    return;
  }
  const locked = !!gate && ownership !== 'owned';
  if (!locked && !viewReady(state.view)) {
    app.innerHTML = header() + `<main>
      <div class="loading" role="status" aria-live="polite">
        <span class="spinner"></span>
        <span>Opening ${esc(state.view)}...</span>
      </div>
    </main>`;
    window.scrollTo(0, scroll ? 0 : window.scrollY);
    return;
  }
  state.journal = entriesFor(state.profile);
  const body = locked ? () => paywall(gate, key) : {
    today: () => dashboardView(state, { onUpdate: () => render({ scroll: false }) }),
    chart: renderChart,
    analysis: () => lazyState.get('analysis').analysisView(state.natal, state.sky, state.analysis),
    vocation: () => lazyState.get('vocation').vocationView(state),
    calendar: renderCalendar,
    events: renderEvents,
    election: () => lazyState.get('election').electionView(state),
    risk: () => lazyState.get('risk').riskView(state),
    playbook: renderPlaybook,
    numerology: renderNumerology,
    journal: renderJournal,
    settings: () => settingsView({ theme: themeChoice() }),
  }[state.view];

  const y = window.scrollY;
  app.innerHTML = header() + `<main>${body()}</main>
  <footer class="foot">
    <span>COSMORYTH | natal intelligence</span>
    <span>Tropical zodiac | apparent geocentric longitudes | Placidus houses with automatic Porphyry fallback above the polar circle | Chiron from JPL SBDB orbital elements | Lilith as the mean lunar apogee | lunar nodes as the mean node | Part of Fortune by day/night sect | electional windows judged from the event chart at the chosen place, with whole-sign houses from its Ascendant | eclipses and lunations computed, not copied.</span>
    <span>A timing tool, not a verdict. Nothing here overrides your own judgement.</span>
  </footer>`;
  const electionForm = app.querySelector('#el-form');
  if (electionForm && lazyState.get('election')) lazyState.get('election').wireElection(app, { state, onChange: () => render({ scroll: false }) });
  const riskRoot = app.querySelector('#risk-view');
  if (riskRoot && lazyState.get('risk')) lazyState.get('risk').wireRisk(riskRoot, { state, onChange: () => render({ scroll: false }) });
  const subCard = app.querySelector('#subscribe');
  if (subCard) gateSubscribe(subCard);
  const subForm = app.querySelector('#subscribe-form');
  if (subForm) wireSubscribe(subForm, () => state.profile);
  const journalCardEl = app.querySelector('#journal-card');
  if (journalCardEl) wireJournal(journalCardEl, { profile: state.profile, onChange: () => render({ scroll: false }) });
  const journalViewEl = app.querySelector('#journal-view');
  if (journalViewEl) wireJournalView(journalViewEl, { profile: state.profile, onChange: () => render({ scroll: false }) });
  const settingsEl = app.querySelector('#settings-view');
  if (settingsEl) wireSettings(settingsEl, {
    setTheme,
    getProfile: () => state.profile,
    refresh: async () => { await loadEntitlements(true); render({ scroll: false }); },
  });
  const paywallEl = app.querySelector('.paywall');
  if (paywallEl) wirePaywall(paywallEl, key, () => render({ scroll: false }));
  const ownerTransfers = app.querySelector('[data-owner-transfers]');
  if (ownerTransfers) ownerTransfers.addEventListener('click', () => {
    ownerTransfers.closest('details')?.removeAttribute('open');
    openTransferQueue();
  });
  const ownerSecurity = app.querySelector('[data-owner-security]');
  if (ownerSecurity) ownerSecurity.addEventListener('click', () => {
    ownerSecurity.closest('details')?.removeAttribute('open');
    openSecurityPanel();
  });
  /* The right to take your data with you, and the right to have it removed,
     both from the account menu rather than by writing to the owner. */
  const accountDelete = app.querySelector('[data-account-delete]');
  if (accountDelete) accountDelete.addEventListener('click', async () => {
    const yes = window.confirm(
      'Delete your Cosmoryth account?\n\n'
      + 'This removes the account, every session, your digest subscription and every unlock. '
      + 'It also clears the chart and journal stored in this browser. This cannot be undone.',
    );
    if (!yes) return;
    const status = app.querySelector('[data-account-status]');
    accountDelete.disabled = true;
    if (status) status.textContent = 'Deleting...';
    try {
      const res = await fetch('/api/me/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Deletion failed.');

      /* The account is gone on the server, so this device's own copy goes too:
         the journal for this chart and the saved birth profile. */
      clearAll(state.profile);
      try { localStorage.removeItem(STORE); } catch (e) { /* storage blocked */ }
      state.profile = { ...DEFAULT_PROFILE };
      state.shared = false;
      state.journal = {};
      await loadEntitlements(true);
      compute();
      render({ scroll: false });
      inform('Your account is deleted', 'You are signed out. This browser shows the sample chart now, and the chart and journal that were saved here are gone.');
    } catch (err) {
      if (status) status.textContent = err.message;
      accountDelete.disabled = false;
    }
  });
  const pdfBtn = app.querySelector('[data-playbook-pdf]');
  if (pdfBtn) pdfBtn.addEventListener('click', async () => {
    const label = pdfBtn.textContent;
    pdfBtn.disabled = true;
    pdfBtn.textContent = 'Building PDF...';
    try {
      await downloadPlaybookPdf({
        profile: state.profile,
        born: prettyBirth(state.profile),
        data: buildPlaybook(state.natal, state.sky),
        generated: new Date().toISOString().slice(0, 10),
      });
    } catch (err) {
      console.error('Playbook PDF failed', err);
      window.alert('The PDF could not be built in this browser.');
    } finally {
      pdfBtn.disabled = false;
      pdfBtn.textContent = label;
    }
  });
  window.scrollTo(0, scroll ? 0 : y);
  measureTopbar();
}

/* ------------------------------------------------------------------ */
/* events / routing                                                    */
/* ------------------------------------------------------------------ */
/* Dashboard pages are linkable: #today, #transits, #guidance, #timing. */
function pageFromHash() {
  const slug = (window.location.hash || '').replace(/^#/, '').toLowerCase();
  return DB_PAGES.findIndex((p) => p.slug === slug);
}

const pageUrl = (i) => {
  const page = DB_PAGES[i];
  const { pathname, search } = window.location;
  return page ? `#${page.slug}` : pathname + search;
};

/* Paging pushes a history entry, so Back and Forward walk the dashboard pages. */
function pushPageHash(i) {
  window.history.pushState(null, '', pageUrl(i));
}

/* Used when the page is reset rather than chosen - no extra history entry. */
function replacePageHash(i) {
  window.history.replaceState(null, '', pageUrl(i));
}

/* A legacy share link pasted into the address bar still opens that chart,
   without touching the profile saved on this device. No new links are made. */
function openSharedChart(profile) {
  state.profile = profile;
  state.shared = true;
  state.view = 'chart';
  state.dbPage = 0;
  state.month = null;
  state.events = null;
  state.casting = { name: profile.name };
  render({ scroll: false });
  setTimeout(() => {
    compute();
    state.casting = null;
    render({ scroll: false });
  }, 16);
}

/* Back/forward or a hand-edited hash lands on that page. Popstate covers
   pushed entries; hashchange covers typed hashes and older browsers. */
function pageFromHistory() {
  const sharedProfile = profileFromHash(window.location.hash);
  if (sharedProfile) { openSharedChart(sharedProfile); return; }
  const i = Math.max(0, pageFromHash());
  if (i === state.dbPage && state.view === 'today') return;
  state.view = 'today';
  state.dbPage = i;
  render();
}
window.addEventListener('popstate', pageFromHistory);
window.addEventListener('hashchange', pageFromHistory);

/* The header is sticky, so the pager sits under its measured height. */
function measureTopbar() {
  const bar = document.querySelector('header.topbar');
  if (bar) document.documentElement.style.setProperty('--topbar-h', `${bar.offsetHeight}px`);
}
window.addEventListener('resize', measureTopbar);

/* The recommendation cards fold their lists at phone width, so crossing that
   breakpoint has to re-render them in the right state. */
const phoneLayout = () => !!(window.matchMedia && window.matchMedia('(max-width: 700px)').matches);
let wasPhone = phoneLayout();
window.addEventListener('resize', () => {
  const now = phoneLayout();
  if (now === wasPhone) return;
  wasPhone = now;
  if (state.view === 'today') render({ scroll: false });
});

/* One switch, in the header, so every view can change the theme. */
document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-theme-toggle]');
  if (!t) return;
  setTheme(themeNow() === 'dark' ? 'light' : 'dark');
});

document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-view],[data-action],[data-open-birth],[data-save-image],[data-close-modal],[data-filter],[data-iso],[data-an],[data-test-day],[data-voc],[data-voc-election],[data-dbpage],[data-retry-entitlements]');
  if (!t) return;

  if (t.hasAttribute('data-retry-entitlements')) {
    e.preventDefault();
    loadEntitlements(true).then(() => render({ scroll: false }));
    return;
  }
  if (t.hasAttribute('data-save-image')) { e.preventDefault(); saveChartImage(t); return; }
  if (t.dataset.dbpage !== undefined) {
    e.preventDefault();
    const next = Math.max(0, Number(t.dataset.dbpage) || 0);
    if (next !== state.dbPage || state.view !== 'today') {
      state.view = 'today';
      state.dbPage = next;
      pushPageHash(next);
      render();
    }
    return;
  }
  if (t.dataset.an) {
    state.analysis = t.dataset.an;
    render({ scroll: false });
    return;
  }
  if (t.dataset.voc) {
    state.vocationSub = t.dataset.voc;
    render({ scroll: false });
    return;
  }
  if (t.dataset.vocElection) {
    const [key, iso] = String(t.dataset.vocElection).split(':');
    const base = state.election || defaultElection(state.profile);
    state.election = {
      ...base,
      activity: key,
      ...(iso ? { from: iso, to: iso } : {}),
      results: null,
      running: false,
      error: null,
      fromCalendar: null,
    };
    state.view = 'election';
    render();
    return;
  }
  if (t.dataset.view) {
    e.preventDefault();
    state.view = t.dataset.view;
    if (state.view === 'events' && !state.events) {
      render();
      setTimeout(() => { getEvents(); render(); }, 40);
      return;
    }
    render();
    return;
  }
  if (t.dataset.openBirth !== undefined) { openBirthModal(); return; }
  if (t.dataset.copyFacts !== undefined) {
    const pre = document.getElementById('chart-facts-text');
    const status = document.getElementById('facts-status');
    if (pre && navigator.clipboard) {
      navigator.clipboard.writeText(pre.textContent)
        .then(() => { if (status) status.textContent = 'Chart facts copied.'; })
        .catch(() => { if (status) status.textContent = 'Could not copy; select the text instead.'; });
    }
    return;
  }
  if (t.hasAttribute('data-close-modal')) {
    // The backdrop closes on a click; a click inside the dialog does not,
    // unless it landed on a close control such as Cancel.
    if (t.classList.contains('modal-back') && e.target.closest('.modal')) return;
    closeModal();
    return;
  }
  if (t.dataset.filter) { state.eventFilter = t.dataset.filter; render({ scroll: false }); return; }
  if (t.dataset.iso) {
    state.selectedIso = t.dataset.iso;
    render({ scroll: false });
    return;
  }
  if (t.dataset.testDay) {
    const base = state.election || defaultElection(state.profile);
    state.election = {
      ...base,
      from: t.dataset.testDay,
      to: t.dataset.testDay,
      results: null,
      running: false,
      error: null,
      fromCalendar: t.dataset.testDay,
    };
    state.view = 'election';
    render();
    return;
  }
  if (t.dataset.action) {
    const { y, m } = state.cursor;
    if (t.dataset.action === 'prev') {
      const nd = new Date(y, m - 1, 1);
      state.cursor = { y: nd.getFullYear(), m: nd.getMonth() };
      state.month = null;
    } else if (t.dataset.action === 'next') {
      const nd = new Date(y, m + 1, 1);
      state.cursor = { y: nd.getFullYear(), m: nd.getMonth() };
      state.month = null;
    } else {
      const today = localNow(dayOffsetFor(state.profile));
      state.cursor = { y: today.getFullYear(), m: today.getMonth() };
      state.selectedIso = F.isoDay(today);
      state.month = null;
    }
    render();
  }
});

/* Escape closes a dialog inside the shared modal module, so it works for the
   birth form, the account notice and the two owner panels alike. */

/* ------------------------------------------------------------------ */
/* assistant context                                                   */
/* ------------------------------------------------------------------ */
/* Only the astrological facts, never the visitor's name, email or saved
   profile: the assistant needs the chart, not the person. */
function assistantContext() {
  const out = { view: state.view, today: new Date().toISOString().slice(0, 10) };
  const natal = state.natal;
  if (!natal) return out;

  const find = (body) => natal.placements.find((p) => p.body === body);
  const sun = find('Sun');
  const moon = find('Moon');
  if (sun) { out.sun = SIGNS[sun.sign].name; out.sunHouse = natal.approx ? null : sun.house; }
  if (moon) { out.moon = SIGNS[moon.sign].name; out.moonHouse = natal.approx ? null : moon.house; }
  if (Number.isFinite(natal.asc)) out.rising = SIGNS[Math.floor(natal.asc / 30)].name;
  if (natal.chartRuler) out.ruler = natal.chartRuler;
  if (natal.balance) { out.element = natal.balance.dominantElement; out.modality = natal.balance.dominantModality; }
  out.approx = !!natal.approx;
  if (natal.moonWindow && natal.moonWindow.ambiguous) {
    out.moonWindow = natal.moonWindow.signs.map((i) => SIGNS[i].name).join(' or ');
  }

  const sky = state.sky;
  if (sky) {
    out.moonSignNow = SIGNS[sky.moonSign]?.name;
    out.moonPhase = sky.phase?.name;
    out.moonWaxing = sky.mp ? sky.mp.angle < 180 : undefined;
    out.retro = (sky.retro || []).join(', ');
    out.computedFor = sky.computedAt ? instantStamp(sky.computedAt) : undefined;
    out.nextQuarter = sky.nextQuarter ? `${sky.nextQuarter.name} ${instantStamp(sky.nextQuarter.at)}` : undefined;
    out.nextIngress = sky.ingress ? `${SIGNS[sky.ingress.sign].name} ${instantStamp(sky.ingress.time)}` : undefined;
    try {
      const day = sky.day;
      if (day) { out.todayScore = day.score; out.todayColour = day.color; out.todayLabel = day.label; }
    } catch { /* the day pass is optional context */ }
  }

  const ent = entitlementsNow();
  if (ent) {
    out.signedIn = !!ent.signedIn;
    out.owner = !!ent.owner;
    out.unlocked = (ent.unlocks || []).map((u) => u.feature);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* boot                                                                */
/* ------------------------------------------------------------------ */
/* A shared chart wins over the dashboard hash and over the saved profile: the
   link is what the reader asked to see. Nothing is written to localStorage. */
const bootShared = profileFromHash(window.location.hash);
if (bootShared) {
  state.profile = bootShared;
  state.shared = true;
  state.view = 'chart';
}
const bootPage = pageFromHash();
if (!bootShared && bootPage >= 0) state.dbPage = bootPage;
/* /settings is served by the app shell, so a link and a refresh both land on
   the settings view instead of the dashboard. */
if (!bootShared && window.location.pathname.replace(/\/+$/, '') === '/settings') state.view = 'settings';
/* Paint the chrome and a loader in the first frame, then cast the chart. The
   ephemeris work is heavy enough that waiting for it leaves the page blank. */
state.booting = true;
/* One listener for both: Escape and a press outside the account menu. */
wireAccountMenu();
render();
/* A visitor with no saved chart is asked for birth details before the sample
   day reads as their own. A shared link is exempt: it is what was sent. */
if (!hasSavedProfile && !bootShared) openBirthModal();
/* A frame callback runs before the paint, so the compute goes into the task
   queued after it - the loader is on screen while the chart is cast. */
requestAnimationFrame(() => setTimeout(() => {
  compute();
  state.booting = false;
  render({ scroll: false });
}, 0));
/* Who is signed in, and what they have bought, arrives after the first paint.
   A Paystack return is verified once and its query parameters are stripped. */
loadEntitlements().then(() => {
  if (!state.booting) render({ scroll: false });
});
settleReturn().then((paid) => {
  if (paid) render({ scroll: false });
});
/* Outside the app shell: a recast or a tab change must not close the chat. The
   panel is only mounted when the deployment can actually answer, so a visitor
   never opens a guide that has nothing behind it. */
fetch('/api/health', { headers: { accept: 'application/json' } })
  .then((res) => (res.ok ? res.json() : null))
  .then((state) => { if (state && state.assistant === 'ready') mountAssistant(assistantContext); })
  .catch(() => {});
