/**
 * Remedies: shared selection engine and schema validation.
 *
 * Content lives in src/data/remedies/*.json. This module only validates,
 * evaluates triggers and ranks. No astrology or numerology is recomputed here.
 */

import { essentialDignities } from '../astro/dignity.js';
import moduleA from '../data/remedies/module-a.json' with { type: 'json' };
import moduleB from '../data/remedies/module-b.json' with { type: 'json' };
import moduleC from '../data/remedies/module-c.json' with { type: 'json' };
import dIslamic from '../data/remedies/d-islamic.json' with { type: 'json' };
import dChristian from '../data/remedies/d-christian.json' with { type: 'json' };
import dYoruba from '../data/remedies/d-yoruba.json' with { type: 'json' };
import dIgbo from '../data/remedies/d-igbo.json' with { type: 'json' };
import sourcesData from '../data/sources.json' with { type: 'json' };

export const MODULES = {
  A: 'Astrology and numerology remedies',
  B: 'Health and wellbeing awareness',
  C: 'Spirituality remedies',
  D: 'Faith-based remedies',
};

export const TRADITIONS = {
  islamic: { label: 'Islamic', file: dIslamic },
  christian: { label: 'Christian', file: dChristian },
  yoruba: { label: 'Yoruba traditional', file: dYoruba },
  igbo: { label: 'Igbo traditional', file: dIgbo },
};

export const ALL_REMEDIES = [
  ...moduleA, ...moduleB, ...moduleC,
  ...dIslamic, ...dChristian, ...dYoruba, ...dIgbo,
];

export const SOURCES = sourcesData;

const REQUIRED = ['id', 'module', 'tradition', 'title', 'summary', 'steps', 'timing', 'duration', 'effort', 'triggers', 'safety_notes', 'source_refs', 'review_status', 'tone'];
const EFFORTS = new Set(['low', 'medium', 'high']);
const STATUSES = new Set(['draft', 'needs_review', 'reviewed']);
const TRIGGER_TYPES = new Set(['aspect', 'house_emphasis', 'retrograde', 'transit', 'numerology', 'stellium', 'dignity', 'moon_phase', 'moon_sign', 'balance', 'node', 'element', 'modality']);
const SOURCE_TYPES = new Set(['primary_text', 'scholarly', 'book', 'reference', 'practitioner', 'other']);
const SOURCE_STATUSES = new Set(['verified', 'needs_review', 'disputed']);
const SUMMARY_STATUSES = new Set(['none', 'draft', 'approved']);
const SOURCE_SUPPORTS = new Set(['step', 'trigger', 'summary']);

export function validateTrigger(t) {
  if (!t || typeof t !== 'object' || Array.isArray(t)) return 'trigger must be an object';
  if (!TRIGGER_TYPES.has(t.type)) return `unknown trigger type: ${t.type}`;
  return null;
}

