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

  return `
  <div class="an-lead card">
    ${dom.paragraphs.map((p) => `<p class="an-para">${esc(p)}</p>`).join('')}
  </div>

  <h2 class="an-h2">What carries the chart</h2>
  <div class="an-two">
    <div class="card">
      <div class="card-head"><div class="card-title">Dominant planets<small>weighted by rulership, dignity, angle and aspects</small></div></div>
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
      <p class="an-para">${esc(dom.chartRuler)} in ${esc(SIGNS[natal.points[dom.chartRuler].sign].name)}, ${ordinal(natal.points[dom.chartRuler].house)} house. Condition ${dom.rulerCond.label.toLowerCase()} (${signed(dom.rulerCond.score)}).</p>
      <p class="an-note">${esc(dom.rulerCond.notes.slice(0, 3).join('; '))}</p>
      <div class="an-chain">${dom.rulerCond.chain.chain.map((c) => `<span>${esc(bodyName(c.from))} -> ${esc(bodyName(c.to))}</span>`).join('')}</div>
    </div>
    <div class="card">
      <div class="card-head"><div class="card-title">Final dispositor<small>where the chains end</small></div></div>
      ${dom.finals.length
        ? dom.finals.map((f) => `<p class="an-para"><b>${esc(bodyName(f.final))}</b> holds ${esc(f.bodies.map(bodyName).join(', '))} - in ${esc(SIGNS[natal.points[f.final].sign].name)}, ${ordinal(natal.points[f.final].house)} house.</p>`).join('')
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
  <p class="an-note" style="margin-bottom:12px">Each condition score adds the factors in the Dignity tab for one planet: essential dignity, triplicity, term, face, sect, solar phase, angularity, retrogression and reception. It scores the condition of the placement, not the difficulty of the life. Ties stay in zodiac order. The three highest and three lowest of the ten planets are shown with their score, label and first reason.</p>
  <div class="an-two">
    <div class="card">
      <div class="card-head"><div class="card-title">Highest condition scores</div></div>
      ${dom.strongest.map((p) => `<div class="an-strong">
        <div><b>${esc(bodyName(p.body))}</b> in ${esc(SIGNS[p.placement.sign].name)}, ${ordinal(p.placement.house)}
        <div class="an-note">${esc(p.condition.label)} | ${esc(p.condition.notes[0] || p.condition.essentialLabel)}</div></div>
        <span class="an-score ${scoreClass(p.condition.tone)}">${signed(p.condition.score)}</span>
      </div>`).join('')}
    </div>
    <div class="card">
      <div class="card-head"><div class="card-title">Lowest condition scores</div></div>
      ${dom.weakest.map((p) => `<div class="an-strong">
        <div><b>${esc(bodyName(p.body))}</b> in ${esc(SIGNS[p.placement.sign].name)}, ${ordinal(p.placement.house)}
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
    const cond = placementCondition(natal, p);
    const { dims, ruler } = placementDepth(natal, p);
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

  return `<p class="an-intro">Every point read through four filters at once: the planet\'s function, the sign\'s style, the house\'s arena, and the actual condition of the ruler.</p>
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

  return `<p class="an-intro">Twelve departments, each read from the sign on its cusp, the condition of its ruler, the planets inside it, and what is transiting it now.</p>
  <div class="an-cards">${cards}</div>`;
}

/* ------------------------------------------------------------------ */
/* dignity table                                                      */
/* ------------------------------------------------------------------ */
function dignityPanel(natal) {
  const report = dignityReport(natal);
  const rows = report.rows.map((r) => `<tr>
    <td class="an-td-name"><span class="an-sym">${PLANETS[r.body]?.glyph || '|'}</span>${esc(bodyName(r.body))}</td>
    <td>${esc(SIGNS[r.sign].name)} | ${ordinal(r.house)}</td>
    <td>${esc(r.essentialLabel)}</td>
    <td>${r.triplicity ? esc(r.triplicity.ruler) + (r.triplicity.holds ? ' (holds)' : '') : '-'}</td>
    <td>${r.term ? esc(r.term.ruler) + (r.term.holds ? ' (holds)' : '') : '-'}</td>
    <td>${r.face ? esc(r.face.ruler) + (r.face.holds ? ' (holds)' : '') : '-'}</td>
    <td>${esc(r.sect)}</td>
    <td>${r.solar ? esc(r.solar.label) : '-'}</td>
    <td>${esc(r.angularity.label)}</td>
    <td>${r.receptions.length ? esc(r.receptions.map((x) => x.with).join(', ')) : '-'}</td>
    <td class="an-score ${scoreClass(r.tone)}">${signed(r.score)}</td>
  </tr>`).join('');

  const finals = [...report.dispositors.byFinal.entries()];

  return `<p class="an-intro">Traditional assessment applied consistently: essential dignity, Dorothean triplicity, Egyptian terms, Chaldean faces, sect, solar phase, angularity, reception and the dispositor chain.</p>
  <div class="card an-table-wrap">
    <table class="an-table">
      <thead><tr>
        <th>Point</th><th>Sign | house</th><th>Essential</th><th>Triplicity</th><th>Term</th><th>Face</th>
        <th>Sect</th><th>Sun</th><th>Angle</th><th>Reception</th><th>Score</th>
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
    <p class="muted" style="max-width:760px;margin-bottom:18px">The same fifteen points, read technically: which planets actually run the chart, what each placement means in ten dimensions, what each house is carrying, and how dignified every point is.</p>
    <div class="an-tabs">
      ${SUBTABS.map(([k, label]) => `<button class="filter ${sub === k ? 'active' : ''}" data-an="${k}">${label}</button>`).join('')}
    </div>
    ${body}`;
}
