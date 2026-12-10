import { state } from '../state.js';
import { buildPlaybook } from '../lib/playbook.js';
import { esc } from '../lib/format.js';

export function renderPlaybook() {
  const { rules, placements, aspects } = buildPlaybook(state.natal, state.sky);

  const cards = placements.map((p) => `<div class="pb-card">
      <div class="top">
        <div class="g">${p.glyph}</div>
        <div>
          <div class="nm">${esc(p.name)} in ${p.signName}</div>
          <div class="pos">${p.pos}</div>
        </div>
      </div>
      <div class="read">${p.reading}</div>
      <div class="line">${p.gift}</div>
      ${p.now.length ? `<div class="personal" style="margin-top:0">
        ${p.now.map((n) => `<span class="chip gold">now: ${esc(n)}</span>`).join('')}
      </div>` : ''}
      <div class="pb-mini">
        <div class="do"><div class="h">Do</div><ul>${p.do.map((d) => `<li>${esc(d)}</li>`).join('')}</ul></div>
        <div class="dont"><div class="h">Don\\'t</div><ul>${p.dont.map((d) => `<li>${esc(d)}</li>`).join('')}</ul></div>
      </div>
    </div>`).join('');

  const aspectCards = aspects.map((a) => `<div class="pb-card">
        <div class="top">
          <div class="g asp-glyph ${a.tone || 'adjust'}">${a.glyph}</div>
          <div><div class="nm">${esc(a.name)}</div>
          <div class="pos">${a.orb}</div></div>
        </div>
        <div class="read">${esc(a.line)} <span class="muted">Gift: ${esc(a.gift)}. Cost: ${esc(a.friction)}.</span></div>
        <div class="pb-mini">
          <div class="do"><div class="h">Do</div><ul><li>${esc(a.do)}</li></ul></div>
          <div class="dont"><div class="h">Don\\'t</div><ul><li>${esc(a.dont)}</li></ul></div>
        </div>
      </div>`).join('');

  return `
    <p class="eyebrow">Cosmic playbook</p>
    <h1 style="margin-bottom:8px">Your operating manual</h1>
    <p class="muted" style="max-width:720px;margin-bottom:16px">Every placement and every alignment in your chart, with what to do and what to leave alone while it is being triggered.</p>

    <div style="display:flex;gap:12px;flex-wrap:wrap;align-items:center;margin-bottom:22px">
      <button type="button" class="btn primary" data-playbook-pdf>Download PDF</button>
      <span class="small muted">A4, ready to send to a client.</span>
    </div>

    <div class="card" style="margin-bottom:22px">
      <div class="card-head"><div class="card-title">Five rules that hold<small>derived from the chart, not the newspaper</small></div></div>
      <ul style="margin:0;padding-left:18px;display:grid;gap:8px">
        ${rules.map((r) => `<li style="font-size:13px;color:var(--body)">${esc(r)}</li>`).join('')}
      </ul>
    </div>

    <h2 style="margin-bottom:14px">Placements</h2>
    <div class="pb-grid" style="margin-bottom:34px">${cards}</div>

    <h2 style="margin-bottom:14px">Your aspects</h2>
    <div class="pb-grid">${aspectCards}</div>`;
}