export function validateRemedy(r) {
  const errors = [];
  if (!r || typeof r !== 'object' || Array.isArray(r)) return ['remedy must be an object'];
  for (const field of REQUIRED) {
    if (field === 'tradition') {
      if (r[field] === undefined) errors.push(`missing field: ${field}`);
    } else if (r[field] === undefined || r[field] === null) {
      errors.push(`missing field: ${field}`);
    }
  }
  if (typeof r.id !== 'string' || !r.id) errors.push('id must be a non-empty string');
  if (!['A', 'B', 'C', 'D'].includes(r.module)) errors.push('module must be A, B, C or D');
  if (r.tradition !== null && typeof r.tradition !== 'string') errors.push('tradition must be a string or null');
  if (typeof r.title !== 'string' || !r.title) errors.push('title must be a non-empty string');
  if (typeof r.summary !== 'string' || !r.summary) errors.push('summary must be a non-empty string');
  if (!Array.isArray(r.steps) || !r.steps.length || r.steps.some((s) => typeof s !== 'string')) errors.push('steps must be a non-empty array of strings');
  if (typeof r.timing !== 'string' || !r.timing) errors.push('timing must be a non-empty string');
  if (typeof r.duration !== 'string' || !r.duration) errors.push('duration must be a non-empty string');
  if (!EFFORTS.has(r.effort)) errors.push('effort must be low, medium or high');
  if (!Array.isArray(r.triggers) || !r.triggers.length) errors.push('triggers must be a non-empty array');
  else r.triggers.forEach((t, i) => {
    const e = validateTrigger(t);
    if (e) errors.push(`trigger ${i}: ${e}`);
  });
  if (!Array.isArray(r.source_refs)) errors.push('source_refs must be an array');
  else {
    r.source_refs.forEach((ref, i) => {
      if (!ref || typeof ref !== 'object' || Array.isArray(ref)) { errors.push(`source_ref ${i}: must be an object`); return; }
      if (typeof ref.source_id !== 'string' || !ref.source_id) errors.push(`source_ref ${i}: source_id must be a non-empty string`);
      if (!SOURCE_SUPPORTS.has(ref.supports)) errors.push(`source_ref ${i}: supports must be step, trigger or summary`);
      if (ref.step_index !== null && ref.step_index !== undefined && (typeof ref.step_index !== 'number' || ref.step_index < 0)) errors.push(`source_ref ${i}: invalid step_index`);
      if (ref.trigger_id !== null && ref.trigger_id !== undefined && typeof ref.trigger_id !== 'number' && typeof ref.trigger_id !== 'string') errors.push(`source_ref ${i}: invalid trigger_id`);
      if (ref.claim_note !== null && ref.claim_note !== undefined && typeof ref.claim_note !== 'string') errors.push(`source_ref ${i}: claim_note must be string or null`);
      if (ref.quote !== null && ref.quote !== undefined && typeof ref.quote !== 'string') errors.push(`source_ref ${i}: quote must be string or null`);
      if (typeof ref.quote === 'string' && ref.quote.trim()) {
        const words = ref.quote.trim().split(/\s+/).length;
        if (words > 15) errors.push(`source_ref ${i}: quote must be at most 15 words`);
      }
    });
  }
  if (!STATUSES.has(r.review_status)) errors.push('review_status must be draft, needs_review or reviewed');
  if (typeof r.tone !== 'string' || !r.tone) errors.push('tone must be a non-empty string');
  return errors;
}

export function validateSource(s) {
  const errors = [];
  if (!s || typeof s !== 'object' || Array.isArray(s)) return ['source must be an object'];
  if (typeof s.id !== 'string' || !s.id) errors.push('id must be a non-empty string');
  if (typeof s.title !== 'string' || !s.title) errors.push('title must be a non-empty string');
  if (typeof s.url !== 'string' || !s.url) errors.push('url must be a non-empty string');
  else {
    try { const u = new URL(s.url); if (u.protocol !== 'http:' && u.protocol !== 'https:') errors.push('url must be http(s)'); }
    catch (e) { errors.push('url must be valid'); }
  }
  if (!SOURCE_TYPES.has(s.source_type)) errors.push('source_type must be one of primary_text, scholarly, book, reference, practitioner, other');
  if (s.tradition !== null && typeof s.tradition !== 'string') errors.push('tradition must be a string or null');
  if (!Array.isArray(s.modules)) errors.push('modules must be an array');
  if (s.plain_summary !== null && typeof s.plain_summary !== 'string') errors.push('plain_summary must be string or null');
  if (!SUMMARY_STATUSES.has(s.summary_status)) errors.push('summary_status must be none, draft or approved');
  if (!SOURCE_STATUSES.has(s.status)) errors.push('status must be verified, needs_review or disputed');
  if (s.reviewed_by !== null && s.reviewed_by !== undefined && typeof s.reviewed_by !== 'string') errors.push('reviewed_by must be string or null');
  if (s.reviewed_on !== null && s.reviewed_on !== undefined && s.reviewed_on !== null) {
    if (typeof s.reviewed_on !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s.reviewed_on)) errors.push('reviewed_on must be ISO date (YYYY-MM-DD) or null');
  }
  if (s.review_note !== null && s.review_note !== undefined && typeof s.review_note !== 'string') errors.push('review_note must be string or null');
  if (s.license_or_access_note !== undefined && s.license_or_access_note !== null && typeof s.license_or_access_note !== 'string') errors.push('license_or_access_note must be string or null');
  if (s.status === 'disputed' && (typeof s.review_note !== 'string' || !s.review_note)) errors.push('disputed source requires review_note');
  if (s.status === 'verified' && (typeof s.reviewed_by !== 'string' || !s.reviewed_by || typeof s.reviewed_on !== 'string' || !s.reviewed_on)) errors.push('verified source requires reviewed_by and reviewed_on');
  if (typeof s.plain_summary === 'string' && s.plain_summary.trim()) {
    const words = s.plain_summary.trim().split(/\s+/).length;
    if (words > 25) errors.push('plain_summary must be at most 25 words');
  }
  return errors;
}

