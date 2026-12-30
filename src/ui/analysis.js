/* ============================================================
   ASTRAEA - the Analysis view
   Four panels: chart dominance, the 15 deep placements, the 12
   houses, and the dignity/condition table.
   ============================================================ */

import { SIGNS, PLANETS, HOUSES, ordinal, bodyName } from '../data/content.js';
import { dignityReport, placementCondition } from '../astro/dignity.js';
import { houseReport } from '../astro/houses.js';
import { dominance } from '../astro/dominance.js';
import { placementDepth } from '../data/depth.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const scoreClass = (tone) => (tone === 'good' ? 'good' : tone === 'hard' ? 'hard' : 'mid');
const signed = (n) => `${n >= 0 ? '+' : ''}${n}`;
/* Chiron and Lilith stay on the chart as approximate points. They are never
   scored, matching the Chart table and the P0 rule. */
const APPROX = new Set(['Chiron', 'Lilith']);

/** Confidence for a score on this chart: a timed chart is high, a noon chart is low. */
function confidence(natal, usesTime = true) {
  if (!usesTime) return { key: 'high', label: 'High', note: 'uses signs, degrees and aspects that do not depend on the hour.' };
  if (natal?.approx) return { key: 'low', label: 'Low', note: 'birth time unknown: this chart uses noon, so house and angle factors are estimates.' };
  return { key: 'high', label: 'High', note: 'birth time known.' };
}

/** The published scale, formula and confidence for every score on this page. */
function methodCard(natal) {
  const houseConf = confidence(natal, true);
  const condConf = confidence(natal, false);
  return `<details class="card an-method">
    <summary>Scale, formula and confidence</summary>
    <div class="an-method-grid">
      <div>
        <h3>Condition score</h3>
        <p class="small muted">An integer for one planet. Scale and labels: Strong at 8 or more, Sound from 4 to 7, Mixed from -3 to 3, Compromised from -8 to -4, Difficult at -9 or lower. Band advice: Strong means lean on this placement; Sound means use it steadily; Mixed means context decides; Compromised means support it; Difficult means do not force it. Factors: domicile +5, exaltation +4, detriment -5, fall -4, triplicity ruler +3 (participating +1), term ruler +2, face ruler +1, in sect +2, out of sect -2, cazimi +5, combust -4, under the beams -2, angular +3, succedent +1, cadent -2, retrograde -2, each mutual reception +3. The outer planets skip the traditional factors (triplicity, term, face, sect, reception). Confidence: ${condConf.label.toLowerCase()}, ${condConf.note}</p>
      </div>
      <div>
        <h3>Dominance weight (0 to 100)</h3>
        <p class="small muted">Raw weight = 6 if the planet rules the Ascendant, +3 if it rules the Sun sign, +3 if it rules the Moon sign, +1.5 per house cusp it rules, + its condition score, +3 if angular, + the sum of (aspect exactness times 1.6) for each major aspect to another of the ten planets, +2 for each mutual reception. The shown weight is the raw score divided by the highest raw score in the chart, times 100 and rounded. It is a relative scale, so the top planet always shows 100. Confidence: medium, because the scale is relative to the top planet.</p>
      </div>
      <div>
        <h3>Sign and house weights</h3>
        <p class="small muted">Sign emphasis counts the ten planets only: each planet 1, the Sun and Moon 1.5, the Ascendant 3, the Midheaven 2. House weight uses the planet values and adds 35 per cent in the angular houses 1, 4, 7 and 10. Confidence: ${houseConf.label.toLowerCase()}, ${houseConf.note}</p>
      </div>
      <div>
        <h3>House strength (0 to 100)</h3>
        <p class="small muted">Start at 50. Each occupant adds its condition score times 2 (capped at 10 either way), benefics +5, malefics -5, the Sun or Moon +3; the ruler adds its condition score times 1.5 (capped at 9 either way), +6 if angular, -4 if cadent, -3 if retrograde; houses 1 and 10 add 4. The total is clamped between 6 and 96. Confidence: ${houseConf.label.toLowerCase()}, ${houseConf.note}</p>
      </div>
      <div>
        <h3>Points scored</h3>
        <p class="small muted">Scores cover the same ten planets as the Chart: Sun, Moon, Mercury, Venus, Mars, Jupiter, Saturn, Uranus, Neptune and Pluto. The nodes and Part of Fortune appear on the chart and are read in words. Chiron and Lilith are shown on the Placements tab as approximate points and are not scored, in line with the Chart table.</p>
      </div>
    </div>
  </details>`;
}

