import { buildDashboard, judgeDomainDay, DOMAIN_ACTIVITIES } from '../astro/dashboard.js';
import { COMPONENT_LABEL } from '../astro/forecast.js';
import { formatUtc } from '../astro/lunar.js';
import { moonDisc } from './wheel.js';
import { SIGNS, PLANETS, ordinal } from '../data/content.js';
import { dayZoneNote } from '../lib/timezone.js';
import { FEATURES, formatPrice } from '../lib/pricing.js';
import { current as entitlementsNow, unlocked } from '../lib/entitlements.js';
import { chartKey } from '../lib/chart-key.js';

const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/* A "suitable" window is a slot the electional engine rates at least this well,
   with no hard veto and a Moon that is not void of course. */
const WINDOW_DAYS = 7;

/* Matches the phone breakpoint in styles.css. jsdom (the smoke test) has no
   matchMedia, hence the guard. */
const isPhone = () => !!(typeof window !== 'undefined' && window.matchMedia
  && window.matchMedia('(max-width: 700px)').matches);
const WINDOW_MIN = 55;
const DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/* Each page builds only the sections it shows. The four pages are kept, so
   stepping Back and Forward through the pager does not recompute them. */
function dashboardFor(state, page = 0) {
  const offset = Number.isFinite(state.liveOffset) ? state.liveOffset : Number(state.profile.offset);
  const p = state.profile;
  const key = [p.date, p.time, p.lat, p.lon, p.name, p.houseSystem, offset, new Date().toDateString(),
    p.timeUnknown ? 'noon' : 'timed'].join('|');
  if (!state.dashboardPages || state.dashboardPages.key !== key) {
    state.dashboardPages = { key, pages: new Map() };
  }
  const hit = state.dashboardPages.pages.get(page);
  if (hit) return hit;
  const data = buildDashboard({
    natal: state.natal,
    sky: state.sky,
    num: state.num,
    offset,
    now: new Date(),
  }, page);
  state.dashboardPages.pages.set(page, data);
  return data;
}

/* ------------------------------------------------------------------ */
/* next suitable window per domain                                    */
/* ------------------------------------------------------------------ */
/* Judged by the electional engine, one local day per frame, so the page paints
   first and the seven scans never block it. Cached per profile per day. */
const windowsKey = (state) => [state.profile.date, state.profile.time, state.profile.lat,
  state.profile.lon, state.profile.houseSystem, new Date().toDateString()].join('|');

function recommendationWindows(state, onUpdate) {
  const key = windowsKey(state);
  if (state.recWindows && state.recWindows.key === key) return state.recWindows.data;
  if (state.recWindowsBusy) return null;

  state.recWindowsBusy = true;
  const profile = state.profile;
  const offset = Number.isFinite(state.liveOffset) ? state.liveOffset : Number(profile.offset);
  const base = new Date(Date.now() + offset * 3600000);
  const days = Array.from({ length: WINDOW_DAYS }, (_, i) => {
    const dt = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate() + i));
    return { y: dt.getUTCFullYear(), m: dt.getUTCMonth(), d: dt.getUTCDate() };
  });
  const data = {};
  const fallback = {};
  const startedAt = Date.now();
  let i = 0;

  const step = () => {
    try {
      if (i < days.length) {
        const { y, m, d } = days[i++];
        const judged = judgeDomainDay(state.natal, profile, y, m, d, offset, { after: startedAt });
        for (const [domain, row] of Object.entries(judged)) {
          if (row.passed) continue;
          const candidate = {
            iso: `${y}-${pad(m + 1)}-${pad(d)}`,
            dateLabel: new Date(Date.UTC(y, m, d, 12)).toLocaleDateString('en-GB',
              { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }),
            time: `${pad(row.hour)}:00`,
            score: Math.round(row.score),
            activity: row.activity,
            label: row.label,
          };
          const clean = !row.veto && !row.voc && row.score >= WINDOW_MIN;
          if (clean) {
            if (data[domain] === undefined) data[domain] = candidate;
          } else if (!fallback[domain] || candidate.score > fallback[domain].score) {
            fallback[domain] = candidate;
          }
        }
        setTimeout(step, 0);
        return;
      }
    } catch (e) { /* a failed scan must not leave the card spinning forever */ }
    for (const domain of Object.keys(DOMAIN_ACTIVITIES)) {
      if (data[domain] === undefined) {
        data[domain] = fallback[domain] ? { ...fallback[domain], weak: true } : null;
      }
    }
    state.recWindows = { key, data };
    state.recWindowsBusy = false;
    if (onUpdate) onUpdate();
  };
  setTimeout(step, 0);
  return null;
}

