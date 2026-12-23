import { state } from '../state.js';
import { chartFactsText } from '../lib/format.js';
import { SIGNS, PLANETS, HOUSES, ordinal } from '../data/content.js';
import { transitsToNatal } from '../astro/chart.js';
import {
  selectRemedies, traditionKey, favoriteRemediesKey, MODULES, TRADITIONS, ALL_REMEDIES, SOURCES,
  filterSources, groupSources, formatRemedyExport, sourceDisplay, sourceDisplayName, triggerLabel,
  triggerChip, formatTriggerChip, formatMetaRow, deduplicateSources, sourceBacks,
} from '../lib/remedies.js';
import { esc } from '../lib/format.js';
import { openModal, closeModal } from '../lib/modal.js';

const FOCUS_STORE = 'cosmoryth.remedyFocus.v1';
const FILTER_STORE = 'cosmoryth.sourceFilters.v1';
const GROUP_STORE = 'cosmoryth.sourceGroupBy.v1';
const MODULE_STORE = 'cosmoryth.remedyModule.v1';
const EXPANDED_STORE = 'cosmoryth.remedyExpanded.v1';
/* Keep the Personalise panel open across a re-render so another option can be
   chosen without opening it again. */
let personaliseOpen = false;
const FOCUS_CHOICES = [
  ['general', 'General wellbeing'],
  ['stress', 'Stress and calm'],
  ['sleep', 'Sleep and rest'],
  ['mood', 'Mood and energy'],
  ['crisis', 'I need urgent help now'],
];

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

function loadJson(key, fallback) {
  try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : fallback; } catch (e) { return fallback; }
}
function saveJson(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* storage blocked */ }
}

function selectedTradition() { return localStorage.getItem(traditionKey()) || ''; }
function selectedFocus() { return localStorage.getItem(FOCUS_STORE) || 'general'; }
function selectedModule() { return localStorage.getItem(MODULE_STORE) || 'A'; }
function setSelectedModule(mod) { try { localStorage.setItem(MODULE_STORE, mod); } catch (e) { /* ignore */ } }

function favorites() { return new Set(loadJson(favoriteRemediesKey(), [])); }
function toggleFavorite(id) {
  const list = loadJson(favoriteRemediesKey(), []);
  const set = new Set(list);
  if (set.has(id)) set.delete(id); else set.add(id);
  saveJson(favoriteRemediesKey(), [...set]);
}
function isExpanded(id) { return loadJson(EXPANDED_STORE, []).includes(id); }
function setExpanded(id, open) {
  const list = loadJson(EXPANDED_STORE, []);
  const set = new Set(list);
  if (open) set.add(id); else set.delete(id);
  saveJson(EXPANDED_STORE, [...set]);
}

function emergencyMessage() {
  return `
    <div class="card" role="alert" aria-live="assertive">
      <h2>Help now</h2>
      <p>If you are in danger or thinking about hurting yourself, contact your local emergency services now. If you are in the United States, call or text 988 for the Suicide and Crisis Lifeline. Reach a trusted person and tell them you need help today.</p>
      <p class="small muted">Remedies are not shown for this choice. Your safety matters more than any chart or number.</p>
    </div>`;
}

function moduleLabel(mod, tradition) {
  if (mod === 'A') return 'Astrology and numerology';
  if (mod === 'B') return 'Health and wellbeing';
  if (mod === 'C') return 'Spirituality';
  if (mod === 'D') return tradition ? (TRADITIONS[tradition]?.label || 'Faith') : 'Faith';
  return MODULES[mod] || mod;
}

function moduleIntro(mod, tradition) {
  if (mod === 'A') return 'Practices matched to your chart and numbers.';
  if (mod === 'B') return 'Wellness awareness only. Not medical advice.';
  if (mod === 'C') return 'Spiritual practices for reflection and rhythm.';
  if (mod === 'D') {
    if (!tradition) return 'Choose a tradition to begin.';
    return `Practices from the ${TRADITIONS[tradition]?.label || 'chosen'} tradition.`;
  }
  return '';
}

