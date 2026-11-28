/* ============================================================
   ASTRAEA - money and work view
   Three sub-tabs over the vocation engine: financial astrology,
   career intelligence, business timing.
   ============================================================ */

import { buildVocation } from '../astro/vocation.js';
import { ordinal } from '../data/content.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const BAND_LABEL = { good: 'Supported', mixed: 'Mixed', hold: 'Strained' };
const ASPECT_WORD = { conjunction: 'conjunct', opposition: 'opposite', sextile: 'sextile', square: 'square', trine: 'trine' };

function vocationFor(state) {
  const offset = Number.isFinite(state.liveOffset) ? state.liveOffset : Number(state.profile.offset);
  const p = state.profile;
  const key = [p.date, p.time, p.lat, p.lon, p.houseSystem, offset, new Date().toDateString()].join('|');
  if (state.vocation && state.vocation.key === key) return state.vocation.data;
  const data = buildVocation({
    natal: state.natal,
    sky: state.sky,
    now: new Date(),
    offset,
    lat: Number(p.lat),
    lon: Number(p.lon),
  });
  state.vocation = { key, data };
  return data;
}

/* ------------------------------------------------------------------ */
/* small pieces                                                       */
/* ------------------------------------------------------------------ */
const bar = (score, band) => `<span class="voc-bar"><i class="${band}" style="width:${Math.round(score)}%"></i></span>`;

const toneTag = (tone) => `<span class="tag ${tone === 'easy' ? 'easy' : tone === 'hard' ? 'hard' : 'adjust'}">${tone === 'easy' ? 'support' : tone === 'hard' ? 'caution' : 'mixed'}</span>`;

function sectionHead(title, note) {
  return `<div class="voc-sec-head"><h2>${esc(title)}</h2>${note ? `<span class="voc-sec-note">${esc(note)}</span>` : ''}</div>`;
}

function monthGroups(rows) {
  let last = null;
  const out = [];
  for (const r of rows) {
    const key = r.when instanceof Date ? `${r.when.getFullYear()}-${r.when.getMonth()}` : null;
    if (key && key !== last) {
      out.push(`<div class="voc-month">${MONTHS[r.when.getMonth()]} ${r.when.getFullYear()}</div>`);
      last = key;
    }
    out.push(r.html);
  }
  return out.join('');
}

function rowHtml({ date, glyph, title, text, tag, tone }) {
  return `<div class="voc-row">
    <span class="voc-row-date">${esc(date)}</span>
    <span class="voc-row-glyph">${glyph || '|'}</span>
    <div class="voc-row-body">
      <div class="voc-row-title">${esc(title)}</div>
      <div class="voc-row-text">${esc(text)}</div>
    </div>
    ${tag ? `<span class="voc-row-tag ${tone || ''}">${esc(tag)}</span>` : ''}
  </div>`;
}

function timelineRows(rows, empty) {
  if (!rows.length) return `<p class="small muted">${esc(empty)}</p>`;
  return monthGroups(rows.map((r) => {
    const advice = r.text.includes(' - ') ? r.text.split(' - ').slice(1).join(' - ') : r.text;
    return {
      when: r.when,
      html: rowHtml({
        date: r.dateLabel,
        glyph: r.bodyGlyph,
        title: r.title || `${cap(r.body)} ${ASPECT_WORD[r.aspect] || r.aspect} ${r.targetLabel || r.target || ''}`.trim(),
        text: advice,
        tag: r.chip || (r.tone === 'easy' ? 'support' : 'caution'),
        tone: r.tone,
      }),
    };
  }));
}

/* ------------------------------------------------------------------ */
/* A. financial                                                       */
/* ------------------------------------------------------------------ */
function houseCard(h) {
  return `<div class="voc-house">
    <div class="voc-house-top">
      <div>
        <div class="voc-house-n">${ordinal(h.n)} house</div>
        <div class="voc-house-title">${esc(h.money?.title || h.title)}</div>
      </div>
      <span class="voc-badge ${h.band}">${esc(h.rating)}</span>
    </div>
    <div class="voc-house-cusp">${h.glyph} ${esc(h.signName)} cusp | ruled by ${esc(h.ruler)}</div>
    <div class="voc-house-pills">
      ${h.occupants.length ? h.occupants.map((o) => `<span class="pill">${o.glyph} ${esc(o.body)}</span>`).join('') : '<span class="pill muted">no natal occupants</span>'}
      ${h.transIn.length ? h.transIn.map((o) => `<span class="pill gold">now: ${o.glyph} ${esc(o.body)}</span>`).join('') : ''}
    </div>
    <p class="voc-house-read">${esc(h.reading)}</p>
    <div class="voc-scoreline">${bar(h.score, h.band)}<span>${h.score}</span></div>
  </div>`;
}

