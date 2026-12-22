/* ============================================================
   ASTRAEA - Best-date finder (electional)
   The form, the running state, and the result layout: one
   recommended window, three alternatives, and the reasoning.
   ============================================================ */

import {
  ACTIVITIES, CATEGORIES, activityByKey, findWindows, explainWindow, whyPreferred,
  fmtDate, fmtDateShort, signName,
} from '../astro/election.js';
import { offsetForLocal } from '../lib/timezone.js';
import { searchPlaces, placeMeta } from './place-search.js';
import { bodyName } from '../data/content.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const isoToDate = (s) => {
  const [y, m, d] = String(s || '').split('-').map(Number);
  return y && m && d ? new Date(y, m - 1, d) : null;
};

function toneClass(score) {
  if (score >= 72) return 'good';
  if (score >= 58) return 'mid';
  return 'hard';
}

function activityGroups(selected) {
  return CATEGORIES.map((cat) => `<optgroup label="${esc(cat)}">
    ${ACTIVITIES.filter((a) => a.category === cat).map((a) =>
      `<option value="${a.key}" ${a.key === selected ? 'selected' : ''}>${esc(a.label)}</option>`).join('')}
  </optgroup>`).join('');
}

/* ------------------------------------------------------------------ */
/* results                                                            */
/* ------------------------------------------------------------------ */
function resultSection(state, natal) {
  const r = state.election.results;
  if (state.election.running) {
    return `<div class="state state-loading el-running"><div class="spinner"></div><p>Reading the sky for every moment in the range...</p></div>`;
  }
  if (!r && state.election.error) return '';
  if (!r) {
    return `<div class="card el-empty">
      <p class="el-empty-h">No search yet</p>
      <p class="muted small">Choose what you are timing and press "Find windows". The engine builds the chart of each candidate moment at the chosen place - the daily colour on the Calendar is not consulted.</p>
    </div>`;
  }
  if (!r.recommendation) {
    return `<div class="card"><p>No window scored above the qualifying threshold in this range. Widen the dates, the hours, or turn off the strict void-of-course filter.</p></div>`;
  }

  const best = r.recommendation;
  const ex = explainWindow(best, natal, r.activity, r.offset);

  const altCards = r.alternatives.map((alt) => {
    const a = explainWindow(alt, natal, r.activity, r.offset);
    return `<div class="el-alt">
      <div class="el-alt-top">
        <div>
          <div class="el-alt-date">${esc(fmtDateShort(alt.start))}</div>
          <div class="el-alt-time">${esc(a.time)}</div>
        </div>
        <span class="el-badge ${toneClass(alt.score)}">${esc(a.suitability)}</span>
      </div>
      <div class="el-alt-moon">Moon in ${esc(signName(alt.slots[0].moonSign))}${alt.slots[0].voc ? ' | void' : ''} | ${alt.score}/100</div>
      <p class="el-alt-why">${esc(whyPreferred(best, alt, r.activity))}</p>
    </div>`;
  }).join('');

  const fallbackNote = best.fallback
    ? `<div class="notice" style="margin-bottom:16px">Nothing in the range clears the strict rules. This is the least compromised moment found - read the complications before using it.</div>`
    : '';

  return `
  ${fallbackNote}
  <div class="card el-hero">
    <div class="el-hero-main">
      <p class="eyebrow" style="margin-bottom:6px">Recommended for ${esc(r.activity.label.toLowerCase())}</p>
      <h2 class="el-date">${esc(ex.date)}</h2>
      <p class="el-weekday">${esc(ex.weekday)} | ${esc(r.activity.category)}</p>
      <div class="el-time">${esc(ex.time)} <span>local time at ${esc(state.election.placeLabel || 'the chosen place')}</span></div>
    </div>
    <div class="el-score ${toneClass(best.score)}">
      <div class="el-score-n">${best.score}</div>
      <div class="el-score-l">${esc(ex.suitability)} suitability</div>
    </div>
  </div>

  <div class="el-grid">
    <div class="card el-block">
      <div class="card-head"><div class="card-title">Moon condition</div></div>
      <p class="el-strong">${esc(ex.moon.headline)}</p>
      <p>${esc(ex.moon.body)}</p>
    </div>
    <div class="card el-block">
      <div class="card-title">Ascendant</div>
      <p style="margin-top:10px">${esc(ex.ascendant)}</p>
      <p class="el-note">Judged from the actual chart of this moment at this place.</p>
    </div>
    <div class="card el-block">
      <div class="card-title">Relevant planetary aspects</div>
      <ul class="el-list">${ex.aspects.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>
    </div>
    <div class="card el-block">
      <div class="card-title">Natal compatibility</div>
      <ul class="el-list">${ex.natal.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>
    </div>
    <div class="card el-block">
      <div class="card-title">Potential complications</div>
      <ul class="el-list">${ex.complications.length
        ? ex.complications.map((c) => `<li>${esc(c)}</li>`).join('')
        : '<li>None found in the electional chart.</li>'}</ul>
    </div>
    <div class="card el-block">
      <div class="card-title">Why this window</div>
      <ul class="el-list">${ex.scoreParts.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>
    </div>
  </div>

  <h2 class="el-h2">Three alternatives</h2>
  <div class="el-alts">${altCards}</div>

  <p class="el-caveat">${r.days} days and ${r.slots} candidate moments were scored. Each window uses its own printed date, time and place, not the current-sky snapshot. The ranking is transparent but it is a timing aid, not a guarantee - traditional electional rules, applied consistently.</p>`;
}

