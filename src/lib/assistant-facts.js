/**
 * Deterministic answers for the questions whose answer is already computed.
 *
 * The assistant must not paraphrase a number it was not given. Questions about
 * positions, phases, scores and dates are answered here, from the chart facts the
 * page sends (which come from the same astronomy modules the pages use). Only
 * questions that need explanation reach the model, and when the facts are missing
 * this says so instead of guessing.
 */

const text = (v) => (typeof v === 'string' && v.trim() ? v.trim() : '');
const list = (v) => (typeof v === 'string' && v.trim() ? v.trim() : '');

const NO_CHART = 'There is no chart on screen yet, so I do not have your placements. Add your birth data first and ask again.';

const ordinal = (n) => {
  const num = Number(n);
  if (!Number.isFinite(num)) return '';
  const s = ['th', 'st', 'nd', 'rd'];
  const v = num % 100;
  return `${num}${s[(v - 20) % 10] || s[v] || s[0]}`;
};

/**
 * Returns a grounded answer, or null when the question needs the written guide
 * and the model. `context` is the same object the browser sends with a question.
 */
export function factAnswer(question, context = {}) {
  const q = String(question || '').toLowerCase().replace(/\s+/g, ' ').trim();
  if (!q) return null;

  const moon = text(context.moon);
  const moonHouse = Number(context.moonHouse);
  const moonPhase = text(context.moonPhase);
  const moonSignNow = text(context.moonSignNow);
  const rising = text(context.rising);
  const sun = text(context.sun);

  if (/\bmy moon sign\b|\bwhat('s| is) my moon\b|\bmoon sign (am i|do i have)\b/.test(q)) {
    if (!moon) return NO_CHART;
    return `Your natal Moon is in ${moon}${Number.isFinite(moonHouse) ? `, in the ${ordinal(moonHouse)} house` : ''}.`;
  }

  if (/\bmy (sun|rising|ascendant) sign\b|\bwhat('s| is) my (sun|rising|ascendant)\b/.test(q)) {
    if (!sun && !rising) return NO_CHART;
    if (/\brising|ascendant\b/.test(q)) {
      if (!rising) return 'The chart on screen was cast without a birth time, so the Ascendant is not reliable. Add the time to get it.';
      return `Your Ascendant is in ${rising}${context.approx ? ', approximate because the birth time is unknown' : ''}.`;
    }
    if (!sun) return NO_CHART;
    return `Your Sun is in ${sun}${context.sunHouse ? `, in the ${ordinal(context.sunHouse)} house` : ''}.`;
  }

  if (/\bphase\b|\billuminat/.test(q) && !/natal/.test(q)) {
    if (!moonPhase) return 'The phase is computed from the sky, and this screen has not loaded it. Open the Today tab and ask again.';
    return `The Moon is ${moonPhase.toLowerCase()}${moonSignNow ? ` in ${moonSignNow}` : ''}. The Today tab shows the exact percentage lit and the next exact phase.`;
  }

  if (/\bwaxing or waning\b|\bis the moon waxing\b|\bis the moon waning\b/.test(q)) {
    if (typeof context.moonWaxing !== 'boolean') {
      return 'The phase is computed from the sky, and this screen has not loaded it. Open the Today tab and ask again.';
    }
    return `The Moon is ${context.moonWaxing ? 'waxing' : 'waning'} right now${moonPhase ? `, ${moonPhase.toLowerCase()}` : ''}.`;
  }

  if (/\bwhat sign is the moon\b|\bmoon in (today|right now|now)\b|\bwhere is the moon\b/.test(q)) {
    if (!moonSignNow) return 'The current sky has not loaded on this screen. The Today tab computes it from the ephemeris.';
    return `The Moon is in ${moonSignNow} right now${moonPhase ? `, ${moonPhase.toLowerCase()}` : ''}.`;
  }

  if (/\b(today'?s?|the day'?s?) (score|colour|color|label|rating)\b|\bwhy is today\b|\bhow (good|bad) is today\b/.test(q)) {
    if (context.todayScore === undefined || context.todayScore === null) return 'The day has not been scored on this screen yet. Open the Today tab and it will be computed from your chart.';
    return `Today is ${context.todayLabel || context.todayColour || 'scored'} at ${context.todayScore} out of 100. The reasons list under the score names what moved it, and the composite breakdown shows each component.`;
  }

  if (/\bis today good for\b|\bgood day (for|to)\b/.test(q)) {
    if (context.todayScore === undefined || context.todayScore === null) return 'I do not have today\'s score on this screen, so I cannot judge the day. Open the Today tab or the Best dates tab, which judges each activity from the event chart.';
    const label = context.todayLabel || context.todayColour || 'scored';
    return `Today is ${label} at ${context.todayScore} out of 100. That is the day's overall condition, not a verdict on one activity: the Best dates tab judges a specific activity from the chart of the chosen moment.`;
  }

  if (/\bretrograde\b/.test(q)) {
    if (/\bnext .*mercury\b|\bwhen .*mercury\b|\bmercury .*retrograde .*(start|begin|end)\b/.test(q)) {
      return 'The next Mercury station is computed from the ephemeris and listed on the Retrogrades page under Ephemeris, with its date, sign and direction. I do not carry that date in this answer.';
    }
    if (/which planets|what is retrograde|anything retrograde/.test(q)) {
      const retro = typeof context.retro === 'string' ? context.retro.trim() : '';
      if (typeof context.retro !== 'string') return 'The sky has not loaded on this screen, so I cannot say which planets are retrograde. The Ephemeris tab shows it.';
      if (!retro) return 'No planet is retrograde right now.';
      return `${retro} ${retro.includes(',') ? 'are' : 'is'} retrograde right now.`;
    }
    const named = q.match(/\b(mercury|venus|mars|jupiter|saturn|uranus|neptune|pluto)\b/);
    if (named && typeof context.retro === 'string') {
      const body = named[1].charAt(0).toUpperCase() + named[1].slice(1);
      const list = context.retro.split(',').map((x) => x.trim()).filter(Boolean);
      return list.includes(body)
        ? `${body} is retrograde right now.`
        : `${body} is direct right now.`;
    }
  }

  if (/\bhouse system|placidus|whole sign\b/.test(q)) {
    return 'The app uses Placidus by default, with an automatic Porphyry fallback above the polar circle, and offers whole sign in the birth form. The Chart tab labels which system the chart in front of you is using.';
  }

  if (/\bunknown birth time|no birth time|birth time is unknown\b/.test(q)) {
    return 'Without a birth time the chart is cast for 12:00 local. Signs, aspects and the calendar stay exact; the Ascendant, the houses, the Moon\'s house and the void-of-course share are approximate and marked as such. If the Moon changed sign within twelve hours of noon, the chart says the Moon could be in either sign.';
  }

  return null;
}

/** Facts this module can answer from, for the eval and for the prompt block. */
export const GROUNDED_TOPICS = [
  'natal Moon sign', 'natal Sun sign', 'Ascendant', 'current Moon phase',
  'current Moon sign', 'today\'s score and label', 'whether today suits an activity',
  'retrograde planets', 'house system', 'unknown birth time',
];