export function validateSources(list) {
  const errors = [];
  const ids = new Set();
  for (const s of list) {
    const e = validateSource(s);
    if (e.length) errors.push(`${s?.id || '(no id)'}: ${e.join('; ')}`);
    if (s?.id) {
      if (ids.has(s.id)) errors.push(`duplicate source id: ${s.id}`);
      ids.add(s.id);
    }
  }
  return errors;
}

export function validateRemedies(list, sources = SOURCES) {
  const errors = [];
  const ids = new Set();
  const sourceIds = new Set((sources || []).map((s) => s.id));
  for (const r of list) {
    const e = validateRemedy(r);
    if (e.length) errors.push(`${r?.id || '(no id)'}: ${e.join('; ')}`);
    if (r?.id) {
      if (ids.has(r.id)) errors.push(`duplicate id: ${r.id}`);
      ids.add(r.id);
    }
    // cross-check source_refs
    if (Array.isArray(r?.source_refs)) {
      r.source_refs.forEach((ref, i) => {
        if (!ref || typeof ref !== 'object') return;
        if (ref.source_id && !sourceIds.has(ref.source_id)) errors.push(`${r.id}: source_ref ${i} points to missing source ${ref.source_id}`);
        if (ref.supports === 'step') {
          if (typeof ref.step_index !== 'number' || ref.step_index < 0 || ref.step_index >= (r.steps || []).length) errors.push(`${r.id}: source_ref ${i} invalid step_index`);
        }
        if (ref.supports === 'trigger') {
          const idx = ref.trigger_id;
          let ok = false;
          if (typeof idx === 'number') {
            ok = idx >= 0 && idx < (r.triggers || []).length;
          } else if (typeof idx === 'string') {
            ok = (r.triggers || []).some((t, ti) => (t.id != null ? t.id === idx : String(ti) === idx));
          }
          if (!ok) errors.push(`${r.id}: source_ref ${i} invalid trigger_id`);
        }
      });
    }
  }
  return errors;
}

const SOURCE_VALIDATION_ERRORS = validateSources(SOURCES);
if (SOURCE_VALIDATION_ERRORS.length) {
  throw new Error(`Source data failed validation:\n${SOURCE_VALIDATION_ERRORS.join('\n')}`);
}
const VALIDATION_ERRORS = validateRemedies(ALL_REMEDIES, SOURCES);
if (VALIDATION_ERRORS.length) {
  throw new Error(`Remedy data failed validation:\n${VALIDATION_ERRORS.join('\n')}`);
}

function normBody(b) { return String(b || '').trim(); }

function findAspect(natal, a, b, aspects, maxOrb) {
  const want = new Set((aspects || []).map((x) => String(x).toLowerCase()));
  return (natal.aspects || []).filter((asp) => {
    const pair = [asp.a, asp.b].map(normBody);
    if (!pair.includes(normBody(a)) || !pair.includes(normBody(b))) return false;
    if (want.size && !want.has(String(asp.key).toLowerCase()) && !want.has(String(asp.name).toLowerCase())) return false;
    if (maxOrb != null && !(asp.orb <= maxOrb)) return false;
    return true;
  });
}