function windowRow(domain, windows, timed = true) {
  const activity = DOMAIN_ACTIVITIES[domain];
  if (!timed) {
    return `<div class="db-rec-window weak">
      <span class="db-rw-label">Next window</span>
      <span class="db-rw-text">needs a birth time - election windows turn on the exact Ascendant</span>
    </div>`;
  }
  if (!windows) {
    return `<div class="db-rec-window">
      <span class="db-rw-label">Next window</span>
      <span class="db-rw-text">checking the ephemeris...</span>
      <button class="btn ghost sm" data-voc-election="${activity}">Best dates</button>
    </div>`;
  }
  const w = windows[domain];
  if (!w) {
    return `<div class="db-rec-window">
      <span class="db-rw-label">Next window</span>
      <span class="db-rw-text">no clean day in the next ${WINDOW_DAYS} days</span>
      <button class="btn ghost sm" data-voc-election="${activity}">Best dates</button>
    </div>`;
  }
  if (w.weak) {
    return `<div class="db-rec-window weak">
      <span class="db-rw-label">Next window</span>
      <span class="db-rw-text">no strong day this week - best is <b>${esc(w.dateLabel)}</b> | ${esc(w.time)}, rated ${w.score}</span>
      <button class="btn ghost sm" data-voc-election="${activity}:${w.iso}">Best dates</button>
    </div>`;
  }
  return `<div class="db-rec-window">
    <span class="db-rw-label">Next window</span>
    <span class="db-rw-text"><b>${esc(w.dateLabel)}</b> | ${esc(w.time)} | rates ${w.score} for "${esc(w.label.toLowerCase())}"</span>
    <button class="btn ghost sm" data-voc-election="${activity}:${w.iso}">Best dates</button>
  </div>`;
}

/* ------------------------------------------------------------------ */
/* pieces                                                             */
/* ------------------------------------------------------------------ */
function scoreRing(score, color) {
  const c = 2 * Math.PI * 40;
  const off = c * (1 - score / 100);
  const col = { green: '#58c993', yellow: '#e2b455', red: '#e06f6f' }[color];
  return `<svg class="db-ring" viewBox="0 0 104 104" width="104" height="104" aria-label="Today\'s score ${score} out of 100">
    <circle class="ring-track" cx="52" cy="52" r="40" fill="none" stroke-width="4"/>
    <circle cx="52" cy="52" r="40" fill="none" stroke="${col}" stroke-width="4" stroke-linecap="round"
      stroke-dasharray="${c}" stroke-dashoffset="${off}" transform="rotate(-90 52 52)"/>
    <text class="ring-n" x="52" y="59" text-anchor="middle" font-size="30" font-family="Inter, sans-serif">${score}</text>
    <text class="ring-l" x="52" y="74" text-anchor="middle" font-size="6.5" letter-spacing="1.8" font-family="Inter,sans-serif">${color.toUpperCase()}</text>
  </svg>`;
}

const localTime = (when, offset) => new Date(when.getTime() + offset * 3600000)
  .toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'UTC' });

const localDate = (when, offset) => {
  const d = new Date(when.getTime() + offset * 3600000);
  return { day: d.getUTCDate(), month: MONTHS_SHORT[d.getUTCMonth()], dow: DOW[d.getUTCDay()] };
};

const tagClass = (tone) => (tone === 'easy' ? 'easy' : tone === 'hard' ? 'hard' : tone === 'fusion' ? 'fusion' : 'adjust');

