import { state } from '../state.js';
import * as F from '../astro/forecast.js';
import {
  numerologyForDay, NUMBERS, cycleNine, letterBreakdown, PYTHAGOREAN,
} from '../astro/numerology.js';
import { cap, esc } from '../lib/format.js';
import { monthFor } from '../lib/month.js';
import { dayOffsetFor } from '../lib/day.js';
import { localNow } from '../lib/format.js';
import { getMonth } from './calendar.js';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "A 1 + L 4 + ... = 38 -> 11" with the reduction steps spelled out. */
function sumLine(part) {
  if (!part.counted.length) return '';
  const terms = part.counted.map((l) => `${l.ch.toUpperCase()} ${l.value}`).join(' + ');
  const chain = part.steps.length > 1
    ? ` = ${part.steps[0]}, then ${part.steps.slice(1).join(' -> ')}`
    : ` = ${part.total}`;
  return `${terms}${chain}`;
}

function masterNote(part) {
  if (part.reduced == null) return '';
  if ([11, 22, 33].includes(part.reduced)) {
    return `<p class="small">${part.reduced} is a master number, so it is kept unreduced.</p>`;
  }
  return '';
}

function letterRows(part) {
  if (!part.letters.length) return '<p class="small muted">No Latin letters in this name.</p>';
  return `<div class="num-letters" role="list" aria-label="Letter values used">${part.letters.map((l) => `<span role="listitem" class="num-letter ${l.used ? 'used' : 'muted'}"><b>${esc(l.ch.toUpperCase())}</b><i>${l.value}</i>${l.used ? '' : '<small>not counted</small>'}</span>`).join('')}</div>`;
}

function workingBlock(title, part, note) {
  if (!part.total) {
    return `<div class="num-work">
      <h3>${esc(title)}</h3>
      ${letterRows(part)}
      <p class="small muted">${esc(note || 'No number: this name has no letters for this count.')}</p>
    </div>`;
  }
  return `<div class="num-work">
    <h3>${esc(title)}</h3>
    ${letterRows(part)}
    <p class="small num-sum">${esc(sumLine(part))}</p>
    ${masterNote(part)}
    ${note ? `<p class="small muted">${esc(note)}</p>` : ''}
  </div>`;
}

const PYTHAGOREAN_ROWS = [
  ['1', 'A J S'], ['2', 'B K T'], ['3', 'C L U'], ['4', 'D M V'], ['5', 'E N W'],
  ['6', 'F O X'], ['7', 'G P Y'], ['8', 'H Q Z'], ['9', 'I R'],
];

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

  const nameUsed = num.nameUsed || profile.name || '';
  const expr = letterBreakdown(nameUsed, 'all');
  const soul = letterBreakdown(nameUsed, 'vowels');
  const person = letterBreakdown(nameUsed, 'consonants');
  const lifeDigits = `${num.birthMonth}${num.birthDay}${num.birthYear}`.split('');
  const lifeSum = lifeDigits.reduce((s, d) => s + Number(d), 0);
  const lifeLine = `${lifeDigits.join(' + ')} = ${lifeSum}`
    + (num.lifePathSteps.length > 1 ? `, then ${num.lifePathSteps.slice(1).join(' -> ')}` : '');
  const lifeMaster = [11, 22, 33].includes(num.lifePath) && num.lifePathRaw !== num.lifePath
    ? `<p class="small">${num.lifePath} is a master number, so it is kept unreduced.</p>` : '';

  return `
    <p class="eyebrow">Numerology | Pythagoras</p>
    <h1 style="margin-bottom:8px">The numbers underneath</h1>
    <p class="muted" style="max-width:720px;margin-bottom:22px">Calculated with the Pythagorean system from the name and birth date on file, then read alongside the calendar. Every number below shows its letter-by-letter arithmetic. The personal day number is one weighted component of each daily score, listed with the others under the score.</p>

    <div class="num-grid" style="margin-bottom:26px">
      ${cards.map(([label, n, m]) => `<div class="num-card">
        <div class="n">${n ?? '-'}</div>
        <div class="t">${label}</div>
        <div class="s">${m ? m.title : '-'}</div>
      </div>`).join('')}
    </div>

    <div class="card" style="margin-bottom:26px">
      <div class="card-head"><div class="card-title">How these numbers are worked out<small>Pythagorean system | name used: ${esc(nameUsed || 'none on file')}</small></div></div>
      <p class="small muted">The name used is the name on the birth form: <b>${esc(nameUsed || 'none on file')}</b>. Each letter takes its Pythagorean value (A to I are 1 to 9, J to R repeat 1 to 9, S to Z are 1 to 8). Accents are removed, ligatures are folded to plain letters, and spaces, hyphens, apostrophes and digits are skipped. Y counts as a consonant here. Master numbers 11, 22 and 33 are kept unreduced at every step.</p>
      <details class="num-table-details">
        <summary>Pythagorean letter values</summary>
        <div class="num-py-table">
          ${PYTHAGOREAN_ROWS.map(([v, letters]) => `<div><b>${v}</b><span>${letters.split(' ').map((c) => `${c} ${PYTHAGOREAN[c.toLowerCase()]}`).join(' | ')}</span></div>`).join('')}
        </div>
      </details>
      <div class="num-works">
        <div class="num-work">
          <h3>Life path</h3>
          <p class="small muted">Birth date: ${num.birthDay} ${MONTHS[num.birthMonth - 1]} ${num.birthYear}. Add every digit:</p>
          <p class="small num-sum">${esc(lifeLine)}</p>
          ${lifeMaster}
        </div>
        ${workingBlock('Expression (all letters)', expr)}
        ${workingBlock('Soul urge (vowels only)', soul, 'Y is counted as a consonant here, so it is not part of the soul urge.')}
        ${workingBlock('Personality (consonants only)', person)}
        <div class="num-work">
          <h3>Birth day</h3>
          <p class="small num-sum">${num.birthDay}${num.birthDay > 9 && num.birthDay !== 11 && num.birthDay !== 22 ? `, then ${String(num.birthDay).split('').join(' + ')} = ${num.birthday}` : ''}</p>
          <p class="small muted">The day of the month, reduced in the same way. Master numbers stay whole.</p>
        </div>
      </div>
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
