import { PLANETS, SIGNS, bodyName } from '../data/content.js';
import { ASPECTS } from '../astro/chart.js';

/* The marks on the Chart and Synastry wheels, named in one place. Every glyph
   comes from the same data the wheel and the tables use, so the legend cannot
   fall out of date with the chart. */
const BODIES = [
  'Sun', 'Moon', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn',
  'Uranus', 'Neptune', 'Pluto', 'Chiron', 'Lilith', 'Fortune', 'NorthNode', 'SouthNode',
];

const LINE_TONES = [
  { tone: 'fusion', label: 'Conjunction line' },
  { tone: 'easy', label: 'Easy aspect line' },
  { tone: 'hard', label: 'Hard aspect line' },
  { tone: 'adjust', label: 'Adjust aspect line' },
];

const esc = (text) => String(text)
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');

export function renderSymbolLegend() {
  const bodies = BODIES
    .filter((body) => PLANETS[body]?.glyph)
    .map((body) => `<li><span class="sl-glyph" aria-hidden="true">${esc(PLANETS[body].glyph)}</span><span>${esc(bodyName(body))}</span></li>`)
    .join('');

  const signs = SIGNS
    .map((sign) => `<li><span class="sl-glyph" aria-hidden="true">${esc(sign.glyph)}</span><span>${esc(sign.name)}</span></li>`)
    .join('');

  const aspects = ASPECTS
    .map((asp) => `<li><span class="sl-glyph asp-glyph ${esc(asp.tone)}" aria-hidden="true">${esc(asp.glyph)}</span><span>${esc(asp.name)}</span></li>`)
    .join('');

  const lines = LINE_TONES
    .map((line) => `<li><span class="sl-line ${esc(line.tone)}" aria-hidden="true"></span><span>${esc(line.label)}</span></li>`)
    .join('');

  return `<details class="card symbol-legend">
    <summary>Chart symbols<small>What each mark on the wheel means</small></summary>
    <div class="symbol-legend-body">
      <div class="symbol-legend-group">
        <h3>Planets and points</h3>
        <ul class="symbol-legend-list">${bodies}</ul>
      </div>
      <div class="symbol-legend-group">
        <h3>Zodiac signs</h3>
        <ul class="symbol-legend-list">${signs}</ul>
      </div>
      <div class="symbol-legend-group">
        <h3>Aspects</h3>
        <ul class="symbol-legend-list">${aspects}</ul>
      </div>
      <div class="symbol-legend-group">
        <h3>Lines on the wheel</h3>
        <ul class="symbol-legend-list">
          ${lines}
          <li><span class="sl-line axis" aria-hidden="true"></span><span>Angle axis</span></li>
          <li><span class="sl-line cusp" aria-hidden="true"></span><span>House cusp</span></li>
        </ul>
        <p class="sl-note" style="margin-top: var(--s3)"><b>Rx</b> means retrograde. <b>ASC</b> marks the Ascendant and <b>MC</b> the Midheaven; DSC and IC are dashed. The glyph in the centre is the rising sign. The table below the wheel gives every exact degree. A saved image keeps the dark wheel so it reads the same on any screen.</p>
      </div>
    </div>
  </details>`;
}