function moneyPlanetCard(p) {
  const band = p.score >= 66 ? 'good' : p.score >= 50 ? 'mixed' : 'hold';
  return `<div class="voc-planet">
    <div class="voc-planet-top">
      <span class="voc-planet-glyph">${p.glyph}</span>
      <div>
        <div class="voc-planet-name">${esc(p.body)}${p.retro ? ' <span class="retro">Rx</span>' : ''}</div>
        <div class="voc-planet-sub">${esc(p.natal)}</div>
      </div>
    </div>
    <div class="voc-planet-now">Now ${esc(p.now)}</div>
    <p class="voc-planet-text">${esc(p.natalText)}</p>
    <p class="voc-planet-text">${esc(p.nowText)}</p>
    <div class="voc-scoreline">${bar(p.score, band)}<span>${p.score}</span></div>
  </div>`;
}

function financialBody(d) {
  const f = d.financial;
  const houses = f.houses;
  const avg = Math.round(houses.reduce((s, h) => s + h.score, 0) / houses.length);
  const band = avg >= 66 ? 'good' : avg >= 50 ? 'mixed' : 'hold';
  const h2 = houses[0], h8 = houses[1], h10 = houses[2], h11 = houses[3];
  const mercury = f.investment.mercuryRetro ? 'Mercury retrograde' : 'Mercury direct';

  return `
  <div class="card voc-hero">
    <div class="voc-hero-copy">
      <p class="eyebrow">Current financial climate</p>
      <div class="voc-hero-title">Money is <span class="${band}">${BAND_LABEL[band].toLowerCase()}</span> right now</div>
      <p class="muted small">Income is read from the ${esc(h2.signName)} 2nd house and its ruler ${esc(h2.ruler)}; shared money and debt from the ${esc(h8.signName)} 8th, ruled by ${esc(h8.ruler)}; what your standing pays from the ${esc(h10.signName)} 10th; and gains through the network from the ${esc(h11.signName)} 11th.</p>
      <div class="voc-hero-pills">
        <span class="pill ${f.investment.mercuryRetro ? 'violet' : 'green'}">${mercury}</span>
        <span class="pill">Venus in ${esc(f.planets[0].now.split(' | ')[0])}</span>
        <span class="pill">Jupiter in your ${ordinal(f.planets[1].house)}</span>
        <span class="pill">Saturn in your ${ordinal(f.planets[2].house)}</span>
      </div>
    </div>
    <div class="voc-gauge">
      <div class="voc-gauge-n">${avg}</div>
      <div class="voc-gauge-l">money houses, averaged</div>
      ${bar(avg, band)}
      <p class="tiny muted">Four houses, each scored from its cusp, its ruler\'s condition, natal occupants and live transits. A reading aid, not a forecast.</p>
    </div>
  </div>

  <section class="voc-block">
    ${sectionHead('Where the money lives', 'second | eighth | tenth | eleventh')}
    <div class="voc-house-grid">${houses.map(houseCard).join('')}</div>
  </section>

  <section class="voc-block">
    ${sectionHead('The three planets of value', 'Venus | Jupiter | Saturn')}
    <div class="voc-planet-grid">${f.planets.map(moneyPlanetCard).join('')}</div>
  </section>

  <section class="voc-block">
    ${sectionHead('Financial transit calendar', 'exact contacts, next six months')}
    <div class="voc-two">
      <div class="card voc-timeline">${timelineRows(f.activations, 'No exact money contact in the next six months.')}</div>
      <div class="voc-side">
        <div class="card">
          <div class="card-head"><div class="card-title">Planning periods<small>Jupiter and Saturn changing house</small></div></div>
          ${f.planning.length ? f.planning.slice(0, 5).map((p) => `<div class="voc-plan-row">
            <div class="voc-plan-date">${esc(p.dateLabel)}</div>
            <div><div class="voc-plan-title">${esc(p.title)}</div><div class="voc-row-text">${esc(p.text)}</div></div>
          </div>`).join('') : '<p class="small muted">No Jupiter or Saturn house change in the next eighteen months.</p>'}
        </div>
        <div class="card">
          <div class="card-head"><div class="card-title">Investment timing</div></div>
          <p class="voc-mini-h">Openings</p>
          ${f.investment.open.length ? f.investment.open.map((o) => `<div class="voc-mini-row"><b>${esc(o.dateLabel)}</b> ${esc(o.text)}</div>`).join('') : '<p class="small muted">No clean benefic contact in the window.</p>'}
          <p class="voc-mini-h" style="margin-top:14px">Caution</p>
          ${f.investment.caution.length ? f.investment.caution.map((o) => `<div class="voc-mini-row"><b>${esc(o.dateLabel)}</b> ${esc(o.text)}</div>`).join('') : '<p class="small muted">No hard money contact in the window.</p>'}
          <p class="voc-caveat">${esc(f.investment.note)} These are symbolic timing markers, not predictions of price or return.</p>
        </div>
      </div>
    </div>
  </section>

  <section class="voc-block">
    <div class="voc-three">
      <div class="card">
        <div class="card-head"><div class="card-title">Income activations<small>2nd | 10th | 11th</small></div></div>
        ${f.income.length ? f.income.map((i) => `<div class="voc-mini-row"><b>${esc(i.dateLabel)}</b> ${esc(i.text)}</div>`).join('') : '<p class="small muted">Nothing exact in the window.</p>'}
      </div>
      <div class="card">
        <div class="card-head"><div class="card-title">Debt-management timing<small>8th house contacts</small></div></div>
        ${f.debt.length ? f.debt.map((i) => `<div class="voc-mini-row"><b>${esc(i.dateLabel)}</b> ${esc(i.text)}</div>`).join('') : '<p class="small muted">No exact 8th-house contact in the window.</p>'}
        <p class="voc-caveat">Use a contact to review terms and consolidate - not to borrow more because the sky looks agreeable.</p>
      </div>
      <div class="card">
        <div class="card-head"><div class="card-title">Business partnership indicators<small>7th and 8th houses</small></div><span class="pill">${esc(f.partnership.rating)}</span></div>
        ${f.partnership.lines.map((l) => `<p class="voc-mini-row">${esc(l)}.</p>`).join('')}
        <div class="voc-cta-row">
          <button class="btn ghost sm" data-voc-election="financial-negotiation">Time a negotiation</button>
        </div>
      </div>
    </div>
  </section>`;
}