function evalTrigger(trigger, ctx) {
  const { natal, num, transits } = ctx;
  const matched = [];
  let strength = 0;
  switch (trigger.type) {
    case 'aspect': {
      const hits = findAspect(natal, trigger.a, trigger.b, trigger.aspects, trigger.maxOrb);
      for (const h of hits) {
        strength += Math.max(0.1, 1 - (h.orb || 0) / (trigger.maxOrb || 8));
        matched.push(`${trigger.a} ${trigger.b} ${h.name || h.key}, orb ${(h.orb || 0).toFixed(1)}°, natal`);
      }
      return { ok: hits.length > 0, strength, matched };
    }
    case 'house_emphasis': {
      const house = Number(trigger.house);
      const count = (natal.placements || []).filter((p) => p.house === house).length;
      const hasPersonal = (natal.placements || []).some((p) => p.house === house && ['Sun', 'Moon', 'Mercury', 'Venus', 'Mars', 'Ascendant'].includes(p.body));
      const min = trigger.min || 3;
      const ok = count >= min || (trigger.personal && hasPersonal);
      if (ok) {
        strength = hasPersonal ? 0.8 : Math.min(1, count / 5);
        matched.push(`House ${house} emphasis (${count} placements${hasPersonal ? ', personal planet' : ''})`);
      }
      return { ok, strength, matched };
    }
    case 'retrograde': {
      const body = normBody(trigger.body);
      const p = (natal.placements || []).find((x) => normBody(x.body) === body);
      const ok = !!(p && p.retro);
      if (ok) { strength = 0.7; matched.push(`${body} retrograde in the natal chart`); }
      return { ok, strength, matched };
    }
    case 'transit': {
      const hits = (transits || []).filter((t) => {
        if (trigger.transit && normBody(t.transit) !== normBody(trigger.transit)) return false;
        if (trigger.natalPoint && normBody(t.natalPoint) !== normBody(trigger.natalPoint)) return false;
        const aspects = trigger.aspects ? new Set(trigger.aspects.map((x) => String(x).toLowerCase())) : null;
        if (aspects && !aspects.has(String(t.aspect?.key || '').toLowerCase()) && !aspects.has(String(t.aspect?.name || '').toLowerCase())) return false;
        if (trigger.maxOrb != null && !(t.orb <= trigger.maxOrb)) return false;
        return true;
      });
      for (const h of hits) {
        strength += Math.max(0.1, h.strength || (1 - (h.orb || 0) / (trigger.maxOrb || 3)));
        matched.push(`${h.transit} ${h.aspect?.name || h.aspect?.key} ${h.natalPoint}, orb ${(h.orb || 0).toFixed(1)}°, transit`);
      }
      return { ok: hits.length > 0, strength, matched };
    }
    case 'numerology': {
      const field = trigger.field;
      const value = num
        ? (num[field] ?? (field === 'challengeNumbers' ? num.challenges : field === 'challenges' ? num.challengeNumbers : undefined))
        : undefined;
      const values = trigger.values || [];
      let ok = false;
      if (field === 'challenges' || field === 'challengeNumbers') {
        const ch = value || {};
        const nums = [ch.first, ch.second, ch.third, ch.main].filter((n) => n !== undefined && n !== null);
        ok = nums.some((n) => values.includes(n));
        if (ok) { strength = trigger.exact ? 1 : 0.75; matched.push(`Challenge numbers ${nums.join(', ')}`); }
      } else if (Array.isArray(value)) {
        ok = value.some((v) => values.includes(v));
        if (ok) { strength = trigger.exact ? 1 : 0.75; matched.push(`${fieldLabel(field)} ${value}${trigger.label ? ` (${trigger.label})` : ''}`); }
      } else {
        ok = values.includes(value);
        if (ok) { strength = trigger.exact ? 1 : 0.75; matched.push(`${fieldLabel(field)} ${value}${trigger.label ? ` (${trigger.label})` : ''}`); }
      }
      return { ok, strength, matched };
    }
    case 'stellium': {
      const key = trigger.sign != null ? 'sign' : 'house';
      const groups = new Map();
      for (const p of (natal.placements || [])) {
        const k = key === 'sign' ? p.sign : p.house;
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push(p.body);
      }
      let ok = false;
      for (const [k, bodies] of groups) {
        if (bodies.length >= (trigger.min || 3)) {
          if (trigger.sign != null && k !== trigger.sign) continue;
          if (trigger.house != null && k !== trigger.house) continue;
          ok = true;
          strength = Math.min(1, bodies.length / 5);
          matched.push(`Stellium in ${key} ${k} (${bodies.join(', ')})`);
        }
      }
      return { ok, strength, matched };
    }
    case 'dignity': {
      const body = normBody(trigger.body);
      const p = (natal.placements || []).find((x) => normBody(x.body) === body);
      const sign = trigger.sign != null ? Number(trigger.sign) : (p ? p.sign : null);
      if (sign == null) return { ok: false, strength: 0, matched };
      const digs = essentialDignities(body, sign);
      const wanted = new Set([...(trigger.states || []), ...(trigger.state ? [trigger.state] : []), ...(trigger.kinds || [])].map((x) => String(x).toLowerCase()));
      const ok = wanted.size
        ? digs.some((d) => wanted.has(String(d.kind).toLowerCase()) || wanted.has(String(d.label).toLowerCase()))
        : digs.length > 0;
      if (ok) {
        strength = 0.6;
        const labels = digs.map((d) => d.label).join(', ') || 'none';
        matched.push(`${body} in sign ${sign}: ${labels}`);
      }
      return { ok, strength, matched };
    }
    case 'moon_phase': {
      const phase = natal.birthMoon?.phase || natal.birthMoon?.label || '';
      const values = trigger.phases || [];
      const ok = values.some((v) => String(phase).toLowerCase().includes(String(v).toLowerCase()));
      if (ok) { strength = 0.6; matched.push(`Moon phase: ${phase}`); }
      return { ok, strength, matched };
    }
    case 'moon_sign': {
      const sign = natal.birthMoon?.sign ?? natal.points?.Moon?.sign;
      const ok = (trigger.signs || []).includes(sign) || (trigger.signs || []).includes(Number(sign));
      if (ok) { strength = 0.6; matched.push(`Moon in sign ${sign}`); }
      return { ok, strength, matched };
    }
    case 'balance': {
      const field = trigger.field;
      const value = natal.balance ? natal.balance[field] : undefined;
      const ok = (trigger.values || []).includes(value);
      if (ok) { strength = 0.5; matched.push(`${field}: ${value}`); }
      return { ok, strength, matched };
    }
    case 'node': {
      const ok = (natal.points?.NorthNode || natal.points?.SouthNode) ? true : false;
      if (ok && trigger.note) matched.push(trigger.note);
      return { ok: !!trigger.note, strength: 0.4, matched };
    }
    case 'element': {
      const field = trigger.field || 'dominantElement';
      const value = natal.balance ? natal.balance[field] : undefined;
      const ok = (trigger.values || []).includes(value);
      if (ok) { strength = 0.5; matched.push(`dominant element: ${value}`); }
      return { ok, strength, matched };
    }
    case 'modality': {
      const field = trigger.field || 'dominantModality';
      const value = natal.balance ? natal.balance[field] : undefined;
      const ok = (trigger.values || []).includes(value);
      if (ok) { strength = 0.5; matched.push(`dominant modality: ${value}`); }
      return { ok, strength, matched };
    }
    default:
      return { ok: false, strength: 0, matched: [] };
  }
}