/* ------------------------------------------------------------------ */
/* A. today                                                           */
/* ------------------------------------------------------------------ */
/* The score is a composite, and the personal-day number is one component of
   it. The summary states both halves; opening it lists every component, so the
   numerology share can be read on its own. */
function scoreBreakdown(o) {
  const c = o.moon && o.moon.components;
  if (!c) return '';
  const num = Number(c.numerology) || 0;
  const skyOnly = o.score - num;
  const rows = Object.entries(c)
    .filter(([key, v]) => key !== 'base' && Number(v) !== 0)
    .map(([key, v]) => `<div class="reason"><span class="d ${v > 0 ? 'pos' : 'neg'}">${v > 0 ? '+' : ''}${Number(v).toFixed(1)}</span><span>${esc(COMPONENT_LABEL[key] || key)}</span></div>`)
    .join('');
  return `<details class="db-breakdown">
          <summary>Composite score ${o.score} = sky ${skyOnly} + personal number ${num > 0 ? '+' : ''}${num.toFixed(1)}</summary>
          ${rows || '<div class="reason"><span class="d zero">0</span><span>No component moved this day.</span></div>'}
          <p class="tiny muted">The score starts at ${c.base} and adds each component. Numerology is the personal-day tone at a small weight; the sky components carry the rest.</p>
        </details>`;
}

function overviewSection(d) {
  const o = d.overview;
  const m = o.moon;
  const ingress = m.ingress
    ? `enters ${SIGNS[m.ingress.sign].name} ${localDate(m.ingress.time, d.offset).day} ${localDate(m.ingress.time, d.offset).month}, ${localTime(m.ingress.time, d.offset)}`
    : 'no sign change nearby';

  return `
  <section class="db-hero card">
    <div class="db-score-side">
      <div class="db-score-row">
        ${scoreRing(o.score, o.color)}
        <div>
          <div class="db-color ${o.color}">${esc(o.label)}</div>
          <div class="db-color-sub">${esc(o.sub)}</div>
          <div class="db-pills">
            <span class="pill">${Math.round(m.illum * 100)}% lit</span>
            ${m.voc ? '<span class="pill red">Void of course</span>' : '<span class="pill green">Not void of course</span>'}
            ${o.retro.length ? `<span class="pill violet">${o.retro.length} retrograde</span>` : '<span class="pill">All direct</span>'}
          </div>
        </div>
      </div>
      <div class="db-evidence">
        ${(o.reasons || []).slice(0, 3).map((r) => `<div class="reason">
          <span class="d ${r.delta > 0.2 ? 'pos' : r.delta < -0.2 ? 'neg' : 'zero'}">${r.delta > 0 ? '+' : ''}${Number(r.delta).toFixed(1)}</span>
          <span>${esc(r.text)}</span>
        </div>`).join('')}
        ${scoreBreakdown(o)}
      </div>
      <div class="db-dodont">
        <span class="chip gold">Do: ${esc(o.do[0] || 'Proceed deliberately')}</span>
        <span class="chip">Avoid: ${esc(o.dont[0] || 'Forcing an outcome')}</span>
      </div>
    </div>

    <div class="db-facts">
      <div class="db-fact db-fact-wide">
        <div class="db-fact-k">Strongest influence</div>
        <div class="db-fact-v">${esc(o.strongest.label)}</div>
        <div class="db-fact-n">${esc(o.strongest.text)}</div>
      </div>
      <div class="db-fact db-fact-moon">
        <div class="db-moon-disc">${moonDisc(m.angle, m.illum)}</div>
        <div>
          <div class="db-fact-k">The Moon</div>
          <div class="db-fact-v">${esc(m.phase)} in ${esc(m.signName)}</div>
          <div class="db-fact-n">${m.house ? `${ordinal(m.house)} house - ${esc(m.houseTheme)}. ` : ''}${esc(m.waxing ? 'Waxing: build.' : 'Waning: release.')} ${esc(cap(ingress))}.</div>
          <div class="db-fact-n">${m.nextQuarter ? `Next exact phase ${esc(m.nextQuarter.name)} ${esc(formatUtc(m.nextQuarter.at))}. ` : ''}${m.ingress ? `Ingress ${esc(formatUtc(m.ingress.time))}.` : ''}</div>
        </div>
      </div>
      <div class="db-fact db-fact-wide">
        <div class="db-fact-k">Retrograde now</div>
        <div class="db-fact-v">${o.retro.length ? o.retro.map((r) => `${r.glyph} ${esc(r.body)}`).join(' | ') : 'Nothing retrograde'}</div>
        <div class="db-fact-n">${o.retro.length
          ? o.retro.map((r) => `${esc(r.body)} ${r.deg} ${esc(r.sign)}`).join(' | ') + '. Review the departments these planets rule; do not launch what cannot be revised.'
          : 'All planets direct - momentum is available and agreements hold.'}</div>
      </div>
    </div>
  </section>

  <div class="card db-aspects">
    <div class="card-head">
      <div class="card-title">Important aspects right now<small>sky to sky, and sky to you</small></div>
      <button class="btn ghost sm" data-view="analysis">Full analysis</button>
    </div>
    ${(o.aspects || []).length ? (o.aspects || []).map((a) => `<div class="transit-row">
      <span>${esc(a.label)}</span>
      <span class="tag ${tagClass(a.tone)}">${a.scope === 'sky' ? 'sky' : 'you'}</span>
      <span class="orb">${a.orb.toFixed(1)}°</span>
    </div>`).join('') : '<p class="small muted">No major aspect is exact enough to shape the day.</p>'}
  </div>`;
}

