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

/* Several phrasings per event type, picked by calendar day, so one year of
   events does not repeat the same sentence forty times. */
const VARIANTS = {
  eclipse: [
    (s, h) => `${s} - the eclipse degree falls in your ${h} house. The nodal axis is on your chart; read the house theme, not the drama.`,
    (s, h) => `${s}, landing in your ${h} house. Treat this as a reset in that department and keep plans flexible for a week.`,
    (s, h) => `${s}. For you it touches the ${h} house: notice what ends, and let it end without forcing a replacement.`,
  ],
  phase: [
    (s, h) => `${s} | this lunation falls in your ${h} house.`,
    (s, h) => `${s}, lighting up your ${h} house. A good moment to name one intention for that area.`,
    (s, h) => `${s}. Your ${h} house is the stage for this one; keep the focus there.`,
  ],
  station: [
    (b, s, h) => `${b} at ${s} | in your ${h} house.`,
    (b, s, h) => `${b} pauses at ${s}, in your ${h} house. Slow down and re-read what that department is doing.`,
    (b, s, h) => `${b} holds at ${s}. It touches your ${h} house; give the matter there a second look rather than a push.`,
  ],
  aspect: [
    (a, b, s1, s2) => `${a} in ${s1} ${b.aspect.name.toLowerCase()} ${b.body} in ${s2} - exact. This is a sky-level signature that sets the tone for weeks.`,
    (a, b, s1, s2) => `${a} in ${s1} and ${b.body} in ${s2} form an exact ${b.aspect.name.toLowerCase()}. Expect the theme to echo for several weeks.`,
    (a, b, s1, s2) => `${a} in ${s1} meets ${b.body} in ${s2} at an exact ${b.aspect.name.toLowerCase()}. A slow background note, not a single-day event.`,
  ],
  ingress: [
    (b, s, h) => `${b} crosses into ${s} - the themes of your ${h} house change gear. Read an ingress as a season, not a day.`,
    (b, s, h) => `${b} enters ${s}, shifting the tone of your ${h} house for the weeks ahead.`,
    (b, s, h) => `${b} moves into ${s}. Your ${h} house gets a new season of focus.`,
  ],
};

const pickVariant = (list, ev) => list[(ev.when.getUTCDate() + ev.when.getUTCMonth()) % list.length];