function fieldLabel(field) {
  const labels = {
    lifePath: 'Life Path',
    expression: 'Expression',
    soul: 'Soul Urge',
    personality: 'Personality',
    birthday: 'Birthday number',
    personalYear: 'Personal Year',
    personalMonth: 'Personal Month',
    personalDay: 'Personal Day',
    challenges: 'Challenge numbers',
    karmicDebts: 'Karmic debt numbers',
  };
  return labels[field] || field;
}

function remedySourceLabel(r) {
  if (r.module === 'A') {
    const astroTriggers = r.triggers.some((t) => ['aspect', 'house_emphasis', 'retrograde', 'transit', 'stellium', 'dignity', 'moon_phase', 'moon_sign', 'balance', 'element', 'modality', 'node'].includes(t.type));
    const numTriggers = r.triggers.some((t) => t.type === 'numerology');
    if (astroTriggers && numTriggers) return 'Astrology and numerology';
    if (numTriggers) return 'Numerology';
    return 'Astrology';
  }
  return MODULES[r.module];
}

function triggerIdMatches(refId, index) {
  if (typeof refId === 'number') return refId === index;
  if (typeof refId === 'string') return refId === String(index);
  return false;
}

export function evaluateRemedy(r, ctx) {
  const results = r.triggers.map((t) => evalTrigger(t, ctx));
  const ok = results.some((x) => x.ok);
  const matchedTriggers = results.filter((x) => x.ok).flatMap((x) => x.matched);
  const matchedTriggerDetails = results.map((res, i) => {
    if (!res.ok) return null;
    const sources = (r.source_refs || []).filter((ref) => ref.supports === 'trigger' && triggerIdMatches(ref.trigger_id, i));
    return { index: i, trigger: r.triggers[i], values: res.matched, sources };
  }).filter(Boolean);
  const strength = results.filter((x) => x.ok).reduce((a, x) => a + x.strength, 0);
  return { remedy: r, ok, matchedTriggers, matchedTriggerDetails, strength, sourceLabel: remedySourceLabel(r) };
}