/* ------------------------------------------------------------------ */
/* B. alerts                                                          */
/* ------------------------------------------------------------------ */
function alertsSection(d) {
  const a = d.alerts;
  /* Urgency lives in the sentence only: no timer, no badge, no pulse. The
     nearest exact hit inside a week leads; a station inside two weeks follows. */
  const nextHit = (a.exact || []).find((e) => e.daysAhead <= 7);
  const nextStation = (a.stations || []).find((s) => s.daysAhead <= 14);
  const when = (d) => (d === 0 ? 'today' : d === 1 ? 'tomorrow' : `in ${d} days`);
  const VERB = { conjunction: 'conjuncts', sextile: 'sextiles', square: 'squares', trine: 'trines', opposition: 'opposes' };
  const verb = (name) => VERB[name] || `${name}s`;
  const urgency = nextHit
    ? `<p class="db-urgency"><b>${esc(nextHit.body)}</b> ${esc(verb(String(nextHit.aspect.name).toLowerCase()))} your ${esc(nextHit.natalPoint)} ${when(nextHit.daysAhead)}.</p>`
    : nextStation
      ? `<p class="db-urgency"><b>${esc(nextStation.body)}</b> ${nextStation.toRetro ? 'stations retrograde' : 'turns direct again'} ${when(nextStation.daysAhead)}.</p>`
      : '';
  const transitRows = a.active.length
          ? a.active.map((h) => `<div class="transit-row">
        <span class="db-glyph">${PLANETS[h.transit]?.glyph || ''}</span>
        <span>${esc(h.transit)} ${esc(h.aspect.name.toLowerCase())} your ${esc(h.natalPoint)}
          <span class="db-orb-end">${h.ends ? `orb closes ${esc(h.ends.date)} | ${esc(h.ends.when)}` : 'orb runs beyond the search window'}</span>
        </span>
        <span class="tag ${tagClass(h.aspect.tone)}">${esc(h.phase)}</span>
        <span class="orb">${h.orb.toFixed(1)}°</span>
      </div>`).join('')
    : '<p class="small muted">No transiting planet is within orb of a major natal point. A quiet sky.</p>';

  const exactRows = a.exact.length
    ? a.exact.map((e) => {
      const dt = localDate(e.when, d.offset);
      return `<div class="transit-row">
        <span class="db-when">${dt.day} ${dt.month}</span>
        <span>${esc(e.body)} ${esc(e.aspect.name)} your ${esc(e.natalPoint)}</span>
        <span class="tag ${tagClass(e.aspect.tone)}">${e.daysAhead === 0 ? 'today' : `in ${e.daysAhead}d`}</span>
      </div>`;
    }).join('')
    : '<p class="small muted">No exact major aspect to your chart in the next six weeks.</p>';

  const stationRows = a.stations.length
    ? a.stations.map((s) => {
      const dt = localDate(s.when, d.offset);
      return `<div class="transit-row">
        <span class="db-when">${dt.day} ${dt.month}</span>
        <span>${esc(s.body)} stations ${s.toRetro ? 'retrograde' : 'direct'} at ${esc(SIGNS[s.sign].name)}</span>
        <span class="tag ${s.toRetro ? 'hard' : 'easy'}">${s.daysAhead === 0 ? 'today' : `${s.daysAhead}d`}</span>
      </div>`;
    }).join('')
    : '<p class="small muted">No station in the next six weeks.</p>';

  const houseRows = a.houses.length === 0
    ? '<p class="small muted">House activations need a birth time; the transits, aspects and stations above do not.</p>'
    : a.houses.map((h) => `<div class="db-house-row">
      <span class="db-glyph">${PLANETS[h.body]?.glyph || ''}</span>
      <div>
        <div class="db-house-title">${esc(h.body)} in your ${ordinal(h.house)} house</div>
        <div class="db-house-note">${esc(cap(h.theme))}.${h.slow ? ' A slow transit, measured in months.' : ''}${h.next ? ` Enters the ${ordinal(h.next.house)} house in ${h.next.daysAhead} day${h.next.daysAhead === 1 ? '' : 's'}.` : ''}</div>
      </div>
    </div>`).join('');

  return `
  <section class="db-block">
    <div class="db-sec-head">
      <h2>Personal transit alerts</h2>
      <span class="db-sec-note">the sky against your natal chart</span>
    </div>
    ${urgency}
    <div class="db-grid-2">
      <div class="card">
        <div class="card-head"><div class="card-title">Active transits<small>within tight orb right now</small></div><span class="pill">${a.active.length}</span></div>
        ${transitRows}
      </div>
      <div class="card">
        <div class="card-head"><div class="card-title">Upcoming exact aspects<small>next six weeks</small></div><span class="pill">${a.exact.length}</span></div>
        ${exactRows}
      </div>
      <div class="card">
        <div class="card-head"><div class="card-title">Approaching stations<small>where the sky turns</small></div><span class="pill">${a.stations.length}</span></div>
        ${stationRows}
      </div>
      <div class="card">
        <div class="card-head"><div class="card-title">House activations<small>which life department is lit</small></div></div>
        ${houseRows}
      </div>
    </div>
  </section>`;
}

