import { state } from '../state.js';
import * as F from '../astro/forecast.js';
import { SIGNS, PLANETS, ordinal } from '../data/content.js';
import { dayZoneNote } from '../lib/timezone.js';
import {
  esc, pad, fmtOffset, degOf, localNow,
} from '../lib/format.js';
import { monthFor } from '../lib/month.js';
import { dayOffsetFor } from '../lib/day.js';
import { getRender } from '../lib/render-registry.js';
import { journalCard } from './journal.js';
import { subscribeCard } from './subscribe.js';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function getMonth() {
  if (state.month) return state.month;
  const { y, m } = state.cursor;
  state.busy = true;
  state.month = monthFor(state.profile, state.natal, state.num, y, m);
  state.busy = false;
  return state.month;
}

function scoreRing(score, color) {
  const c = 2 * Math.PI * 34;
  const off = c * (1 - score / 100);
  const col = { green: '#58c993', yellow: '#e2b455', red: '#e06f6f' }[color];
  return `<svg class="score-ring" width="96" height="96" viewBox="0 0 96 96" aria-hidden="true">
    <circle class="ring-track" cx="48" cy="48" r="34" fill="none" stroke-width="4"/>
    <circle cx="48" cy="48" r="34" fill="none" stroke="${col}" stroke-width="4" stroke-linecap="round"
      stroke-dasharray="${c}" stroke-dashoffset="${off}" transform="rotate(-90 48 48)"/>
    <text class="ring-n" x="48" y="54" text-anchor="middle" font-size="25" font-family="Inter, sans-serif">${score}</text>
    <text class="ring-l" x="48" y="69" text-anchor="middle" font-size="6.5" letter-spacing="1.6" font-family="Inter,sans-serif">${color.toUpperCase()}</text>
  </svg>`;
}

function dayCell(day, iso, selected, todayIso, isCurrentMonth) {
  const cls = ['day', day.color];
  if (!isCurrentMonth) cls.push('out');
  if (iso === selected) cls.push('selected');
  if (iso === todayIso) cls.push('today');
  const badges = [];
  for (const b of day.badges.filter((x) => !x.label.startsWith('Moon enters')).slice(0, 2)) badges.push(`<span style="color:var(--amber)" title="${esc(b.label)}">${b.glyph}</span>`);
  if (day.eclipse) badges.push(`<span class="eclipse-mark" title="${esc(day.eclipse.label)}"></span>`);
  const retroShort = day.retro.filter((r) => ['Mercury', 'Venus', 'Mars'].includes(r)).map((r) => r.slice(0, 3));
  if (retroShort.length) badges.push(`<span title="${retroShort.join(', ')} retrograde" style="color:var(--gold-soft)">Rx</span>`);
  const marked = state.journal[iso];
  if (marked) cls.push('journaled');
  const isToday = iso === todayIso;
  return `<button class="${cls.join(' ')}" data-iso="${iso}" ${isCurrentMonth ? '' : 'disabled'}${isToday ? ' aria-current="date"' : ''} aria-label="${day.date.getDate()} ${MONTHS[day.date.getMonth()]}${isToday ? ', today' : ''}: ${day.score} out of 100, ${day.label}${marked ? ', marked in the journal' : ''}" ${marked && !isToday ? `title="marked in the journal: ${marked.verdict === 'played' ? 'played out' : 'did not play out'}"` : ''}>
    <span class="dhead">
      <span class="num">${day.date.getDate()}</span>
      <span class="moon" style="color:var(--el-${SIGNS[day.moon.sign].element})" title="Moon in ${SIGNS[day.moon.sign].name}">${SIGNS[day.moon.sign].glyph}</span>
    </span>
    <span class="dmid">
      <span class="score">${day.score}</span>
      <span class="state">${day.label}</span>
    </span>
    <span class="badges">${badges.join('')}${isToday ? '<span class="today-tag">Today</span>' : ''}</span>
    <span class="tops"></span>
  </button>`;
}