export function selectRemedies(input = {}) {
  const { natal, num, transits = [], traditions = [], limit = 3, showMore = false } = input;
  const ctx = { natal, num, transits };
  const chosenTraditions = new Set(traditions || []);
  const candidates = ALL_REMEDIES.filter((r) => {
    if (r.module === 'D') {
      if (!r.tradition || !chosenTraditions.has(r.tradition)) return false;
    }
    return true;
  });

  const evaluated = candidates.map((r) => evaluateRemedy(r, ctx)).filter((x) => x.ok);
  // Rank by strength, then id for stable output.
  evaluated.sort((a, b) => b.strength - a.strength || String(a.remedy.id).localeCompare(String(b.remedy.id)));

  // Group by module, cap per module.
  const byModule = { A: [], B: [], C: [], D: [] };
  for (const e of evaluated) byModule[e.remedy.module].push(e);

  const selected = [];
  for (const mod of ['A', 'B', 'C', 'D']) {
    const list = byModule[mod] || [];
    const cap = showMore ? list.length : Math.min(limit, list.length);
    for (let i = 0; i < cap; i++) {
      const e = list[i];
      selected.push({
        ...e.remedy,
        matchedTriggers: e.matchedTriggers,
        matchedTriggerDetails: e.matchedTriggerDetails,
        strength: e.strength,
        sourceLabel: e.sourceLabel,
        why: e.matchedTriggers,
      });
    }
  }

  // Consistency note: astrology vs numerology themes.
  const astroCount = selected.filter((r) => r.sourceLabel === 'Astrology' || r.sourceLabel === 'Astrology and numerology').length;
  const numCount = selected.filter((r) => r.sourceLabel === 'Numerology' || r.sourceLabel === 'Astrology and numerology').length;
  let consistencyNote = '';
  if (astroCount && numCount && astroCount !== numCount) {
    consistencyNote = 'Astrology and numerology point to different themes here. Both are shown; neither cancels the other.';
  } else if (astroCount && numCount) {
    consistencyNote = 'Astrology and numerology point to similar themes here.';
  }

  const result = selected;
  result.byModule = byModule;
  result.consistencyNote = consistencyNote;
  result.allEvaluated = evaluated;
  return result;
}

export function formatRemedyExport(remedy, options = {}) {
  const { includeChartDetails = false, chartDetails = null, now = new Date() } = options || {};
  const lines = [];
  lines.push(`# ${remedy?.title || ''}`);
  lines.push('');
  lines.push(remedy?.summary || '');
  lines.push('');
  lines.push('## Steps');
  for (const [i, s] of (remedy?.steps || []).entries()) lines.push(`${i + 1}. ${s}`);
  lines.push('');
  lines.push('## Sources');
  for (const ref of (remedy?.source_refs || [])) {
    const src = SOURCES.find((x) => x.id === ref.source_id);
    if (!src) continue;
    lines.push(`- ${src.title}`);
    lines.push(`  URL: ${src.url}`);
    lines.push(`  Status: ${src.status}`);
    if (src.reviewed_on) lines.push(`  Last reviewed: ${src.reviewed_on}`);
    if (src.plain_summary) lines.push(`  Plain summary: ${src.plain_summary}`);
    if (ref.claim_note) lines.push(`  Claim note: ${ref.claim_note}`);
    if (ref.quote) lines.push(`  Quote: "${ref.quote}"`);
  }
  lines.push('');
  lines.push('## Safety notice');
  lines.push(remedy?.safety_notes || '');
  lines.push('');
  lines.push(`App: Cosmoryth`);
  lines.push(`Export date: ${new Date(now).toISOString().slice(0, 10)}`);
  if (includeChartDetails && chartDetails) {
    lines.push('');
    lines.push('## Chart details');
    lines.push(String(chartDetails));
  }
  return lines.join('\n');
}

export function favoriteRemediesKey() { return 'cosmoryth.favoriteRemedies.v1'; }
export function traditionKey() { return 'cosmoryth.remedyTradition.v1'; }

export function filterSources(sources, filters = {}) {
  const f = filters || {};
  return (sources || []).filter((s) => {
    if (f.tradition && (s.tradition || '') !== f.tradition) return false;
    if (f.module && !(s.modules || []).includes(f.module)) return false;
    if (f.source_type && s.source_type !== f.source_type) return false;
    if (f.status && s.status !== f.status) return false;
    return true;
  });
}