/** Each closed loop once, whatever planet the chain started from. */
function loopList(loops) {
  const seen = new Set();
  const out = [];
  for (const l of loops) {
    const members = [...new Set(l)];
    const key = members.slice().sort().join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(members.join(' and '));
  }
  return out;
}

const SUBTABS = [
  ['overview', 'Dominance'],
  ['placements', 'Placements'],
  ['houses', 'Houses'],
  ['dignity', 'Dignity'],
];

function bar(value, tone) {
  return `<span class="an-track"><i class="${scoreClass(tone)}" style="width:${Math.max(2, Math.min(100, value))}%"></i></span>`;
}

/* ------------------------------------------------------------------ */
/* dominance                                                          */
/* ------------------------------------------------------------------ */
function overviewPanel(natal, dom) {
  const top = dom.planets.slice(0, 6);
  const signRows = dom.signs.slice(0, 4);
  const houseRows = dom.houses.slice(0, 4);
  // Houses live on natal.placements, not on natal.points.
  const placementOf = Object.fromEntries(natal.placements.map((p) => [p.body, p]));

  return `
  <div class="an-lead card">
    ${dom.paragraphs.map((p) => `<p class="an-para">${esc(p)}</p>`).join('')}
  </div>

  <h2 class="an-h2">What carries the chart</h2>
  <p class="an-note" style="margin-bottom:12px">Dominance weight runs from 0 to 100 relative to the strongest planet. See Scale, formula and confidence above for the exact weights.</p>
  <div class="an-two">
    <div class="card">
      <div class="card-head"><div class="card-title">Dominant planets<small>weighted by rulership, dignity, angle and aspects | 0 to 100 relative</small></div></div>
      <div class="an-bars">
        ${top.map((p) => `<div class="an-bar-row">
          <span class="an-sym">${PLANETS[p.body]?.glyph || ''}</span>
          <span class="an-name">${esc(bodyName(p.body))}</span>
          ${bar(p.weight, p.condition.tone)}
          <span class="an-val">${p.weight}</span>
        </div>
        <div class="an-why">${esc(p.why.slice(0, 4).join(' | '))}</div>`).join('')}
      </div>
    </div>

    <div class="card">
      <div class="card-head"><div class="card-title">Signs and houses<small>where the weight sits</small></div></div>
      <div class="an-mini-grid">
        ${signRows.map((s) => `<div class="an-mini">
          <div class="an-mini-t">${esc(SIGNS[s.sign].name)} | weight ${s.score}</div>
          <div class="an-mini-s">${esc(s.why.join(', '))}</div>
        </div>`).join('')}
      </div>
      <div class="an-mini-grid" style="margin-top:10px">
        ${houseRows.map((h) => `<div class="an-mini">
          <div class="an-mini-t">${ordinal(h.house)} house | weight ${h.score}</div>
          <div class="an-mini-s">${esc(h.why.join(', '))}</div>
        </div>`).join('')}
      </div>
      <div class="an-tags">
        <span class="chip gold">${esc(dom.dominantElement)} dominant</span>
        <span class="chip gold">${esc(dom.dominantModality)} dominant</span>
        ${dom.missing.map((m) => `<span class="chip">no ${esc(m)}</span>`).join('')}
      </div>
    </div>
  </div>

  <div class="an-two" style="margin-top:16px">
    <div class="card">
      <div class="card-head"><div class="card-title">Chart ruler<small>the planet that runs the Ascendant</small></div></div>
      <p class="an-para">${esc(dom.chartRuler)} in ${esc(SIGNS[natal.points[dom.chartRuler].sign].name)}, in the ${ordinal(placementOf[dom.chartRuler]?.house)} house. Condition ${dom.rulerCond.label.toLowerCase()} (${signed(dom.rulerCond.score)}).</p>
      <p class="an-note">${esc(dom.rulerCond.notes.slice(0, 3).join('; '))}</p>
      <div class="an-chain">${dom.rulerCond.chain.chain.map((c) => `<span>${esc(bodyName(c.from))} -> ${esc(bodyName(c.to))}</span>`).join('')}</div>
    </div>
    <div class="card">
      <div class="card-head"><div class="card-title">Final dispositor<small>where the chains end</small></div></div>
      ${dom.finals.length
        ? dom.finals.map((f) => {
          const names = f.bodies.map(bodyName);
          const held = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0];
          return `<p class="an-para"><b>${esc(bodyName(f.final))}</b> is the final dispositor for ${esc(held)} and sits in ${esc(SIGNS[natal.points[f.final].sign].name)}, in the ${ordinal(placementOf[f.final]?.house)} house.</p>`;
        }).join('')
        : '<p class="an-para muted">No single dispositor: the chains close into loops, so authority in this chart is negotiated rather than fixed.</p>'}
      ${dom.loops.length ? `<p class="an-note">Closed loop${dom.loops.length > 1 ? 's' : ''}: ${loopList(dom.loops).map(esc).join('; ')}</p>` : ''}
      <div class="an-tags">
        ${dom.stelliums.map((s) => `<span class="chip gold">${esc(s.label)}: ${esc(s.bodies.map(bodyName).join(', '))}</span>`).join('')}
      </div>
    </div>
  </div>

  <h2 class="an-h2">Configurations</h2>
  <div class="card">
    ${dom.configurations.length
      ? dom.configurations.slice(0, 6).map((c) => `<div class="an-config">
          <div class="an-config-h">${esc(c.kind.replace('-', ' '))} | ${esc(c.bodies.map(bodyName).join(' / '))}</div>
          <div class="an-config-b">${esc(c.note)}</div>
        </div>`).join('')
      : '<p class="an-para muted">No grand trine, T-square, grand cross, yod or kite within the major orbs. The chart works through pairs rather than closed shapes.</p>'}
  </div>

  <h2 class="an-h2">Condition scores</h2>
  <p class="an-note" style="margin-bottom:12px">Each condition score adds the factors in the Dignity tab for one planet: essential dignity, triplicity, term, face, sect, solar phase, angularity, retrogression and reception. It scores the condition of the placement, not the difficulty of the life. Ties stay in zodiac order. The three highest and three lowest of the ten planets are shown with their score, label and first reason. Confidence: ${confidence(natal, false).label.toLowerCase()}, ${confidence(natal, false).note}</p>
  <div class="an-two">
    <div class="card">
      <div class="card-head"><div class="card-title">Highest condition scores</div></div>
      ${dom.strongest.map((p) => `<div class="an-strong">
        <div><b>${esc(bodyName(p.body))}</b> in ${esc(SIGNS[p.placement.sign].name)}, in the ${ordinal(p.placement.house)} house
        <div class="an-note">${esc(p.condition.label)} | ${esc(p.condition.notes[0] || p.condition.essentialLabel)}</div></div>
        <span class="an-score ${scoreClass(p.condition.tone)}">${signed(p.condition.score)}</span>
      </div>`).join('')}
    </div>
    <div class="card">
      <div class="card-head"><div class="card-title">Lowest condition scores</div></div>
      ${dom.weakest.map((p) => `<div class="an-strong">
        <div><b>${esc(bodyName(p.body))}</b> in ${esc(SIGNS[p.placement.sign].name)}, in the ${ordinal(p.placement.house)} house
        <div class="an-note">${esc(p.condition.label)} | ${esc(p.condition.notes[0] || p.condition.essentialLabel)}</div></div>
        <span class="an-score ${scoreClass(p.condition.tone)}">${signed(p.condition.score)}</span>
      </div>`).join('')}
    </div>
  </div>`;
}

