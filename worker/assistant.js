/**
 * The assistant's server side.
 *
 * The browser sends a question, a little history and a handful of chart facts.
 * The key stays here, the instructions stay here, and the only thing that
 * comes back is the answer, so nobody can rewrite the guide from the page.
 */
import { ASSISTANT_RULES, SITE_GUIDE, VIEW_LABELS } from '../src/lib/site-guide.js';

const BASE = 'https://freebuff.com/api/v1/paid';
const DEFAULT_MODEL = 'deepseek-v4.1-flash';

/* A small allowlist, so a deployment cannot point this at an unexpected model. */
const MODELS = new Set([
  'deepseek-v4.1-flash',
  'deepseek-v4-flash',
  'claude-sonnet-4-6',
  'gpt-5.1',
]);

export function assistantModel(env) {
  const wanted = String(env.ASSISTANT_MODEL || '').trim();
  return MODELS.has(wanted) ? wanted : DEFAULT_MODEL;
}

export function cleanQuestion(value) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (text.length < 2 || text.length > 700) return null;
  return text;
}

/** Keep the last few turns only, and never trust their shape. */
export function cleanHistory(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter((m) => m?.role === 'user' || m?.role === 'assistant')
    .slice(-6)
    .map((m) => ({
      role: m.role,
      content: String(m?.content ?? '').replace(/\s+/g, ' ').trim().slice(0, 900),
    }))
    .filter((m) => m.content.length > 0);
}

const oneLine = (value, max = 60) => String(value ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, max);

/**
 * Chart facts become one short block of text for the prompt. Only known keys
 * are read, so a crafted payload cannot smuggle in extra instructions.
 */
export function contextBlock(raw) {
  if (!raw || typeof raw !== 'object') return 'No chart is on screen yet.';
  const lines = [];
  const view = VIEW_LABELS[oneLine(raw.view, 20)];
  if (view) lines.push(`Tab: ${view}`);
  if (raw.today) lines.push(`Date: ${oneLine(raw.today, 10)}`);
  if (raw.sun) lines.push(`Sun: ${oneLine(raw.sun, 20)}${raw.sunHouse ? `, house ${oneLine(raw.sunHouse, 3)}` : ''}`);
  if (raw.moon) lines.push(`Natal Moon: ${oneLine(raw.moon, 20)}${raw.moonHouse ? `, house ${oneLine(raw.moonHouse, 3)}` : ''}`);
  if (raw.rising) lines.push(`Ascendant: ${oneLine(raw.rising, 20)}`);
  if (raw.ruler) lines.push(`Chart ruler: ${oneLine(raw.ruler, 20)}`);
  if (raw.element || raw.modality) {
    lines.push(`Dominant: ${oneLine(raw.element || 'unknown', 12)} element, ${oneLine(raw.modality || 'unknown', 12)} modality`);
  }
  if (raw.moonSignNow) lines.push(`Moon now: ${oneLine(raw.moonSignNow, 20)}${raw.moonPhase ? `, ${oneLine(raw.moonPhase, 24)}` : ''}`);
  if (raw.todayScore !== undefined && raw.todayScore !== null) {
    lines.push(`Today's score: ${oneLine(raw.todayScore, 4)} of 100, colour ${oneLine(raw.todayColour, 8)}, label ${oneLine(raw.todayLabel, 20)}`);
  }
  if (raw.retro) lines.push(`Retrograde now: ${oneLine(raw.retro, 120)}`);
  if (raw.approx) lines.push('Birth time unknown: the chart was cast for noon, so the Ascendant, houses and void-of-course are approximate.');
  lines.push(`Signed in: ${raw.signedIn ? 'yes' : 'no'}${raw.owner ? ', owner account' : ''}`);
  if (Array.isArray(raw.unlocked) && raw.unlocked.length) {
    lines.push(`Unlocked for this chart: ${raw.unlocked.map((f) => oneLine(f, 20)).join(', ')}`);
  }
  return lines.join('\n');
}

/** Ask the model. Throws with a readable message when it cannot answer. */
export async function askAssistant(env, { question, history, context }) {
  const key = env.OPENAI_API_KEY;
  if (!key) throw new Error('unconfigured');

  const messages = [
    { role: 'system', content: `${ASSISTANT_RULES}\n\n${SITE_GUIDE}\n\nON SCREEN RIGHT NOW\n${contextBlock(context)}` },
    ...cleanHistory(history),
    { role: 'user', content: question },
  ];

  const res = await fetch(`${BASE}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: assistantModel(env),
      messages,
      temperature: 0.35,
      max_tokens: 600,
    }),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body) {
    const message = body?.error?.message || body?.message || `model answered ${res.status}`;
    throw new Error(message);
  }
  const reply = body.choices?.[0]?.message?.content;
  if (!reply) throw new Error('empty reply');
  return String(reply).trim().slice(0, 4000);
}