export function groupSources(sources, groupBy = 'tradition') {
  const groups = new Map();
  for (const s of (sources || [])) {
    const key = groupBy === 'module'
      ? ((s.modules || []).join(', ') || '(none)')
      : (s.tradition || '(none)');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(s);
  }
  return [...groups.entries()].map(([key, items]) => ({ key, items }));
}

export function triggerLabel(t) {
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

const PLANET_GLYPHS = {
  Sun: '☉', Moon: '☽', Mercury: '☿', Venus: '♀', Mars: '♂', Jupiter: '♃',
  Saturn: '♄', Uranus: '♅', Neptune: '♆', Pluto: '♇', Node: '☊', 'North Node': '☊',
  'South Node': '☋', Ascendant: 'Asc', Midheaven: 'MC',
};

const ASPECT_GLYPHS = {
  conjunction: '☌', opposition: '☍', square: '□', trine: '△', sextile: '✶',
};

export function triggerChip(trigger, matched = '') {
  if (!trigger) return { compact: 'trigger', label: 'trigger' };
  const text = String(matched || '');
  if (trigger.type === 'aspect') {
    const aspectName = (trigger.aspects || [])[0] || (text.match(/conjunction|opposition|square|trine|sextile/i)?.[0] || 'aspect');
    const orbMatch = text.match(/orb ([\d.]+)°/);
    const orb = orbMatch ? `${orbMatch[1]}°` : '';
    const aspectGlyph = ASPECT_GLYPHS[String(aspectName).toLowerCase()] || aspectName;
    const left = PLANET_GLYPHS[trigger.a] || trigger.a;
    const right = PLANET_GLYPHS[trigger.b] || trigger.b;
    const compact = `${left} ${aspectGlyph} ${right}${orb ? ' ' + orb : ''}`.trim();
    const label = `${trigger.a} ${aspectName} ${trigger.b}${orbMatch ? ', orb ' + orbMatch[1] + ' degrees' : ''}`.trim();
    return { compact, label };
  }
  if (trigger.type === 'numerology') {
    const fieldLabels = { lifePath: 'Life Path', expression: 'Expression', soul: 'Soul Urge', personality: 'Personality', birthday: 'Birthday number', personalYear: 'Personal Year', personalMonth: 'Personal Month', personalDay: 'Personal Day', challenges: 'Challenge numbers', karmicDebts: 'Karmic debt numbers', challengeNumbers: 'Challenge numbers' };
    const label = `${fieldLabels[trigger.field] || trigger.field} ${(trigger.values || []).join(', ')}`.trim();
    return { compact: label, label, badge: true };
  }
  if (trigger.type === 'house_emphasis') {
    const label = `House ${trigger.house} emphasis`;
    return { compact: label, label };
  }
  if (trigger.type === 'transit') {
    const orbMatch = text.match(/orb ([\d.]+)°/);
    const orb = orbMatch ? `${orbMatch[1]}°` : '';
    const aspect = (trigger.aspects || [])[0] || '';
    const aspectGlyph = ASPECT_GLYPHS[String(aspect).toLowerCase()] || aspect;
    const left = PLANET_GLYPHS[trigger.transit] || trigger.transit;
    const right = PLANET_GLYPHS[trigger.natalPoint] || trigger.natalPoint;
    const compact = `${left} ${aspectGlyph} ${right}${orb ? ' ' + orb : ''}`.trim();
    const label = `${trigger.transit} ${aspect} ${trigger.natalPoint}${orbMatch ? ', orb ' + orbMatch[1] + ' degrees' : ''}`.trim();
    return { compact, label };
  }
  if (trigger.type === 'stellium') {
    const label = `Stellium${trigger.sign != null ? ' in ' + trigger.sign : trigger.house != null ? ' in house ' + trigger.house : ''}`;
    return { compact: label, label };
  }
  if (trigger.type === 'retrograde') {
    const label = `${trigger.body} retrograde`;
    return { compact: label, label };
  }
  if (trigger.type === 'dignity') {
    const label = `${trigger.body} dignity`;
    return { compact: label, label };
  }
  if (trigger.type === 'moon_phase') return { compact: 'Moon phase', label: 'Moon phase' };
  if (trigger.type === 'moon_sign') return { compact: 'Moon sign', label: 'Moon sign' };
  if (trigger.type === 'balance') {
    const label = `${trigger.field}: ${(trigger.values || []).join(', ')}`;
    return { compact: label, label };
  }
  if (trigger.type === 'element') {
    const label = `Element: ${(trigger.values || []).join(', ')}`;
    return { compact: label, label };
  }
  if (trigger.type === 'modality') {
    const label = `Modality: ${(trigger.values || []).join(', ')}`;
    return { compact: label, label };
  }
  if (trigger.type === 'node') return { compact: 'Node', label: 'Node' };
  const label = triggerLabel(trigger);
  return { compact: label, label };
}

export function formatTriggerChip(trigger, matched = '') {
  return triggerChip(trigger, matched).compact;
}

export function triggerToChip(trigger, matched = '') {
  return formatTriggerChip(trigger, matched);
}

export function formatMetaRow(remedy) {
  const r = remedy || {};
  const effort = String(r.effort || '').trim();
  const effortLabel = effort ? effort.charAt(0).toUpperCase() + effort.slice(1) + ' effort' : '';
  return [r.duration, effortLabel, r.timing].filter(Boolean).join(' · ');
}

const shortAuthor = (author) => {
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
};

function quotedTitle(text) {
  const close = text.search(/'(?=,|$)/);
  return (close >= 0 ? text.slice(0, close) : text).trim();
}

export function sourceDisplay(raw) {
  const text = String(raw ?? '').trim()
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/,\s*[_A-Za-z0-9().\/-]*djvu\/\d+/gi, '')
    .trim();
  const match = text.match(/https?:\/\/\S+/);
  const url = match ? match[0].replace(/[),.;]+$/, '') : '';
  const rest = (match ? text.replace(match[0], '') : text).replace(/[,\\s]+$/, '').trim();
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
        const hasLocator = /\b(?:ch\.|book|part|vol\.|pp?\.\\s*\\d|§|trans\.)/i.test(afterFirst);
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
  const label = [shortAuthor(author), cleaned].filter(Boolean).join(' · ') || url || text;
  const max = 60;
  if (label.length <= max) return { label, url };
  const cut = label.slice(0, max - 3);
  const space = cut.lastIndexOf(' ');
  return { label: `${(space > 20 ? cut.slice(0, space) : cut).trimEnd()}...`, url };
}