/* ------------------------------------------------------------------ */
/* C. recommendations                                                 */
/* ------------------------------------------------------------------ */
function recommendationsSection(d, windows) {
  /* On a phone the seven cards stack, and their Do/Avoid blocks alone made this
     page half again as tall as the others. The blocks fold into a disclosure
     there; on wider screens they stay open and the summary is hidden. */
  const open = isPhone() ? '' : ' open';
  const cards = d.recommendations.map((r) => `
    <div class="db-rec ${r.band}">
      <div class="db-rec-top">
        <span class="db-rec-glyph">${r.glyph}</span>
        <div class="db-rec-titles">
          <div class="db-rec-title">${esc(r.title)}</div>
          <div class="db-rec-house">${r.house ? `${ordinal(r.house)} house | ${esc(r.houseTheme)}` : 'houses need a birth time'}</div>
        </div>
        <span class="db-rec-badge">${esc(r.rating)}</span>
      </div>
      <div class="db-scorebar"><span style="width:${r.score}%"></span></div>
      <p class="db-rec-why">${esc(cap(r.summary))}</p>
      <details class="db-rec-more"${open}>
        <summary>Do, avoid and next window</summary>
        <div class="db-rec-lists">
          <div class="db-rec-do"><span>Do</span><ul>${r.do.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>
          <div class="db-rec-avoid"><span>Avoid</span><ul>${r.avoid.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>
        </div>
        ${windowRow(r.key, windows, !d.approx)}
      </details>
    </div>`).join('');

  return `
  <section class="db-block">
    <div class="db-sec-head">
      <h2>Personal recommendations</h2>
      <span class="db-sec-note">judged from each significator, your own houses and the sky today</span>
    </div>
    <div class="db-recs">${cards}</div>
  </section>`;
}