/* ------------------------------------------------------------------ */
/* B. career                                                          */
/* ------------------------------------------------------------------ */
function careerBody(d) {
  const c = d.career;
  const ent = c.entrepreneurship;
  const h10 = c.houses.h10;

  return `
  <div class="card voc-hero">
    <div class="voc-hero-copy">
      <p class="eyebrow">The career axis</p>
      <div class="voc-hero-title"><span class="voc-mc-glyph">${c.mc.glyph}</span> ${esc(c.mc.signName)} Midheaven</div>
      <p class="muted small">Your public mark is ${esc(c.mc.signName)} at ${c.mc.deg.toFixed(0)}°, ruled by ${esc(c.mc.ruler)} in the ${ordinal(c.mc.rulerPlace.house)} house${c.mc.dignity && c.mc.dignity.label !== 'peregrine' ? `, ${esc(c.mc.dignity.label)}` : ''}. The 10th house is ${esc(h10.signName)}, and the work that sustains it is described by the 6th.</p>
      <div class="voc-hero-pills">
        <span class="pill ${h10.band}">10th house ${esc(h10.rating)}</span>
        <span class="pill">6th: ${esc(c.houses.h6.signName)}</span>
        <span class="pill">2nd: ${esc(c.houses.h2.signName)}</span>
        <span class="pill">11th: ${esc(c.houses.h11.signName)}</span>
      </div>
    </div>
    <div class="voc-gauge">
      <div class="voc-gauge-n">${ent.score}</div>
      <div class="voc-gauge-l">entrepreneurship indicators</div>
      ${bar(ent.score, ent.band)}
      <p class="tiny muted">Built from the Midheaven, its ruler, the income ruler, Mars, Jupiter, Uranus and Saturn. Temperament, not a business plan.</p>
    </div>
  </div>

  <section class="voc-block">
    ${sectionHead('Career strengths', 'read from the angles and the significators')}
    <div class="voc-strength-grid">
      ${c.strengths.map((s) => `<div class="voc-strength">
        <div class="voc-strength-glyph">${s.glyph}</div>
        <div class="voc-strength-title">${esc(s.title)}</div>
        <p class="voc-strength-text">${esc(s.text)}</p>
      </div>`).join('')}
    </div>
  </section>

  <section class="voc-block">
    <div class="voc-two">
      <div class="card">
        <div class="card-head"><div class="card-title">Professional development themes<small>what the chart keeps asking for</small></div></div>
        ${c.themes.map((t) => `<div class="voc-theme"><div class="voc-theme-label">${esc(t.label)}</div><p>${esc(t.text)}</p></div>`).join('')}
      </div>
      <div class="card">
        <div class="card-head"><div class="card-title">Where you work best<small>culture, pace, texture, structure</small></div></div>
        ${c.environments.map((e) => `<div class="voc-theme"><div class="voc-theme-label">${esc(e.label)}</div><p>${esc(e.text)}</p></div>`).join('')}
      </div>
    </div>
  </section>

  <section class="voc-block">
    <div class="card voc-ent">
      <div class="voc-ent-top">
        <div>
          <div class="card-title">Entrepreneurship indicators</div>
          <p class="muted small" style="margin-top:6px">Whether the chart\'s temperament leans toward building something of your own, or toward a structure that holds you.</p>
        </div>
        <span class="voc-badge ${ent.band}">${esc(ent.rating)}</span>
      </div>
      <div class="voc-scoreline" style="max-width:360px">${bar(ent.score, ent.band)}<span>${ent.score}</span></div>
      <ul class="voc-list">${ent.drivers.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
      <p class="voc-caveat">${esc(ent.note)}</p>
    </div>
  </section>

  <section class="voc-block">
    ${sectionHead('Career transition periods', 'outer planets to the Midheaven, the 10th, the 6th, Sun and Saturn - next 18 months')}
    <div class="card voc-timeline">${timelineRows(c.transitions, 'No outer-planet contact to the career axis in the next eighteen months.')}</div>
  </section>

  <section class="voc-block">
    <div class="voc-two">
      <div class="card">
        <div class="card-head"><div class="card-title">Networking periods<small>contacts to the 11th house</small></div></div>
        <p class="voc-netline">${esc(c.networkingLine)}</p>
        ${c.networking.length ? c.networking.map((n) => `<div class="voc-mini-row"><b>${esc(n.dateLabel)}</b> ${esc(n.text)}</div>`).join('') : '<p class="small muted">No exact 11th-house contact in the next year.</p>'}
        ${c.jupiterEleventh.length ? `<p class="voc-caveat">Jupiter enters your 11th house on ${esc(c.jupiterEleventh[0].when.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }))} - a year of alliances, referrals and group ventures.</p>` : ''}
      </div>
      <div class="card">
        <div class="card-head"><div class="card-title">Professional launch windows<small>best launch days in the business scan</small></div><button class="btn ghost sm" data-voc-election="company-launch">Open in Best dates</button></div>
        ${c.launchDays.length ? c.launchDays.map((w) => `<div class="voc-launch">
          <div>
            <div class="voc-launch-date">${esc(w.longDate)}</div>
            <div class="voc-launch-sub">best moment ${String(w.hh).padStart(2, '0')}:00 at your place${w.voc ? ' | void Moon' : ''}</div>
          </div>
          <div class="voc-launch-right">
            <span class="voc-badge ${w.color === 'green' ? 'good' : w.color === 'yellow' ? 'mixed' : 'hold'}">${w.score}</span>
            <button class="btn ghost sm" data-voc-election="company-launch:${w.iso}">Test</button>
          </div>
        </div>`).join('') : '<p class="small muted">The scan found no strong launch day.</p>'}
        <p class="voc-caveat">A launch window is the chart of a moment, judged at your birth place. Use the finder to test a different place and a 20-minute range.</p>
      </div>
    </div>
  </section>`;
}

