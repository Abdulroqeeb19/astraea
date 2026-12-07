/**
 * Risk calendar: a month of electional scores for the matters where money is
 * put at risk - an investment, a lotto ticket, a casino session and a sports
 * bet. It uses the same engine as Best dates, sampled hour by hour across each
 * day at the chosen place, so the month answers "which day, which hours" while
 * that page refines a single day at 20-minute steps.
 *
 * The ranking is a timing aid. A draw or a match has the odds it has; nothing
 * here changes them, and the page says so.
 */
import { positionsAt, nextMoonIngress } from '../astro/astronomy.js';
import { evaluateMoment, activityByKey } from '../astro/election.js';
import { offsetForLocal, isValidZone } from '../lib/timezone.js';
import { SIGNS } from '../data/content.js';
import { searchPlaces, placeMeta } from './place-search.js';
import { current as entitlementsNow } from '../lib/entitlements.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const hhmm = (mins) => `${pad(Math.floor(mins / 60))}:${pad(mins % 60)}`;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const RISK_ACTIVITIES = [
  { key: 'investment', label: 'Investment', blurb: 'Capital committed to grow: shares, a venture, a purchase you expect to return more than it cost.' },
  { key: 'lottery-ticket', label: 'Lottery and lotto', blurb: 'A ticket in a draw or a lotto. Fixed odds, decided by the draw, not by the hour.' },
  { key: 'casino-gambling', label: 'Casino play', blurb: 'Table games and casino sessions, judged from the fifth house of speculation.' },
  { key: 'sports-betting', label: 'Sports bet', blurb: 'A wager on a match or an event, with Mars for the contest and Jupiter for the return.' },
];

const RISK_BY_KEY = Object.fromEntries(RISK_ACTIVITIES.map((a) => [a.key, a]));
const isoOf = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;

/* One scale, used by the cells, the legend and the detail badge, so the words
   on the page cannot drift apart. The line for a usable hour is 50. */
export const SCORE_BANDS = [
  { key: 'strong', min: 70, label: 'Strong', range: 'Strong 70 and up', dot: 'green' },
  { key: 'workable', min: 50, label: 'Workable', range: 'Workable 50 to 69', dot: 'amber' },
  { key: 'weak', min: 0, label: 'Weak', range: 'Weak under 50', dot: 'red' },
];
export const scoreBand = (score) => SCORE_BANDS.find((b) => score >= b.min) || SCORE_BANDS[SCORE_BANDS.length - 1];
const toneOf = (score) => scoreBand(score).key;

/* ------------------------------------------------------------------ */
/* the month scan                                                     */
/* ------------------------------------------------------------------ */

/** Best hour of a day plus the longest clean run of qualifying hours. */
function summariseDay(list, stepMinutes) {
  const best = list.reduce((a, b) => (b.score > a.score ? b : a), list[0]);
  let block = null;
  let run = [];
  const flush = () => {
    if (run.length >= 2) {
      const candidate = {
        start: run[0].mins,
        end: run[run.length - 1].mins + stepMinutes,
        hours: run.length,
        score: Math.round(run.reduce((t, x) => t + x.score, 0) / run.length),
        peak: Math.max(...run.map((x) => x.score)),
      };
      if (!block || candidate.score > block.score ||
        (candidate.score === block.score && candidate.hours > block.hours)) block = candidate;
    }
    run = [];
  };
  for (const s of list) {
    if (s.score >= 50 && !s.voc) {
      if (run.length && s.mins - run[run.length - 1].mins !== stepMinutes) flush();
      run.push(s);
    } else flush();
  }
  flush();
  return {
    score: best.score,
    bestMins: best.mins,
    bestTime: hhmm(best.mins),
    voc: best.voc,
    flags: [...new Set(best.flags)],
    moonSign: best.moonSign,
    phase: best.phase,
    illum: best.illum,
    hourRuler: best.hour,
    block: block
      ? { ...block, startTime: hhmm(block.start), endTime: hhmm(block.end) }
      : null,
    blockHours: block ? block.hours : 0,
  };
}