/* ------------------------------------------------------------------ */
/* view                                                               */
/* ------------------------------------------------------------------ */
export function electionView(state) {
  /* A window is judged against the Ascendant, which moves about a degree every
     four minutes - so without a birth time there is nothing honest to show. */
  if (state.profile && state.profile.timeUnknown) {
    return `
  <p class="eyebrow">Electional astrology</p>
  <h1 style="margin-bottom:8px">Find the moment</h1>
  <div class="card el-empty">
    <p class="el-empty-h">This page needs a birth time</p>
    <p class="muted small">Election windows are judged from the Ascendant and the house cusps of your own chart, and those shift by roughly a degree every four minutes. With a noon guess the windows would be fiction, so they are left out. Enter a birth time under Birth data and this page opens.</p>
  </div>`;
  }
  const e = state.election;
  const natal = state.natal;

  return `
  <p class="eyebrow">Electional astrology</p>
  <h1 style="margin-bottom:8px">Find the moment</h1>
  <p class="muted" style="max-width:780px;margin-bottom:8px">Choose the matter, the place and the range. COSMORYTH builds the chart of every candidate moment where it will actually happen - Ascendant, its ruler, the Moon, the planetary hour, the house of the matter and your own transits - then hands back the best window and three alternatives, with the reasoning.</p>
  <p class="tiny muted" style="max-width:780px;margin-bottom:22px">Each result uses the chart of its own printed date, time and place, not the current-sky snapshot.</p>

  <form class="card el-form" id="el-form" novalidate>
    ${e.fromCalendar ? `<div class="notice el-from-calendar">
      Carried over from the Calendar: <b>${esc(fmtDate(isoToDate(e.fromCalendar) || state.sky?.computedAt || state.now || new Date()))}</b>.
      <button type="button" class="linkish" data-view="calendar">Back to the calendar</button>
    </div>` : ''}
    <div class="el-form-grid">
      <label class="field">
        <span>Activity</span>
        <select name="activity">${activityGroups(e.activity)}</select>
      </label>

      <div class="field el-place-field">
        <label for="el-place">Location</label>
        <input id="el-place" name="place" type="text" autocomplete="off" value="${esc(e.placeLabel)}"
          aria-expanded="false" aria-controls="el-results" aria-autocomplete="list" placeholder="Where will it happen?">
        <div class="place-results" id="el-results" role="listbox" aria-label="Place results"></div>
        <div class="place-chosen" id="el-chosen" aria-live="polite">
          ${e.lat != null ? `<span class="place-meta">${e.lat.toFixed(2)}, ${e.lon.toFixed(2)}${e.tz ? ` | ${esc(e.tz)}` : ''}</span>` : '<span class="place-meta">Search for the city - the chart depends on it.</span>'}
        </div>
      </div>

      <label class="field"><span>From</span><input type="date" name="from" value="${esc(e.from)}"></label>
      <label class="field"><span>To</span><input type="date" name="to" value="${esc(e.to)}"></label>
      <label class="field"><span>Earliest time</span><input type="time" name="start" value="${esc(e.start)}"></label>
      <label class="field"><span>Latest time</span><input type="time" name="end" value="${esc(e.end)}"></label>
    </div>

    <div class="el-checks">
      <label class="el-check"><input type="checkbox" name="strict" ${e.strict ? 'checked' : ''}><span>Exclude a void-of-course Moon</span></label>
      <label class="el-check"><input type="checkbox" name="weekends" ${e.skipWeekends ? 'checked' : ''}><span>Weekdays only</span></label>
    </div>
    <p class="el-hint" id="el-tz-hint">Times are local to ${e.lat != null ? esc(e.placeLabel || 'the chosen place') : 'the chosen place'}${e.tz ? ` (${esc(e.tz)})` : ''}. On the sample chart the location starts empty so the search uses your own place.</p>

    <div class="el-actions">
      <button class="btn primary" type="submit">${e.results ? 'Search again' : 'Find windows'}</button>
      <span class="el-hint">Scored at 20-minute steps across the range.</span>
    </div>
    ${e.error ? `<p class="el-error state state-error" role="alert">${esc(e.error)}</p>` : ''}
  </form>

  <details class="card el-method">
    <summary>How the ranking works</summary>
    <p class="small muted">Each candidate moment is scored from 0 to 100 from the chart of that moment at the chosen place. Suitability bands: High from 72, Good from 60, Workable from 48. The search keeps every moment with a score of 50 or more and no void-of-course Moon (when that option is on), then groups touching 20-minute steps into windows. A window score is 60 per cent of its average plus 40 per cent of its peak. Windows are sorted by score first, then by fewer warnings, then by how well the Moon sign suits the activity. Windows with a hard warning are moved below clean ones. If the strict rules leave nothing, the search shows the least compromised moments and says so.</p>
  </details>

  <div id="el-output">${resultSection(state, natal)}</div>`;
}

