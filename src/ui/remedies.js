import { state } from '../state.js';
import { SIGNS, HOUSES, ordinal } from '../data/content.js';
import { esc } from '../lib/format.js';
import { transitsToNatal } from '../astro/chart.js';
import {
  selectRemedies, TRADITIONS, SOURCES, deduplicateSources, sourceDisplayName, triggerChip, formatMetaRow,
} from '../lib/remedies.js';

// Planet-focused remedies: each option maps to a natal placement.
const FOCUS_OPTIONS = ['Sun', 'Moon', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Pluto'];

function queryParam(name) {
  return new URLSearchParams(window.location.search).get(name);
}
function focusBody(value) {
  const v = String(value || '').toLowerCase();
  return FOCUS_OPTIONS.find((o) => o.toLowerCase() === v) || null;
}
function validTradition(value) {
  const v = String(value || '').toLowerCase();
  return Object.hasOwn(TRADITIONS, v) ? v : null;
}
function traditionKeys(value) {
  const t = validTradition(value);
  return t ? [t] : Object.keys(TRADITIONS);
}

function triggerTouchesPlanet(trigger, planet) {
  const want = String(planet || '').toLowerCase();
  const names = [];
  if (trigger.type === 'aspect') names.push(trigger.a, trigger.b);
  else if (trigger.type === 'retrograde' || trigger.type === 'dignity') names.push(trigger.body);
  else if (trigger.type === 'transit') names.push(trigger.natalPoint, trigger.transit);
  return names.some((n) => String(n || '').toLowerCase() === want);
}

/* An unknown birth time gives no house, so skip triggers that need one. */
function detailAllowed(detail, approx) {
  if (!approx) return true;
  const t = detail.trigger || {};
  return t.type !== 'house_emphasis' && !(t.type === 'stellium' && t.sign == null);
}

function matchedRemedies(natal, num, planet, tradition) {
  const transits = state.sky?.trans ? transitsToNatal(natal, state.sky.trans, 2.5) : [];
  const result = selectRemedies({ natal, num, transits, traditions: traditionKeys(tradition), showMore: true });
  const approx = !!natal.approx;
  const rows = [];
  for (const e of result.allEvaluated) {
    const details = (e.matchedTriggerDetails || []).filter((d) => detailAllowed(d, approx));
    if (!details.length) continue;
    rows.push({
      ...e.remedy,
      matchedTriggerDetails: details,
      sourceLabel: e.sourceLabel,
      strength: e.strength,
      touchesFocus: details.some((d) => triggerTouchesPlanet(d.trigger, planet)),
    });
  }
  rows.sort((a, b) => (Number(b.touchesFocus) - Number(a.touchesFocus)) || (b.strength - a.strength));
  return rows.slice(0, 3);
}

function sourceRowsHtml(groups) {
  return groups.map((group) => {
    const src = SOURCES.find((s) => s.id === group.source_id);
    if (!src) return '';
    const statusText = src.status === 'verified' ? 'Verified' : src.status === 'disputed' ? 'Disputed' : 'Needs review';
    const backs = (group.backs || []).join('; ');
    const note = (group.refs || []).map((ref) => {
      if (ref.quote) return `<p class="small">"${esc(ref.quote)}"</p>`;
      if (ref.claim_note) return `<p class="small muted">${esc(ref.claim_note)}</p>`;
      return '';
    }).filter(Boolean).join('');
    return `
      <li class="remedy-source-row">
        <div class="remedy-source-head">
          <span class="remedy-source-name">${esc(sourceDisplayName(src))}</span>
          <span class="source-status source-status-${esc(src.status)}">${esc(statusText)}</span>
          <a class="remedy-source-link" href="${esc(src.url)}" target="_blank" rel="noopener noreferrer" aria-label="Open source in new tab"><span aria-hidden="true">↗</span><span class="sr-only">(opens in new tab)</span></a>
        </div>
        ${backs ? `<p class="small muted">${esc(backs)}</p>` : ''}
        ${note}
      </li>`;
  }).filter(Boolean).join('');
}

function remedyCardHtml(r) {
  const chips = (r.matchedTriggerDetails || []).map((d) => {
    const chip = triggerChip(d.trigger, (d.values || []).join('; '));
    return `<span class="remedy-chip${chip.badge ? ' remedy-chip-badge' : ''}" aria-label="${esc(chip.label)}">${esc(chip.compact)}</span>`;
  }).join('');
  const steps = (r.steps || []).map((s) => `<li>${esc(s)}</li>`).join('');
  const meta = formatMetaRow(r).split(' \u00b7 ').filter(Boolean);
  const sourceGroups = deduplicateSources(r.source_refs, r);
  const sources = sourceRowsHtml(sourceGroups);
  const traditionLabel = r.tradition && TRADITIONS[r.tradition] ? TRADITIONS[r.tradition].label : '';
  return `
    <article class="remedy-card" data-remedy-id="${esc(r.id)}"${r.tradition ? ` data-remedy-tradition="${esc(r.tradition)}"` : ''}>
      <div class="remedy-card-top"><span class="remedy-eyebrow">${esc(r.sourceLabel || r.module)}${traditionLabel ? ` &middot; ${esc(traditionLabel)}` : ''}</span></div>
      <h4 class="remedy-title">${esc(r.title)}</h4>
      <p class="remedy-summary">${esc(r.summary)}</p>
      <div class="remedy-because">
        <span class="remedy-because-label">Because</span>
        <div class="remedy-chips">${chips}</div>
      </div>
      <div class="remedy-meta" aria-label="Duration, effort and timing">${meta.map((m, i) => `${i ? '<span class="remedy-meta-sep" aria-hidden="true">&middot;</span>' : ''}<span class="remedy-meta-item">${esc(m)}</span>`).join('')}</div>
      <ol class="remedy-steps">${steps}</ol>
      ${r.safety_notes ? `<p class="small muted">${esc(r.safety_notes)}</p>` : ''}
      ${sources ? `<details class="remedy-sources-disclosure"><summary>Sources (${sourceGroups.length})</summary><div class="remedy-sources-panel"><ul class="remedy-sources-list">${sources}</ul></div></details>` : ''}
    </article>`;
}

function remedyLibraryHtml(remedies) {
  if (!remedies.length) {
    return `
      <section class="remedy-library">
        <h3>Sourced remedies</h3>
        <p class="small muted">No sourced remedy in the library matches this chart yet.</p>
        <p class="small muted">Try another focus planet, another faith tradition, or both.</p>
      </section>`;
  }
  return `
    <section class="remedy-library">
      <h3>Sourced remedies for this chart</h3>
      <p class="small muted">Each practice comes from the remedy library and links to its sources.</p>
      <div class="remedy-grid">${remedies.map(remedyCardHtml).join('')}</div>
    </section>`;
}

function traditionSources(tradition) {
  return traditionKeys(tradition).map((key) => ({
    label: TRADITIONS[key].label,
    sources: SOURCES.filter((s) => s.tradition === key && (s.modules || []).includes('D')),
  })).filter((group) => group.sources.length);
}

function traditionSourcesHtml(groups) {
  if (!groups.length) return '';
  const count = groups.reduce((n, group) => n + group.sources.length, 0);
  const body = groups.map((group) => `
      <div class="remedy-tradition-source-group">
        <h4>${esc(group.label)}</h4>
        <ul class="remedy-tradition-source-list">${group.sources.map((s) => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(sourceDisplayName(s))}</a></li>`).join('')}</ul>
      </div>`).join('');
  return `
    <details class="remedy-tradition-sources">
      <summary>Sources for faith-tradition practices (${count})</summary>
      <div class="remedy-tradition-sources-panel">${body}</div>
    </details>`;
}

function scopeNoteHtml(groups) {
  const sources = groups.flatMap((group) => group.sources);
  const reviewNote = sources.some((s) => s.status === 'needs_review')
    ? `<p class="small muted" data-remedy-review-note>Sources marked Needs review are linked for reference. A reviewer has not yet checked them, and faith-tradition practices still need a reviewer from that tradition.</p>`
    : '';
  return `
    <section class="remedy-scope-note" data-remedy-scope-note aria-label="Scope and safety">
      <h2>Scope and safety</h2>
      <p>Remedies are reflection prompts. They are not medical or financial advice. Where a practice comes from a faith tradition, the remedy card shows the source behind it, and the list below links to the sources for each tradition.</p>
      ${reviewNote}
      ${traditionSourcesHtml(groups)}
    </section>`;
}

function focusDetailHtml(planet, natal, num, tradition) {
  const p = (natal.placements || []).find((x) => x.body === planet);
  if (!p) return '';
  const sign = SIGNS[p.sign];
  const approx = !!natal.approx;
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
  const remedies = matchedRemedies(natal, num, planet, tradition);
  return `
    <section class="remedy-focus-detail" data-remedy-focus-detail="${esc(planet.toLowerCase())}">
      <h2>${esc(planet)} in ${esc(sign.name)}${approx ? '' : `, ${esc(ordinal(house))} house`}</h2>
      <section class="remedy-why">
        <h3>Why it applies to this chart</h3>
        <p>${approx
          ? `${esc(planet)} is in ${esc(sign.name)} at ${esc(degree)}°. ${esc(sign.essence)}.`
          : `${esc(planet)} is in ${esc(sign.name)} at ${esc(degree)}°, in the ${esc(ordinal(house))} house (${esc(houseTheme)}). ${esc(sign.essence)}.`}</p>
        <ul>${aspectLines}</ul>
      </section>
      <section class="remedy-daily">
        <h3>What it may look like in daily life</h3>
        <p>You may notice ${esc(sign.keyword)} themes in daily life${approx ? '' : ` in the area of ${esc(houseTheme)}`}. ${aspects.length ? `The aspects above colour how this plays out with others.` : `With no tight aspects, this placement works more quietly on its own.`}</p>
      </section>
      ${remedyLibraryHtml(remedies)}
      <section class="remedy-reflection">
        <h3>Reflection question</h3>
        <p>How does ${esc(planet)} in ${esc(sign.name)}${approx ? '' : ` in the ${esc(ordinal(house))} house`} ask you to act next?</p>
      </section>
    </section>`;
}

function focusNavHtml(focusPlanet, tradition) {
  const selectedTradition = validTradition(tradition) || '';
  return `
    <div class="remedy-focus-nav">
      <label for="remedy-focus-select">Focus</label>
      <select id="remedy-focus-select">
        <option value="" ${focusPlanet ? '' : 'selected'}>All options</option>
        ${FOCUS_OPTIONS.map((o) => `<option value="${esc(o.toLowerCase())}" ${o === focusPlanet ? 'selected' : ''}>${esc(o)}</option>`).join('')}
      </select>
      <label for="remedy-tradition-select">Faith tradition</label>
      <select id="remedy-tradition-select">
        <option value="" ${selectedTradition ? '' : 'selected'}>All traditions</option>
        ${Object.entries(TRADITIONS).map(([key, t]) => `<option value="${esc(key)}" ${key === selectedTradition ? 'selected' : ''}>${esc(t.label)}</option>`).join('')}
      </select>
      ${focusPlanet ? '<button type="button" class="btn ghost sm" data-remedy-back>Back to all options</button>' : ''}
      <button type="button" class="btn ghost sm" data-remedy-copy-link>Copy link</button>
      <span class="small muted remedy-copy-status" data-remedy-copy-status role="status" aria-live="polite"></span>
    </div>`;
}

export function renderRemedies() {
  if (!state.natal || !state.num) {
    return `<div class="card"><h2>Remedies</h2><p class="small muted">Cast a chart first.</p></div>`;
  }
  const focusPlanet = focusBody(queryParam('focus'));
  const tradition = queryParam('tradition');
  return `<div class="remedies-view">
    ${focusNavHtml(focusPlanet, tradition)}
    ${scopeNoteHtml(traditionSources(tradition))}
    ${focusPlanet
      ? focusDetailHtml(focusPlanet, state.natal, state.num, tradition)
      : `<div class="remedy-options">${FOCUS_OPTIONS.map((o) => `<button type="button" class="remedy-option" data-remedy-option="${esc(o.toLowerCase())}">${esc(o)}</button>`).join('')}</div>`}
  </div>`;
}

export function wireRemedies(root, { onChange } = {}) {
  const navigate = (key, value) => {
    const url = new URL(window.location.href);
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
    window.history.pushState(null, '', `${url.pathname}${url.search}`);
    if (onChange) onChange();
  };

  const focusSelect = root.querySelector('#remedy-focus-select');
  if (focusSelect) focusSelect.addEventListener('change', () => navigate('focus', focusSelect.value));
  const traditionSelect = root.querySelector('#remedy-tradition-select');
  if (traditionSelect) traditionSelect.addEventListener('change', () => navigate('tradition', traditionSelect.value));
  const backBtn = root.querySelector('[data-remedy-back]');
  if (backBtn) backBtn.addEventListener('click', () => navigate('focus', ''));
  root.querySelectorAll('[data-remedy-option]').forEach((btn) => {
    btn.addEventListener('click', () => navigate('focus', btn.dataset.remedyOption));
  });

  const copyBtn = root.querySelector('[data-remedy-copy-link]');
  if (copyBtn) {
    copyBtn.addEventListener('click', async () => {
      const status = root.querySelector('[data-remedy-copy-status]');
      let ok = true;
      try { await navigator.clipboard.writeText(window.location.href); } catch { ok = false; }
      if (status) status.textContent = ok ? 'Link copied.' : 'Could not copy the link. Copy it from the address bar.';
    });
  }
}