/** One entry per month, place and sampling window. */
const CACHE = new WeakMap();

/**
 * Score every day of a month for the four risk matters.
 *
 * Sampling is hourly by default across the waking day. Best dates is the page
 * that resolves a single day to 20-minute steps; the month only has to rank
 * days and point at the hours worth refining.
 */
export function scanRiskMonth({
  natal, y, m, lat, lon, tz, offset = 0,
  startHour = 8, endHour = 23, stepMinutes = 60,
}) {
  const key = [y, m, Number(lat).toFixed(3), Number(lon).toFixed(3), tz || offset, startHour, endHour, stepMinutes].join('|');
  let per = CACHE.get(natal);
  if (!per) { per = new Map(); CACHE.set(natal, per); }
  const hit = per.get(key);
  if (hit) return hit;

  const acts = RISK_ACTIVITIES.map((a) => ({ ...a, def: activityByKey(a.key) }));
  const dim = new Date(y, m + 1, 0).getDate();
  const days = [];

  for (let d = 1; d <= dim; d++) {
    const dayOffset = tz && isValidZone(tz) ? offsetForLocal(tz, y, m, d, 12, 0) : Number(offset);
    let ingress = null;
    try {
      ingress = nextMoonIngress(new Date(Date.UTC(y, m, d, 12) - dayOffset * 3600000));
    } catch { ingress = null; }

    const slots = Object.fromEntries(acts.map((a) => [a.key, []]));
    for (let mins = startHour * 60; mins <= endHour * 60; mins += stepMinutes) {
      const hh = Math.floor(mins / 60), mm = mins % 60;
      const dateLocal = new Date(y, m, d, hh, mm);
      const dateUTC = new Date(Date.UTC(y, m, d, hh, mm) - dayOffset * 3600000);
      /* The sky is the same for every matter at this instant. */
      const positions = positionsAt(dateUTC);
      for (const a of acts) {
        const ev = evaluateMoment({
          natal, activity: a.def, dateUTC, dateLocal,
          lat: Number(lat), lon: Number(lon), offset: dayOffset, ingress, positions,
        });
        slots[a.key].push({
          mins, score: ev.score, voc: ev.voc, flags: ev.flags,
          moonSign: ev.moonSign, phase: ev.moonPhase?.name || '',
          illum: ev.illumination, hour: ev.hour?.ruler || '',
        });
      }
    }

    const day = { iso: isoOf(y, m, d), day: d, weekday: new Date(y, m, d).getDay(), acts: {} };
    for (const a of acts) day.acts[a.key] = summariseDay(slots[a.key], stepMinutes);
    days.push(day);
  }

  const byActivity = {};
  for (const a of acts) {
    const list = days.map((day) => ({
      iso: day.iso, day: day.day, weekday: day.weekday, ...day.acts[a.key],
    }));
    const ranked = list.slice().sort((x, z) => z.score - x.score || z.blockHours - x.blockHours);
    const blocks = list.filter((x) => x.block)
      .sort((x, z) => z.block.score - x.block.score || z.block.hours - x.block.hours);
    byActivity[a.key] = {
      key: a.key,
      label: a.label,
      days: list,
      bestDay: ranked[0],
      worstDay: ranked[ranked.length - 1],
      bestBlock: blocks[0] || null,
    };
  }

  const data = {
    y, m, dim,
    place: { lat: Number(lat), lon: Number(lon), tz: tz || null, offset: Number(offset) },
    days,
    byActivity,
  };
  per.set(key, data);
  while (per.size > 8) per.delete(per.keys().next().value);
  return data;
}

/* ------------------------------------------------------------------ */
/* view state                                                         */
/* ------------------------------------------------------------------ */

