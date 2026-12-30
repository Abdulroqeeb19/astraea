import { state } from '../state.js';
import { ordinal } from '../data/content.js';
import { esc } from '../lib/format.js';
import { TRADITIONS, sourceDisplayName } from '../lib/remedies.js';
import { buildPlan, problemFor, FOCUS_PLANETS, TRADITION_CHOICES } from '../lib/remedy-plan.js';
import { transitsToNatal } from '../astro/chart.js';
import { current as accountCurrent, loadEntitlements } from '../lib/entitlements.js';
import { profileKey } from './journal.js';
import { SCREENING, SCREENING_OPTIONS, BUDGETS, EXPLAINERS } from '../data/remedy-plan.js';
import { APP_ROUTES } from '../lib/app-routes.js';

const PLAN_KEY = 'cosmoryth.remedyPlan.v1';
const TRADITION_KEY = 'cosmoryth.remedyTradition.v1';
const SCREEN_KEY = 'cosmoryth.remedyScreening.v1';

const HELPLINES = {
  US: 'the 988 Suicide and Crisis Lifeline (call or text 988)',
  CA: 'the 988 Suicide Crisis Helpline (call or text 988)',
  GB: 'Samaritans (call 116 123)',
  IE: 'Samaritans (call 116 123)',
  AU: 'Lifeline (call 13 11 14)',
  NZ: 'Need to Talk (call or text 1737)',
  IN: 'AASRA (call 9820466726) or Vandrevala Foundation (call 9999 666 555)',
  NG: 'SURPIN (call 0800 800 2000)',
  ZA: 'SADAG (call 0800 567 567)',
  KE: 'Befrienders Kenya (call +254 722 178 177)',
  PH: 'Hopeline (call 0917 558 4673)',
  SG: 'Samaritans of Singapore (call 1767)',
  MY: 'Befrienders (call 03 7627 2929)',
  DE: 'Telefonseelsorge (call 0800 111 0 111)',
  FR: 'the national suicide prevention number (call 3114)',
  ES: 'the 024 crisis line',
  IT: 'Telefono Amico (call 02 2327 2327)',
  NL: '113 Suicide Prevention (call 113)',
  BE: 'the Centre de Prevention du Suicide (call 0800 32 123)',
  SE: 'Mind Sjalvmordslinjen (call 90101)',
  NO: 'Mental Helse (call 116 123)',
  DK: 'Livslinien (call 70 201 201)',
  FI: 'MIELI (call 09 2525 0111)',
  PL: 'the 116 123 emotional support line',
  BR: 'CVV (call 188)',
  MX: 'SAPTEL (call 55 5259 8121)',
  AR: 'the 135 suicide prevention line',
  CL: 'Salud Responde (call 600 360 7777)',
  CO: 'Linea 106 (call 106)',
  JP: 'TELL Lifeline (call 03 5774 0992)',
  KR: 'the 1393 suicide prevention line',
  CN: 'Beijing Suicide Research and Prevention Center (call 010 8295 1332)',
  TW: 'the 1925 counseling line',
  HK: 'The Samaritans (call 2382 0000)',
  PT: 'SOS Voz Amiga (call 213 544 545)',
  CH: 'Die Dargebotene Hand / La Main Tendue (call 143)',
  AT: 'Telefonseelsorge (call 142)',
  GR: 'the 1018 suicide prevention line',
  CZ: 'Linka bezpeci (call 116 111)',
  HU: 'Lelki Elsosegely (call 116 123)',
  RO: 'the 0800 800 032 support line',
  TR: 'ALO 182 (call 182)',
  IL: 'ERAN (call 1201)',
  AE: 'the 800 4673 HOPE line',
  SA: 'the 920 033 360 mental health line',
  TH: 'the 1323 mental health hotline',
  ID: 'SEJIWA (call 119 ext. 8)',
  LK: 'Sumithrayo (call 011 269 6666)',
};
const TZ_TO_COUNTRY = {
  'America/New_York': 'US', 'America/Chicago': 'US', 'America/Denver': 'US', 'America/Los_Angeles': 'US', 'America/Phoenix': 'US', 'America/Anchorage': 'US', 'Pacific/Honolulu': 'US',
  'America/Toronto': 'CA', 'America/Vancouver': 'CA',
  'Europe/London': 'GB',
  'Europe/Dublin': 'IE',
  'Australia/Sydney': 'AU', 'Australia/Melbourne': 'AU', 'Australia/Perth': 'AU',
  'Pacific/Auckland': 'NZ',
  'Asia/Kolkata': 'IN', 'Asia/Calcutta': 'IN',
  'Africa/Lagos': 'NG',
  'Africa/Johannesburg': 'ZA',
  'Africa/Nairobi': 'KE',
  'Asia/Manila': 'PH',
  'Asia/Singapore': 'SG',
  'Asia/Kuala_Lumpur': 'MY',
  'Asia/Tokyo': 'JP',
  'Asia/Seoul': 'KR',
  'Asia/Hong_Kong': 'HK',
  'Asia/Taipei': 'TW',
  'Asia/Shanghai': 'CN',
  'Europe/Berlin': 'DE', 'Europe/Paris': 'FR', 'Europe/Madrid': 'ES', 'Europe/Rome': 'IT', 'Europe/Amsterdam': 'NL', 'Europe/Brussels': 'BE', 'Europe/Stockholm': 'SE', 'Europe/Oslo': 'NO', 'Europe/Copenhagen': 'DK', 'Europe/Helsinki': 'FI', 'Europe/Warsaw': 'PL',
  'America/Sao_Paulo': 'BR', 'America/Mexico_City': 'MX', 'America/Argentina/Buenos_Aires': 'AR', 'America/Santiago': 'CL', 'America/Bogota': 'CO', 'America/Lima': 'PE',
  'Europe/Lisbon': 'PT', 'Europe/Zurich': 'CH', 'Europe/Vienna': 'AT', 'Europe/Athens': 'GR', 'Europe/Prague': 'CZ', 'Europe/Budapest': 'HU', 'Europe/Bucharest': 'RO', 'Europe/Istanbul': 'TR', 'Asia/Jerusalem': 'IL', 'Asia/Dubai': 'AE', 'Asia/Riyadh': 'SA', 'Asia/Bangkok': 'TH', 'Asia/Jakarta': 'ID', 'Asia/Colombo': 'LK',
};
const COUNTRY_NAMES = {
  'United States': 'US', 'USA': 'US', 'United Kingdom': 'GB', 'UK': 'GB', 'Canada': 'CA', 'Australia': 'AU', 'New Zealand': 'NZ', 'India': 'IN', 'Nigeria': 'NG', 'South Africa': 'ZA', 'Kenya': 'KE', 'Philippines': 'PH', 'Singapore': 'SG', 'Malaysia': 'MY', 'Germany': 'DE', 'France': 'FR', 'Spain': 'ES', 'Italy': 'IT', 'Netherlands': 'NL', 'Belgium': 'BE', 'Sweden': 'SE', 'Norway': 'NO', 'Denmark': 'DK', 'Finland': 'FI', 'Poland': 'PL', 'Brazil': 'BR', 'Mexico': 'MX', 'Argentina': 'AR', 'Chile': 'CL', 'Colombia': 'CO', 'Japan': 'JP', 'South Korea': 'KR', 'China': 'CN', 'Taiwan': 'TW', 'Hong Kong': 'HK', 'Ireland': 'IE', 'Portugal': 'PT', 'Switzerland': 'CH', 'Austria': 'AT', 'Greece': 'GR', 'Czech Republic': 'CZ', 'Czechia': 'CZ', 'Hungary': 'HU', 'Romania': 'RO', 'Turkey': 'TR', 'Israel': 'IL', 'United Arab Emirates': 'AE', 'UAE': 'AE', 'Saudi Arabia': 'SA', 'Thailand': 'TH', 'Indonesia': 'ID', 'Sri Lanka': 'LK',
};
function countryFromTimezone(tz) {
  if (!tz) return '';
  return TZ_TO_COUNTRY[String(tz)] || '';
}
function countryFromPlace(place) {
  if (!place) return '';
  const parts = String(place).split(',');
  const last = parts[parts.length - 1].trim();
  if (COUNTRY_NAMES[last]) return COUNTRY_NAMES[last];
  const up = last.toUpperCase();
  if (up.length === 2 && HELPLINES[up]) return up;
  return '';
}
export function detectCrisisCountry() {
  try {
    const params = new URLSearchParams(window.location.search);
    const q = params.get('country');
    if (q) return String(q).toUpperCase().slice(0, 2);
  } catch {}
  try {
    const p = state && state.profile;
    if (p) {
      if (p.country) return String(p.country).toUpperCase().slice(0, 2);
      const fromTz = countryFromTimezone(p.timezone);
      if (fromTz) return fromTz;
      const fromPlace = countryFromPlace(p.place);
      if (fromPlace) return fromPlace;
    }
  } catch {}
  try {
    const nav = (typeof navigator !== 'undefined') ? navigator : (typeof window !== 'undefined' && window.navigator ? window.navigator : null);
    const langs = nav && (nav.languages && nav.languages.length ? nav.languages : (nav.language ? [nav.language] : []));
    if (langs) {
      for (const l of langs) {
        const m = String(l).match(/[-_]([A-Za-z]{2})$/);
        if (m) return m[1].toUpperCase();
      }
    }
  } catch {}
  try {
    const tz = (typeof Intl !== 'undefined') ? (Intl.DateTimeFormat().resolvedOptions().timeZone || '') : '';
    const fromTz = countryFromTimezone(tz);
    if (fromTz) return fromTz;
  } catch {}
  return 'US';
}
export function crisisTextFor(code) {
  const c = String(code || '').toUpperCase();
  const h = HELPLINES[c];
  if (h) return `If you feel at risk of harming yourself or someone else, contact your local emergency number or ${h} now. This practice is not a crisis service.`;
  return 'If you feel at risk of harming yourself or someone else, contact your local emergency number or a crisis helpline now. This practice is not a crisis service.';
}
function crisisText() { return crisisTextFor(detectCrisisCountry()); }