/* ------------------------------------------------------------------ */
/* C. business                                                        */
/* ------------------------------------------------------------------ */
function businessCalendar(b) {
  const cells = b.days.map((day) => `<button class="voc-day ${day.color}" data-voc-election="company-launch:${day.iso}"
      title="${esc(day.day + ' ' + day.monthShort)} - best ${day.best} for ${esc(day.bestKey)}">
      <span class="voc-day-n">${day.day}</span>
      <span class="voc-day-dow">${DOW[day.dow]}</span>
      <span class="voc-day-score">${day.best}</span>
    </button>`).join('');
  const lead = b.days.length ? b.days[0].dow : 0;
  const blanks = Array.from({ length: lead }, () => '<div class="voc-day blank"></div>').join('');
  return `<div class="voc-cal">
    ${DOW.map((d) => `<div class="voc-cal-dow">${d}</div>`).join('')}
    ${blanks}${cells}
  </div>`;
}

function businessBody(d, state) {
  const b = d.business;
  const p = d.financial.partnership;
  const span = `${b.span.from.getDate()} ${MONTHS[b.span.from.getMonth()].slice(0, 3)} - ${b.span.to.getDate()} ${MONTHS[b.span.to.getMonth()].slice(0, 3)}`;

  return `
  <div class="card voc-hero">
    <div class="voc-hero-copy">
      <p class="eyebrow">Business timing</p>
      <div class="voc-hero-title">Seven weeks of working moments</div>
      <p class="muted small">Every day below is scored from the actual chart of a 10:00 and 15:00 start at your place, across seven business matters. Tap any day to carry it into the Best-dates finder, where you can test the exact minute and a different location.</p>
      <div class="voc-hero-pills">
        <span class="pill green">${b.climate.green} strong days</span>
        <span class="pill amber">${b.climate.yellow} workable</span>
        <span class="pill red">${b.climate.red} thin</span>
        <span class="pill">${esc(span)}</span>
      </div>
    </div>
    <div class="voc-gauge">
      <div class="voc-gauge-n">${b.bestDays[0]?.best ?? '-'}</div>
      <div class="voc-gauge-l">best day score</div>
      <p class="voc-caveat">Judged for ${esc(state.profile.place || 'your chart place')} at ${b.judgedFor.offset >= 0 ? '+' : '-'}${Math.abs(b.judgedFor.offset)}h. Change your birth data to move the place.</p>
    </div>
  </div>

  <section class="voc-block">
    ${sectionHead('Business launch calendar', 'click a day to test it in Best dates')}
    <div class="card voc-cal-card">
      ${businessCalendar(b)}
      <p class="voc-caveat">Green - a strong chart for a beginning. Amber - workable with clean paperwork. Red - the Moon or the significators are compromised; build behind the scenes. The colour is the best of the seven matters that day, not a promise.</p>
    </div>
  </section>

  <section class="voc-block">
    ${sectionHead('Elections for each business matter', 'top days in the scan')}
    <div class="voc-role-grid">
      ${b.roles.map((r) => `<div class="voc-role">
        <div class="voc-role-top">
          <span class="voc-role-glyph">${r.glyph}</span>
          <div>
            <div class="voc-role-title">${esc(r.label)}</div>
            <div class="voc-role-sub">${esc(r.blurb)}</div>
          </div>
        </div>
        ${r.top.length ? r.top.map((t) => `<button class="voc-role-day" data-voc-election="${r.key}:${t.iso}">
          <span class="voc-role-date">${esc(t.longDate)}</span>
          <span class="voc-role-time">${String(t.hh).padStart(2, '0')}:00${t.voc ? ' | void' : ''}</span>
          <span class="voc-badge ${t.color === 'green' ? 'good' : t.color === 'yellow' ? 'mixed' : 'hold'}">${t.score}</span>
        </button>`).join('') : '<p class="small muted">No qualifying day in the scan.</p>'}
      </div>`).join('')}
    </div>
  </section>

  <section class="voc-block">
    <div class="voc-two">
      <div class="card">
        <div class="card-head"><div class="card-title">Partnership compatibility<small>how alliances are wired in your chart</small></div><span class="pill">${esc(p.rating)}</span></div>
        <div class="voc-scoreline" style="max-width:340px">${bar(p.score, p.band)}<span>${p.score}</span></div>
        ${p.lines.map((l) => `<p class="voc-mini-row">${esc(l)}.</p>`).join('')}
        <p class="voc-mini-h" style="margin-top:14px">Next clean moments to agree terms</p>
        ${p.windows.length ? p.windows.slice(0, 3).map((w) => `<div class="voc-mini-row"><b>${esc(w.dateLabel)}</b> ${esc(w.text)}</div>`).join('') : '<p class="small muted">No benefic contact to the partnership axis in the next year.</p>'}
        <p class="voc-caveat">Compatibility here means the terms and timing your chart supports - for a two-person reading, compare both charts in the chart comparison view.</p>
      </div>
      <div class="card">
        <div class="card-head"><div class="card-title">Business expansion periods<small>Jupiter and Saturn changing house</small></div></div>
        ${b.expansion.length ? b.expansion.slice(0, 6).map((e) => `<div class="voc-row">
          <span class="voc-row-date">${esc(e.dateLabel)}</span>
          <span class="voc-row-glyph">${e.bodyGlyph}</span>
          <div class="voc-row-body"><div class="voc-row-title">${esc(e.title)}</div><div class="voc-row-text">${esc(e.text)}</div></div>
          <span class="voc-row-tag ${e.tone}">${e.body === 'Jupiter' ? 'growth' : 'consolidate'}</span>
        </div>`).join('') : '<p class="small muted">No house change in the next eighteen months.</p>'}
        <p class="voc-caveat">Expansion here is the seasonal weather for the business, not a signal to spend. Saturn periods are for consolidation; Jupiter periods for opening.</p>
      </div>
    </div>
  </section>

  <section class="voc-block">
    <div class="card voc-cta-card">
      <div>
        <div class="card-title">Test a specific moment</div>
        <p class="muted small" style="margin-top:6px">The calendar scores two working moments a day. The finder builds the chart of every 20-minute slot, at any place, for any of the twenty matters.</p>
      </div>
      <button class="btn primary" data-voc-election="company-launch">Open the Best-dates finder</button>
    </div>
  </section>`;
}

