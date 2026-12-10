import { state } from '../state.js';
import * as F from '../astro/forecast.js';
import { numerologyForDay, NUMBERS, cycleNine } from '../astro/numerology.js';
import { cap, esc } from '../lib/format.js';
import { monthFor } from '../lib/month.js';
import { dayOffsetFor } from '../lib/day.js';
import { localNow } from '../lib/format.js';
import { getMonth } from './calendar.js';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function renderNumerology() {
  const num = state.num;
  const profile = state.profile;
  const offset = dayOffsetFor(profile);
  const today = localNow(offset);
  const cycle = cycleNine(num.personalYear);

  const month = getMonth();
  const nextMonthDate = new Date(today.getFullYear(), today.getMonth() + 1, 1);
  if (!state.nextMonth
    || state.nextMonth.month !== nextMonthDate.getMonth()
    || state.nextMonth.year !== nextMonthDate.getFullYear()) {
    state.nextMonth = {
      month: nextMonthDate.getMonth(),
      year: nextMonthDate.getFullYear(),
      data: monthFor(profile, state.natal, num, nextMonthDate.getFullYear(), nextMonthDate.getMonth()),
    };
  }
  const map = new Map();
  month.days.forEach((d) => map.set(d.iso, d));
  state.nextMonth.data.days.forEach((d) => map.set(d.iso, d));

  const strip = [];
  for (let i = 0; i < 9; i++) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + i, 12);
    const iso = F.isoDay(d);
    const info = map.get(iso);
    const pd = numerologyForDay(num, d);
    strip.push({ d, iso, info, pd });
  }

  const cards = [
    ['Life path', num.lifePath, num.meanings.lifePath],
    ['Expression', num.expression, num.meanings.expression],
    ['Soul urge', num.soul, num.meanings.soul],
    ['Personality', num.personality, num.meanings.personality],
    ['Birth day', num.birthday, num.meanings.birthday],
  ];

  return `
    <p class="eyebrow">Numerology | Pythagoras</p>
    <h1 style="margin-bottom:8px">The numbers underneath</h1>
    <p class="muted" style="max-width:720px;margin-bottom:22px">Calculated from the name and birth date on file, then read alongside the calendar. The personal day number is one weighted component of each daily score, listed with the others under the score.</p>

    <div class="num-grid" style="margin-bottom:26px">
      ${cards.map(([label, n, m]) => `<div class="num-card">
        <div class="n">${n ?? '-'}</div>
        <div class="t">${label}</div>
        <div class="s">${m ? m.title : '-'}</div>
      </div>`).join('')}
    </div>

    <div class="two-col" style="margin-bottom:26px">
      <div class="card">
        <div class="card-head"><div class="card-title">The cycle you are in<small>personal year ${num.personalYear}</small></div></div>
        <p style="font-family:var(--serif);font-size:19px;line-height:1.55">${cycle}</p>
        <p class="small muted" style="margin-top:12px">${cap(num.meanings.lifePath.essence)}</p>
        <div class="pill" style="margin-top:16px">Personal month ${num.personalMonth}</div>
      </div>
      <div class="card">
        <div class="card-head"><div class="card-title">Today<small>personal day ${num.personalDay}</small></div>
          <span class="pill gold" style="color:var(--gold-soft)">${NUMBERS[num.personalDay].title}</span></div>
        <p style="font-family:var(--serif);font-size:19px;line-height:1.55">${cap(NUMBERS[num.personalDay].essence)}</p>
        <div class="dodont" style="margin-top:14px;grid-template-columns:1fr 1fr">
          <div class="dd do"><h4>Do</h4><ul>${NUMBERS[num.personalDay].do.map((d) => `<li>${esc(d)}</li>`).join('')}</ul></div>
          <div class="dd dont"><h4>Don\\'t</h4><ul>${NUMBERS[num.personalDay].dont.map((d) => `<li>${esc(d)}</li>`).join('')}</ul></div>
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-head"><div class="card-title">The next nine days<small>personal day and astrology colour</small></div></div>
      <div class="nine-strip">
        ${strip.map((s) => `<div class="cell ${s.info ? s.info.color : ''}">
          <div class="d">${s.d.getDate()} ${MONTHS_SHORT[s.d.getMonth()]}</div>
          <div class="n">${s.pd.personalDay}</div>
          <div class="k">${s.pd.meaning.title.split(' ').slice(-1)[0]}</div>
        </div>`).join('')}
      </div>
      <p class="small muted" style="margin-top:12px">Numbers 1, 3, 5, 6, 9 and the master numbers lean forward; 4, 7 and 8 ask for structure and patience. The astrology colour always outranks the number.</p>
    </div>`;
}
