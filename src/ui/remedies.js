import { state } from '../state.js';
import { chartFactsText } from '../lib/format.js';
import { transitsToNatal } from '../astro/chart.js';
import { selectRemedies, traditionKey, favoriteRemediesKey, MODULES, TRADITIONS, ALL_REMEDIES, SOURCES, filterSources, groupSources, formatRemedyExport } from '../lib/remedies.js';
import { esc } from '../lib/format.js';

const FOCUS_STORE = 'cosmoryth.remedyFocus.v1';
const FILTER_STORE = 'cosmoryth.sourceFilters.v1';
const GROUP_STORE = 'cosmoryth.sourceGroupBy.v1';
const FOCUS_CHOICES = [
  ['general', 'General wellbeing'],
  ['stress', 'Stress and calm'],
  ['sleep', 'Sleep and rest'],
  ['mood', 'Mood and energy'],
  ['crisis', 'I need urgent help now'],
];

function loadJson(key, fallback) {
  try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : fallback; } catch (e) { return fallback; }
}
function saveJson(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* storage blocked */ }
}

function selectedTradition() {
  return localStorage.getItem(traditionKey()) || '';
}
function selectedFocus() {
  return localStorage.getItem(FOCUS_STORE) || 'general';
}

function favorites() {
  return new Set(loadJson(favoriteRemediesKey(), []));
}
function toggleFavorite(id) {
  const list = loadJson(favoriteRemediesKey(), []);
  const set = new Set(list);
  if (set.has(id)) set.delete(id); else set.add(id);
  saveJson(favoriteRemediesKey(), [...set]);
}

function emergencyMessage() {
  return `
    <div class="card" role="alert" aria-live="assertive">
      <h2>Help now</h2>
      <p>If you are in danger or thinking about hurting yourself, contact your local emergency services now. If you are in the United States, call or text 988 for the Suicide and Crisis Lifeline. Reach a trusted person and tell them you need help today.</p>
      <p class="small muted">Remedies are not shown for this choice. Your safety matters more than any chart or number.</p>
    </div>`;
}

function quotedTitle(text) {
  const close = text.search(/'(?=,|$)/);
  return (close >= 0 ? text.slice(0, close) : text).trim();
}

function shortAuthor(author) {
  const clean = String(author || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const parts = clean.replace(/\s+and\s+/gi, ',').split(',').map((p) => p.trim()).filter(Boolean);
  if (parts.length === 1) return clean;
  const surname = (p) => {
    const words = p.split(/\s+/).filter(Boolean);
    while (words.length > 1 && /^(?:III|II|Jr\.?|Sr\.?)$/i.test(words[words.length - 1])) words.pop();
    return words[words.length - 1] || p;
  };
  return parts.length === 2
    ? `${surname(parts[0])} and ${surname(parts[1])}`
    : `${surname(parts[0])} et al.`;
}

function shorten(text, max = 68) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 3);
  const space = cut.lastIndexOf(' ');
  return `${(space > 20 ? cut.slice(0, space) : cut).trimEnd()}...`;
}

export function sourceDisplay(raw) {
  const text = String(raw ?? '').trim();
  const match = text.match(/https?:\/\/\S+/);
  const url = match ? match[0].replace(/[),.;]+$/, '') : '';
  const rest = (match ? text.replace(match[0], '') : text).replace(/[,\s]+$/, '').trim();
  let author = '';
  let title = rest;
  if (rest) {
    const comma = rest.indexOf(',');
    if (comma === -1) {
      title = rest;
    } else {
      const first = rest.slice(0, comma).trim();
      const after = rest.slice(comma + 1).trim();
      if (after.startsWith("'")) {
        author = first;
        title = quotedTitle(after.slice(1));
      } else {
        const open = rest.indexOf(", '");
        const beforeOpen = open === -1 ? '' : rest.slice(0, open);
        const afterFirst = beforeOpen.slice(comma + 1);
        const hasLocator = /\b(?:ch\.|book|part|vol\.|pp?\.\s*\d|§|trans\.)/i.test(afterFirst);
        if (open !== -1 && !hasLocator && /\band\b/i.test(beforeOpen)) {
          author = beforeOpen;
          title = quotedTitle(rest.slice(open + 3));
        } else {
          author = first;
          title = after.split(',')[0].trim();
        }
      }
    }
  }
  const cleaned = title
    .replace(/\s*\(\d{4}(?:[-\u2013]\d{4})?\)\s*$/, '')
    .split(/:\s+|\s+\|\s+/)[0]
    .trim();
  const label = [shortAuthor(author), cleaned].filter(Boolean).join(': ') || url;
  return { label: shorten(label), url };
}