function eventDetailText(ev, natal) {
  const t = ev.positions || positionsAt(ev.when);
  if (ev.type === 'eclipse') {
    const lon = ev.kind === 'solar' ? t.Sun.lon : t.Moon.lon;
    return pickVariant(VARIANTS.eclipse, ev)(`${degSafe(lon)} ${signName(lon)}`, ordinalSafe(houseOf(lon, natal.cusps)));
  }
  if (ev.type === 'phase') {
    return pickVariant(VARIANTS.phase, ev)(`${degSafe(t.Moon.lon)} ${signName(t.Moon.lon)}`, ordinalSafe(houseOf(t.Moon.lon, natal.cusps)));
  }
  if (ev.type === 'station') {
    return pickVariant(VARIANTS.station, ev)(ev.body, `${degSafe(t[ev.body].lon)} ${signName(t[ev.body].lon)}`, ordinalSafe(houseOf(t[ev.body].lon, natal.cusps)));
  }
  if (ev.type === 'aspect') {
    const a = t[ev.bodyA], b = t[ev.bodyB];
    return pickVariant(VARIANTS.aspect, ev)(ev.bodyA, { ...ev, body: ev.bodyB }, signName(a.lon), signName(b.lon));
  }
  if (ev.type === 'ingress') {
    return pickVariant(VARIANTS.ingress, ev)(ev.body, SIGNS[ev.sign].name, ordinalSafe(houseOf(ev.sign * 30, natal.cusps)));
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
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const filters = [
    ['all', 'All'], ['eclipse', 'Eclipses'], ['phase', 'Lunations'],
    ['station', 'Stations'], ['aspect', 'Major aspects'], ['ingress', 'Ingresses'],
  ];
  /* "Stations" is the plain word for the points where a body turns retrograde
     or direct. The filter matches the type key station. */
  const query = String(state.eventQuery || '').trim().toLowerCase();
  const inFilter = state.events.filter((e) => state.eventFilter === 'all' || e.type === state.eventFilter);
  const list = inFilter.filter((e) => {
    if (!query) return true;
    const hay = `${e.label} ${e.type} ${e.body || ''} ${e.bodyA || ''} ${e.bodyB || ''} ${eventDetailText(e, state.natal)}`.toLowerCase();
    return hay.includes(query);
  });

  /* Completeness check: a twelve-month scan has two lunations a month on
     average (new and full), about 24 in total. If fewer arrive, the page says
     so rather than quietly showing a short list. */
  const lun = state.events.filter((e) => e.type === 'phase');
  const newMoons = lun.filter((e) => e.kind === 'newmoon').length;
  const fullMoons = lun.filter((e) => e.kind === 'fullmoon').length;
  const expectedLunations = 22;
  const complete = lun.length >= expectedLunations;
  const counts = {
    eclipse: state.events.filter((e) => e.type === 'eclipse').length,
    phase: lun.length,
    station: state.events.filter((e) => e.type === 'station').length,
    aspect: state.events.filter((e) => e.type === 'aspect').length,
    ingress: state.events.filter((e) => e.type === 'ingress').length,
  };
  const PER_PAGE = 20;
  const pages = Math.max(1, Math.ceil(list.length / PER_PAGE));
  const page = Math.min(Math.max(1, Number(state.eventPage) || 1), pages);
  state.eventPage = page;
  const pageList = list.slice((page - 1) * PER_PAGE, page * PER_PAGE);

  let lastMonth = null;
  const rows = [];
  for (const ev of pageList) {
    const local = new Date(ev.when.getTime() + offset * 3600000);
    const monthKey = `${local.getUTCFullYear()}-${local.getUTCMonth()}`;
    if (monthKey !== lastMonth) {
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

  return `
    <p class="eyebrow">Sky events | next twelve months</p>
    <h1 style="margin-bottom:8px">What the sky is about to do</h1>
    <p class="muted" style="max-width:720px;margin-bottom:22px">Every station, eclipse, lunation and exact outer-planet aspect for the coming year, read against your own chart. Dates are shown in your day timezone (${fmtOffset(offset)}${state.dayZone?.tz ? `, ${esc(state.dayZone.tz)}` : ''}).</p>
    <div class="filter-row">
      ${filters.map(([k, label]) => `<button class="filter ${state.eventFilter === k ? 'active' : ''}" data-filter="${k}">${label}</button>`).join('')}
    </div>
    <div class="events-tools">
      <label class="sr-only" for="events-search">Search events</label>
      <input id="events-search" type="search" class="events-search" data-events-search value="${esc(state.eventQuery || '')}" placeholder="Search events, signs or bodies" autocomplete="off">
      <span class="small muted" role="status">${list.length} of ${state.events.length} events | ${counts.phase} lunations (${newMoons} new, ${fullMoons} full), ${counts.eclipse} eclipses, ${counts.station} stations, ${counts.ingress} ingresses, ${counts.aspect} aspects</span>
    </div>
    ${complete ? '' : `<p class="notice">Completeness check: only ${lun.length} lunations were found for the next twelve months. About ${expectedLunations} are expected. Treat the lunation list as incomplete.</p>`}
    ${list.length ? `<div class="card" style="padding:8px 22px 22px">${rows.join('')}</div>` : '<p class="card muted">No event matches this filter and search. Clear the search or choose another filter.</p>'}
    ${list.length > PER_PAGE ? `<div class="events-pager">
      <button class="btn ghost sm" type="button" data-event-page="prev" ${page === 1 ? 'disabled' : ''}>Previous</button>
      <span class="small muted">Page ${page} of ${pages}</span>
      <button class="btn ghost sm" type="button" data-event-page="next" ${page === pages ? 'disabled' : ''}>Next</button>
    </div>` : ''}`;
}
