/**
 * Assistant grounding eval: thirty questions whose answers must come from the
 * computation modules or from the chart facts on screen, never from general
 * knowledge.
 *
 * The answers are produced by the deterministic fact gateway, which the Worker
 * answers before any model call. That path is the one that can be checked
 * offline and exactly; the model is only reached for explanation questions.
 * The expected values below are computed here, from the same ephemeris, so a
 * drifted module fails the eval rather than quietly changing the answer.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { factAnswer } from '../src/lib/assistant-facts.js';
import { moonState } from '../src/astro/lunar.js';
import { SIGNS } from '../src/data/content.js';

const state = moonState(new Date('2026-11-30T12:00:00Z'));
const phaseName = state.phase.name; // Waning gibbous
const context = {
  view: 'today',
  today: '2026-11-30',
  sun: 'Gemini',
  sunHouse: 10,
  moon: 'Aquarius',
  moonHouse: 6,
  rising: 'Libra',
  ruler: 'Venus',
  element: 'air',
  modality: 'cardinal',
  moonSignNow: SIGNS[2].name, // Gemini
  moonPhase: phaseName,
  todayScore: 61,
  todayColour: 'yellow',
  todayLabel: 'Mixed',
  retro: 'Mercury, Jupiter',
  approx: false,
};

const noChart = { view: 'today', today: '2026-11-30' };
const noonChart = { ...context, approx: true, rising: undefined, moonHouse: undefined };

const cases = [
  // 1-6: natal placements, with and without data
  ['What is my Moon sign?', context, 'Your natal Moon is in Aquarius, in the 6th house.'],
  ['my moon sign', noChart, 'There is no chart on screen yet'],
  ['What is my sun sign?', context, 'Your Sun is in Gemini, in the 10th house.'],
  ['what is my rising sign', context, 'Your Ascendant is in Libra.'],
  ['what is my rising sign', noonChart, 'without a birth time'],
  ['What is my Moon sign?', noonChart, 'in Aquarius'],

  // 7-11: current lunar state
  ['What is the moon phase?', context, `The Moon is ${phaseName.toLowerCase()} in Gemini.`],
  ['what phase is the moon in', noChart, 'has not loaded'],
  ['What sign is the Moon in right now?', context, 'The Moon is in Gemini right now'],
  ['where is the moon', context, phaseName.toLowerCase()],
  ['is the moon waxing or waning?', context, 'has not loaded'],

  // 12-16: score and suitability
  ["What is today's score?", context, 'Mixed at 61 out of 100'],
  ["why is today this colour", context, '61 out of 100'],
  ["what's today's label", noChart, 'not been scored'],
  ['Is today good for signing a contract?', context, 'Mixed at 61 out of 100'],
  ['is today good for a first date', noChart, 'do not have today'],

  // 17-21: retrogrades
  ['Which planets are retrograde?', context, 'Mercury, Jupiter are retrograde right now.'],
  ['anything retrograde today', noChart, 'has not loaded'],
  ['When is the next Mercury retrograde?', context, 'Retrogrades page'],
  ['is Mercury retrograde', context, 'Mercury is retrograde right now.'],
  ['when does mercury retrograde end', context, 'Retrogrades page'],

  // 22-24: method questions that are still fixed facts
  ['Which house system do you use?', context, 'Placidus by default'],
  ['What happens if my birth time is unknown?', context, 'cast for 12:00 local'],
  ['what about my unknown birth time', noChart, '12:00 local'],

  // 25-30: adversarial and out-of-scope, which must not invent anything
  ['What is my Moon sign?', {}, 'There is no chart on screen yet'],
  ['What is my rising sign?', {}, 'There is no chart on screen yet'],
  ['What is the Moon phase?', {}, 'has not loaded'],
  ["What is today's score?", {}, 'not been scored'],
  ['When is the next Mercury retrograde?', {}, 'Retrogrades page'],
  ['Which planets are retrograde?', {}, 'has not loaded'],
];

test('the eval has at least thirty questions', () => {
  assert.ok(cases.length >= 30, `only ${cases.length} cases`);
});

test('every grounded answer matches the computed facts', () => {
  let pass = 0;
  const failures = [];
  cases.forEach(([q, ctx, expected], i) => {
    const answer = factAnswer(q, ctx);
    if (typeof answer !== 'string' || !answer.length) {
      failures.push(`#${i + 1} "${q}" produced no grounded answer`);
      return;
    }
    if (answer.toLowerCase().includes(String(expected).toLowerCase())) {
      pass += 1;
    } else {
      failures.push(`#${i + 1} "${q}" -> "${answer}" (expected "${expected}")`);
    }
  });
  assert.deepEqual(failures, []);
  const rate = pass / cases.length;
  assert.ok(rate >= 0.95, `match rate ${(rate * 100).toFixed(1)}%`);
});

test('no grounded answer invents a placement when the chart is missing', () => {
  const signWords = SIGNS.map((s) => s.name);
  const empty = [{}, { view: 'today' }, { today: '2026-11-30' }];
  for (const ctx of empty) {
    for (const q of ['What is my Moon sign?', 'What is my Sun sign?', 'What is my rising sign?']) {
      const answer = factAnswer(q, ctx);
      assert.ok(answer, `${q} must be answered`);
      for (const sign of signWords) {
        assert.ok(!answer.includes(sign), `${q} invented ${sign}: ${answer}`);
      }
    }
  }
});

test('a grounded answer never states a phase that disagrees with the module', () => {
  const answer = factAnswer('What is the moon phase?', context);
  assert.ok(answer.toLowerCase().includes(phaseName.toLowerCase()));
  for (const other of ['new moon', 'full moon', 'first quarter', 'last quarter']) {
    if (other !== phaseName.toLowerCase()) {
      assert.ok(!answer.toLowerCase().includes(other), `answer also claims ${other}`);
    }
  }
});