function moduleAbout(mod) {
  if (mod === 'A') return 'Each remedy traces back to a computed value in your chart or numbers. Nothing here is a prediction or professional advice. Astrology and numerology may point to different themes; both are shown and neither cancels the other.';
  if (mod === 'B') return 'This module offers wellness and health awareness only. It is not medical advice and does not replace a licensed clinician. Traditional correlations are worded as "traditionally associated with".';
  if (mod === 'C') return 'Spiritual practices are offered for reflection. They are not medical or professional advice.';
  if (mod === 'D') return 'About this tradition\'s view: some scholars in this tradition caution against astrology or numerology. This content is offered for reflection; consult a qualified practitioner. Different scholars within a tradition may hold differing views.';
  return '';
}

function healthFooter(mod) {
  return mod === 'B' ? '<p class="remedy-health-footer">Wellness awareness only. Not medical advice.</p>' : '';
}

function triggerChipHtml(t, matched) {
  const chip = triggerChip(t, matched);
  const compact = esc(chip.compact);
  const label = esc(chip.label);
  if (chip.badge) {
    return `<span class="remedy-chip remedy-chip-badge" aria-label="${label}">${compact}</span>`;
  }
  return `<span class="remedy-chip" aria-label="${label}">${compact}</span>`;
}

function becauseRow(r) {
  const details = r.matchedTriggerDetails || [];
  if (!details.length) {
    const triggers = r.matchedTriggers || r.why || [];
    return triggers.map((t) => `<span class="remedy-chip" aria-label="${esc(t)}">${esc(t)}</span>`).join('');
  }
  return details.map((d) => {
    const matched = (d.values || []).join('; ');
    return triggerChipHtml(d.trigger, matched);
  }).join('');
}

