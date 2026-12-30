import { buildNatalChart, interAspects, houseOverlays, transitsToNatal } from './astro/chart.js';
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
import { dominance } from './astro/dominance.js';
import { orbClosesAt, exactAspectAt } from './astro/dashboard.js';
import { dashboardView, PAGES as DB_PAGES } from './ui/dashboard.js';
import { defaultElection } from './lib/election-default.js';
import { renderWheel, renderBiWheel, moonDisc } from './ui/wheel.js';
import { renderSymbolLegend } from './ui/symbol-legend.js';
import { searchPlaces, placeMeta } from './ui/place-search.js';
import {
  offsetForLocal, zoneAbbr, isValidZone, todayIn, dayZone, dayZoneNote,
} from './lib/timezone.js';
import { profileFromHash } from './lib/share.js';
import { chartImageSvg, chartImageBlob, chartImageName, symbolFontDataUrl, shareImageBlob } from './lib/chart-image.js';
import { subscribeCard, wireSubscribe, gateSubscribe } from './ui/subscribe.js';
import { journalCard, wireJournal, entriesFor, journalView, wireJournalView, clearAllCharts } from './ui/journal.js';
import { buildPlaybook } from './lib/playbook.js';
import { downloadPlaybookPdf } from './lib/playbook-pdf.js';
import {
  accountSlot, paywall, settleReturn, loadEntitlements, unlocked, ownershipState, wirePaywall,
  wireAccountMenu,
  current as entitlementsNow,
} from './lib/entitlements.js';
import { chartKey } from './lib/chart-key.js';
import { APP_ROUTES, todayPath, todayPageAt } from './lib/app-routes.js';
import { siteFooter } from './lib/site-footer.js';
import { openTransferQueue } from './lib/transfers.js';
import { openSecurityPanel } from './lib/security-panel.js';
import { openModal, closeModal } from './lib/modal.js';
import { settingsView, wireSettings } from './ui/settings.js';
import {
  header, themeNow, setTheme, themeChoice, syncThemeButtons,
  NAV_GROUPS, groupOfView, titleForView,
} from './ui/header.js';
import * as PWA from './lib/pwa.js';
import * as Push from './lib/push.js';

/* ------------------------------------------------------------------ */
/* state                                                               */
/* ------------------------------------------------------------------ */
const STORE = 'cosmoryth.profile.v2';
const LANDING_PREF = 'cosmoryth.landing.v1';
/** False until this browser has saved a chart of its own. Declared before the
    state initializer, which loads the saved profile. */
let hasSavedProfile = false;
/** 'sample' or 'birth' once the visitor has answered the first-visit choice. */
let landingChoice = (() => {
  try {
    const v = localStorage.getItem(LANDING_PREF);
    return v === 'sample' || v === 'birth' ? v : null;
  } catch (e) { return null; }
})();

function savedChartOnDevice() {
  if (hasSavedProfile) return true;
  try { hasSavedProfile = !!localStorage.getItem(STORE); } catch (e) { /* storage blocked */ }
  return hasSavedProfile;
}

/* The first-visit choice: the sample chart stays on screen, and no modal opens
   by itself. */
function landingCard() {
  if (savedChartOnDevice() || state.shared || landingChoice) return '';
  return `<section class="card landing-choice" aria-labelledby="landing-title">
    <p class="eyebrow">Start here</p>
    <h2 id="landing-title">See it with a sample chart, or use your own birth data</h2>
    <p class="small muted">The sample chart uses example details for Alex Rivera. Nothing is saved until you enter your own data.</p>
    <div class="landing-actions">
      <button type="button" class="btn" data-landing="sample">Try the sample chart</button>
      <button type="button" class="btn primary" data-landing="birth">Enter my birth data</button>
    </div>
  </section>`;
}

/* Every sample-derived page labels the sample on the page body. */
function sampleBanner() {
  if (!state.profile || !state.profile.sample || state.shared) return '';
  return `<div class="sample-flag sample-banner" role="note">
    <span><b>Sample chart:</b> all values on this page use Alex Rivera's example details.</span>
    <button type="button" class="btn ghost sm" data-open-birth>Enter my birth data</button>
  </div>`;
}
/* One timestamp and zone for the current-sky snapshot the header, dashboard and
   chart read. Calendar days and Best dates label the time they use. */
function computedStamp() {
  const at = state.sky?.computedAt;
  if (!at) return '';
  const off = Number.isFinite(Number(state.liveOffset)) ? Number(state.liveOffset) : Number(state.profile?.offset) || 0;
  const tz = state.dayZone?.tz ? `, ${state.dayZone.tz}` : '';
  return `<p class="computed-stamp tiny muted" role="note">Computed for ${esc(instantStamp(at))} | local time ${esc(fmtOffset(off))}${esc(tz)}. Readings of the current sky use this snapshot. Calendar days use local noon on each date. Best dates and other dated values use their own printed times.</p>`;
}
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