function renderDayDetail(day) {
  const hits = day.hits || [];
  const num = day.numerology;
  return `<div class="day-detail">
    <div>
      <div class="card">
        <div class="score-hero">
          ${scoreRing(day.score, day.color)}
          <div>
            <div class="hero-label">${DOW[day.date.getDay()]}, ${day.date.getDate()} ${MONTHS[day.date.getMonth()]}</div>
            <div class="hero-sub">${day.label} - ${day.sub}</div>
            <p class="tiny muted" style="margin-top:6px">Day values are for 12:00 local time on this date. They can differ from the current sky at the top of the page.</p>
            <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:10px">
              <span class="pill">${SIGNS[day.moon.sign].glyph} Moon ${SIGNS[day.moon.sign].name} ${day.moon.deg.deg}°</span>
              <span class="pill">${ordinal(day.moon.house)} house</span>
              <span class="pill">${day.moon.phase}</span>
              <span class="pill">${Math.round(day.moon.illum * 100)}% lit at local noon</span>
              ${day.moon.vocPct > 0.05 ? `<span class="pill red">Void ${Math.round(day.moon.vocPct * 100)}%</span>` : ''}
            </div>
          </div>
        </div>
        <div style="margin-top:18px">
          ${day.reasons.map((r) => `<div class="reason">
            <span class="d ${r.delta > 0.2 ? 'pos' : r.delta < -0.2 ? 'neg' : 'zero'}">${r.delta > 0 ? '+' : ''}${r.delta.toFixed(1)}</span>
            <span>${esc(r.text)}</span>
          </div>`).join('')}
        </div>
        ${day.eclipse ? `<div class="notice" style="margin-top:16px">${day.eclipse.kind === 'solar' ? '☉' : '☾'} ${esc(day.eclipse.label)} at ${SIGNS[day.eclipse.sign].name} - a fated reset. Keep the day light and do not force an outcome.</div>` : ''}
        <div class="day-test">
          <button class="btn ghost sm" data-test-day="${day.iso}">Test ${day.date.getDate()} ${MONTHS_SHORT[day.date.getMonth()]} in Best dates</button>
          <span class="tiny muted">The colour ranks the whole day. The finder builds the chart of each moment inside it.</span>
        </div>
      </div>
      <div class="dodont" style="margin-top:14px">
        <div class="dd do">
          <h4>Do</h4>
          <ul>${day.do.map((d) => `<li>${esc(d)}</li>`).join('')}</ul>
        </div>
        <div class="dd dont">
          <h4>Don\\'t</h4>
          <ul>${day.dont.map((d) => `<li>${esc(d)}</li>`).join('')}</ul>
        </div>
      </div>
    </div>

    <div>
      ${journalCard(day, state.journal[day.iso], day.iso <= F.isoDay(localNow(dayOffsetFor(state.profile, state.sky?.computedAt || state.now), state.sky?.computedAt || state.now)))}

      <div class="card" style="margin-top:14px">
        <div class="card-head"><div class="card-title">Personal transits<small>sky to your natal chart</small></div></div>
        ${hits.length ? hits.map((h) => `<div class="transit-row">
          <span>${PLANETS[h.transit]?.glyph ?? ''} ${h.transit} ${h.aspect.name.toLowerCase()} ${h.natalPoint}</span>
          <span class="tag ${h.aspect.tone}">${h.aspect.tone}</span>
          <span class="orb">${h.orb.toFixed(1)}°</span>
        </div>`).join('') : '<p class="small muted">No major contacts in tight orb - a quiet sky.</p>'}
      </div>

      <div class="card" style="margin-top:14px">
        <div class="card-head"><div class="card-title">Sky of the day<small>transiting aspects</small></div></div>
        ${(day.skyNotes || []).map((n) => `<div class="transit-row">
          <span>${esc(n.label)}</span><span class="tag ${n.tone}">${n.tone}</span><span class="orb">${n.orb.toFixed(1)}°</span>
        </div>`).join('') || '<p class="small muted">No major aspect is exact today.</p>'}
        ${num ? `<p class="small muted" style="margin-top:14px;padding-top:12px;border-top:1px solid var(--line-soft)">Personal day <b style="color:var(--gold-soft)">${num.personalDay}</b> - ${num.meaning.title}. ${num.meaning.essence}</p>` : ''}
      </div>
    </div>
  </div>`;
}