function remedyCard(r) {
  const fav = favorites().has(r.id);
  const open = isExpanded(r.id);
  const details = r.matchedTriggerDetails || [];
  const why = details.length
    ? details.map((d) => {
        const values = esc((d.values || []).join('; '));
        const srcs = (d.sources || []).map((ref) => {
          const src = SOURCES.find((s) => s.id === ref.source_id);
          if (!src) return '';
          return `<span class="source-status source-status-${esc(src.status)}">${esc(src.status === 'verified' ? 'Verified' : src.status === 'disputed' ? 'Disputed' : 'Needs review')}</span> <span class="remedy-source-inline">${esc(sourceDisplayName(src))}</span>`;
        }).filter(Boolean).join(' ');
        return `<li><span class="remedy-why-value">${values}</span>${srcs ? `<span class="remedy-why-source">${srcs}</span>` : ''}</li>`;
      }).join('')
    : (r.matchedTriggers || r.why || []).map((t) => `<li><span class="remedy-why-value">${esc(t)}</span></li>`).join('');

  const steps = (r.steps || []).map((s) => `<li>${esc(s)}</li>`).join('');

  const sourceRows = deduplicateSources(r.source_refs, r).map((group) => {
    const src = SOURCES.find((s) => s.id === group.source_id);
    if (!src) return '';
    const statusText = src.status === 'verified' ? 'Verified' : src.status === 'disputed' ? 'Disputed' : 'Needs review';
    const statusIcon = src.status === 'verified' ? '\u2713' : src.status === 'disputed' ? '\u26A0' : '\u25CB';
    const displayName = sourceDisplayName(src);
    const backs = (group.backs || []).join('; ');
    const reviewed = (src.status === 'verified' || src.status === 'disputed') && src.reviewed_on
      ? `<p class="small muted">Last reviewed ${esc(src.reviewed_on)}</p>` : '';
    const note = (group.refs || []).map((ref) => {
      if (ref.quote) return `<p class="small">"${esc(ref.quote)}"</p>`;
      if (ref.claim_note) return `<p class="small muted">${esc(ref.claim_note)}</p>`;
      return '';
    }).filter(Boolean).join('');
    const fullCitation = esc(src.title);
    const plainSummary = src.plain_summary ? `<p class="small">${esc(src.plain_summary)}</p>` : '';
    return `
      <li class="remedy-source-row">
        <div class="remedy-source-head">
          <span class="remedy-source-name">${esc(displayName)}</span>
          <span class="source-status source-status-${esc(src.status)}" aria-label="Status: ${esc(statusText)}">${statusIcon} ${esc(statusText)}</span>
          <a class="remedy-source-link" href="${esc(src.url)}" target="_blank" rel="noopener noreferrer" aria-label="Open source in new tab"><span aria-hidden="true">\u2197</span><span class="sr-only">(opens in new tab)</span></a>
        </div>
        <details class="remedy-source-details">
          <summary>Details</summary>
          <div class="remedy-source-detail-body">
            <p class="small"><strong>Full citation:</strong> ${fullCitation}</p>
            ${backs ? `<p class="small"><strong>Backs:</strong> ${esc(backs)}</p>` : ''}
            ${note}
            ${plainSummary ? `<p class="small"><strong>Plain language:</strong> ${plainSummary}</p>` : ''}
            ${reviewed}
          </div>
        </details>
      </li>`;
  }).filter(Boolean).join('');

  const missingSource = ((r.steps || []).some((_, i) => !(r.source_refs || []).some((ref) => ref.supports === 'step' && ref.step_index === i))
    || (details.some((d) => !(d.sources || []).length)))
    ? '<p class="remedy-missing-source">Some steps don\'t have a linked source yet.</p>'
    : '';

  const sourceCount = deduplicateSources(r.source_refs, r).length;
  const expandedHtml = open ? `
    <div class="remedy-expanded">
      <ol class="remedy-steps">${steps}</ol>
      <section class="remedy-why-block">
        <h4>Why this remedy</h4>
        <ul class="remedy-why-list">${why}</ul>
      </section>
      <details class="remedy-sources-disclosure">
        <summary>Sources (${sourceCount})</summary>
        <div class="remedy-sources-panel">
          <div class="remedy-sources-panel-head">
            <button type="button" class="btn ghost sm" data-source-legend>What do these mean?</button>
          </div>
          <ul class="remedy-sources-list">${sourceRows}</ul>
          ${missingSource}
        </div>
      </details>
      <div class="remedy-share">
        <details>
          <summary class="remedy-share-summary" aria-label="Share and export">Share</summary>
          <div class="remedy-share-menu">
            <button type="button" class="btn ghost sm" data-export-copy="${esc(r.id)}">Copy</button>
            <button type="button" class="btn ghost sm" data-export-save="${esc(r.id)}">Save as file</button>
            <label class="small"><input type="checkbox" data-export-include-chart="${esc(r.id)}"> Include my chart details</label>
          </div>
        </details>
      </div>
      <p class="small muted remedy-expanded-note">Symbolic and reflective. Not medical or predictive advice.</p>
    </div>` : '';

  return `
    <article class="remedy-card ${open ? 'is-expanded' : ''}" data-remedy-id="${esc(r.id)}">
      <div class="remedy-card-top">
        <span class="remedy-eyebrow">${esc(r.sourceLabel || r.module)}</span>
        <button type="button" class="remedy-favorite" data-favorite-remedy="${esc(r.id)}" aria-pressed="${fav}" aria-label="${fav ? 'Remove from favorites' : 'Save to favorites'}">
          <span aria-hidden="true">${fav ? '\u2665' : '\u2661'}</span>
        </button>
      </div>
      <h3 class="remedy-title">${esc(r.title)}</h3>
      <p class="remedy-summary">${esc(r.summary)}</p>
      <div class="remedy-because">
        <span class="remedy-because-label">Because</span>
        <div class="remedy-chips">${becauseRow(r)}</div>
      </div>
      <div class="remedy-meta" aria-label="Duration, effort and timing">
        <span class="remedy-meta-item">${esc(formatMetaRow(r).split(' \u00b7 ')[0])}</span>
        <span class="remedy-meta-sep" aria-hidden="true">\u00b7</span>
        <span class="remedy-meta-item">${esc(formatMetaRow(r).split(' \u00b7 ')[1])}</span>
        <span class="remedy-meta-sep" aria-hidden="true">\u00b7</span>
        <span class="remedy-meta-item">${esc(formatMetaRow(r).split(' \u00b7 ')[2])}</span>
      </div>
      <button type="button" class="btn ghost sm remedy-toggle" data-remedy-toggle="${esc(r.id)}" aria-expanded="${open}">${open ? 'Hide practice' : 'View practice'}</button>
      ${expandedHtml}
      ${healthFooter(r.module)}
    </article>`;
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
  const focus = selectedFocus();
  if (focus === 'crisis') {
    return `<div class="remedies-view"><h1>Remedies</h1>${emergencyMessage()}</div>`;
  }

  const tradition = selectedTradition();
  const traditions = tradition ? [tradition] : [];
  const transits = state.sky?.trans ? transitsToNatal(state.natal, state.sky.trans, 2.5) : [];
  const result = selectRemedies({ natal: state.natal, num: state.num, transits, traditions, limit: 3 });

  const showMore = loadJson('cosmoryth.remedyShowMore.v1', {});
  const mod = selectedModule();
  const activeMod = (mod === 'D' && !tradition) ? 'A' : mod;

  const all = (result.byModule?.[activeMod] || []).map((e) => ({
    ...e.remedy,
    matchedTriggers: e.matchedTriggers,
    matchedTriggerDetails: e.matchedTriggerDetails,
    strength: e.strength,
    sourceLabel: e.sourceLabel,
    why: e.matchedTriggers,
  }));
  const cap = showMore[activeMod] ? all.length : Math.min(3, all.length);
  const visible = all.slice(0, cap);
  const more = all.length - cap;

  const favCount = favorites().size;

  const mods = ['A', 'B', 'C', 'D'];
  const tabs = mods.map((m) => {
    const label = moduleLabel(m, tradition);
    const active = m === activeMod;
    return `<button type="button" class="remedy-tab ${active ? 'is-active' : ''}" role="tab" aria-selected="${active}" aria-controls="main-content" tabindex="${active ? '0' : '-1'}" data-remedy-tab="${esc(m)}">${esc(label)}</button>`;
  }).join('');

  const intro = moduleIntro(activeMod, tradition);
  const about = moduleAbout(activeMod);
  const consistency = activeMod === 'A' ? (result.consistencyNote || '') : '';

  let html = `<div class="remedies-view">
    ${focusNavHtml(focusKey, false)}
    <div class="remedy-options">${FOCUS_OPTIONS.map((o) => `<button type="button" class="remedy-option" data-remedy-option="${esc(o.toLowerCase())}" data-focus="${esc(o.toLowerCase())}" data-remedy-focus-option="${esc(o.toLowerCase())}">${esc(o)}</button>`).join('')}</div>
  </div>`;
  return html;
}