/* ------------------------------------------------------------------ */
/* placements                                                         */
/* ------------------------------------------------------------------ */
function placementsPanel(natal) {
  const cards = natal.placements.map((p) => {
    const { dims, ruler } = placementDepth(natal, p);
    if (APPROX.has(p.body)) {
      return `<details class="an-card">
        <summary>
          <span class="an-sym">${PLANETS[p.body]?.glyph || '|'}</span>
          <span class="an-sum-name">${esc(bodyName(p.body))} in ${esc(SIGNS[p.sign].name)}</span>
          <span class="an-sum-meta">${ordinal(p.house)} house | approximate point | not scored</span>
          <span class="an-score mid">-</span>
        </summary>
        <div class="an-card-body">
          <p class="an-note">Chiron and Lilith are approximate points. They are shown on the Chart and here for reference only, and are left out of aspects, scores and transits. See the <a href="/methodology">methodology page</a> for the measured error.</p>
        </div>
      </details>`;
    }
    const cond = placementCondition(natal, p);
    return `<details class="an-card">
      <summary>
        <span class="an-sym">${PLANETS[p.body]?.glyph || '|'}</span>
        <span class="an-sum-name">${esc(bodyName(p.body))} in ${esc(SIGNS[p.sign].name)}</span>
        <span class="an-sum-meta">${ordinal(p.house)} house | ${esc(cond.essentialLabel)} | ${esc(cond.label)}</span>
        <span class="an-score ${scoreClass(cond.tone)}">${signed(cond.score)}</span>
      </summary>
      <div class="an-card-body">
        <div class="an-tags">
          <span class="chip">${esc(cond.angularity.label)}</span>
          ${cond.sect !== 'neutral' ? `<span class="chip">${esc(cond.sect)}</span>` : ''}
          ${cond.solar ? `<span class="chip">${esc(cond.solar.label)}</span>` : ''}
          ${cond.retro ? '<span class="chip">retrograde</span>' : ''}
          ${cond.term ? `<span class="chip">term: ${esc(cond.term.ruler)}</span>` : ''}
          ${cond.face ? `<span class="chip">face: ${esc(cond.face.ruler)}</span>` : ''}
        </div>
        <p class="an-ruler">${esc(ruler)}</p>
        ${dims.map((d) => `<div class="an-dim">
          <div class="an-dim-h">${esc(d.label)}</div>
          <p>${esc(d.text)}</p>
        </div>`).join('')}
      </div>
    </details>`;
  }).join('');

  return `<p class="an-intro">Every point read through four filters at once: the planet\'s function, the sign\'s style, the house\'s arena, and the actual condition of the ruler. These are the same fifteen points the Chart lists: ten planets, the North and South nodes, the Part of Fortune, plus Chiron and Lilith as approximate points. Scores cover the ten planets only.</p>
  <div class="an-cards">${cards}</div>`;
}