/* ------------------------------------------------------------------ */
/* view                                                               */
/* ------------------------------------------------------------------ */
const SUBTABS = [
  ['financial', 'Financial'],
  ['career', 'Career'],
  ['business', 'Business'],
];

export function vocationView(state) {
  const sub = state.vocationSub || 'financial';
  const data = vocationFor(state);
  const body = sub === 'career' ? careerBody(data) : sub === 'business' ? businessBody(data, state) : financialBody(data);

  return `
  ${state.natal && state.natal.approx ? '<p class="db-caveat"><b>Birth time unknown:</b> the money houses and career angles are read from a noon chart, so the house placements below are approximate. The significators, signs and aspects are not.</p>' : ''}
  <p class="eyebrow">Financial | career | business intelligence</p>
  <h1 style="margin-bottom:8px">Money, work, and the timing of both</h1>
  <p class="muted" style="max-width:780px;margin-bottom:16px">Not a daily horoscope. Three specialised readings from your own chart: the houses and planets that carry money, the angles and significators that shape a career, and a calendar that scores the actual chart of each business moment.</p>
  <div class="voc-disclaimer">
    <b>Symbolic astrology, not financial advice.</b> Nothing here is a prediction of markets, income or investment performance, and none of it replaces an accountant, a lawyer or your own judgement. The readings describe symbolism, temperament and timing - the decisions remain yours.
  </div>
  <div class="an-tabs voc-tabs">
    ${SUBTABS.map(([k, label]) => `<button class="filter ${sub === k ? 'active' : ''}" data-voc="${k}">${label}</button>`).join('')}
  </div>
  ${body}`;
}