const cap = (v) => { const s = String(v || ''); return s.charAt(0).toUpperCase() + s.slice(1); };
const typeLabel = (t) => ({ 'secular reflection': 'Secular reflection', 'religious practice': 'Religious practice', 'cultural practice': 'Cultural practice' }[t] || cap(t));
const traditionLabel = (key) => (key && TRADITIONS[key] ? TRADITIONS[key].label : 'No faith tradition');

function queryParam(name) {
  return new URLSearchParams(window.location.search).get(name);
}
function focusParam() {
  const v = String(queryParam('focus') || '').toLowerCase();
  return FOCUS_PLANETS.find((p) => p.toLowerCase() === v) || '';
}
function readJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch { return fallback; }
}
function writeJSON(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage is optional */ }
}
export function sanitizePlanState(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const dismissed = Array.isArray(raw.dismissed)
    ? raw.dismissed.filter((x) => typeof x === 'string')
    : [];
  const rawSlots = raw.slots && typeof raw.slots === 'object' && !Array.isArray(raw.slots) ? raw.slots : {};
  const slots = {};
  for (const key of Object.keys(rawSlots)) {
    if (typeof rawSlots[key] === 'string') slots[key] = rawSlots[key];
  }
  const budget = [10, 20, 40].includes(Number(raw.budget)) ? Number(raw.budget) : 40;
  const cleanObj = (v) => (v && typeof v === 'object' && !Array.isArray(v)) ? v : {};
  return {
    dismissed,
    slots,
    budget,
    checks: cleanObj(raw.checks),
    notes: cleanObj(raw.notes),
    skips: cleanObj(raw.skips),
    reviews: cleanObj(raw.reviews),
    savedAt: typeof raw.savedAt === 'string' ? raw.savedAt : '',
  };
}

export function parsePlanImport(text) {
  let raw;
  try { raw = JSON.parse(text); } catch { return null; }
  return sanitizePlanState(raw);
}

export function chartKey(profile = state.profile) {
  return profile ? profileKey(profile) : '';
}

