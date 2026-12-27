import { state } from '../state.js';
import { SIGNS, HOUSES, ordinal } from '../data/content.js';
import { esc } from '../lib/format.js';

// Planet-focused remedies: each option maps to a natal placement.
const FOCUS_OPTIONS = ['Sun', 'Moon', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Pluto'];
function focusFromUrl() {
  try { return new URLSearchParams(window.location.search).get('focus'); } catch (e) { return null; }
}
function validFocus(value) {
  const v = String(value || '').toLowerCase();
  return FOCUS_OPTIONS.some((o) => o.toLowerCase() === v);
}
function focusBody(value) {
  const v = String(value || '').toLowerCase();
  return FOCUS_OPTIONS.find((o) => o.toLowerCase() === v) || null;
}

function focusDetailHtml(planet, natal) {
  const p = (natal.placements || []).find((x) => x.body === planet);
  if (!p) return '';
  const sign = SIGNS[p.sign];
  const house = p.house;
  const houseTheme = (HOUSES[house - 1] || {}).theme || 'this area of life';
  const degree = (Number(p.lon) % 30).toFixed(1);
  const aspects = (natal.aspects || []).filter((a) => a.a === planet || a.b === planet).slice(0, 6);
  const aspectLines = aspects.length
    ? aspects.map((a) => {
        const other = a.a === planet ? a.b : a.a;
        return `<li>${esc(planet)} ${esc(a.name || a.key)} ${esc(other)}, orb ${Number(a.orb).toFixed(1)}°</li>`;
      }).join('')
    : '<li>No major aspects within orb.</li>';
  const avoidMap = {
    Sun: 'Avoid tying your worth to being seen; rest is not failure.',
    Moon: 'Avoid swallowing feelings to keep the peace; name them early.',
    Mercury: 'Avoid answering before you have heard the whole message.',
    Venus: 'Avoid pleasing at the cost of your own limit.',
    Mars: 'Avoid acting on the first surge; wait one breath.',
    Jupiter: 'Avoid promising more than you can deliver.',
    Saturn: 'Avoid turning discipline into self-punishment.',
    Uranus: 'Avoid forcing change on people who did not ask.',
    Neptune: 'Avoid confusing a mood for a fact.',
    Pluto: 'Avoid controlling what you can only influence.',
  };
  const avoid = avoidMap[planet] || 'Avoid acting on impulse when tired.';
  return `
    <section class="remedy-focus-detail" data-remedy-focus-detail="${esc(planet.toLowerCase())}">
      <h2>${esc(planet)} in ${esc(sign.name)}, ${esc(ordinal(house))} house</h2>
      <section class="remedy-why">
        <h3>Why it applies to this chart</h3>
        <p>${esc(planet)} is in ${esc(sign.name)} at ${esc(degree)}°, in the ${esc(ordinal(house))} house (${esc(houseTheme)}). ${esc(sign.essence)}.</p>
        <ul>${aspectLines}</ul>
      </section>
      <section class="remedy-daily">
        <h3>What it may look like in daily life</h3>
        <p>You may notice ${esc(sign.keyword)} themes in the area of ${esc(houseTheme)}. ${aspects.length ? `The aspects above colour how this plays out with others.` : `With no tight aspects, this placement works more quietly on its own.`}</p>
      </section>
      <section class="remedy-actions">
        <h3>3 specific actions</h3>
        <ol>
          <li><strong>What:</strong> Note one moment today where ${esc(planet)} shows up as ${esc(sign.name)} (${esc(sign.keyword)}). <strong>When:</strong> each evening. <strong>How often:</strong> daily. <strong>How long:</strong> 5 minutes for 7 days.</li>
          <li><strong>What:</strong> In the area of ${esc(houseTheme)}, take one small step that fits ${esc(sign.name)}. <strong>When:</strong> a chosen weekday. <strong>How often:</strong> weekly. <strong>How long:</strong> 15 minutes for 4 weeks.</li>
          <li><strong>What:</strong> Review your notes and adjust one habit. <strong>When:</strong> end of week. <strong>How often:</strong> weekly. <strong>How long:</strong> 10 minutes for 3 weeks.</li>
        </ol>
      </section>
      <section class="remedy-avoid">
        <h3>One thing to avoid</h3>
        <p>${esc(avoid)}</p>
      </section>
      <section class="remedy-reflection">
        <h3>Reflection question</h3>
        <p>How does ${esc(planet)} in ${esc(sign.name)} in the ${esc(ordinal(house))} house ask you to act next?</p>
      </section>
    </section>`;
}

function focusNavHtml(focusKey, focusValid) {
  return `
    <div class="remedy-focus-nav">
      <label for="remedy-focus-select">Focus</label>
      <select id="remedy-focus-select" name="focus" data-remedy-focus>
        <option value="" ${!focusValid ? 'selected' : ''}>All options</option>
        ${FOCUS_OPTIONS.map((o) => `<option value="${esc(o.toLowerCase())}" ${o.toLowerCase() === String(focusKey || '').toLowerCase() ? 'selected' : ''}>${esc(o)}</option>`).join('')}
      </select>
      ${focusValid ? '<button type="button" class="btn ghost sm" data-remedy-back>Back to all options</button>' : ''}
    </div>`;
}

export function renderRemedies() {
  if (!state.natal || !state.num) {
    return `<div class="card"><h2>Remedies</h2><p class="small muted">Cast a chart first.</p></div>`;
  }
  const focusKey = focusFromUrl();
  const focusValid = validFocus(focusKey);
  const focusPlanet = focusValid ? focusBody(focusKey) : null;
  if (focusValid && focusPlanet) {
    return `<div class="remedies-view">
      ${focusNavHtml(focusKey, true)}
      ${focusDetailHtml(focusPlanet, state.natal)}
    </div>`;
  }

  return `<div class="remedies-view">
    ${focusNavHtml(focusKey, false)}
    <div class="remedy-options">${FOCUS_OPTIONS.map((o) => `<button type="button" class="remedy-option" data-remedy-option="${esc(o.toLowerCase())}" data-focus="${esc(o.toLowerCase())}" data-remedy-focus-option="${esc(o.toLowerCase())}">${esc(o)}</button>`).join('')}</div>
  </div>`;
}

export function wireRemedies(root, { onChange } = {}) {
  const focusNavSelect = root.querySelector('#remedy-focus-select');
  if (focusNavSelect) {
    focusNavSelect.addEventListener('change', () => {
      const value = focusNavSelect.value;
      const url = new URL(window.location.href);
      if (value) url.searchParams.set('focus', value);
      else url.searchParams.delete('focus');
      window.history.pushState(null, '', `${url.pathname}${url.search}`);
      if (onChange) onChange();
    });
  }
  root.querySelectorAll('[data-remedy-back]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const url = new URL(window.location.href);
      url.searchParams.delete('focus');
      window.history.pushState(null, '', `${url.pathname}${url.search}`);
      if (onChange) onChange();
    });
  });
  root.querySelectorAll('[data-remedy-option], [data-remedy-focus-option], [data-focus]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const value = btn.getAttribute('data-remedy-option') || btn.getAttribute('data-remedy-focus-option') || btn.getAttribute('data-focus');
      if (!value) return;
      const url = new URL(window.location.href);
      url.searchParams.set('focus', value);
      window.history.pushState(null, '', `${url.pathname}${url.search}`);
      if (onChange) onChange();
    });
  });
}