function triggerLabel(t) {
  if (!t) return 'trigger';
  const fieldLabels = { lifePath: 'Life Path', expression: 'Expression', soul: 'Soul Urge', personality: 'Personality', birthday: 'Birthday number', personalYear: 'Personal Year', personalMonth: 'Personal Month', personalDay: 'Personal Day', challenges: 'Challenge numbers', karmicDebts: 'Karmic debt numbers', challengeNumbers: 'Challenge numbers' };
  if (t.type === 'aspect') return `${t.a} ${(t.aspects || [])[0] || ''} ${t.b}`.trim();
  if (t.type === 'numerology') return `${fieldLabels[t.field] || t.field} ${(t.values || []).join(', ')}`.trim();
  if (t.type === 'house_emphasis') return `House ${t.house} emphasis`;
  if (t.type === 'transit') return `${t.transit} ${(t.aspects || [])[0] || ''} ${t.natalPoint}`.trim();
  if (t.type === 'stellium') return `Stellium${t.sign != null ? ' in ' + t.sign : t.house != null ? ' in house ' + t.house : ''}`;
  if (t.type === 'retrograde') return `${t.body} retrograde`;
  if (t.type === 'dignity') return `${t.body} dignity`;
  if (t.type === 'moon_phase') return 'Moon phase';
  if (t.type === 'moon_sign') return 'Moon sign';
  if (t.type === 'balance') return `${t.field}: ${(t.values || []).join(', ')}`;
  if (t.type === 'element') return `Element: ${(t.values || []).join(', ')}`;
  if (t.type === 'modality') return `Modality: ${(t.values || []).join(', ')}`;
  if (t.type === 'node') return 'Node';
  return t.type;
}

function sourceList(refs, remedy) {
  const items = (refs || []).map((ref) => {
    const src = SOURCES.find((s) => s.id === ref.source_id);
    if (!src) return '';
    const statusText = src.status === 'verified' ? 'Verified' : src.status === 'disputed' ? 'Disputed' : 'Needs review';
    const statusIcon = src.status === 'verified' ? '\u2713' : src.status === 'disputed' ? '\u26A0' : '\u25CB';
    const reviewed = (src.status === 'verified' || src.status === 'disputed') && src.reviewed_on ? ` <span class="small muted">Last reviewed ${esc(src.reviewed_on)}</span>` : '';
    let backs = '';
    if (ref.supports === 'step' && typeof ref.step_index === 'number') backs = `Backs step ${ref.step_index + 1}`;
    else if (ref.supports === 'trigger' && ref.trigger_id != null) {
      const idx = typeof ref.trigger_id === 'number' ? ref.trigger_id : (remedy?.triggers || []).findIndex((t, i) => (t.id != null ? t.id === ref.trigger_id : String(i) === String(ref.trigger_id)));
      const t = (remedy?.triggers || [])[idx];
      backs = `Backs trigger: ${triggerLabel(t)}`;
    } else if (ref.supports === 'summary') backs = 'Backs summary';
    const note = ref.quote ? ` <span class="small">"${esc(ref.quote)}"</span>` : (ref.claim_note ? ` <span class="small muted">${esc(ref.claim_note)}</span>` : '');
    const titleHtml = src.plain_summary
      ? `<p class="small muted" style="margin:0">${esc(src.title)}</p>`
      : '';
    const summaryHtml = src.plain_summary ? `<p class="source-summary" style="margin:0">${esc(src.plain_summary)}</p>` : '';
    return `<li>
      ${summaryHtml}
      <a href="${esc(src.url)}" target="_blank" rel="noopener noreferrer">${esc(src.title)}<span class="sr-only"> (opens in new tab)</span></a>
      ${titleHtml ? '' : ''}
      <span class="source-status source-status-${esc(src.status)}" aria-label="Status: ${esc(statusText)}">${statusIcon} ${esc(statusText)}</span>
      ${backs ? `<p class="small muted" style="margin:0">${esc(backs)}</p>` : ''}
      ${note}
      ${reviewed}
    </li>`;
  }).join('');
  return items ? `<div class="remedy-sources"><p class="remedy-sources-title">Sources</p><ul>${items}</ul></div>` : '';
}

