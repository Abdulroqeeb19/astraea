import { state, DEFAULT_PROFILE } from '../state.js';
import { profileSig } from '../lib/profile-sig.js';
import { openModal, closeModal } from '../lib/modal.js';
import { searchPlaces, placeMeta } from './place-search.js';
import { offsetForLocal, zoneAbbr, isValidZone, todayIn, dayZone } from '../lib/timezone.js';
import {
  esc, pad, fmtOffset, fmtLong,
} from '../lib/format.js';

const STORE = 'cosmoryth.profile.v2';

let _render = null, _compute = null, _replacePageHash = null;
let _target = 'main';
export function setBirthFns(fns) {
  _render = fns.render;
  _compute = fns.compute;
  _replacePageHash = fns.replacePageHash;
}

function saveProfile() {
  try { localStorage.setItem(STORE, JSON.stringify(state.profile)); } catch (e) { /* ignore */ }
}

/* ------------------------------------------------------------------ */
/* birth modal                                                         */
/* ------------------------------------------------------------------ */

export function wireBirthPlace(root) {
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

export function openBirthModal(target = 'main') {
  _target = target;
  /* A first visit holds only the sample chart, so the form starts empty: the
     reader should not be offered Alex Rivera's details as their own. */
  const base = target === 'b' ? (state.synastryB || state.profile) : state.profile;
  const p = base.sample
    ? { ...base, name: '', date: '', time: '', offset: '', lat: '', lon: '', place: '', timezone: '' }
    : base;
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
      root.querySelector('#place-chosen').innerHTML = '<span class="place-err" role="alert">Pick your birth place from the list, or enter its coordinates by hand - the houses depend on them.</span>';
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
      root.querySelector('#place-chosen').innerHTML = `<span class="place-err" role="alert">Check the birth details - we still need ${esc(missing.join(', '))}.</span>`;
      root.querySelector('#manual-place').open = true;
      return;
    }
    const nextProfile = {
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
    };
    if (_target === 'a') {
      castProfile(nextProfile);
      state.view = 'synastry';
      if (_render) _render({ scroll: false });
      return;
    }
    if (_target === 'b') {
      state.synastryB = nextProfile;
      try { localStorage.setItem('cosmoryth.synastryB.v1', JSON.stringify(nextProfile)); } catch (e) { /* ignore */ }
      closeModal();
      state.view = 'synastry';
      if (_render) _render({ scroll: false });
    } else {
      castProfile(nextProfile);
    }
  });
}

/**
 * Save edited birth data and rebuild the app.
 * The modal closes and the loader paints before any ephemeris work, so the click
 * is acknowledged in one frame instead of freezing for a few hundred milliseconds.
 */
export function castProfile(next) {
  const changed = profileSig(next) !== profileSig(state.profile);
  state.profile = next;
  state.shared = false;
  saveProfile();
  closeModal();
  state.nextMonth = null;
  // A cast - first or re-cast - always lands on the personal dashboard.
  state.view = 'today';
  state.dbPage = 0;
  if (_replacePageHash) _replacePageHash(0);
  if (!changed) {
    if (_render) _render({ scroll: false });
    return;
  }
  state.casting = { name: next.name };
  if (_render) _render({ scroll: false });
  setTimeout(() => {
    if (_compute) _compute();
    state.casting = null;
    if (_render) _render({ scroll: false });
  }, 16);
}