/* ------------------------------------------------------------------ */
/* wiring                                                             */
/* ------------------------------------------------------------------ */
export function wireElection(root, { state, onChange }) {
  const form = root.querySelector('#el-form');
  if (!form) return;
  const e = state.election;

  /* place search */
  const input = root.querySelector('#el-place');
  const resultsEl = root.querySelector('#el-results');
  const chosenEl = root.querySelector('#el-chosen');
  let items = [];
  let timer = null;
  let controller = null;

  const tzHintEl = root.querySelector('#el-tz-hint');

  const paintChosen = () => {
    chosenEl.innerHTML = e.lat != null
      ? `<span class="place-meta">${e.lat.toFixed(2)}, ${e.lon.toFixed(2)}${e.tz ? ` | ${esc(e.tz)}` : ''}</span>`
      : '<span class="place-meta">Search for the city - the chart depends on it.</span>';
    if (tzHintEl) {
      tzHintEl.textContent = `Times are local to ${e.lat != null ? (e.placeLabel || 'the chosen place') : 'the chosen place'}${e.tz ? ` (${e.tz})` : ''}. On the sample chart the location starts empty so the search uses your own place.`;
    }
  };

  input.addEventListener('input', () => {
    e.placeLabel = input.value;
    const q = input.value.trim();
    clearTimeout(timer);
    if (controller) controller.abort();
    if (q.length < 2) { resultsEl.classList.remove('open'); resultsEl.innerHTML = ''; return; }
    timer = setTimeout(async () => {
      controller = new AbortController();
      try {
        items = await searchPlaces(q, { signal: controller.signal });
        if (!items.length) {
          resultsEl.innerHTML = '<div class="place-item">No match - try a larger nearby city.</div>';
          resultsEl.classList.add('open');
          return;
        }
        resultsEl.innerHTML = items.map((r, i) =>
          `<button type="button" class="place-item" data-i="${i}" role="option">${esc(r.name)}<span>${esc(placeMeta(r))}</span></button>`).join('');
        resultsEl.classList.add('open');
      } catch (err) {
        if (err.name !== 'AbortError') {
          resultsEl.innerHTML = '<div class="place-item">Place lookup is unavailable - try again.</div>';
          resultsEl.classList.add('open');
        }
      }
    }, 260);
  });

  resultsEl.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-i]');
    if (!btn) return;
    const r = items[Number(btn.dataset.i)];
    if (!r) return;
    e.lat = r.lat; e.lon = r.lon; e.tz = r.timezone;
    e.placeLabel = r.label;
    input.value = r.label;
    resultsEl.classList.remove('open');
    resultsEl.innerHTML = '';
    paintChosen();
  });

  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const fd = new FormData(form);
    e.activity = String(fd.get('activity'));
    e.from = String(fd.get('from'));
    e.to = String(fd.get('to'));
    e.start = String(fd.get('start'));
    e.end = String(fd.get('end'));
    e.strict = fd.get('strict') === 'on';
    e.skipWeekends = fd.get('weekends') === 'on';
    e.placeLabel = String(fd.get('place') || '').trim();
    e.error = null;
    e.results = null;
    e.fromCalendar = null;

    if (e.lat == null || !Number.isFinite(e.lat)) {
      e.error = 'Pick a location from the search results first.';
      onChange();
      return;
    }

    const [fy, fm, fd2] = e.from.split('-').map(Number);
    const [ty, tm, td] = e.to.split('-').map(Number);
    if (!fy || !ty || new Date(ty, tm - 1, td) < new Date(fy, fm - 1, fd2)) {
      e.error = 'The "to" date must be on or after the "from" date.';
      onChange();
      return;
    }
    const spanDays = Math.round((new Date(ty, tm - 1, td) - new Date(fy, fm - 1, fd2)) / 86400000);
    if (spanDays > 61) {
      e.error = 'Keep the range to 62 days or fewer so the search stays quick.';
      onChange();
      return;
    }

    const [sh, sm] = (e.start || '09:00').split(':').map(Number);
    const [eh, em] = (e.end || '18:00').split(':').map(Number);
    if (eh * 60 + em <= sh * 60 + sm) {
      e.error = 'The latest time must be after the earliest time.';
      onChange();
      return;
    }

    e.running = true;
    onChange();

    setTimeout(() => {
      try {
        const offset = e.tz ? offsetForLocal(e.tz, fy, fm, fd2, 12, 0) : Number(state.profile.offset);
        const res = findWindows({
          natal: state.natal,
          activity: activityByKey(e.activity),
          lat: e.lat,
          lon: e.lon,
          offset,
          fromDate: new Date(fy, fm - 1, fd2),
          toDate: new Date(ty, tm - 1, td),
          startHour: sh,
          endHour: eh,
          stepMinutes: 20,
          skipWeekends: e.skipWeekends,
          strictVoid: e.strict,
        });
        res.offset = offset;
        e.results = res;
      } catch (err) {
        e.error = 'The search failed: ' + (err?.message || 'unknown error');
      } finally {
        e.running = false;
        onChange();
      }
    }, 30);
  });
}

export { defaultElection } from '../lib/election-default.js';