/* ------------------------------------------------------------------ */
/* D. coming events                                                   */
/* ------------------------------------------------------------------ */
function eventRow(e, offset, compact = false) {
  const dt = localDate(e.when, offset);
  return `<div class="db-ev-row">
    <div class="db-ev-date"><b>${dt.day}</b><span>${dt.month}</span></div>
    <div class="db-ev-medal ${e.kind}">${e.glyph || ''}</div>
    <div>
      <div class="db-ev-title">${esc(e.label)}</div>
      <div class="db-ev-note">${esc(compact ? `${dt.dow} | ${localTime(e.when, offset)}` : (e.detail || `${dt.dow} | ${localTime(e.when, offset)}`))}</div>
    </div>
  </div>`;
}

/* `part` lets the two halves sit on different pages so no page runs long. */
function eventsSection(d, part = 'all') {
  const { seven, thirty, all } = d.events;
  const rest = thirty.slice(seven.length);
  const sevenCard = `<div class="card">
        <div class="card-head"><div class="card-title">Next seven days<small>what is actually imminent</small></div><span class="pill">${seven.length}</span></div>
        ${seven.length ? seven.map((e) => eventRow(e, d.offset)).join('') : '<p class="small muted">Nothing exact lands this week - a stretch of ordinary days.</p>'}
      </div>`;
  const thirtyCard = `<div class="card">
        <div class="card-head"><div class="card-title">Next thirty days<small>the shape of the month</small></div><span class="pill">${thirty.length}</span></div>
        ${rest.length ? rest.slice(0, 10).map((e) => eventRow(e, d.offset, true)).join('') : '<p class="small muted">Nothing else exact in the rest of the month.</p>'}
        ${all.length > seven.length + 10 ? `<p class="tiny muted" style="margin-top:10px">${all.length - seven.length - 10} more events before the month turns.</p>` : ''}
      </div>`;
  const more = '<button class="btn ghost sm" data-view="events">The next twelve months</button>';
  if (part === 'seven') {
    return `
  <section class="db-block">
    <div class="db-sec-head">
      <h2>The week ahead</h2>
      ${more}
    </div>
    <div class="db-grid-1">${sevenCard}</div>
  </section>`;
  }
  if (part === 'thirty') {
    return `
  <section class="db-block">
    <div class="db-sec-head">
      <h2>The month ahead</h2>
      ${more}
    </div>
    <div class="db-grid-1">${thirtyCard}</div>
  </section>`;
  }
  return `
  <section class="db-block">
    <div class="db-sec-head">
      <h2>Upcoming sky events</h2>
      ${more}
    </div>
    <div class="db-grid-2">
      ${sevenCard}
      ${thirtyCard}
    </div>
  </section>`;
}

/* ------------------------------------------------------------------ */
/* E. personal cycle                                                  */
/* ------------------------------------------------------------------ */
function nineYearCard(c) {
  const nums = [
    ['Personal year', c.personalYear, c.year.title],
    ['Personal month', c.personalMonth, c.month.title],
    ['Personal day', c.personalDay, c.day.title],
  ];
  return `<div class="card">
        <div class="card-head"><div class="card-title">The nine-year cycle<small>year ${c.cycleYear} of 9</small></div><span class="pill gold">${c.year.title}</span></div>
        <div class="db-cycle-nums">
          ${nums.map(([label, n, title]) => `<div class="db-cycle-num">
            <div class="n">${n}</div>
            <div class="t">${label}</div>
            <div class="s">${esc(title)}</div>
          </div>`).join('')}
        </div>
        <div class="db-nine">
          ${c.nine.map((y) => `<div class="db-nine-cell ${y.active ? 'active' : ''}" title="${esc(y.text)}">
            <b>${y.year}</b><span>${esc(y.text.split('-')[1] ? y.text.split('-')[1].trim().split('.')[0] : '')}</span>
          </div>`).join('')}
        </div>
        <div class="db-cycle-meter" role="img" aria-label="Nine-year cycle year ${c.cycleYear} of 9"><span style="width:${(Math.max(0, Math.min(1, c.nineProgress || 0)) * 100).toFixed(1)}%"></span></div>
        <div class="db-cycle-next">Year ${c.cycleYear} of 9 | the personal year turns ${esc(c.nineTurn?.date || '')} (${esc(c.nineTurn?.when || '')})</div>
        <p class="db-cycle-line">${esc(c.cycleLine)}</p>
        <p class="small muted" style="margin-top:8px">Personal day ${c.personalDay} - ${esc(c.day.essence)} ${esc(cap(c.day.do[0]))}.</p>
      </div>`;
}