function todayIso(r) {
  try {
    if (r.place.tz && isValidZone(r.place.tz)) {
      return new Intl.DateTimeFormat('en-CA', { timeZone: r.place.tz }).format(new Date());
    }
  } catch { /* fall through to the stored offset */ }
  const off = Number(r.place.offset) || 0;
  const d = new Date(Date.now() + off * 3600000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

function ensureRiskState(state) {
  if (!state.risk) {
    const p = state.profile || {};
    state.risk = {
      y: state.cursor ? state.cursor.y : new Date().getFullYear(),
      m: state.cursor ? state.cursor.m : new Date().getMonth(),
      act: 'investment',
      place: {
        label: p.place || '',
        lat: Number(p.lat),
        lon: Number(p.lon),
        tz: p.timezone && isValidZone(p.timezone) ? p.timezone : '',
        offset: Number(p.offset) || 0,
      },
      selectedIso: null,
    };
  }
  return state.risk;
}

function monthOffset(r) {
  if (r.place.tz && isValidZone(r.place.tz)) return offsetForLocal(r.place.tz, r.y, r.m, 1, 12, 0);
  return Number(r.place.offset) || 0;
}

/* ------------------------------------------------------------------ */
/* the view                                                           */
/* ------------------------------------------------------------------ */

export function riskView(state) {
  const r = ensureRiskState(state);
  const act = RISK_BY_KEY[r.act] || RISK_ACTIVITIES[0];

  /* Every hour is judged against the Ascendant, which moves about a degree
     every four minutes. A noon guess would make the ranking fiction, so this
     page refuses as Best dates does, rather than showing precise-looking
     times for a chart that does not know them. */
  if (state.profile && state.profile.timeUnknown) {
    return `<div id="risk-view">
  <p class="eyebrow">Risk calendar</p>
  <h1 style="margin-bottom:8px">A month at a glance</h1>
  <div class="card el-empty">
    <p class="el-empty-h">This page needs a birth time</p>
    <p class="muted small">Each hour is judged from the Ascendant and the house cusps of your own chart, which move by roughly a degree every four minutes. With a noon guess the ranking would be fiction, so it is left out. Enter a birth time under Birth data and this page opens.</p>
  </div>
</div>`;
  }

  if (!Number.isFinite(r.place.lat) || !Number.isFinite(r.place.lon)) {
    return `<div id="risk-view">
  <p class="eyebrow">Risk calendar</p>
  <h1 style="margin-bottom:8px">A month at a glance</h1>
  <div class="card el-empty">
    <p class="el-empty-h">Set a place first</p>
    <p class="muted small">These windows are judged from the event chart at a place. Add a birth place under Birth data, or search for a city on this page once it opens.</p>
  </div>
</div>`;
  }

  let data;
  try {
    data = scanRiskMonth({
      natal: state.natal,
      y: r.y, m: r.m,
      lat: r.place.lat, lon: r.place.lon,
      tz: r.place.tz, offset: monthOffset(r),
    });
  } catch (err) {
    console.error('risk month failed', err);
    return `<div id="risk-view">
  <p class="eyebrow">Risk calendar</p>
  <h1 style="margin-bottom:8px">A month at a glance</h1>
  <div class="state state-error" role="alert">
    <div>
      <p><b>The month could not be scored.</b> ${esc(err?.message || 'unknown error')}</p>
      <button class="btn ghost sm" type="button" data-risk-nav="today">Try the current month</button>
    </div>
  </div>
</div>`;
  }

  const month = data.byActivity[act.key];
  const days = month.days;
  const today = todayIso(r);
  const firstDow = new Date(r.y, r.m, 1).getDay();
  if (!r.selectedIso || !r.selectedIso.startsWith(`${r.y}-${pad(r.m + 1)}`)) {
    r.selectedIso = today.startsWith(`${r.y}-${pad(r.m + 1)}`) ? today : days[0].iso;
  }
  const selected = days.find((d) => d.iso === r.selectedIso) || days[0];
  const best = month.bestDay;
  const worst = month.worstDay;
  const block = month.bestBlock;

  const cells = [];
  for (let i = 0; i < firstDow; i++) cells.push('<div class="risk-day blank" aria-hidden="true"></div>');
  for (const d of days) {
    const when = d.block ? `${d.block.startTime}-${d.block.endTime}` : d.bestTime;
    cells.push(`<button class="risk-day ${toneOf(d.score)}${d.iso === r.selectedIso ? ' selected' : ''}${d.iso === today ? ' today' : ''}"
      type="button" data-risk-iso="${d.iso}" aria-pressed="${d.iso === r.selectedIso}"
      aria-label="${d.day} ${MONTHS[r.m]}: ${act.label} ${d.score} out of 100, best ${when}">
      <span class="rn">${d.day}</span>
      <span class="rs">${d.score}</span>
      <span class="rt">${when}</span>
    </button>`);
  }
  while (cells.length % 7 !== 0) cells.push('<div class="risk-day blank" aria-hidden="true"></div>');

  const flagLine = selected.flags.length
    ? `Structural warnings in the best hour: ${selected.flags.join('; ')}.`
    : 'No structural warning in the best hour.';
  const blockLine = selected.block
    ? `The cleanest block runs ${selected.block.startTime} to ${selected.block.endTime}, ${selected.block.hours} ${selected.block.hours === 1 ? 'hour' : 'hours'} at 50 or above, averaging ${selected.block.score}.`
    : selected.voc
      ? `No clean block: the best hour, ${selected.bestTime}, scores ${selected.score} but falls in a void-of-course Moon.`
      : selected.score >= 50
        ? `One hour clears the line, ${selected.bestTime} at ${selected.score}, but no second hour joins it. Use that hour alone, or refine the day in Best dates.`
        : `Nothing clears 50 that day. The best hour is ${selected.bestTime} at ${selected.score}.`;

  /* Best dates is sold on its own. A buyer of this calendar sees that plainly
     rather than a button that leads to a second paywall. */
  const customer = entitlementsNow();
  const ownsBestDates = !!customer && (customer.owner || (customer.unlocks || []).some((u) => u.feature === 'election'));

  return `<div id="risk-view">
  <p class="eyebrow">Risk calendar</p>
  <h1 style="margin-bottom:8px">A month at a glance</h1>
  <p class="muted risk-intro">The month's days and hours ranked for money put at risk, judged at ${esc(r.place.label || 'the chosen place')}. Every day is scored from the chart of its own hours - the Moon and its aspects, the Ascendant and its ruler, the house of the matter, the planetary hour and your transits. Pick a day to see why.</p>

  <div class="cal-toolbar">
    <div class="cal-month">${MONTHS[r.m]} <span>${r.y}</span></div>
    <div class="nav-btns">
      <button class="icon-btn" type="button" data-risk-nav="prev" aria-label="Previous month">&lt;</button>
      <button class="icon-btn" type="button" data-risk-nav="next" aria-label="Next month">&gt;</button>
      <button class="btn ghost sm" type="button" data-risk-nav="today" style="height:36px">Today</button>
    </div>
    ${ownsBestDates ? '<button class="btn ghost sm" type="button" data-view="election" style="margin-left:auto">Best dates</button>' : ''}
  </div>

  <div class="risk-controls">
    <div class="risk-chips" role="group" aria-label="What the money is on">
      ${RISK_ACTIVITIES.map((a) => `<button class="risk-chip" type="button" data-risk-act="${a.key}" aria-pressed="${a.key === act.key}">${a.label}</button>`).join('')}
    </div>
    <div class="field risk-place">
      <label for="risk-place">Judged at</label>
      <input id="risk-place" name="place" type="text" autocomplete="off" value="${esc(r.place.label)}"
        aria-expanded="false" aria-controls="risk-results" aria-autocomplete="list"
        placeholder="Search for a city">
      <div class="place-results" id="risk-results" role="listbox" aria-label="Place results"></div>
      <span class="place-meta">${Number(r.place.lat).toFixed(2)}, ${Number(r.place.lon).toFixed(2)}${r.place.tz ? ` | ${esc(r.place.tz)}` : ''}</span>
    </div>
  </div>

  <div class="card" style="padding:16px">
    <p class="risk-blurb">${esc(act.blurb)}</p>
    <div class="risk-grid">
      ${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => `<div class="dow">${d}</div>`).join('')}
      ${cells.join('')}
    </div>
    <div class="legend risk-legend">
      ${SCORE_BANDS.map((b) => `<span class="li"><i class="dot ${b.dot}"></i> ${b.range}</span>`).join('')}
    </div>
    <p class="tiny muted risk-note">The number in each cell is the score of the day's best hour; the time under it is the cleanest block of qualifying hours (50 or above), or the single best hour when nothing runs. Scored hour by hour from the event chart at the chosen place, with the same rules as Best dates, which refines one day at 20-minute steps.</p>
  </div>

  <div class="grid cols-3" style="margin-top:18px">
    <div class="card tight">
      <div class="tiny muted" style="letter-spacing:.18em;text-transform:uppercase">Best day</div>
      <div class="risk-figure">${best.day} ${MONTHS_SHORT[r.m]} | ${best.score}</div>
      <div class="small muted" style="margin-top:4px">${best.block ? `Clean block ${best.block.startTime}-${best.block.endTime}.` : `Best hour ${best.bestTime}.`} ${SIGNS[best.moonSign].name} Moon.</div>
    </div>
    <div class="card tight">
      <div class="tiny muted" style="letter-spacing:.18em;text-transform:uppercase">Best block</div>
      <div class="risk-figure">${block ? `${block.block.startTime}-${block.block.endTime}` : 'None'}</div>
      <div class="small muted" style="margin-top:4px">${block
        ? `${block.day} ${MONTHS_SHORT[r.m]}, ${block.block.hours} ${block.block.hours === 1 ? 'hour' : 'hours'} at ${block.block.score}.`
        : 'No day holds two clean hours together this month. Widen the matter or take the best single hour.'}</div>
    </div>
    <div class="card tight">
      <div class="tiny muted" style="letter-spacing:.18em;text-transform:uppercase">Keep it small</div>
      <div class="risk-figure">${worst.day} ${MONTHS_SHORT[r.m]} | ${worst.score}</div>
      <div class="small muted" style="margin-top:4px">${worst.score >= 50 ? 'Weakest day of the month for this matter.' : 'No hour clears 50 that day.'} ${SIGNS[worst.moonSign].name} Moon.</div>
    </div>
  </div>

  <div class="card risk-detail">
    <div class="card-head">
      <div class="card-title">${DOW[selected.weekday]}, ${selected.day} ${MONTHS[r.m]}<small>${esc(act.label)} at ${esc(r.place.label || 'the chosen place')}</small></div>
      <span class="pill ${scoreBand(selected.score).dot}">${selected.score} | ${scoreBand(selected.score).label}</span>
    </div>
    <p><b>${blockLine}</b></p>
    <p class="small muted">Moon in ${SIGNS[selected.moonSign].name}${selected.phase ? `, ${selected.phase.toLowerCase()}` : ''}, ${Math.round((selected.illum || 0) * 100)}% lit${selected.hourRuler ? ` | best hour ruled by ${selected.hourRuler}` : ''}.</p>
    <p class="small muted">${esc(flagLine)}</p>
    <div class="el-actions">
      ${ownsBestDates
        ? `<button class="btn ghost sm" type="button" data-voc-election="${act.key}:${selected.iso}">Open ${selected.day} ${MONTHS_SHORT[r.m]} in Best dates</button>
      <span class="tiny muted">That page scores every 20-minute moment of the day and gives the full reasoning.</span>`
        : '<span class="tiny muted">Best dates is a separate unlock. This calendar stands on its own: pick a day, read its hours, and keep the search to the hours shown here.</span>'}
    </div>
  </div>

  <p class="el-caveat">A timing aid, not a forecast of a return. Draws and matches carry the odds they carry; no hour changes them. An investment decision also needs the numbers, the terms and your own judgement. Nothing here is financial advice.</p>
</div>`;
}

/* ------------------------------------------------------------------ */
/* wiring                                                             */
/* ------------------------------------------------------------------ */

export function wireRisk(root, { state, onChange }) {
  const r = state.risk;
  if (!r) return;
  let items = [];
  let timer = null;
  let controller = null;

  root.addEventListener('click', (ev) => {
    const nav = ev.target.closest('[data-risk-nav]');
    if (nav) {
      ev.preventDefault();
      if (nav.dataset.riskNav === 'prev' || nav.dataset.riskNav === 'next') {
        const d = new Date(r.y, r.m + (nav.dataset.riskNav === 'next' ? 1 : -1), 1);
        r.y = d.getFullYear();
        r.m = d.getMonth();
      } else {
        const now = new Date();
        r.y = now.getFullYear();
        r.m = now.getMonth();
      }
      r.selectedIso = null;
      onChange();
      return;
    }
    const actBtn = ev.target.closest('[data-risk-act]');
    if (actBtn) {
      ev.preventDefault();
      r.act = actBtn.dataset.riskAct;
      onChange();
      return;
    }
    const dayBtn = ev.target.closest('[data-risk-iso]');
    if (dayBtn) {
      ev.preventDefault();
      r.selectedIso = dayBtn.dataset.riskIso;
      onChange();
      return;
    }
    const placeBtn = ev.target.closest('[data-risk-place]');
    if (placeBtn) {
      ev.preventDefault();
      const item = items[Number(placeBtn.dataset.riskPlace)];
      if (item) {
        r.place = { label: item.label, lat: item.lat, lon: item.lon, tz: item.timezone, offset: r.place.offset };
        r.selectedIso = null;
        onChange();
      }
      return;
    }
    if (ev.target.closest('[data-risk-dismiss]')) {
      const list = root.querySelector('#risk-results');
      if (list) { list.innerHTML = ''; list.classList.remove('open'); }
    }
  });

  const input = root.querySelector('#risk-place');
  const resultsEl = root.querySelector('#risk-results');
  if (!input || !resultsEl) return;

  const close = () => {
    resultsEl.classList.remove('open');
    resultsEl.innerHTML = '';
    input.setAttribute('aria-expanded', 'false');
  };

  input.addEventListener('input', () => {
    const q = input.value.trim();
    items = [];
    close();
    if (timer) clearTimeout(timer);
    if (controller) controller.abort();
    if (q.length < 2) return;
    timer = setTimeout(async () => {
      controller = new AbortController();
      try {
        items = await searchPlaces(q, { signal: controller.signal });
        if (!items.length) {
          resultsEl.innerHTML = '<div class="place-item">No match - try a larger nearby city.</div>';
          resultsEl.classList.add('open');
          input.setAttribute('aria-expanded', 'true');
          return;
        }
        resultsEl.innerHTML = items.map((p, i) =>
          `<button type="button" class="place-item" role="option" data-risk-place="${i}">${esc(p.name)}<span>${esc(placeMeta(p))}</span></button>`).join('');
        resultsEl.classList.add('open');
        input.setAttribute('aria-expanded', 'true');
      } catch (err) {
        if (err?.name === 'AbortError') return;
        resultsEl.innerHTML = '<div class="place-item">Place lookup is unavailable - try again.</div>';
        resultsEl.classList.add('open');
        input.setAttribute('aria-expanded', 'true');
      }
    }, 250);
  });

  input.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') close();
  });
}