import { state, DEFAULT_PROFILE, resetState } from './state.js';
import { setRender } from './lib/render-registry.js';

resetState();
resetMonthCache();
resetEventsCache();
state.profile = loadProfile();
try {
  const rawB = localStorage.getItem('cosmoryth.synastryB.v1');
  if (rawB) state.synastryB = { ...DEFAULT_PROFILE, ...JSON.parse(rawB) };
} catch (e) { /* ignore */ }
setRender(render);
setRender(render);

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


import { profileSig, natalSig } from './lib/profile-sig.js';
import { dayOffsetFor } from './lib/day.js';
import { monthFor, resetMonthCache } from './lib/month.js';

let eventsCache = null;
const eventsKey = (p) => `${natalSig(p)}|${dayOffsetFor(p)}|${new Date().toISOString().slice(0, 7)}`;

import {
  cap, esc, pad, fmtOffset, fmtLong, signNameOf, signGlyphOf, degOf, placeLabel,
  localNow, localStamp, birthUTC, prettyBirth, ageAt, chartFactsText,
} from './lib/format.js';

/* ------------------------------------------------------------------ */
/* compute                                                             */
/* ------------------------------------------------------------------ */
function compute() {
  const profile = state.profile;
  const now = new Date();
  state.now = now;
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
    currentDate: now,
  });
  const liveOff = dayOffsetFor(profile, now);
  state.liveOffset = liveOff;
  state.dayZone = dayZone(profile);
  state.dashboardPages = null;
  state.vocation = null;
  state.sky = F.currentSky(state.natal, now, liveOff, state.num);
  const today = localNow(liveOff, now);
  state.cursor = { y: today.getFullYear(), m: today.getMonth() };
  state.selectedIso = F.isoDay(today);
  state.month = null;
  state.events = null;
  state.eventPage = 1;
  state.eventQuery = '';
  state.nextMonth = null;
  state.journal = entriesFor(profile);
  // A recast invalidates any judged windows; keep the chosen activity, judge it again here.
  const baseElection = defaultElection(profile, now);
  state.election = state.election
    ? { ...baseElection, activity: state.election.activity, from: state.election.from, to: state.election.to }
    : baseElection;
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
  const angles = approx
    ? 'The birth time is unknown, so the Rising sign, the houses and the chart ruler are omitted.'
    : `With ${ascSign.name} rising, the world meets you through ${ascSign.keyword}; your chart ruler is ${ruler} in ${SIGNS[rulerP.sign].name} (${ordinal(rulerP.house)} house).`;
  return `${SIGNS[sun.sign].name} Sun${inHouse(sun)} is the engine: ${SIGNS[sun.sign].essence}. ` +
    `${SIGNS[moon.sign].name} Moon${approx ? '' : `, also in the ${ordinal(moon.house)} house,`} decides how that engine feels - ${SIGNS[moon.sign].moonMood}. ` +
    `${angles} ` +
    `The strongest element is ${ELEMENT_TEXT[el]}. The strongest mode is ${MODALITY_TEXT[mod]}.`;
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

async function shareChartImage(button) {
  const status = document.getElementById('share-status');
  const label = button?.textContent || 'Share image';
  if (button) { button.disabled = true; button.textContent = 'Preparing...'; }
  try {
    const wheel = document.querySelector('.wheel-wrap svg');
    if (!wheel) throw new Error('no wheel on screen');
    const font = await symbolFontDataUrl().catch(() => '');
    const blob = await chartImageBlob(chartImageSvg(wheel.outerHTML, font));
    const result = await shareImageBlob(blob, chartImageName(state.profile));
    if (status) {
      status.textContent = result === 'shared'
        ? 'Image shared. It is the wheel only: no name, date or place is printed on it.'
        : 'Image saved. It is the wheel only: no name, date or place is printed on it.';
      status.classList.remove('bad');
    }
    if (button) {
      button.textContent = result === 'shared' ? 'Shared' : 'Saved';
      setTimeout(() => { if (button.isConnected) button.textContent = label; }, 2400);
    }
  } catch {
    if (status) {
      status.textContent = 'This browser could not share the image. Save image works instead.';
      status.classList.add('bad');
    }
    if (button) button.textContent = label;
  } finally {
    if (button) button.disabled = false;
  }
}