function longCyclesCard(c) {
  return `<div class="card">
        <div class="card-head"><div class="card-title">Astrological cycles<small>age ${c.age} | the long clocks</small></div></div>
        ${c.rows.map((r) => `<div class="db-cycle-row ${r.active ? 'active' : ''}">
          <div class="db-cycle-head"><span>${esc(r.label)}</span><b>${esc(r.headline)}</b></div>
          <div class="db-cycle-meter" role="img" aria-label="${esc(r.label)} ${Math.round(Math.max(0, Math.min(1, r.progress || 0)) * 100)} per cent complete"><span style="width:${(Math.max(0, Math.min(1, r.progress || 0)) * 100).toFixed(1)}%"></span></div>
          <div class="db-cycle-next">${esc(r.next)}</div>
          <p>${esc(r.detail)}</p>
        </div>`).join('')}
      </div>`;
}

function cycleSection(d, part = 'all') {
  const c = d.cycles;
  if (part === 'nine') {
    return `
  <section class="db-block">
    <div class="db-sec-head">
      <h2>Personal numbers</h2>
      <span class="db-sec-note">your year, month and day</span>
    </div>
    <div class="db-grid-1">${nineYearCard(c)}</div>
  </section>`;
  }
  if (part === 'long') {
    return `
  <section class="db-block">
    <div class="db-sec-head">
      <h2>Astrological cycles</h2>
      <span class="db-sec-note">age ${c.age} | the long clocks</span>
    </div>
    <div class="db-grid-1">${longCyclesCard(c)}</div>
  </section>`;
  }
  return `
  <section class="db-block">
    <div class="db-sec-head">
      <h2>Personal cycle</h2>
      <span class="db-sec-note">your numbers and your longer arcs</span>
    </div>
    <div class="db-grid-2">
      ${nineYearCard(c)}
      ${longCyclesCard(c)}
    </div>
  </section>`;
}

/* ------------------------------------------------------------------ */
/* view                                                               */
/* ------------------------------------------------------------------ */
/* The dashboard is the landing page, so it is paged rather than one long scroll:
   one theme per page, with the pager pinned above the content. */
/* Each page has a slug, so `#transits` links and refreshes land on it. */
export const PAGES = [
  { slug: 'today', label: 'Today', note: 'the colour of the day and your own numbers' },
  { slug: 'transits', label: 'Transits', note: 'the sky against your chart, and the week ahead' },
  { slug: 'guidance', label: 'Guidance', note: 'what each life area should do, and when' },
  { slug: 'timing', label: 'Timing', note: 'the month ahead and the clocks you are inside' },
];

function pager(page) {
  const last = PAGES.length - 1;
  const step = (i, label) => (i < 0 || i > last
    ? `<span class="btn ghost sm is-off" aria-disabled="true">${label}</span>`
    : `<a class="btn ghost sm" href="#${PAGES[i].slug}" data-dbpage="${i}">${label}</a>`);
  return `<nav class="db-pager" aria-label="Dashboard pages">
    <div class="db-pager-tabs">
      ${PAGES.map((p, i) => `<a class="db-page ${i === page ? 'active' : ''}" href="#${p.slug}" data-dbpage="${i}"${i === page ? ' aria-current="page"' : ''}>
        <span class="db-page-n">${pad(i + 1)}</span>${p.label}
      </a>`).join('')}
    </div>
    <div class="db-pager-meta">
      <span class="db-page-note">${esc(PAGES[page].note)}</span>
      <div class="db-pager-nav">
        ${step(page - 1, 'Previous')}
        <span class="db-page-count">${page + 1} / ${PAGES.length}</span>
        ${step(page + 1, 'Next')}
      </div>
    </div>
  </nav>`;
}