export function sourceDisplayName(sourceOrTitle) {
  const raw = typeof sourceOrTitle === 'string'
    ? sourceOrTitle
    : (sourceOrTitle?.title ?? sourceOrTitle?.name ?? '');
  const { label } = sourceDisplay(raw);
  return label;
}

export function sourceBacks(ref, remedy) {
  if (!ref) return '';
  if (ref.supports === 'step' && typeof ref.step_index === 'number') return `Backs step ${ref.step_index + 1}`;
  if (ref.supports === 'trigger' && ref.trigger_id != null) {
    const idx = typeof ref.trigger_id === 'number'
      ? ref.trigger_id
      : (remedy?.triggers || []).findIndex((t, i) => (t.id != null ? t.id === ref.trigger_id : String(i) === String(ref.trigger_id)));
    const t = (remedy?.triggers || [])[idx];
    return `Backs trigger: ${triggerLabel(t)}`;
  }
  if (ref.supports === 'summary') return 'Backs summary';
  return '';
}

export function deduplicateSources(refs, remedy) {
  const groups = new Map();
  for (const ref of refs || []) {
    if (!ref || typeof ref !== 'object') continue;
    const locator = ref.supports === 'step' && typeof ref.step_index === 'number'
      ? `step:${ref.step_index}`
      : ref.supports === 'trigger'
        ? `trigger:${ref.trigger_id}`
        : 'summary';
    const key = `${ref.source_id}::${locator}`;
    if (!groups.has(key)) {
      groups.set(key, { source_id: ref.source_id, locator, backs: new Set(), refs: [] });
    }
    const group = groups.get(key);
    const back = sourceBacks(ref, remedy);
    if (back) group.backs.add(back);
    group.refs.push(ref);
  }
  return [...groups.values()].map((group) => ({
    source_id: group.source_id,
    locator: group.locator,
    backs: [...group.backs],
    refs: group.refs,
  }));
}

// Aliases for tests and callers.
export const deduplicateSourceRefs = deduplicateSources;
export const dedupeSources = deduplicateSources;
export const shortSourceName = sourceDisplayName;
export const sourceShortName = sourceDisplayName;
export const displaySourceName = sourceDisplayName;
export const metaRow = formatMetaRow;