export function wireRemedies(root, { onChange } = {}) {
  const personalise = root.querySelector('.remedies-personalise');
  if (personalise) {
    personalise.addEventListener('toggle', () => { personaliseOpen = personalise.open; });
  }
  const focusSelect = root.querySelector('#remedy-focus');
  if (focusSelect) {
    focusSelect.addEventListener('change', () => {
      try { localStorage.setItem(FOCUS_STORE, focusSelect.value); } catch (e) { /* ignore */ }
      if (onChange) onChange();
    });
  }
  const tradSelect = root.querySelector('#remedy-tradition');
  if (tradSelect) {
    tradSelect.addEventListener('change', () => {
      try { localStorage.setItem(traditionKey(), tradSelect.value); } catch (e) { /* ignore */ }
      if (onChange) onChange();
    });
  }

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

  const tabButtons = [...root.querySelectorAll('[data-remedy-tab]')];
  tabButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      setSelectedModule(btn.getAttribute('data-remedy-tab'));
      if (onChange) onChange();
      /* The render replaces this button, so put focus on the new selected tab. */
      const active = document.querySelector('[data-remedy-tab][aria-selected="true"]');
      if (active) active.focus();
    });
  });
  tabButtons.forEach((btn, i) => {
    btn.addEventListener('keydown', (e) => {
      let next = -1;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (i + 1) % tabButtons.length;
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (i - 1 + tabButtons.length) % tabButtons.length;
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = tabButtons.length - 1;
      if (next >= 0) {
        e.preventDefault();
        tabButtons[next].focus();
        tabButtons[next].click();
      }
    });
  });

  root.querySelectorAll('[data-remedy-showmore]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mod = btn.getAttribute('data-remedy-showmore');
      const current = loadJson('cosmoryth.remedyShowMore.v1', {});
      current[mod] = true;
      saveJson('cosmoryth.remedyShowMore.v1', current);
      if (onChange) onChange();
    });
  });

  root.querySelectorAll('[data-remedy-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-remedy-toggle');
      setExpanded(id, !isExpanded(id));
      if (onChange) onChange();
    });
  });

  root.querySelectorAll('[data-favorite-remedy]').forEach((btn) => {
    btn.addEventListener('click', () => {
      toggleFavorite(btn.getAttribute('data-favorite-remedy'));
      if (onChange) onChange();
    });
  });

  const setStatus = (msg) => {
    const el = root.querySelector('[data-export-status]');
    if (el) el.textContent = msg;
  };

  root.querySelectorAll('[data-export-copy]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-export-copy');
      const r = ALL_REMEDIES.find((x) => x.id === id);
      const include = !!(root.querySelector(`[data-export-include-chart="${id}"]`)?.checked);
      const chartDetails = include && state.profile && state.natal ? chartFactsText(state.profile, state.natal) : null;
      const text = formatRemedyExport(r, { includeChartDetails: include, chartDetails });
      let ok = false;
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(text);
          ok = true;
        }
      } catch (e) { ok = false; }
      if (!ok) {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'absolute';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
        document.body.removeChild(ta);
      }
      setStatus(ok ? 'Copied remedy to clipboard.' : 'Copy failed.');
    });
  });

  root.querySelectorAll('[data-export-save]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-export-save');
      const r = ALL_REMEDIES.find((x) => x.id === id);
      const include = !!(root.querySelector(`[data-export-include-chart="${id}"]`)?.checked);
      const chartDetails = include && state.profile && state.natal ? chartFactsText(state.profile, state.natal) : null;
      const text = formatRemedyExport(r, { includeChartDetails: include, chartDetails });
      try {
        const blob = new Blob([text], { type: 'text/markdown' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${id}.md`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        setStatus('Saved remedy as Markdown.');
      } catch (e) {
        setStatus('Save failed.');
      }
    });
  });

  root.querySelectorAll('[data-source-legend]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const msg = 'Verified means a reviewer checked on that date that the source supports the linked claim, not that the remedy works. Needs review means not yet checked. Disputed means the claim is contested or conflicts with other sources; the reviewer\'s note is shown.';
      window.alert(msg);
    });
  });

  const savedBtn = root.querySelector('[data-remedies-saved]');
  if (savedBtn) {
    savedBtn.addEventListener('click', () => {
      const details = root.querySelector('[data-remedies-favorites]');
      if (details) {
        details.open = true;
        details.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
  }

  const openSources = root.querySelector('[data-open-sources]');
  if (openSources) {
    openSources.addEventListener('click', (e) => {
      e.preventDefault();
      openSourcesBrowser();
    });
  }
}

function openSourcesBrowser() {
  const savedFilters = loadJson(FILTER_STORE, {});
  const groupBy = localStorage.getItem(GROUP_STORE) || 'tradition';
  const filteredSources = filterSources(SOURCES, savedFilters);
  const groupedSources = groupSources(filteredSources, groupBy);
  const sourceTraditions = [...new Set(SOURCES.map((s) => s.tradition).filter(Boolean))];
  const sourceTypes = [...new Set(SOURCES.map((s) => s.source_type))];
  const statuses = [...new Set(SOURCES.map((s) => s.status))];
  const sourceModules = ['A', 'B', 'C', 'D'];

  const html = `
    <div class="modal-back" data-close-modal>
      <div class="modal remedies-sources-modal">
        <h2>Browse all sources</h2>
        <div class="source-filters-wrap">
          <details class="source-filters" open>
            <summary>Filter sources</summary>
            <div class="source-filters-grid">
              <label>Tradition <select data-source-filter="tradition">
                <option value="" ${!savedFilters.tradition ? 'selected' : ''}>All</option>
                ${sourceTraditions.map((t) => `<option value="${esc(t)}" ${savedFilters.tradition === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}
              </select></label>
              <label>Module <select data-source-filter="module">
                <option value="" ${!savedFilters.module ? 'selected' : ''}>All</option>
                ${sourceModules.map((m) => `<option value="${esc(m)}" ${savedFilters.module === m ? 'selected' : ''}>${esc(m)}</option>`).join('')}
              </select></label>
              <label>Type <select data-source-filter="source_type">
                <option value="" ${!savedFilters.source_type ? 'selected' : ''}>All</option>
                ${sourceTypes.map((t) => `<option value="${esc(t)}" ${savedFilters.source_type === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}
              </select></label>
              <label>Status <select data-source-filter="status">
                <option value="" ${!savedFilters.status ? 'selected' : ''}>All</option>
                ${statuses.map((s) => `<option value="${esc(s)}" ${savedFilters.status === s ? 'selected' : ''}>${esc(s)}</option>`).join('')}
              </select></label>
              <label>Group by <select data-source-group>
                <option value="tradition" ${groupBy === 'tradition' ? 'selected' : ''}>Tradition</option>
                <option value="module" ${groupBy === 'module' ? 'selected' : ''}>Module</option>
              </select></label>
            </div>
            <button type="button" class="btn ghost sm" data-source-reset>Reset filters</button>
          </details>
          <p class="small muted" role="status" aria-live="polite">${filteredSources.length} sources shown</p>
        </div>
        ${groupedSources.map((g) => `
          <details class="source-group" open>
            <summary>${esc(g.key)} (${g.items.length})</summary>
            <ul>
              ${g.items.map((s) => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.title)}</a> <span class="source-status source-status-${esc(s.status)}">${esc(s.status)}</span></li>`).join('')}
            </ul>
          </details>
        `).join('')}
      </div>
    </div>`;
  openModal(html, { label: 'Browse all sources' });

  const root = document.querySelector('.remedies-sources-modal');
  if (!root) return;
  root.querySelectorAll('[data-source-filter]').forEach((sel) => {
    sel.addEventListener('change', () => {
      const key = sel.getAttribute('data-source-filter');
      const current = loadJson(FILTER_STORE, {});
      if (sel.value) current[key] = sel.value; else delete current[key];
      saveJson(FILTER_STORE, current);
      // Re-open to refresh (simple approach).
      const modalRoot = document.getElementById('modal-root');
      if (modalRoot) modalRoot.innerHTML = '';
      openSourcesBrowser();
    });
  });
  const groupSelect = root.querySelector('[data-source-group]');
  if (groupSelect) {
    groupSelect.addEventListener('change', () => {
      try { localStorage.setItem(GROUP_STORE, groupSelect.value); } catch (e) { /* ignore */ }
      const modalRoot = document.getElementById('modal-root');
      if (modalRoot) modalRoot.innerHTML = '';
      openSourcesBrowser();
    });
  }
  const resetBtn = root.querySelector('[data-source-reset]');
  if (resetBtn) {
    resetBtn.addEventListener('click', () => {
      try { localStorage.removeItem(FILTER_STORE); } catch (e) { /* ignore */ }
      const modalRoot = document.getElementById('modal-root');
      if (modalRoot) modalRoot.innerHTML = '';
      openSourcesBrowser();
    });
  }
}

// Export helpers used by tests.
export { sourceDisplay, triggerLabel };
export function sourceDisplayExport(...args) { return sourceDisplay(...args); }