function renderSynastry() {
  const profileA = state.profile;
  const profileB = state.synastryB;
  const dateA = birthUTC(profileA);
  const natalA = buildNatalChart({ name: profileA.name, dateUTC: dateA, lat: Number(profileA.lat), lon: Number(profileA.lon), offset: Number(profileA.offset), place: profileA.place, houseSystem: profileA.houseSystem || 'placidus' });
  natalA.approx = !!profileA.timeUnknown;

  if (!profileB) {
    return `
      <div class="chart-head"><h1 class="who">Synastry</h1></div>
      <div class="card" style="margin-top:18px">
        <p class="small muted">Choose a second chart to compare with ${esc(profileA.name || 'Person A')}.</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn primary" data-open-synastry-b>Add Person B</button>
          <button class="btn ghost" data-load-sample-synastry>Try a sample second chart</button>
        </div>
      </div>`;
  }

  const dateB = birthUTC(profileB);
  const natalB = buildNatalChart({ name: profileB.name, dateUTC: dateB, lat: Number(profileB.lat), lon: Number(profileB.lon), offset: Number(profileB.offset), place: profileB.place, houseSystem: profileB.houseSystem || 'placidus' });
  natalB.approx = !!profileB.timeUnknown;

  const aspects = interAspects(natalA, natalB);
  const houses = houseOverlays(natalA, natalB);

  const bInA = houses.bInA.map((r) => `<li>${esc(r.label)} in house ${r.house == null ? 'n/a' : r.house}</li>`).join('');
  const aInB = houses.aInB.map((r) => `<li>${esc(r.label)} in house ${r.house == null ? 'n/a' : r.house}</li>`).join('');

  return `
  <div class="chart-head">
    <div>
      <p class="eyebrow">Synastry | ${natalA.approx || natalB.approx ? 'some angles approximate' : 'full charts'}</p>
      <h1 class="who">${esc(profileA.name || 'Person A')} and ${esc(profileB.name || 'Person B')}</h1>
    </div>
    <div style="display:flex;gap:10px;flex-wrap:wrap">
      <button class="btn" data-open-synastry-a>Edit Person A</button>
      <button class="btn" data-open-synastry-b>Edit Person B</button>
    </div>
  </div>
  ${natalA.approx ? '<p class="small muted">Person A birth time unknown: houses and Ascendant skipped for A.</p>' : ''}
  ${natalB.approx ? '<p class="small muted">Person B birth time unknown: houses and Ascendant skipped for B.</p>' : ''}
  <div class="card wheel-wrap">${renderBiWheel(natalA, natalB, aspects)}</div>
  ${renderSymbolLegend()}
  <div class="card" style="margin-top:18px">
    <div class="card-head"><div class="card-title">Inter-aspects<small>tightest orb first</small></div></div>
    <ul class="aspect-list">
      ${aspects.slice(0, 24).map((a) => `<li>${esc(a.oneLine)} (${a.orb.toFixed(1)} deg)</li>`).join('') || '<li class="muted small">No inter-aspects within orb.</li>'}
    </ul>
  </div>
  <div class="card" style="margin-top:18px">
    <div class="card-head"><div class="card-title">House overlays</div></div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
      <div><p class="small muted">B's planets in A's houses</p><ul>${bInA}</ul></div>
      <div><p class="small muted">A's planets in B's houses</p><ul>${aInB}</ul></div>
    </div>
  </div>`;
}