/* ------------------------------------------------------------------ */
/* houses                                                             */
/* ------------------------------------------------------------------ */
function housesPanel(natal, sky) {
  const houses = houseReport(natal, sky);
  const cards = houses.map((h) => `
    <details class="an-card">
      <summary>
        <span class="an-sym an-house-glyph">${h.house}</span>
        <span class="an-sum-name">${esc(h.signName)} on the ${ordinal(h.house)}</span>
        <span class="an-sum-meta">${esc(h.occupantText)} | ruler ${esc(h.ruler)} in ${h.rulerP ? esc(SIGNS[h.rulerP.sign].name) : '-'}</span>
        <span class="an-score ${scoreClass(h.strength.tone)}">${h.score}</span>
      </summary>
      <div class="an-card-body">
        <p>${esc(h.reading)}</p>
        <div class="an-facts">
          <div><span class="an-fact-h">House sign</span>${esc(h.signName)} | ${h.cusp.toFixed(1)}°</div>
          <div><span class="an-fact-h">Rulers</span>${esc(h.rulers.traditional)}${h.rulers.modern !== h.rulers.traditional ? ` (modern: ${esc(h.rulers.modern)})` : ''}</div>
          <div><span class="an-fact-h">Ruler\'s place</span>${h.rulerP ? `${esc(SIGNS[h.rulerP.sign].name)}, ${ordinal(h.rulerP.house)} house | ${esc(h.rulerCond.label)} (${signed(h.rulerCond.score)})` : '-'}</div>
          <div><span class="an-fact-h">Occupants</span>${esc(h.occupantText)}</div>
        </div>
        ${h.rulerAspects.length ? `<div class="an-block">
          <div class="an-fact-h">Ruler\'s aspects</div>
          <div class="an-list">${h.rulerAspects.map((a) => `<span class="chip"><span class="asp-glyph ${a.tone || 'adjust'}">${a.glyph}</span> ${esc(bodyName(a.other))} ${esc(a.name.toLowerCase())} | ${a.orb.toFixed(1)}°</span>`).join('')}</div>
        </div>` : ''}
        ${h.transits.length ? `<div class="an-block">
          <div class="an-fact-h">Transits now</div>
          <div class="an-list">${h.transits.slice(0, 5).map((t) => `<span class="chip gold">${esc(t.label)}</span>`).join('')}</div>
        </div>` : ''}
        <div class="an-hgrid">
          <div><span class="an-fact-h">Money</span>${esc(h.money)}</div>
          <div><span class="an-fact-h">Career</span>${esc(h.career)}</div>
          <div><span class="an-fact-h">Love</span>${esc(h.love)}</div>
          <div><span class="an-fact-h">Spirit</span>${esc(h.spirit)}</div>
        </div>
        <div class="an-scorebar">
          <span class="an-fact-h">Strength</span>
          ${bar(h.score, h.strength.tone)}
          <span class="an-val">${h.score}/100 | ${esc(h.strength.label)}</span>
        </div>
      </div>
    </details>`).join('');

  return `<p class="an-intro">Twelve departments, each read from the sign on its cusp, the condition of its ruler, the planets inside it, and what is transiting it now. Strength is scored 0 to 100: see Scale, formula and confidence for the formula. Confidence on this chart: ${confidence(natal, true).label.toLowerCase()}, ${confidence(natal, true).note}</p>
  <div class="an-cards">${cards}</div>`;
}