function riskPromoCard(state) {
  const ent = entitlementsNow();
  const price = ent?.prices?.risk?.label || formatPrice(FEATURES.risk.amount);
  const key = chartKey(state.profile);
  const owned = unlocked('risk', key);
  return `<div class="card risk-promo" style="margin-top:14px">
    <div class="card-head">
      <div class="card-title">Risk calendar<small>month of days and hours at risk</small></div>
      <span class="pill gold">${esc(price)}</span>
    </div>
    <p class="small muted" style="margin:6px 0 10px">A month ranked for investment, lottery and lotto, casino play and sports bets, judged at your own place. One-time unlock; the rest of the app stays free.</p>
    <button class="btn ${owned ? 'ghost' : 'primary'} sm" data-view="risk">${owned ? 'Open risk calendar' : 'See the risk calendar'}</button>
  </div>`;
}

export function dashboardView(state, { onUpdate } = {}) {
  const page = Math.max(0, Math.min(3, Number(state.dbPage) || 0));
  const d = dashboardFor(state, page);
  // The seven-day scan behind the window rows is only shown on Guidance, so it
  // starts when that page opens rather than on every dashboard paint.
  const windows = page === 2 && !state.profile.timeUnknown ? recommendationWindows(state, onUpdate) : null;
  const name = state.profile.name ? state.profile.name.split(' ')[0] : 'you';
  const caveat = `<p class="db-caveat">Everything in this dashboard is computed from the ephemeris for ${esc(state.profile.place || 'your place')} on ${esc(d.dateLabel.toLowerCase())}: the Moon\'s sign, phase and void-of-course hours; every transiting planet\'s contact with your natal points; the house each planet is crossing; and your personal numbers. A colour is a summary, not a command - the detailed readings live in the Calendar, Analysis and Best dates pages.${state.profile.timeUnknown ? ' <b>Birth time unknown:</b> this chart is cast for noon, so the Ascendant, the houses and the void-of-course share are approximate and left out of the scores.' : ''}</p>`;
  /* The landing page carries its own short version of the caveat, because that
     is where the Moon's house and the day's score are read first. */
  const noonNote = state.profile.timeUnknown
    ? '<p class="db-caveat"><b>Birth time unknown:</b> this chart is cast for 12:00 local. Signs, aspects and the calendar are exact; the Ascendant, the houses, the Moon\'s house and the void-of-course share are approximate and left out of the scores.</p>'
    : '';
  /* A first visit can cancel the birth form and land here on the demo chart,
     where the day then reads as if it were the reader's own. Label it and
     offer the form again. */
  const sampleNote = state.profile.sample
    ? '<button type="button" class="sample-flag sample-flag-btn" data-open-birth>Sample chart - add your birth data</button>'
    : '';
  const bodies = [
    () => overviewSection(d) + riskPromoCard(state) + cycleSection(d, 'nine') + noonNote,
    () => alertsSection(d) + eventsSection(d, 'seven'),
    () => recommendationsSection(d, windows) + caveat,
    () => eventsSection(d, 'thirty') + cycleSection(d, 'long'),
  ];

  return `
  <div class="db-head">
    <div>
      <p class="eyebrow">Today | ${esc(d.dateLabel)}</p>
      ${sampleNote}
      <h1>Today, ${esc(cap(name))}</h1>
      <p class="muted db-lead">Today\'s colour, the strongest influence on your chart, what is coming, and what each part of your life should do about it.</p>
      <p class="db-zone tiny muted">${esc(dayZoneNote(state.dayZone))}</p>
    </div>
    <div class="db-head-actions">
      <button class="btn ghost sm" data-view="calendar">Calendar</button>
      <button class="btn ghost sm" data-view="election">Best dates</button>
    </div>
  </div>

  ${pager(page)}

  ${bodies[page]()}`;
}