let wheelAspectMode = 'major';
function renderChart() {
  const natal = state.natal;
  const profile = state.profile;
  const sky = state.sky;
  const nowAt = state.sky?.computedAt || state.now || new Date();
  const today = localNow(dayOffsetFor(profile, nowAt), nowAt);
  const birth = prettyBirth(profile);
  const sun = natal.placements.find((p) => p.body === 'Sun');
  const moon = natal.placements.find((p) => p.body === 'Moon');
  const ascSign = SIGNS[Math.floor(natal.asc / 30)];

  const balanceRows = [
    ...Object.entries(natal.balance.elements).map(([k, v]) => ({ name: k, v })),
    ...Object.entries(natal.balance.modalities).map(([k, v]) => ({ name: k, v })),
  ];
  const maxBal = Math.max(...balanceRows.map((r) => r.v), 1);

  const majorAspects = natal.aspects
    .filter((a) => ['conjunction', 'opposition', 'trine', 'square', 'sextile'].includes(a.key));
  const ascpects = majorAspects.slice(0, 18);
  const aspectsTruncated = majorAspects.length > ascpects.length;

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
        <button class="btn" data-save-image aria-label="Save chart image">Save image</button>
        <button class="btn" data-share-image data-share-chart data-share-chart-image aria-label="Share chart image">Share image</button>
        <button class="btn" data-open-birth>Edit birth data</button>
      </div>
      <p class="share-status" id="share-status" role="status" aria-live="polite"></p>
    </div>
  </div>

  <div class="chart-layout">
    <div class="sec">
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px">
        ${['all','major','tight','hide'].map((m) => `<button class="btn ghost sm ${wheelAspectMode === m ? 'active' : ''}" data-aspect-filter="${m}">${m}</button>`).join('')}
      </div>
      <div class="card wheel-wrap">${renderWheel((() => { const fa = wheelAspectMode === 'hide' ? [] : wheelAspectMode === 'tight' ? majorAspects.filter((a) => a.exactness >= 0.7) : wheelAspectMode === 'all' ? natal.aspects : majorAspects; return Object.assign({}, natal, { aspects: fa }); })())}</div>
      ${renderSymbolLegend()}
      ${natal.approx ? '<p class="small muted wheel-note">Birth time unknown: the chart is cast for 12:00 local. The Ascendant, Midheaven and house cusps drawn here are approximate; the signs, degrees and aspects are not.</p>' : ''}

      <div class="card" style="margin-top:18px">
        <div class="card-head">
          <div class="card-title">Aspects in your chart<small>${natal.aspects.length} total contacts | ${majorAspects.length} major | showing ${ascpects.length}${aspectsTruncated ? ' of ' + majorAspects.length : ''} | tighter orbs weigh heavier</small></div>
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
            ${natal.approx ? '<div class="val"><span class="gl">-</span> Unknown birth time</div><div class="sub">Ascendant omitted</div>' : `<div class="val"><span class="gl">${ascSign.glyph}</span> ${ascSign.name}</div><div class="sub">${degOf(natal.asc)} | ruler ${natal.chartRuler}</div>`}
          </div>
        </div>
        <p class="small" style="color:var(--body);font-family:var(--serif);font-size:16.5px;line-height:1.55">${chartNarrative(natal)}</p>
      </div>

      <div class="card" style="margin-bottom:18px">
        <div class="card-head"><div class="card-title">Ranked reading<small>top themes with evidence</small></div></div>
        ${(() => { const d = dominance(natal); return d.paragraphs.map((p) => `<p class="small" style="color:var(--body);font-family:var(--serif);font-size:16.5px;line-height:1.55;margin-bottom:10px">${esc(p)}</p>`).join(''); })()}
        <p class="tiny muted">Top planet: ${esc(dominance(natal).planets[0].body)} (weight ${dominance(natal).planets[0].weight} of 100). Top sign: ${esc(SIGNS[dominance(natal).signs[0].sign].name)}. Top house: ${ordinal(dominance(natal).houses[0].house)}.</p>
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
          <div class="card-title">Transits now<small>current sky against your natal chart | computed ${instantStamp(sky.computedAt)}</small></div>
        </div>
        ${(() => {
          const trans = (state.sky && state.sky.trans) ? state.sky.trans : {};
          const hits = transitsToNatal(natal, trans)
            .filter((h) => !(natal.approx && (h.natalPoint === 'Ascendant' || h.natalPoint === 'Midheaven')));
          if (!hits.length) return '<p class="muted small">No tight transits right now.</p>';
          return '<div class="aspect-list">' + hits.slice(0, 12).map((h) => {
            const tp = trans[h.transit] || {};
            const ex = exactAspectAt(natal, h, trans, nowAt);
            const exactTxt = ex
              ? ('exact ' + formatUtc(ex) + (h.applying ? '' : ' (passed)'))
              : (h.applying ? 'applying' : 'separating');
            const endt = orbClosesAt(natal, h, trans, nowAt);
            const endTxt = endt ? ('leaves orb ' + formatUtc(endt)) : 'short';
            return '<div class="aspect-item">' +
              '<span class="g asp-glyph ' + (h.aspect.tone || 'adjust') + '">' + h.aspect.glyph + '</span>' +
              '<span class="t">' + esc(h.transit) + ' ' + esc(h.aspect.name.toLowerCase()) + ' ' + esc(bodyName(h.natalPoint)) + '</span>' +
              '<span class="o">' + h.orb.toFixed(1) + '° | ' + (h.applying ? 'applying' : 'separating') + ' | ' + (tp.retro ? 'retrograde' : 'direct') + ' | ' + exactTxt + ' | ' + endTxt + '</span>' +
              '</div>';
          }).join('') + '</div>';
        })()}
        <p class="tiny muted" style="margin-top:8px">Computed ${sky.computedAt.toISOString().slice(0,16).replace('T',' ')} UTC. Orb limit 2.5 deg. See Money and work for full timing and duration.</p>
      </div>

      <div class="card" style="margin-bottom:18px">
        <div class="card-head">
          <div class="card-title">Placements<small>ten planets | Chiron and Lilith approximate | nodes | Part of Fortune</small></div>
        </div>
        <div class="table-wrap"><table class="placements">
          <thead><tr><th></th><th>Body</th><th>Position</th><th>House${natal.approx ? ' (approx)' : ''}</th><th>Note</th></tr></thead>
          <tbody>
            ${natal.placements.map((p) => {
              const dig = dignityOf(p.body, p.sign);
              const approxPoint = p.body === 'Chiron' || p.body === 'Lilith';
              return `<tr>
                <td class="glyph">${PLANETS[p.body].glyph}</td>
                <td>${esc(bodyName(p.body))}${p.retro ? ' <span class="retro">Rx</span>' : ''}</td>
                <td class="deg">${degOf(p.lon)} ${SIGNS[p.sign].name}</td>
                <td class="deg">${natal.approx ? '~' : ''}${p.house}</td>
                <td>${approxPoint ? '<span class="dignity">approximate</span> <span class="tiny muted">not used in aspects, scores or transits</span>' : dig ? `<span class="dignity">${dig}</span>` : `<span class="tiny muted">${PLANETS[p.body].keyword}</span>`}</td>
              </tr>`;
            }).join('')}
          </tbody>
        </table></div>
        <p class="tiny muted" style="margin-top:10px">Chiron and Lilith are approximate points. They are shown here for reference only and are not used in aspects, scores or transits. See the <a href="/methodology">methodology page</a> for their error.</p>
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

import { renderCalendar, getMonth, monthIcs } from './ui/calendar.js';

import { renderEvents, getEvents, resetEventsCache } from './ui/events.js';
import { renderPlaybook } from './ui/playbook.js';
import { renderNumerology } from './ui/numerology.js';
import { renderRemedies, wireRemedies } from './ui/remedies.js';
import { openBirthModal, setBirthFns } from './ui/birth-modal.js';

setBirthFns({ render, compute, replacePageHash });
/* journal view                                                        */
/* ------------------------------------------------------------------ */
function renderJournal() {
  return journalView(state.profile, state.journal);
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
const GATED = { analysis: 'analysis', vocation: 'vocation', election: 'election' };

function render({ scroll = true } = {}) {
  const app = document.getElementById('app');
  const activeGroup = groupOfView(state.view);
  if (activeGroup) state.groupLast[activeGroup] = state.view;
  document.title = titleForView(state.view);
  if (state.casting || state.booting) {
    const who = state.casting?.name ?? state.profile.name;
    app.innerHTML = header() + `<main id="main-content" role="tabpanel" aria-labelledby="tab-${state.view}" tabindex="-1">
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
    app.innerHTML = header() + `<main id="main-content" role="tabpanel" aria-labelledby="tab-${state.view}" tabindex="-1">
      <div class="loading" role="status" aria-live="polite">
        <span class="spinner"></span>
        <span>Checking your account...</span>
      </div>
    </main>`;
    return;
  }
  const locked = !!gate && ownership !== 'owned';
  if (!locked && !viewReady(state.view)) {
    app.innerHTML = header() + `<main id="main-content" role="tabpanel" aria-labelledby="tab-${state.view}" tabindex="-1">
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
    playbook: renderPlaybook,
    numerology: renderNumerology,
    remedies: renderRemedies,
    journal: renderJournal,
    synastry: renderSynastry,
    settings: () => settingsView({ theme: themeChoice() }),
  }[state.view];

  const y = window.scrollY;
  app.innerHTML = header() + `<main id="main-content" role="tabpanel" aria-labelledby="tab-${state.view}" tabindex="-1">${sampleBanner()}${state.view === 'remedies' ? '' : landingCard()}${body()}${computedStamp()}</main>
  ${siteFooter()}`;
  const electionForm = app.querySelector('#el-form');
  if (electionForm && lazyState.get('election')) lazyState.get('election').wireElection(app, { state, onChange: () => render({ scroll: false }) });
  const subCard = app.querySelector('#subscribe');
  if (subCard) gateSubscribe(subCard);
  const subForm = app.querySelector('#subscribe-form');
  if (subForm) wireSubscribe(subForm, () => state.profile);
  const journalCardEl = app.querySelector('#journal-card');
  if (journalCardEl) wireJournal(journalCardEl, { profile: state.profile, onChange: () => render({ scroll: false }) });
  const journalViewEl = app.querySelector('#journal-view');
  if (journalViewEl) wireJournalView(journalViewEl, { profile: state.profile, onChange: () => render({ scroll: false }) });
  const remediesViewEl = app.querySelector('.remedies-view');
  if (remediesViewEl) wireRemedies(remediesViewEl, { onChange: () => render({ scroll: false }) });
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
         the journal for every chart and the saved birth profile. */
      clearAllCharts();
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
  const mainEl = app.querySelector('#main-content');
  if (mainEl && !mainEl.contains(document.activeElement)) mainEl.focus({ preventScroll: true });
  window.scrollTo(0, scroll ? 0 : y);
  measureTopbar();
}

/* ------------------------------------------------------------------ */
/* events / routing                                                    */
/* ------------------------------------------------------------------ */
/* Dashboard pages and top-level views each have an address, so Back, Forward
   and a refresh land on the page the reader was looking at. */
const VIEW_KEYS = new Set(['today', 'chart', 'synastry', 'analysis', 'vocation', 'calendar', 'events', 'election', 'playbook', 'numerology', 'remedies', 'journal', 'settings']);

/* One clean path per view, matching the section labels. */
const PATH_VIEW = Object.fromEntries(Object.entries(APP_ROUTES).map(([view, path]) => [path, view]));

function currentPath() {
  return window.location.pathname.replace(/\/+$/, '') || '/';
}

function urlForView(view) {
  if (view === 'today') return todayPath(state.dbPage);
  return APP_ROUTES[view] || '/';
}

/* Record the view change in history so Back returns to the previous page. */
function pushViewUrl(view) {
  const next = urlForView(view);
  if (`${currentPath()}${window.location.search}${window.location.hash}` === next) return;
  window.history.pushState(null, '', next);
}

/* Open a view from the header, the bottom bar or a shortcut button. */
function openView(view) {
  pushViewUrl(view);
  state.view = view;
  if (view === 'events' && !state.events) {
    render();
    setTimeout(() => { getEvents(); render(); }, 40);
    return;
  }
  render();
}

/* Read the view the current address names. Old hash and query links still
   open the same view, so saved links and shared addresses keep working. */
function viewFromLocation() {
  const path = currentPath().toLowerCase();
  const todayPage = todayPageAt(path);
  if (todayPage >= 0) return { view: 'today', dbPage: todayPage };
  if (PATH_VIEW[path]) return { view: PATH_VIEW[path] };
  if (path === '/synastry') return { view: 'synastry' };
  const queryView = path === '/' ? (window.location.search ? new URLSearchParams(window.location.search).get('view') : '') : '';
  if (queryView && VIEW_KEYS.has(queryView.toLowerCase())) return { view: queryView.toLowerCase() };
  const slug = (window.location.hash || '').replace(/^#/, '').toLowerCase();
  const page = DB_PAGES.findIndex((p) => p.slug === slug);
  if (page >= 0) return { view: 'today', dbPage: page };
  if (slug && VIEW_KEYS.has(slug)) return { view: slug };
  return { view: 'today', dbPage: 0 };
}

/* Paging pushes a history entry, so Back and Forward walk the Today pages. */
function pushPageHash(i) {
  window.history.pushState(null, '', todayPath(i));
}

/* Used when the page is reset rather than chosen - no extra history entry. */
function replacePageHash(i) {
  window.history.replaceState(null, '', todayPath(i));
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
  const next = viewFromLocation();
  // Remedies always re-render so a changed ?focus= or ?tradition= shows.
  if (next.view === state.view && next.view !== 'remedies' && (next.view !== 'today' || next.dbPage === state.dbPage)) return;
  state.view = next.view;
  if (next.view === 'today') state.dbPage = next.dbPage;
  render();
}
window.addEventListener('popstate', pageFromHistory);
window.addEventListener('hashchange', pageFromHistory);
/* A page restored from the back/forward cache keeps its old HTML. Ask who is
   signed in again, so a sign-out followed by Back does not show the old
   account. */
window.addEventListener('pageshow', (event) => {
  if (!event.persisted) return;
  loadEntitlements(true).then(() => render({ scroll: false }));
});

/* The header is sticky, so the pager sits under its measured height. */
function measureTopbar() {
  const bar = document.querySelector('header.topbar');
  if (bar) document.documentElement.style.setProperty('--topbar-h', `${bar.offsetHeight}px`);
  centerActiveTabs();
}

/* Keep the current view tab in the middle of its strip, and mark the strip
   as scrolling so the edge fade only shows when there is more to see. */
function centerActiveTabs() {
  for (const nav of document.querySelectorAll('nav.tabs')) {
    if (nav.closest('[hidden]') || !nav.clientWidth) continue;
    const scrolls = nav.scrollWidth > nav.clientWidth + 1;
    nav.classList.toggle('is-scroll', scrolls);
    if (!scrolls) continue;
    const active = nav.querySelector('.tab.active');
    if (!active) continue;
    const n = nav.getBoundingClientRect();
    const a = active.getBoundingClientRect();
    const left = nav.scrollLeft + (a.left - n.left) - (nav.clientWidth - a.width) / 2;
    nav.scrollLeft = Math.max(0, Math.min(left, nav.scrollWidth - nav.clientWidth));
  }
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
  const t = e.target.closest('[data-group],[data-view],[data-action],[data-open-birth],[data-open-synastry-a],[data-open-synastry-b],[data-landing],[data-save-image],[data-close-modal],[data-filter],[data-iso],[data-an],[data-test-day],[data-voc],[data-voc-election],[data-dbpage],[data-retry-entitlements],[data-event-page],[data-aspect-filter],[data-load-sample-synastry]');
  if (!t) return;

  if (t.hasAttribute('data-retry-entitlements')) {
    e.preventDefault();
    loadEntitlements(true).then(() => render({ scroll: false }));
    return;
  }
  if (t.hasAttribute('data-save-image')) { e.preventDefault(); saveChartImage(t); return; }
  if (t.hasAttribute('data-share-image') || t.hasAttribute('data-share-chart') || t.hasAttribute('data-share-chart-image')) { e.preventDefault(); shareChartImage(t); return; }
  if (t.hasAttribute('data-install-app') || t.hasAttribute('data-pwa-install-button')) { e.preventDefault(); PWA.installApp(); return; }
  if (t.hasAttribute('data-update-app') || t.hasAttribute('data-pwa-update-button')) { e.preventDefault(); PWA.updateApp(); return; }
  if (t.hasAttribute('data-dismiss-pwa') || t.hasAttribute('data-pwa-dismiss')) { e.preventDefault(); PWA.dismissPwa(); return; }
  if (t.hasAttribute('data-push-toggle') || t.hasAttribute('data-notifications-toggle') || t.hasAttribute('data-enable-push') || t.hasAttribute('data-push-notifications') || t.hasAttribute('data-notification-toggle')) { e.preventDefault(); Push.togglePushNotifications(); return; }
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
    const base = state.election || defaultElection(state.profile, state.sky?.computedAt || state.now);
    state.election = {
      ...base,
      activity: key,
      ...(iso ? { from: iso, to: iso } : {}),
      results: null,
      running: false,
      error: null,
      fromCalendar: null,
    };
    pushViewUrl('election');
    state.view = 'election';
    render();
    return;
  }
  if (t.dataset.group) {
    e.preventDefault();
    const g = NAV_GROUPS.find((x) => x.key === t.dataset.group);
    if (!g) return;
    const current = groupOfView(state.view);
    const remembered = g.views.some(([v]) => v === state.groupLast[g.key]) ? state.groupLast[g.key] : g.views[0][0];
    /* A press on the group you already sit in returns to its first view. */
    const target = current === g.key ? g.views[0][0] : remembered;
    if (target !== state.view) openView(target);
    return;
  }
  if (t.dataset.aspectFilter) {
    wheelAspectMode = t.dataset.aspectFilter;
    render({ scroll: false });
    return;
  }
  if (t.dataset.loadSampleSynastry) {
    const sampleB = { ...DEFAULT_PROFILE, name: 'Sam Patel', date: '1988-11-03', time: '09:15', offset: 5.5, lat: 19.076, lon: 72.8777, place: 'Mumbai, India', timezone: 'Asia/Kolkata', sample: true };
    state.synastryB = sampleB;
    try { localStorage.setItem('cosmoryth.synastryB.v1', JSON.stringify(sampleB)); } catch (e) { /* ignore */ }
    state.view = 'synastry';
    render({ scroll: false });
    return;
  }
  if (t.dataset.view) {
    e.preventDefault();
    openView(t.dataset.view);
    return;
  }
  if (t.dataset.landing) {
    e.preventDefault();
    landingChoice = t.dataset.landing === 'birth' ? 'birth' : 'sample';
    try { localStorage.setItem(LANDING_PREF, landingChoice); } catch (err) { /* storage blocked */ }
    if (landingChoice === 'birth') openBirthModal();
    else render({ scroll: false });
    return;
  }
  if (t.dataset.openBirth !== undefined) { openBirthModal(); return; }
  if (t.hasAttribute('data-open-synastry-a')) { openBirthModal('a'); return; }
  if (t.hasAttribute('data-open-synastry-b')) { openBirthModal('b'); return; }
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
  if (t.dataset.filter) { state.eventFilter = t.dataset.filter; state.eventPage = 1; render({ scroll: false }); return; }
  if (t.dataset.eventPage) {
    e.preventDefault();
    if (t.disabled) return;
    state.eventPage = Math.max(1, (Number(state.eventPage) || 1) + (t.dataset.eventPage === 'next' ? 1 : -1));
    render({ scroll: false });
    return;
  }
  if (t.dataset.iso) {
    state.selectedIso = t.dataset.iso;
    render({ scroll: false });
    return;
  }
  if (t.dataset.testDay) {
    const base = state.election || defaultElection(state.profile, state.sky?.computedAt || state.now);
    state.election = {
      ...base,
      from: t.dataset.testDay,
      to: t.dataset.testDay,
      results: null,
      running: false,
      error: null,
      fromCalendar: t.dataset.testDay,
    };
    pushViewUrl('election');
    state.view = 'election';
    render();
    return;
  }
  if (t.dataset.action) {
    const { y, m } = state.cursor;
    if (t.dataset.action === 'ics') {
      e.preventDefault();
      const data = getMonth();
      const blob = new Blob([monthIcs(y, m, data.days)], { type: 'text/calendar;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `cosmoryth-calendar-${y}-${String(m + 1).padStart(2, '0')}.ics`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return;
    }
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

/* Arrow keys move between view tabs with roving focus. */
document.addEventListener('keydown', (e) => {
  const tab = e.target && e.target.closest ? e.target.closest('nav.tabs [role="tab"]') : null;
  if (!tab || tab.closest('[hidden]')) return;
  const tabs = Array.from(document.querySelectorAll('nav.tabs [role="tab"]')).filter((el) => !el.closest('[hidden]'));
  const i = tabs.indexOf(tab);
  if (i < 0) return;
  let next = i;
  if (e.key === 'ArrowRight') next = (i + 1) % tabs.length;
  else if (e.key === 'ArrowLeft') next = (i - 1 + tabs.length) % tabs.length;
  else if (e.key === 'Home') next = 0;
  else if (e.key === 'End') next = tabs.length - 1;
  else return;
  e.preventDefault();
  const nextKey = tabs[next].dataset.view;
  pushViewUrl(nextKey);
  state.view = nextKey;
  const focusNext = () => { const el = document.getElementById('tab-' + nextKey); if (el) el.focus(); };
  if (nextKey === 'events' && !state.events) {
    render();
    setTimeout(() => { getEvents(); render(); setTimeout(focusNext, 0); }, 40);
    return;
  }
  render();
  setTimeout(focusNext, 0);
});

/* Calendar keyboard navigation: arrows move between days, Home and End go to
   the first and last day shown. The focused day is selected and focus returns
   to it after the re-render. */
document.addEventListener('keydown', (e) => {
  const btn = e.target && e.target.closest ? e.target.closest('.cal-grid .day[data-iso]') : null;
  if (!btn || btn.disabled) return;
  const buttons = Array.from(document.querySelectorAll('.cal-grid .day[data-iso]')).filter((el) => !el.disabled);
  const i = buttons.indexOf(btn);
  if (i < 0) return;
  let next = i;
  const cols = 7;
  if (e.key === 'ArrowRight') next = i + 1;
  else if (e.key === 'ArrowLeft') next = i - 1;
  else if (e.key === 'ArrowDown') next = i + cols;
  else if (e.key === 'ArrowUp') next = i - cols;
  else if (e.key === 'Home') next = i - (i % cols);
  else if (e.key === 'End') next = Math.min(buttons.length - 1, i - (i % cols) + cols - 1);
  else if (e.key === 'Enter' || e.key === ' ') return;
  else return;
  if (next < 0 || next >= buttons.length || next === i) return;
  e.preventDefault();
  const iso = buttons[next].dataset.iso;
  state.selectedIso = iso;
  render({ scroll: false });
  setTimeout(() => {
    const el = document.querySelector(`.cal-grid .day[data-iso="${iso}"]`);
    if (el) el.focus();
  }, 0);
});

/* Month and year pickers on the Calendar. */
document.addEventListener('change', (e) => {
  const t = e.target;
  if (!t || !t.dataset) return;
  if (t.dataset.calMonth !== undefined) {
    state.cursor = { y: state.cursor.y, m: Number(t.value) };
    state.month = null;
    state.selectedIso = null;
    render({ scroll: false });
  } else if (t.dataset.calYear !== undefined) {
    state.cursor = { y: Number(t.value), m: state.cursor.m };
    state.month = null;
    state.selectedIso = null;
    render({ scroll: false });
  }
});

/* Search on Sky events. The value and caret stay put across the re-render. */
document.addEventListener('input', (e) => {
  const t = e.target && e.target.closest ? e.target.closest('[data-events-search]') : null;
  if (!t) return;
  state.eventQuery = t.value;
  state.eventPage = 1;
  const caret = t.selectionStart;
  render({ scroll: false });
  const again = document.getElementById('events-search');
  if (again) {
    again.focus();
    try { again.setSelectionRange(caret, caret); } catch { /* not a text field */ }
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
  const out = { view: state.view, today: (state.sky?.computedAt || state.now || new Date()).toISOString().slice(0, 10) };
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
  window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
}
/* A path or hash in the address bar opens that view. /settings and /synastry
   are served by the app shell, so a link and a refresh both land on them. */
if (!bootShared) {
  const bootView = viewFromLocation();
  state.view = bootView.view;
  if (bootView.view === 'today') state.dbPage = bootView.dbPage;
}
/* Paint the chrome and a loader in the first frame, then cast the chart. The
   ephemeris work is heavy enough that waiting for it leaves the page blank. */
state.booting = true;
/* One listener for both: Escape and a press outside the account menu. */
wireAccountMenu();
render();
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
/* Assistant removed: it could not be scoped to the chart view only. */