function remedyCard(r) {
  const fav = favorites().has(r.id);
  const details = r.matchedTriggerDetails || [];
  const why = details.length ? details.map((d) => {
    const values = (d.values || []).join('; ');
    const srcs = (d.sources || []).map((ref) => {
      const src = SOURCES.find((s) => s.id === ref.source_id);
      if (!src) return '';
      const statusText = src.status === 'verified' ? 'Verified' : src.status === 'disputed' ? 'Disputed' : 'Needs review';
      const note = ref.quote ? ` "${esc(ref.quote)}"` : (ref.claim_note ? ` ${esc(ref.claim_note)}` : '');
      return `<span class="source-status source-status-${esc(src.status)}">${esc(statusText)}</span> <a href="${esc(src.url)}" target="_blank" rel="noopener noreferrer">${esc(src.title)}</a>${note}`;
    }).filter(Boolean).join('<br>');
    const noSrc = (d.sources || []).length ? '' : 'No source linked yet';
    return `<li><strong>${esc(values)}</strong>${srcs ? `<div class="small muted">${srcs}</div>` : ''}${noSrc ? `<div class="small muted">${esc(noSrc)}</div>` : ''}</li>`;
  }).join('') : (r.matchedTriggers || r.why || []).map((t) => `<li>${esc(t)}</li>`).join('');
  const steps = (r.steps || []).map((s, i) => {
    const has = (r.source_refs || []).some((ref) => ref.supports === 'step' && ref.step_index === i);
    const noSrc = has ? '' : ' <span class="small muted">No source linked yet</span>';
    return `<li>${esc(s)}${noSrc}</li>`;
  }).join('');
  const sources = sourceList(r.source_refs, r);
  return `
    <article class="remedy-card" data-remedy-id="${esc(r.id)}">
      <div class="remedy-head">
        <h3>${esc(r.title)}</h3>
        <button type="button" class="btn ghost sm" data-favorite-remedy="${esc(r.id)}" aria-pressed="${fav}" aria-label="${fav ? 'Remove from favorites' : 'Save to favorites'}">${fav ? 'Saved' : 'Save'}</button>
      </div>
      <p class="small muted">${esc(r.sourceLabel || r.module)}</p>
      <p>${esc(r.summary)}</p>
      <details class="remedy-why">
        <summary>Why this remedy</summary>
        <ul>${why}</ul>
      </details>
      <ol class="remedy-steps">${steps}</ol>
      <p class="small"><strong>Timing:</strong> ${esc(r.timing)} | <strong>Duration:</strong> ${esc(r.duration)} | <strong>Effort:</strong> ${esc(r.effort)}</p>
      <p class="small muted">${esc(r.safety_notes)}</p>
      ${sources}
      <div class="remedy-actions">
        <button type="button" class="btn ghost sm" data-export-copy="${esc(r.id)}">Copy</button>
        <button type="button" class="btn ghost sm" data-export-save="${esc(r.id)}">Save</button>
        <label class="small"><input type="checkbox" data-export-include-chart="${esc(r.id)}"> Include my chart details</label>
      </div>
    </article>`;
}

