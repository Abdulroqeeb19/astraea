import { state } from '../state.js';
import * as F from '../astro/forecast.js';
import { SIGNS, PLANETS } from '../data/content.js';
import { positionsAt, houseOf } from '../astro/astronomy.js';
import { esc, pad, fmtOffset } from '../lib/format.js';
import { dayOffsetFor } from '../lib/day.js';
import { natalSig } from '../lib/profile-sig.js';
import { getRender } from '../lib/render-registry.js';

let eventsCache = null;
export function resetEventsCache() { eventsCache = null; }
const nowAt = () => state.sky?.computedAt || state.now || new Date();
const eventsKey = (p) => `${natalSig(p)}|${dayOffsetFor(p, nowAt())}|${nowAt().toISOString().slice(0, 7)}`;

export function getEvents() {
  if (state.events) return state.events;
  const key = eventsKey(state.profile);
  if (eventsCache && eventsCache.key === key) {
    state.events = eventsCache.events;
    return state.events;
  }
  try {
    state.events = F.collectEvents(state.natal, nowAt(), dayOffsetFor(state.profile, nowAt()), 12);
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
    return `${degSafe(lon)} ${signName(lon)} - the eclipse degree falls in your ${ordinalSafe(houseOf(lon, natal.cusps))} house. The nodal axis is on your chart; read the house theme, not the drama.`;
  }
  if (ev.type === 'phase') {
    return `${degSafe(t.Moon.lon)} ${signName(t.Moon.lon)} | triggers your ${ordinalSafe(houseOf(t.Moon.lon, natal.cusps))} house.`;
  }
  if (ev.type === 'station') {
    return `${ev.body} at ${degSafe(t[ev.body].lon)} ${signName(t[ev.body].lon)} | in your ${ordinalSafe(houseOf(t[ev.body].lon, natal.cusps))} house.`;
  }
  if (ev.type === 'aspect') {
    const a = t[ev.bodyA], b = t[ev.bodyB];
    return `${ev.bodyA} in ${signName(a.lon)} ${ev.aspect.name.toLowerCase()} ${ev.bodyB} in ${signName(b.lon)} - exact. This is a sky-level signature that sets the tone for weeks.`;
  }
  if (ev.type === 'ingress') {
    return `${ev.body} crosses into ${SIGNS[ev.sign].name} - the themes of your ${ordinalSafe(houseOf(ev.sign * 30, natal.cusps))} house change gear. Read an ingress as a season, not a day.`;
  }
  return '';
}

// helpers to avoid importing format ordinal? use content ordinal
import { ordinal } from '../data/content.js';
import { degOf, signNameOf } from '../lib/format.js';

function degSafe(lon) { return degOf(lon); }
function signName(lon) { return signNameOf(lon); }
function ordinalSafe(n) { return ordinal(n); }

export function renderEvents() {
  if (!state.events) {
    setTimeout(() => {
      getEvents();
      const r = getRender();
      if (r) r();
    }, 40);
    return `<p class="eyebrow">Sky events</p>
      <div class="loading"><span class="spinner"></span><span>Reading twelve months of sky...</span></div>`;
  }
  const offset = dayOffsetFor(state.profile, nowAt());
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
      const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
      rows.push(`<div class="eyebrow" style="margin-top:26px">${MONTHS[local.getUTCMonth()]} ${local.getUTCFullYear()}</div>`);
      lastMonth = monthKey;
    }
    rows.push(`<div class="event ${ev.severity === 'major' ? 'major' : ''}">
      <div class="when"><b>${local.getUTCDate()}</b>${['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][local.getUTCMonth()]} ${local.getUTCFullYear()}</div>
      <div class="medal">${ev.glyph || ''}</div>
      <div>
        <div class="title">${esc(ev.label)}</div>
        <div class="detail">${esc(eventDetailText(ev, state.natal))}</div>
        ${ev.hits?.length ? `<div class="personal">
          ${ev.hits.map((h) => `<span class="chip">${PLANETS[h.transit]?.glyph ?? ''} ${h.transit} ${h.aspect.name.toLowerCase()} your ${h.natalPoint}</span>`).join('')}
        </div>` : ''}
        <div class="dd-inline">
          <div class="do"><div class="h">Do</div><ul>${ev.guidance.dos.map((d) => `<li>${esc(d)}</li>`).join('')}</ul></div>
          <div class="dont"><div class="h">Don\\'t</div><ul>${ev.guidance.donts.map((d) => `<li>${esc(d)}</li>`).join('')}</ul></div>
        </div>
      </div>
    </div>`);
  }

  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  return `
    <p class="eyebrow">Sky events | next twelve months</p>
    <h1 style="margin-bottom:8px">What the sky is about to do</h1>
    <p class="muted" style="max-width:720px;margin-bottom:22px">Every station, eclipse, lunation and exact outer-planet aspect for the coming year, read against your own chart. Dates are shown in your day timezone (${fmtOffset(offset)}${state.dayZone?.tz ? `, ${esc(state.dayZone.tz)}` : ''}).</p>
    <div class="filter-row">
      ${filters.map(([k, label]) => `<button class="filter ${state.eventFilter === k ? 'active' : ''}" data-filter="${k}">${label}</button>`).join('')}
    </div>
    <div class="card" style="padding:8px 22px 22px">${rows.join('')}</div>`;
}