/** One all-day VEVENT per scored day, for importing into any calendar app. */
export function monthIcs(year, month, days) {
  const pad2 = (n) => String(n).padStart(2, '0');
  const clean = (s) => String(s ?? '').replace(/[\\,;]/g, (c) => `\\${c}`).replace(/\r?\n/g, ' ');
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Cosmoryth//Cosmic calendar//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:Cosmoryth ${MONTHS[month]} ${year}`,
  ];
  for (const d of days) {
    const ymd = `${d.date.getFullYear()}${pad2(d.date.getMonth() + 1)}${pad2(d.date.getDate())}`;
    const next = new Date(d.date.getFullYear(), d.date.getMonth(), d.date.getDate() + 1);
    const nextYmd = `${next.getFullYear()}${pad2(next.getMonth() + 1)}${pad2(next.getDate())}`;
    const why = (d.reasons || []).slice(0, 2).map((r) => r.text).join(' ');
    lines.push(
      'BEGIN:VEVENT',
      `UID:${ymd}-${d.score}@cosmoryth.freebuff.site`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${ymd}`,
      `DTEND;VALUE=DATE:${nextYmd}`,
      `SUMMARY:${clean(`Cosmoryth: ${d.label} (${d.score}/100)${d.eclipse ? `, ${d.eclipse.label}` : ''}`)}`,
      `DESCRIPTION:${clean(why || 'Day score from the Cosmoryth calendar.')}`,
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return `${lines.join('\r\n')}\r\n`;
}

export function renderCalendar() {
  const profile = state.profile;
  const { y, m } = state.cursor;
  const month = getMonth();
  const days = month.days;
  const nowAt = state.sky?.computedAt || state.now || new Date();
  const offset = dayOffsetFor(profile, nowAt);
  const firstDow = new Date(y, m, 1).getDay();
  const todayIso = F.isoDay(localNow(offset, nowAt));
  if (!state.selectedIso || !state.selectedIso.startsWith(`${y}-${pad(m + 1)}`)) {
    state.selectedIso = days[Math.min(localNow(offset, nowAt).getDate() - 1, days.length - 1)].iso;
    if (!(`${y}-${pad(m + 1)}` === todayIso.slice(0, 7))) state.selectedIso = days[0].iso;
  }
  const selected = days.find((d) => d.iso === state.selectedIso) || days[0];
  const counts = { green: 0, yellow: 0, red: 0 };
  days.forEach((d) => counts[d.color]++);
  const best = days.slice().sort((a, b) => b.score - a.score)[0];
  const worst = days.slice().sort((a, b) => a.score - b.score)[0];
  if (!state.events) {
    setTimeout(() => {
      import('./events.js').then((m) => {
        m.getEvents();
        const r = getRender();
        if (r && state.view === 'calendar') r({ scroll: false });
      }).catch(() => {});
    }, 80);
  }
  const monthEvents = (state.events || []).filter((e) => {
    const l = new Date(e.when.getTime() + offset * 3600000);
    return l.getMonth() === m && l.getFullYear() === y;
  });
  const cells = [];
  for (let i = 0; i < firstDow; i++) cells.push(`<div class="day blank" aria-hidden="true"></div>`);
  for (const d of days) cells.push(dayCell(d, d.iso, state.selectedIso, todayIso, true));
  while (cells.length % 7 !== 0) cells.push(`<div class="day blank" aria-hidden="true"></div>`);

  const birthYear = Number(String(profile.date || '').slice(0, 4));
  const yearList = new Set(Array.from({ length: 11 }, (_, i) => y - 5 + i));
  if (Number.isFinite(birthYear) && birthYear > 0) yearList.add(birthYear);
  const years = [...yearList].sort((a, b) => a - b);
  const monthOptions = MONTHS.map((name, i) => `<option value="${i}" ${i === m ? 'selected' : ''}>${name}</option>`).join('');
  const yearOptions = years.map((v) => `<option value="${v}" ${v === y ? 'selected' : ''}>${v}</option>`).join('');

  return `
  <p class="eyebrow">Cosmic calendar</p>
  <div class="cal-toolbar">
    <div class="cal-month">
      <label class="sr-only" for="cal-month">Month</label>
      <select id="cal-month" class="cal-pick" data-cal-month aria-label="Month">${monthOptions}</select>
      <label class="sr-only" for="cal-year">Year</label>
      <select id="cal-year" class="cal-pick" data-cal-year aria-label="Year">${yearOptions}</select>
    </div>
    <div class="nav-btns">
      <button class="icon-btn" data-action="prev" aria-label="Previous month"><</button>
      <button class="icon-btn" data-action="next" aria-label="Next month">></button>
      <button class="btn ghost sm" data-action="today" style="height:36px">Today</button>
      <button class="btn ghost sm" data-action="ics" style="height:36px">Download .ics</button>
    </div>
    <div class="legend">
      <span class="li"><i class="dot green"></i> Favorable ${counts.green}</span>
      <span class="li"><i class="dot amber"></i> Mixed ${counts.yellow}</span>
      <span class="li"><i class="dot red"></i> Challenging ${counts.red}</span>
    </div>
  </div>

  <div class="card" style="padding:16px">
    <div class="cal-grid" role="grid" aria-label="${MONTHS[m]} ${y} day scores">
      ${DOW.map((d) => `<div class="dow">${d.slice(0, 3)}</div>`).join('')}
      ${cells.join('')}
    </div>
    <p class="tiny muted" style="margin:12px 4px 0;line-height:1.7;max-width:980px"><b>Thresholds:</b> each day is scored from 0 to 100. Favorable is 56 or more. Mixed is 34 to 55. Challenging is below 34. The month colour also ranks the day against the rest of the month and blends the absolute sky weight: transits to your natal chart, lunar phase, sign and house, void-of-course hours, retrogrades, eclipses and your personal-day number. A day near a boundary can therefore sit in the next band. Favorable - attempt, ask, sign. Mixed - thin veil, proceed carefully. Challenging - protect and withhold.</p>
    <p class="tiny muted" style="margin:8px 4px 0;max-width:980px"><b>Today</b> is marked with a tag and a dot on its date and carries aria-current. Use the arrow keys to move between days: Left and Right for one day, Up and Down for one week, Home and End for the first and last day of the row. Enter selects the focused day.</p>
    <p class="cal-zone tiny muted">${esc(dayZoneNote(state.dayZone))}</p>
  </div>

  <div class="grid cols-3" style="margin-top:18px">
    <div class="card tight">
      <div class="tiny muted" style="letter-spacing:.18em;text-transform:uppercase">Best window</div>
      <div style="font-family:var(--serif);font-size:20px;margin-top:6px">${best.date.getDate()} ${MONTHS_SHORT[m]} | ${best.score}</div>
      <div class="small muted" style="margin-top:4px">${SIGNS[best.moon.sign].name} Moon - ${best.do[0]}.</div>
    </div>
    <div class="card tight">
      <div class="tiny muted" style="letter-spacing:.18em;text-transform:uppercase">Keep it small</div>
      <div style="font-family:var(--serif);font-size:20px;margin-top:6px">${worst.date.getDate()} ${MONTHS_SHORT[m]} | ${worst.score}</div>
      <div class="small muted" style="margin-top:4px">${worst.dont[0]}.</div>
    </div>
    <div class="card tight">
      <div class="tiny muted" style="letter-spacing:.18em;text-transform:uppercase">Retrograde now</div>
      <div style="font-family:var(--serif);font-size:20px;margin-top:6px">${state.sky.retro.length ? state.sky.retro.join(' | ') : 'None'}</div>
      <div class="small muted" style="margin-top:4px">${state.sky.retro.length ? 'Review, revise, repair - do not launch.' : 'Direct motion across the board: move.'}</div>
    </div>
  </div>

  ${subscribeCard()}

  ${monthEvents.length ? `<div class="card" style="margin-top:18px">
    <div class="card-head"><div class="card-title">Cosmic events this month</div><button class="btn ghost sm" data-view="events">All events</button></div>
    <div style="display:flex;gap:10px;flex-wrap:wrap">
      ${monthEvents.slice(0, 8).map((e) => `<span class="chip gold">${e.glyph} ${esc(e.label)} | ${new Date(e.when.getTime() + offset * 3600000).getUTCDate()}</span>`).join('')}
    </div>
  </div>` : ''}

  <div style="margin-top:26px">${renderDayDetail(selected)}</div>`;
}