export function renderRemedies() {
  if (!state.natal || !state.num) {
    return `<div class="card"><h2>Remedies</h2><p class="small muted">Cast a chart first.</p></div>`;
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

  let html = `<div class="remedies-view">
    <h1>Remedies</h1>
    <div class="sr-only" aria-live="polite" data-export-status></div>
    <p class="small muted">Each remedy traces back to a computed value in your chart or numbers. Nothing here is a prediction or professional advice.</p>

    <section class="card">
      <h2>Health and wellbeing awareness</h2>
      <p role="note">This module offers wellness and health awareness only. It is not medical advice and does not replace a licensed clinician. Traditional correlations are worded as "traditionally associated with".</p>
    </section>

    <div class="remedy-controls">
      <label for="remedy-focus">Areas I would like to focus on</label>
      <select id="remedy-focus">
        ${FOCUS_CHOICES.map(([v, l]) => `<option value="${esc(v)}" ${v === focus ? 'selected' : ''}>${esc(l)}</option>`).join('')}
      </select>
      <label for="remedy-tradition">Faith tradition (optional, opt-in)</label>
      <select id="remedy-tradition">
        <option value="" ${tradition === '' ? 'selected' : ''}>None selected</option>
        ${Object.entries(TRADITIONS).map(([k, t]) => `<option value="${esc(k)}" ${k === tradition ? 'selected' : ''}>${esc(t.label)}</option>`).join('')}
      </select>
      <p class="small muted">Faith-based content is shown only after you choose a tradition. Your choice is stored in this browser.</p>
    </div>`;

  html += `<details class="source-legend"><summary>What do these mean?</summary><p class="small">Verified means a reviewer checked on that date that the source supports the linked claim, not that the remedy works. Needs review means not yet checked. Disputed means the claim is contested or conflicts with other sources; the reviewer's note is shown.</p></details>`;

  // Sources browser with filters and grouping.
  const savedFilters = loadJson(FILTER_STORE, {});
  const groupBy = localStorage.getItem(GROUP_STORE) || 'tradition';
  const filteredSources = filterSources(SOURCES, savedFilters);
  const groupedSources = groupSources(filteredSources, groupBy);
  const sourceTraditions = [...new Set(SOURCES.map((s) => s.tradition).filter(Boolean))];
  const sourceTypes = [...new Set(SOURCES.map((s) => s.source_type))];
  const statuses = [...new Set(SOURCES.map((s) => s.status))];
  const sourceModules = ['A', 'B', 'C', 'D'];
  html += `<details class="remedy-sources-browser">
    <summary>Sources (${filteredSources.length} of ${SOURCES.length})</summary>
    <div class="source-filters-wrap">
      <details class="source-filters">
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
  </details>`;

  if (result.consistencyNote) {
    html += `<p class="small muted" role="status">${esc(result.consistencyNote)}</p>`;
  }

  const modules = ['A', 'B', 'C'];
  if (tradition) modules.push('D');

  for (const mod of modules) {
    const all = (result.byModule?.[mod] || []).map((e) => ({
      ...e.remedy,
      matchedTriggers: e.matchedTriggers,
      matchedTriggerDetails: e.matchedTriggerDetails,
      strength: e.strength,
      sourceLabel: e.sourceLabel,
      why: e.matchedTriggers,
    }));
    const cap = showMore[mod] ? all.length : Math.min(3, all.length);
    const visible = all.slice(0, cap);
    const more = all.length - cap;
    html += `<details class="remedy-module" open>
      <summary><strong>${esc(MODULES[mod])}</strong> <span class="small muted">(${visible.length} of ${all.length})</span></summary>`;
    if (mod === 'B') {
      html += `<p class="small muted" role="note">Health and wellbeing awareness only. Not medical advice.</p>`;
    }
    if (mod === 'D') {
      html += `<p class="small muted">About this tradition's view: some scholars in this tradition caution against astrology or numerology. This content is offered for reflection; consult a qualified practitioner.</p>`;
    }
    html += visible.map(remedyCard).join('');
    if (more > 0) {
      html += `<button type="button" class="btn ghost sm" data-remedy-showmore="${esc(mod)}">Show ${more} more</button>`;
    }
    if (!all.length) {
      html += `<p class="small muted">No remedies match this chart for this module.</p>`;
    }
    html += `</details>`;
  }

  // Favorites
  const favIds = [...favorites()];
  const favRemedies = ALL_REMEDIES.filter((r) => favIds.includes(r.id));
  html += `<details class="remedy-module">
    <summary><strong>Saved favorites</strong> <span class="small muted">(${favRemedies.length})</span></summary>
    ${favRemedies.length ? favRemedies.map((r) => `<p>${esc(r.title)}</p>`).join('') : '<p class="small muted">No saved remedies yet.</p>'}
  </details>`;

  html += `</div>`;
  return html;
}

async function copyText(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (e) { /* fall back */ }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'absolute';
  ta.style.left = '-9999px';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
  document.body.removeChild(ta);
  return ok;
}

export function wireRemedies(root, { onChange } = {}) {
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
  root.querySelectorAll('[data-remedy-showmore]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mod = btn.getAttribute('data-remedy-showmore');
      const current = loadJson('cosmoryth.remedyShowMore.v1', {});
      current[mod] = true;
      saveJson('cosmoryth.remedyShowMore.v1', current);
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
      const ok = await copyText(text);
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

  const filterSelects = root.querySelectorAll('[data-source-filter]');
  filterSelects.forEach((sel) => {
    sel.addEventListener('change', () => {
      const key = sel.getAttribute('data-source-filter');
      const current = loadJson(FILTER_STORE, {});
      if (sel.value) current[key] = sel.value; else delete current[key];
      saveJson(FILTER_STORE, current);
      if (onChange) onChange();
    });
  });
  const groupSelect = root.querySelector('[data-source-group]');
  if (groupSelect) {
    groupSelect.addEventListener('change', () => {
      try { localStorage.setItem(GROUP_STORE, groupSelect.value); } catch (e) { /* ignore */ }
      if (onChange) onChange();
    });
  }
  const resetBtn = root.querySelector('[data-source-reset]');
  if (resetBtn) {
    resetBtn.addEventListener('click', () => {
      try { localStorage.removeItem(FILTER_STORE); } catch (e) { /* ignore */ }
      if (onChange) onChange();
    });
  }
}