/* ------------------------------------------------------------------ */
/* dignity table                                                      */
/* ------------------------------------------------------------------ */
function dignityPanel(natal) {
  const report = dignityReport(natal);
  const rows = report.rows.map((r) => `<tr>
    <td class="an-td-name" data-label="Point"><span class="an-sym">${PLANETS[r.body]?.glyph || '|'}</span>${esc(bodyName(r.body))}</td>
    <td data-label="Sign and house">${esc(SIGNS[r.sign].name)}, ${ordinal(r.house)} house</td>
    <td data-label="Essential">${esc(r.essentialLabel)}</td>
    <td data-label="Triplicity">${r.triplicity ? esc(r.triplicity.ruler) + (r.triplicity.holds ? ' (holds)' : '') : '-'}</td>
    <td data-label="Term">${r.term ? esc(r.term.ruler) + (r.term.holds ? ' (holds)' : '') : '-'}</td>
    <td data-label="Face">${r.face ? esc(r.face.ruler) + (r.face.holds ? ' (holds)' : '') : '-'}</td>
    <td data-label="Sect">${esc(r.sect)}</td>
    <td data-label="Sun phase">${r.solar ? esc(r.solar.label) : '-'}</td>
    <td data-label="Angle">${esc(r.angularity.label)}</td>
    <td data-label="Reception">${r.receptions.length ? esc(r.receptions.map((x) => x.with).join(', ')) : '-'}</td>
    <td class="an-score ${scoreClass(r.tone)}" data-label="Score">${signed(r.score)}</td>
  </tr>`).join('');

  const finals = [...report.dispositors.byFinal.entries()];

  return `<p class="an-intro">Traditional assessment applied consistently: essential dignity, Dorothean triplicity, Egyptian terms, Chaldean faces, sect, solar phase, angularity, reception and the dispositor chain. The ten planets are scored. Chiron and Lilith are approximate points. They are listed for reference only and are not scored. See Scale, formula and confidence for the weights and the labels.</p>
  <div class="card an-table-wrap">
    <table class="an-table">
      <thead><tr>
        <th>Point</th><th>Sign and house</th><th>Essential</th><th>Triplicity</th><th>Term</th><th>Face</th>
        <th>Sect</th><th>Sun phase</th><th>Angle</th><th>Reception</th><th>Score</th>
      </tr></thead>
      <tbody>${rows}</tbody>
    </table>
  </div>
  <p class="an-note" style="margin-top:12px">The score weighs those factors together. It is a reading aid, not a verdict on the person.</p>

  <h2 class="an-h2">Dispositor chains</h2>
  <div class="card">
    ${finals.map(([final, bodies]) => `<div class="an-chain-row">
      <span class="an-chain-end">${esc(bodyName(final))}</span>
      <span class="an-note">${esc(bodies.map(bodyName).join(', '))} resolve here</span>
    </div>`).join('')}
    ${report.dispositors.loops.size ? `<p class="an-note">Closed loops: ${loopList([...report.dispositors.loops.values()].map((l) => l.chain.map((c) => c.from))).map(esc).join('; ')}</p>` : ''}
  </div>`;
}

/* ------------------------------------------------------------------ */

export function analysisView(natal, sky, sub = 'overview') {
  const dom = dominance(natal);
  const body = sub === 'placements' ? placementsPanel(natal)
    : sub === 'houses' ? housesPanel(natal, sky)
      : sub === 'dignity' ? dignityPanel(natal)
        : overviewPanel(natal, dom);

  return `
    ${natal.approx ? '<p class="db-caveat"><b>Birth time unknown:</b> this chart is cast for noon, so the house panels and anything read from the Ascendant are approximate. Signs, degrees, dignities and aspects are not.</p>' : ''}
    <p class="eyebrow">Chart analysis</p>
    <h1 style="margin-bottom:8px">The chart underneath the chart</h1>
    <p class="muted" style="max-width:760px;margin-bottom:18px">The same fifteen points as the Chart, read technically: which planets actually run the chart, what each placement means, what each house is carrying, and how dignified every point is. Scores cover the ten planets, as on the Chart, and every scale, formula and confidence level is published below.</p>
    ${methodCard(natal)}
    <div class="an-tabs">
      ${SUBTABS.map(([k, label]) => `<button class="filter ${sub === k ? 'active' : ''}" data-an="${k}">${label}</button>`).join('')}
    </div>
    ${body}`;
}