export async function pullPlanFromCloud(opts = {}) {
  const fetchFn = opts.fetch || (typeof fetch !== 'undefined' ? fetch : null);
  if (!fetchFn) return null;
  let acct = opts.account;
  if (acct === undefined) {
    try { await loadEntitlements(); } catch {}
    acct = accountCurrent();
  }
  if (!acct || !acct.signedIn) return null;
  const key = opts.chartKey !== undefined ? opts.chartKey : chartKey();
  if (!key) return null;
  try {
    const res = await fetchFn(`/api/remedy-plan?chartKey=${encodeURIComponent(key)}`, {
      headers: { accept: 'application/json' }, credentials: 'same-origin',
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (!data || !data.ok || !data.plan) return null;
    return sanitizePlanState(data.plan);
  } catch { return null; }
}

export async function pushPlanToCloud(planState, opts = {}) {
  const fetchFn = opts.fetch || (typeof fetch !== 'undefined' ? fetch : null);
  const onStatus = opts.onStatus;
  if (!fetchFn) { if (onStatus) onStatus('not-synced'); return false; }
  const acct = opts.account !== undefined ? opts.account : accountCurrent();
  if (!acct || !acct.signedIn) { if (onStatus) onStatus('not-signed-in'); return false; }
  const key = opts.chartKey !== undefined ? opts.chartKey : chartKey();
  if (!key) { if (onStatus) onStatus('not-synced'); return false; }
  const body = JSON.stringify({ chartKey: key, plan: planState });
  if (onStatus) onStatus('syncing');
  let ok = false;
  let retryable = true;
  for (let i = 0; i < 2 && !ok && retryable; i++) {
    try {
      const res = await fetchFn('/api/remedy-plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body,
      });
      ok = !!(res && res.ok);
      if (!ok && res && res.status >= 400 && res.status < 500) retryable = false;
    } catch { ok = false; }
  }
  if (onStatus) onStatus(ok ? 'synced' : 'not-synced');
  return ok;
}

const pulledCharts = new Set();

function readPlanState() {
  const s = readJSON(PLAN_KEY, {}) || {};
  return sanitizePlanState(s) || {
    dismissed: [], slots: {}, budget: 40, checks: {}, notes: {}, skips: {}, reviews: {}, savedAt: '',
  };
}
function resolveTradition() {
  const raw = String(queryParam('tradition') || '').toLowerCase();
  if (raw) return TRADITION_CHOICES.some((c) => c.key === raw) ? raw : '';
  const saved = readJSON(TRADITION_KEY, '');
  return TRADITION_CHOICES.some((c) => c.key === saved) ? saved : '';
}

/* ---------- small pieces ---------- */

function focusControlHtml(focus) {
  const options = [['', 'All options'], ...FOCUS_PLANETS.map((p) => [p.toLowerCase(), p])];
  return `<nav class="rp-focus" aria-label="Focus planet">
      ${options.map(([value, label]) => `<button type="button" class="rp-chip${focus === value ? ' is-on' : ''}" data-remedy-focus="${esc(value)}" aria-pressed="${focus === value ? 'true' : 'false'}">${esc(label)}</button>`).join('')}
    </nav>`;
}

function consentHtml(chosen) {
  const current = chosen ? (TRADITION_CHOICES.find((c) => c.key === chosen) || {}).label : 'Not chosen yet, so only secular reflection is shown';
  return `<section class="rp-section rp-consent" data-remedy-consent>
    <h2>Faith tradition</h2>
    <p class="rp-note">Choose a tradition before faith practices appear. Your choice sets the whole year plan. No tradition is mixed into a personal plan unless you choose Show all traditions. Current choice: <strong>${esc(current || 'Not chosen')}</strong>.</p>
    <div class="rp-choices">
      ${TRADITION_CHOICES.map((c) => `<button type="button" class="rp-choice${chosen === c.key ? ' is-on' : ''}" data-remedy-tradition-choice="${esc(c.key)}" aria-pressed="${chosen === c.key ? 'true' : 'false'}">${esc(c.label)}</button>`).join('')}
    </div>
    <p class="rp-note">Other shows secular practices only, because the library has no texts from other traditions yet. Show all traditions is the only mixed view.</p>
  </section>`;
}

function linksHtml() {
  return `<div class="rp-links">
      <a class="rp-link" href="${esc(APP_ROUTES.chart)}" data-view="chart">Open chart</a>
      <a class="rp-link" href="${esc(APP_ROUTES.analysis)}" data-view="analysis">Open analysis</a>
      <button type="button" class="rp-link" data-remedy-copy-link>Copy link</button>
      <span class="rp-note rp-copy-status" data-remedy-copy-status role="status" aria-live="polite"></span>
    </div>`;
}

function screenedHtml(item, screenState) {
  if (!item.screening || !item.screening.length) return '';
  return item.screening.map((flag) => {
    const def = SCREENING[flag];
    if (!def) return '';
    const questions = def.questions.map((q, i) => {
      const key = `${item.id}:${flag}:${i}`;
      const value = screenState[key] || '';
      const id = `rp-scr-${String(key).replace(/[^a-z0-9-]/gi, '-')}`;
      return `<div class="rp-q">
          <label for="${id}">${esc(q)}</label>
          <select id="${id}" data-remedy-screen="${esc(key)}">
            <option value=""${value ? '' : ' selected'}>Choose an answer</option>
            ${SCREENING_OPTIONS.map((o) => `<option value="${esc(o)}"${value === o ? ' selected' : ''}>${esc(o)}</option>`).join('')}
          </select>
        </div>`;
    }).join('');
    return `<fieldset class="rp-screen" data-screening="${esc(flag)}">
        <legend>${esc(def.label)}. Answer Prefer not to say if you wish.</legend>
        ${questions}
        <p class="rp-note rp-screen-warn" data-screen-warn>If you answer Yes, choose the gentler alternative or ask a clinician before you start. Your answers stay on this device.</p>
      </fieldset>`;
  }).join('');
}

function sourcesHtml(item) {
  if (!item.sources || !item.sources.length) return '';
  const rows = item.sources.map((s) => {
    const status = s.status === 'verified' ? 'Verified' : s.status === 'disputed' ? 'Disputed' : 'Needs review';
    return `<li class="rp-source">
        <div class="rp-source-head">
          <a class="remedy-source-link" href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(sourceDisplayName(s))}<span class="sr-only"> (opens in new tab)</span></a>
          <span class="rp-source-status">${esc(status)}</span>
        </div>
      </li>`;
  }).join('');
  const islamic = item.tradition === 'islamic'
    ? '<p class="rp-note" data-islamic-note>Qur\'an references give surah and ayah. Hadith references give the collection and number. Hadith grading is not recorded in this library yet. Ask a qualified scholar for religious rulings. Scholars disagree about the scope and methods of ruqyah, so this library offers only a reflective form and promises no cure.</p>'
    : '';
  return `<div class="rp-sources">
      <p class="rp-label">Sources (${item.sources.length})</p>
      <ul class="rp-source-list">${rows}</ul>
      <p class="rp-note">Astrological basis: ${esc(item.basis || 'Not recorded.')}</p>
      ${islamic}
    </div>`;
}

function labelsHtml(item) {
  return `Tradition: ${esc(traditionLabel(item.tradition))}. Type: ${esc(typeLabel(item.type))}.`;
}

function safetyBlocksHtml(item, screenState) {
  const screening = screenedHtml(item, screenState);
  const contra = `<div class="rp-warn" data-contraindications><p class="rp-label">Contraindications</p><p>${esc(item.contraindications)}</p></div>`;
  const gentler = item.gentler
    ? `<div class="rp-gentler" data-gentler><p class="rp-label">Gentler alternative</p><p>${esc(item.gentler)}</p></div>`
    : '';
  return screening + contra + gentler;
}

function crisisHtml(item) {
  if (!item.crisis) return '';
  return `<div class="rp-crisis" role="note"><p class="rp-label">Crisis signposting</p><p>${esc(crisisText())}</p></div>`;
}

/* ---------- priority card ---------- */

function priorityCardHtml(pr, { open, screenState, isMaintenance }) {
  const { item, profile } = pr;
  const place = profile.house ? ` in the ${ordinal(profile.house)} house` : '';
  const placement = `${profile.planet} in ${profile.sign.name}${place}${profile.retro ? ', retrograde' : ''}, ${profile.degree.toFixed(1)} degrees`;
  const criteria = profile.criteria.map((c) => `<li><span>${esc(c.label)}</span> <span class="rp-pts">${c.points > 0 ? '+' : ''}${c.points}</span> <span class="rp-note">${esc(c.detail)}</span></li>`).join('');
  const alternatives = (pr.alternatives || []).map((alt) => `<li><button type="button" class="rp-alt" data-remedy-choose-alt="${esc(alt.id)}" data-planet="${esc(pr.planet)}">${esc(alt.title)} <span class="rp-note">Match ${esc(String(alt.score))}</span></button></li>`).join('');
  const maintenanceNote = isMaintenance
    ? `<p class="rp-note" data-remedy-no-remedy>No remedy needed. This placement scored below ${12} of 100. The practice below is one optional maintenance practice only.</p>`
    : '';
  return `<details class="rp-card rp-priority"${open ? ' open' : ''} data-priority-planet="${esc(pr.planet)}" data-remedy-id="${esc(item.id)}" data-remedy-tradition="${esc(item.tradition || '')}" data-remedy-type="${esc(item.type)}">
    <summary class="rp-card-head">
      <span class="rp-card-cat">${esc(pr.planet)} priority${isMaintenance ? ', optional maintenance' : ''}</span>
      <span class="rp-card-title">${esc(item.title)}</span>
      <span class="rp-card-duration">${esc(String(item.durationMin))} min</span>
    </summary>
    <div class="rp-card-body">
      ${maintenanceNote}
      <dl class="rp-facts">
        <div><dt>Placement</dt><dd data-placement>${esc(placement)}</dd></div>
        <div><dt>Difficulty score</dt><dd><b data-difficulty-score="${esc(String(profile.score))}">${esc(String(profile.score))} of 100</b> (${esc(profile.level)})</dd></div>
        <div><dt>Score criteria</dt><dd><ul class="rp-criteria">${criteria}</ul></dd></div>
        <div><dt>Problem</dt><dd data-problem>${esc(pr.problem || '')}</dd></div>
        <div><dt>Remedy</dt><dd>${esc(item.title)}. ${esc(item.summary)}</dd></div>
        <div><dt>Match score</dt><dd><b data-match-score="${esc(String(item.matchScore))}">${esc(String(item.matchScore))} of 100</b> <span class="rp-note">${esc(item.matchScoreBreakdown || '')}</span></dd></div>
        <div><dt>Match reason</dt><dd data-match-reason>${esc(item.matchReason)}</dd></div>
        <div><dt>Match rule</dt><dd data-match-rule>${esc(item.matchRule || ('Addresses ' + item.conditionText + '. Tradition: ' + traditionLabel(item.tradition) + '. Source: ' + (item.sources || []).map((s) => s.title).join('; ') + '.'))}</dd></div>
        <div><dt>Labels</dt><dd>${labelsHtml(item)}</dd></div>
      </dl>
      ${safetyBlocksHtml(item, screenState)}
      <p class="rp-label" data-steps-label>Steps</p>
      <ol class="rp-card-steps">${(item.steps || []).map((s) => `<li>${esc(s)}</li>`).join('')}</ol>
      <dl class="rp-facts">
        <div><dt>Frequency</dt><dd>${esc(item.frequency)}</dd></div>
        <div><dt>Duration</dt><dd>${esc(String(item.durationMin))} minutes a day, for ${esc(String(item.days || 7))} days in a ${esc('40')} day plan</dd></div>
        <div><dt>Best time</dt><dd>${esc(item.bestTime)}</dd></div>
        <div><dt>What to avoid</dt><dd>${esc(item.avoid)}</dd></div>
        <div><dt>Review question</dt><dd data-review-question>${esc(item.reviewQuestion)}</dd></div>
      </dl>
      ${crisisHtml(item)}
      ${sourcesHtml(item)}
      <div class="rp-card-actions">
        <button type="button" class="rp-btn" data-remedy-dismiss="${esc(item.id)}" data-family="${esc(item.family)}" data-planet="${esc(pr.planet)}">Dismiss as not for me</button>
        ${(pr.alternatives || []).length ? `<button type="button" class="rp-btn" data-remedy-replace data-planet="${esc(pr.planet)}">Replace with alternative</button>
        <button type="button" class="rp-btn" data-remedy-regenerate data-planet="${esc(pr.planet)}">Regenerate this slot</button>` : ''}
      </div>
      ${alternatives ? `<details class="rp-alts" data-remedy-alts><summary>Alternative practices for ${esc(pr.planet)} (${esc(String(pr.alternatives.length))})</summary><ul class="rp-alt-list">${alternatives}</ul></details>` : '<p class="rp-note">No alternative practice is left for this slot with the current filters.</p>'}
    </div>
  </details>`;
}

/* ---------- library card ---------- */

function libraryCardHtml(item, plan) {
  const profile = item.planet ? plan.profiles[item.planet] : null;
  const difficulty = item.difficultyScore == null
    ? 'Not scored for this chart'
    : `${item.difficultyScore} of 100 (${profile ? profile.level : 'scored'})`;
  const place = profile && profile.house ? ` in the ${ordinal(profile.house)} house` : '';
  const search = [item.title, item.summary, item.type, traditionLabel(item.tradition), item.planet || '', item.libraryKind || ''].join(' ').toLowerCase();
  return `<details class="rp-card rp-lib-item" data-lib-item data-title="${esc(String(item.title).toLowerCase())}" data-tradition="${esc(item.traditionKey || '')}" data-planet="${esc(item.planet || '')}" data-type="${esc(item.type)}" data-text="${esc(search)}" data-remedy-id="${esc(item.id)}">
    <summary class="rp-card-head">
      <span class="rp-card-cat">${esc(item.libraryKind === 'planet practice' ? 'Planet practice' : 'Library')}, ${esc(typeLabel(item.type))}${item.tradition ? `, ${esc(traditionLabel(item.tradition))}` : ''}</span>
      <span class="rp-card-title">${esc(item.title)}</span>
      <span class="rp-card-duration">${esc(String(item.durationMin))} min</span>
    </summary>
    <div class="rp-card-body">
      <dl class="rp-facts">
        <div><dt>Placement</dt><dd>${item.planet ? `${esc(item.planet)}${esc(place)} matched` : 'General library entry, no placement match in this chart'}</dd></div>
        <div><dt>Difficulty score</dt><dd data-difficulty-score="${item.difficultyScore == null ? '' : esc(String(item.difficultyScore))}">${esc(difficulty)}</dd></div>
        <div><dt>Match score</dt><dd><b data-match-score="${esc(String(item.matchScore))}">${esc(String(item.matchScore))} of 100</b> <span class="rp-note">${esc(item.matchScoreBreakdown || '')}</span></dd></div>
        <div><dt>Match reason</dt><dd data-match-reason>${esc(item.matchReason)}</dd></div>
        <div><dt>Match rule</dt><dd data-match-rule>${esc(item.matchRule || 'No written match rule for this entry.')}</dd></div>
        <div><dt>Labels</dt><dd>${labelsHtml(item)}</dd></div>
      </dl>
      ${safetyBlocksHtml(item, {})}
      <p class="rp-label">Steps</p>
      <ol class="rp-card-steps">${(item.steps || []).map((s) => `<li>${esc(s)}</li>`).join('')}</ol>
      <dl class="rp-facts">
        <div><dt>Frequency</dt><dd>${esc(item.frequency)}</dd></div>
        <div><dt>Duration</dt><dd>${esc(String(item.durationMin))} minutes</dd></div>
        <div><dt>Best time</dt><dd>${esc(item.bestTime)}</dd></div>
        <div><dt>What to avoid</dt><dd>${esc(item.avoid)}</dd></div>
        <div><dt>Review question</dt><dd data-review-question>${esc(item.reviewQuestion)}</dd></div>
      </dl>
      ${crisisHtml(item)}
      ${sourcesHtml(item)}
    </div>
  </details>`;
}

/* ---------- plan summary and tracking ---------- */

function summaryHtml(plan, planState) {
  return `<section class="rp-section rp-plan" data-remedy-plan>
    <h2>Your remedy plan</h2>
    <div class="rp-summary">
      <div class="rp-stat"><p class="rp-label">Priorities</p><p><b>${esc(String(plan.priorities.length))}</b> of 3 slots</p></div>
      <div class="rp-stat"><p class="rp-label">Total time per day</p><p><b>${esc(String(plan.minutesPerDay))} minutes</b></p></div>
      <div class="rp-stat"><p class="rp-label">Duration</p><p><b>${esc(String(plan.durationDays))} days</b></p></div>
      <div class="rp-stat"><p class="rp-label">Start date</p><p><b>${esc(plan.startDate)}</b></p></div>
      <div class="rp-stat"><p class="rp-label">Review day 7</p><p><b>${esc(plan.reviewDate7)}</b></p></div>
      <div class="rp-stat"><p class="rp-label">Review day 40</p><p><b>${esc(plan.reviewDate40)}</b></p></div>
    </div>
    <div class="rp-budget">
      <label for="remedy-budget">Daily time budget</label>
      <select id="remedy-budget" data-remedy-budget>
        ${BUDGETS.map((b) => `<option value="${b}"${plan.budget === b ? ' selected' : ''}>${b} minutes</option>`).join('')}
      </select>
    </div>
    ${plan.budgetNotes.map((n) => `<p class="rp-note" data-budget-note>${esc(n)}</p>`).join('')}
    <p class="rp-note">Remedies are reflection and traditional practice. They are not medical, financial or mental health treatment. If a practice touches food, sunlight, cold, exercise or money, the screening and contraindications appear above its steps.</p>
    ${planState.dismissed.length ? `<button type="button" class="rp-link" data-remedy-restore>Restore ${esc(String(planState.dismissed.length))} dismissed practices</button>` : ''}
    <div class="rp-actions">
      <button type="button" class="rp-btn" data-remedy-export>Download plan</button>
      <button type="button" class="rp-btn" data-remedy-import>Import plan</button>
      <input type="file" accept="application/json" data-remedy-import-file hidden>
      <span class="rp-note" data-remedy-import-status role="status" aria-live="polite"></span>
      <span class="rp-note" data-remedy-sync role="status" aria-live="polite"></span>
    </div>
  </section>`;
}

function dayDate(plan, n) {
  const base = new Date(`${plan.startDate}T00:00:00`);
  base.setDate(base.getDate() + n - 1);
  return `${base.getFullYear()}-${String(base.getMonth() + 1).padStart(2, '0')}-${String(base.getDate()).padStart(2, '0')}`;
}

function trackHtml(plan, planState) {
  if (!plan.priorities.length) return '';
  const items = plan.priorities.map((p) => p.item);
  const totalTicks = items.length * 40;
  const done = items.reduce((n, item) => n + Array.from({ length: 40 }, (_, i) => (planState.checks[`${item.id}:${i + 1}`] ? 1 : 0)).reduce((a, b) => a + b, 0), 0);
  const dayRows = Array.from({ length: 7 }, (_, i) => {
    const day = i + 1;
    return `<div class="rp-day" data-day="${day}">
        <h3>Day ${day} <span class="rp-note">${esc(dayDate(plan, day))}</span></h3>
        ${items.map((item) => {
          const key = `${item.id}:${day}`;
          const id = `rp-chk-${String(key).replace(/[^a-z0-9-]/gi, '-')}`;
          const noteId = `rp-note-${String(key).replace(/[^a-z0-9-]/gi, '-')}`;
          const skipId = `rp-skip-${String(key).replace(/[^a-z0-9-]/gi, '-')}`;
          return `<div class="rp-day-item">
              <label class="rp-check"><input type="checkbox" id="${id}" data-remedy-check="${esc(key)}"${planState.checks[key] ? ' checked' : ''}> <span>${esc(item.title)} (${esc(String(item.durationMin))} min)</span></label>
              <label class="rp-note" for="${noteId}">Notes</label>
              <input type="text" id="${noteId}" data-remedy-note="${esc(key)}" value="${esc(planState.notes[key] || '')}" placeholder="What happened today">
              <label class="rp-note" for="${skipId}">Skip reason</label>
              <input type="text" id="${skipId}" data-remedy-skip="${esc(key)}" value="${esc(planState.skips[key] || '')}" placeholder="Reason if skipped">
            </div>`;
        }).join('')}
      </div>`;
  }).join('');
  const fortyRows = items.map((item) => {
    const cells = Array.from({ length: 40 }, (_, i) => {
      const day = i + 1;
      const key = `${item.id}:${day}`;
      return `<label class="rp-tick"><input type="checkbox" data-remedy-check="${esc(key)}" aria-label="${esc(item.title)} day ${day}"${planState.checks[key] ? ' checked' : ''}><span>${day}</span></label>`;
    }).join('');
    return `<div class="rp-forty-row"><p class="rp-label">${esc(item.title)}</p><div class="rp-ticks">${cells}</div></div>`;
  }).join('');
  return `<section class="rp-section rp-track" data-remedy-track>
    <h2>7 day and 40 day plan</h2>
    <div class="rp-actions">
      <button type="button" class="rp-btn" data-remedy-save>Save plan</button>
      <span class="rp-note" data-remedy-save-status role="status" aria-live="polite">${planState.savedAt ? 'Saved on this device.' : ''}</span>
    </div>
    <p class="rp-note">Start on ${esc(plan.startDate)}. Tick each day you finish a practice. Review on day 7 (${esc(plan.reviewDate7)}) and day 40 (${esc(plan.reviewDate40)}). Ticks saved: <span data-remedy-progress>${done}</span> of ${totalTicks}.</p>
    <div class="rp-days" data-remedy-days="7">${dayRows}</div>
    <details class="rp-forty" data-remedy-days="40">
      <summary>40 day daily checklist</summary>
      <div class="rp-forty-body">${fortyRows}</div>
    </details>
    <div class="rp-review" data-remedy-review>
      <h3>Review at day 7 (${esc(plan.reviewDate7)})</h3>
      <label for="remedy-review-7" class="rp-label">Did each practice help? What will you keep, change or stop?</label>
      <textarea id="remedy-review-7" data-remedy-review-note="7" rows="3">${esc(planState.reviews['7'] || '')}</textarea>
      <button type="button" class="rp-btn" data-remedy-review-save="7">Save day 7 review</button>
      <h3>Review at day 40 (${esc(plan.reviewDate40)})</h3>
      <label for="remedy-review-40" class="rp-label">Look back over 40 days. What changed, and what practice stays?</label>
      <textarea id="remedy-review-40" data-remedy-review-note="40" rows="3">${esc(planState.reviews['40'] || '')}</textarea>
      <button type="button" class="rp-btn" data-remedy-review-save="40">Save day 40 review</button>
    </div>
  </section>`;
}

/* ---------- library and calculation ---------- */

function libraryHtml(plan, chosen) {
  const traditions = [...new Set(plan.library.map((r) => r.traditionKey || ''))];
  const types = [...new Set(plan.library.map((r) => r.type))];
  return `<section class="rp-section rp-library" data-remedy-library>
    <h2>Full library</h2>
    <p class="rp-note">Reference only, below your plan. Search and filter by planet, tradition and type. Current tradition choice: ${esc((TRADITION_CHOICES.find((c) => c.key === (chosen || 'none')) || {}).label || 'Secular only')}.</p>
    <div class="rp-lib-tools">
      <div class="rp-field">
        <label for="remedy-lib-search">Search</label>
        <input id="remedy-lib-search" type="search" data-remedy-lib-search placeholder="Name, word or practice">
      </div>
      <div class="rp-field">
        <label for="remedy-lib-planet">Planet</label>
        <select id="remedy-lib-planet" data-remedy-lib-filter="planet">
          <option value="">All planets</option>
          ${FOCUS_PLANETS.map((p) => `<option value="${esc(p)}">${esc(p)}</option>`).join('')}
        </select>
      </div>
      <div class="rp-field">
        <label for="remedy-lib-tradition">Tradition</label>
        <select id="remedy-lib-tradition" data-remedy-lib-filter="tradition">
          <option value="">All shown</option>
          ${traditions.map((t) => `<option value="${esc(t)}">${esc(t ? traditionLabel(t) : 'No faith tradition')}</option>`).join('')}
        </select>
      </div>
      <div class="rp-field">
        <label for="remedy-lib-type">Type</label>
        <select id="remedy-lib-type" data-remedy-lib-filter="type">
          <option value="">All types</option>
          ${types.map((t) => `<option value="${esc(t)}">${esc(typeLabel(t))}</option>`).join('')}
        </select>
      </div>
    </div>
    <p class="rp-note" data-remedy-lib-empty hidden>No library entry matches this search.</p>
    <div class="rp-lib-list" data-remedy-lib-list>
      ${plan.library.map((item) => libraryCardHtml(item, plan)).join('')}
    </div>
  </section>`;
}

function explainersHtml() {
  return `<div class="rp-explainers">
      ${Object.entries(EXPLAINERS).map(([key, text]) => `<details class="rp-explainer" data-explainer="${esc(key)}"><summary>${esc(cap(key === 'matchScore' ? 'match score' : key))}</summary><p class="rp-note">${esc(text)}</p></details>`).join('')}
    </div>`;
}

function calcHtml(plan, chosen) {
  const rows = FOCUS_PLANETS.map((planet) => {
    const p = plan.profiles[planet];
    if (!p.placement) return `<tr><td>${esc(planet)}</td><td colspan="4">No placement in this chart.</td></tr>`;
    const crit = p.criteria.map((c) => `${c.label} ${c.points > 0 ? '+' : ''}${c.points}: ${c.detail}`).join(' ');
    return `<tr><td>${esc(planet)}</td><td>${esc(p.sign.name)}${p.house ? `, ${esc(ordinal(p.house))} house` : ', house not used'}</td><td>${esc(String(p.score))} of 100 (${esc(p.level)})</td><td>${esc(crit)}</td><td>${esc(p.missing.join(' ') || 'None')}</td></tr>`;
  }).join('');
  const traditionSources = [...new Set(plan.library.flatMap((r) => r.sources || []).map((s) => s.id))].map((id) => plan.library.flatMap((r) => r.sources).find((s) => s.id === id)).filter(Boolean);
  // Only show faith sources when that tradition is visible in the library.
  const allowedTraditions = new Set(plan.library.map((r) => r.tradition).filter(Boolean));
  const sources = traditionSources.filter((s) => !s.tradition || allowedTraditions.has(s.tradition));
  const numbers = state.num ? [state.num.lifePath != null ? `Life Path ${state.num.lifePath}` : '', state.num.personalYear != null ? `Personal year ${state.num.personalYear}` : ''].filter(Boolean).join('. ') : '';
  return `<section class="rp-section rp-calc">
    <details class="rp-calc-details">
      <summary>Calculation details and beginner explanations</summary>
      <div class="rp-calc-body">
        ${explainersHtml()}
        <div class="table-wrap"><table class="rp-diff-table">
          <caption>Difficulty score breakdown for every placement</caption>
          <thead><tr><th scope="col">Planet</th><th scope="col">Placement</th><th scope="col">Score</th><th scope="col">Criteria</th><th scope="col">Missing data</th></tr></thead>
          <tbody>${rows}</tbody>
        </table></div>
        ${numbers ? `<p class="rp-note">Numbers used for matching: ${esc(numbers)}.</p>` : ''}
        <p class="rp-note" data-remedy-review-note>Sources marked Needs review are linked for reference. A reviewer has not yet checked them, and faith-tradition practices still need a reviewer from that tradition.</p>
        <details class="rp-tradition-sources"><summary>Sources linked in the library (${sources.length})</summary><ul class="rp-tradition-list">${sources.map((s) => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(sourceDisplayName(s))}</a></li>`).join('')}</ul></details>
        <p class="rp-note">Chart values use the same calculation as the rest of the app. Practices come from the built-in remedy library and the written planet practices.</p>
      </div>
    </details>
  </section>`;
}

function scopeHtml() {
  return `<section class="rp-scope" data-remedy-scope-note aria-label="Scope and safety">
      <p class="rp-note">Remedies are reflection and traditional practice. They are not medical, financial or mental health treatment. Never stop medicine or change care because of a practice on this page. Zakat is not calculated here: any zakat amount needs nisab, assets, debts and qualified guidance.</p>
    </section>`;
}

/* ---------- page ---------- */

export function renderRemedies() {
  if (!state.natal || !state.num) {
    return `<div class="remedies-view"><section class="rp-section"><h1>Remedies</h1><p class="rp-note">Cast a chart first.</p></section></div>`;
  }
  const chosen = resolveTradition();
  const focus = focusParam();
  const planState = readPlanState();
  const screenState = readJSON(SCREEN_KEY, {}) || {};
  const transits = state.sky && state.sky.trans
    ? transitsToNatal(state.natal, state.sky.trans, 2.4).filter((t) => !(state.natal.approx && (t.natalPoint === 'Ascendant' || t.natalPoint === 'Midheaven')))
    : [];
  const plan = buildPlan({
    natal: state.natal,
    num: state.num,
    focus,
    traditionChoice: chosen || '',
    budget: planState.budget,
    dismissed: planState.dismissed,
    slots: planState.slots,
    transits,
  });
  for (const pr of [...plan.priorities, ...plan.otherPriorities, ...plan.maintenance]) {
    pr.problem = problemFor(pr.profile);
  }

  const noPlacement = focus && !plan.profiles[focus].placement;
  const focusMaintenance = !!focus && !plan.priorities.length && plan.maintenance.length > 0;
  const priorityCards = plan.priorities.map((pr, i) => priorityCardHtml(pr, {
    open: i === 0,
    screenState,
    isMaintenance: false,
  })).join('');
  const maintenanceCards = plan.maintenance.map((pr) => priorityCardHtml(pr, {
    open: focusMaintenance,
    screenState,
    isMaintenance: true,
  })).join('');
  const otherCards = plan.otherPriorities.map((pr) => priorityCardHtml(pr, {
    open: false,
    screenState,
    isMaintenance: false,
  })).join('');

  const head = `<header class="rp-head">
      <div class="rp-titleblock">
        <h1>Remedies</h1>
        <p class="rp-note">A short ranked plan for your chart, then the full library. Every match names the placement data behind it.</p>
      </div>
      ${focusControlHtml(focus)}
      ${linksHtml()}
    </header>`;

  if (noPlacement) {
    return `<div class="remedies-view" data-remedy-focus-detail="${esc(focus.toLowerCase())}">
      ${head}
      ${consentHtml(chosen)}
      ${scopeHtml()}
      <section class="rp-section"><h2>No placement for this focus</h2><p class="rp-note">This chart has no placement for ${esc(cap(focus))}. Choose another focus, or All options to see the full ranked plan.</p></section>
      ${calcHtml(plan, chosen)}
    </div>`;
  }

  const anyDifficult = FOCUS_PLANETS.some((p) => plan.profiles[p] && plan.profiles[p].difficult);
  const emptyPlan = !anyDifficult
    ? `<p class="rp-note" data-remedy-empty>No placement in this chart is difficult enough to need a remedy right now. The full library is below for reference.</p>`
    : '';
  const unfilled = plan.unfilled || [];
  const unfilledShown = focus ? unfilled.filter((u) => u.planet === focus) : unfilled;
  const unfilledHtml = unfilledShown.map((u) => `<p class="rp-note" data-remedy-unfilled="${esc(u.planet)}">You dismissed ${esc(u.title)} for ${esc(u.planet)}, and no alternative practice is left for that placement with the current filters. Restore dismissed practices or change the tradition choice to see another option.</p>`).join('');
  const focusDismissed = !!focus && unfilled.some((u) => u.planet === focus);
  const budgetReason = plan.budgetNotes.length ? plan.budgetNotes[plan.budgetNotes.length - 1] : '';
  const emptyPriorityText = focus
    ? (focusDismissed ? '' : (budgetReason || 'No priority practice fits the current time budget. Raise the budget or restore dismissed practices.'))
    : (budgetReason || (unfilled.length ? '' : 'No priority practice fits the current time budget. Raise the budget or restore dismissed practices.'));

  return `<div class="remedies-view" data-remedy-focus-detail="${esc((focus || 'all').toLowerCase())}" data-remedy-tradition="${esc(chosen || '')}">
    ${head}
    ${summaryHtml(plan, planState)}
    ${consentHtml(chosen)}
    ${scopeHtml()}
    ${emptyPlan}
    <section class="rp-section rp-priorities" data-remedy-priorities>
      <h2>${focusMaintenance ? 'No remedy needed' : 'Top priorities'}</h2>
      ${focusMaintenance ? '<p class="rp-note" data-remedy-no-remedy>This placement scored below 12 of 100, so no remedy is needed. One optional maintenance practice is offered below.</p>' : ''}
      ${priorityCards || (focusMaintenance || !emptyPriorityText ? '' : `<p class="rp-note">${esc(emptyPriorityText)}</p>`)}
      ${unfilledHtml}
      ${maintenanceCards ? `<div class="rp-other">${focusMaintenance ? '' : '<h2>No remedy needed, optional maintenance</h2><p class="rp-note">These placements scored below 12 of 100. Each offers one optional maintenance practice only.</p>'}<div class="rp-cards">${maintenanceCards}</div></div>` : ''}
      ${otherCards ? `<div class="rp-other"><h2>Other practices from your chart</h2><p class="rp-note">Other practices for this placement and other ranked placements, with duplicate practice families removed.</p><div class="rp-cards">${otherCards}</div></div>` : ''}
    </section>
    ${trackHtml(plan, planState)}
    ${libraryHtml(plan, chosen)}
    ${calcHtml(plan, chosen)}
  </div>`;
}

/* ---------- wiring ---------- */

export function wireRemedies(root, { onChange } = {}) {
  const planState = readPlanState();
  const screenState = readJSON(SCREEN_KEY, {}) || {};

  const navigate = (key, value) => {
    const url = new URL(window.location.href);
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
    window.history.pushState(null, '', `${url.pathname}${url.search}`);
    if (onChange) onChange();
  };

  const setSyncStatus = (status) => {
    const text = status === 'synced' ? 'Synced' : status === 'syncing' ? 'Syncing...' : status === 'not-signed-in' ? 'Sign in to sync' : 'Not synced';
    root.querySelectorAll('[data-remedy-sync]').forEach((el) => { el.textContent = text; });
  };
  const savePlan = () => {
    writeJSON(PLAN_KEY, planState);
    pushPlanToCloud(planState, { onStatus: setSyncStatus });
  };
  const saveScreen = () => writeJSON(SCREEN_KEY, screenState);

  root.addEventListener('click', (e) => {
    const t = e.target.closest('button, [data-remedy-back]');
    if (!t || !root.contains(t)) return;

    if (t.dataset.remedyFocus !== undefined) {
      navigate('focus', t.dataset.remedyFocus);
      return;
    }
    if (t.dataset.remedyTraditionChoice) {
      writeJSON(TRADITION_KEY, t.dataset.remedyTraditionChoice);
      navigate('tradition', t.dataset.remedyTraditionChoice);
      return;
    }
    if (t.dataset.remedyDismiss) {
      const id = t.dataset.remedyDismiss;
      const family = t.dataset.family;
      const planet = t.dataset.planet;
      if (!planState.dismissed.includes(id)) planState.dismissed.push(id);
      if (family && !planState.dismissed.includes(family)) planState.dismissed.push(family);
      if (planet && planState.slots[planet]) delete planState.slots[planet];
      savePlan();
      if (onChange) onChange();
      return;
    }
    if (t.dataset.remedyRegenerate !== undefined || t.dataset.remedyReplace !== undefined) {
      const card = t.closest('.rp-card');
      if (t.dataset.remedyReplace !== undefined) {
        const alts = card && card.querySelector('[data-remedy-alts]');
        if (alts) { alts.open = true; const first = alts.querySelector('[data-remedy-choose-alt]'); if (first) first.focus(); }
        return;
      }
      const first = card && card.querySelector('[data-remedy-choose-alt]');
      if (first && first.dataset.planet) {
        planState.slots[first.dataset.planet] = first.dataset.remedyChooseAlt;
        savePlan();
        if (onChange) onChange();
      }
      return;
    }
    if (t.dataset.remedyChooseAlt) {
      const planet = t.dataset.planet;
      if (planet) {
        planState.slots[planet] = t.dataset.remedyChooseAlt;
        savePlan();
        if (onChange) onChange();
      }
      return;
    }
    if (t.hasAttribute('data-remedy-restore')) {
      planState.dismissed = [];
      planState.slots = {};
      savePlan();
      if (onChange) onChange();
      return;
    }
    if (t.hasAttribute('data-remedy-export')) {
      const data = readPlanState();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'cosmoryth-remedy-plan.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return;
    }
    if (t.hasAttribute('data-remedy-import')) {
      const input = root.querySelector('[data-remedy-import-file]');
      if (input) input.click();
      return;
    }
    if (t.hasAttribute('data-remedy-save')) {
      planState.savedAt = new Date().toISOString().slice(0, 10);
      savePlan();
      const status = root.querySelector('[data-remedy-save-status]');
      if (status) status.textContent = 'Plan saved on this device.';
      return;
    }
    if (t.dataset.remedyReviewSave) {
      const day = t.dataset.remedyReviewSave;
      const note = root.querySelector(`[data-remedy-review-note="${day}"]`);
      if (note) { planState.reviews[day] = note.value; savePlan(); }
      t.textContent = 'Review saved';
      return;
    }
    if (t.hasAttribute('data-remedy-copy-link')) {
      const status = root.querySelector('[data-remedy-copy-status]');
      navigator.clipboard.writeText(window.location.href).then(
        () => { if (status) status.textContent = 'Link copied.'; },
        () => { if (status) status.textContent = 'Could not copy the link. Copy it from the address bar.'; },
      );
    }
  });

  const progress = () => {
    let done = 0;
    root.querySelectorAll('[data-remedy-check]:checked').forEach(() => { done += 1; });
    const el = root.querySelector('[data-remedy-progress]');
    if (el) el.textContent = String(done);
  };

  root.addEventListener('change', (e) => {
    const t = e.target;
    if (!t || !t.matches) return;
    if (t.matches('[data-remedy-budget]')) {
      planState.budget = [10, 20, 40].includes(Number(t.value)) ? Number(t.value) : 40;
      savePlan();
      if (onChange) onChange();
      return;
    }
    if (t.matches('[data-remedy-check]')) {
      if (t.checked) planState.checks[t.dataset.remedyCheck] = true;
      else delete planState.checks[t.dataset.remedyCheck];
      savePlan();
      progress();
      return;
    }
    if (t.matches('[data-remedy-screen]')) {
      screenState[t.dataset.remedyScreen] = t.value;
      saveScreen();
      const set = t.closest('fieldset');
      if (set) {
        const warn = set.querySelector('[data-screen-warn]');
        const anyYes = [...set.querySelectorAll('[data-remedy-screen]')].some((el) => el.value === 'Yes');
        if (warn) warn.hidden = !anyYes;
      }
      return;
    }
    if (t.matches('[data-remedy-import-file]')) {
      const file = t.files && t.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const parsed = parsePlanImport(String(reader.result || ''));
        const status = root.querySelector('[data-remedy-import-status]');
        if (!parsed) {
          if (status) status.textContent = 'Could not read that plan file.';
          return;
        }
        writeJSON(PLAN_KEY, parsed);
        if (status) status.textContent = 'Plan imported.';
        pushPlanToCloud(parsed, { onStatus: setSyncStatus });
        if (onChange) onChange();
      };
      reader.readAsText(file);
      t.value = '';
      return;
    }
    if (t.matches('[data-remedy-lib-filter]')) {
      filterLibrary(root);
    }
  });

  // Best-effort cloud pull: prefer the newer of the local and cloud plans.
  const key = chartKey();
  if (key && !pulledCharts.has(key)) {
    pulledCharts.add(key);
    (async () => {
      try {
        await loadEntitlements();
        const acct = accountCurrent();
        setSyncStatus(acct && acct.signedIn ? 'synced' : 'not-signed-in');
        const remote = await pullPlanFromCloud();
        if (!remote) return;
        const local = readPlanState();
        if ((remote.savedAt || '') <= (local.savedAt || '')) return;
        writeJSON(PLAN_KEY, remote);
        setSyncStatus('synced');
        if (onChange) onChange();
      } catch {
        setSyncStatus('not-synced');
      }
    })();
  }

  root.addEventListener('input', (e) => {
    const t = e.target;
    if (!t || !t.matches) return;
    if (t.matches('[data-remedy-note]')) {
      planState.notes[t.dataset.remedyNote] = t.value;
      savePlan();
      return;
    }
    if (t.matches('[data-remedy-skip]')) {
      planState.skips[t.dataset.remedySkip] = t.value;
      savePlan();
      return;
    }
    if (t.matches('[data-remedy-review-note]')) {
      planState.reviews[t.dataset.remedyReviewNote] = t.value;
      savePlan();
      return;
    }
    if (t.matches('[data-remedy-lib-search]')) {
      filterLibrary(root);
    }
  });
}

function filterLibrary(root) {
  const search = (root.querySelector('[data-remedy-lib-search]')?.value || '').trim().toLowerCase();
  const planet = root.querySelector('[data-remedy-lib-filter="planet"]')?.value || '';
  const tradition = root.querySelector('[data-remedy-lib-filter="tradition"]')?.value || '';
  const type = root.querySelector('[data-remedy-lib-filter="type"]')?.value || '';
  const items = [...root.querySelectorAll('[data-lib-item]')];
  let shown = 0;
  for (const el of items) {
    const okSearch = !search || (el.dataset.text || '').includes(search);
    const okPlanet = !planet || el.dataset.planet === planet;
    const okTradition = !tradition || el.dataset.tradition === tradition;
    const okType = !type || el.dataset.type === type;
    const show = okSearch && okPlanet && okTradition && okType;
    el.hidden = !show;
    if (show) shown += 1;
  }
  const empty = root.querySelector('[data-remedy-lib-empty]');
  if (empty) empty.hidden = shown > 0;
}

