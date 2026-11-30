/**
 * Numerology fixtures, checked by hand rather than by re-running the code.
 *
 * The algorithm is the one stated on /numerology:
 *
 *   letter values   A=1..I=9, J=1..R=9, S=1..Z=8
 *   folding         NFKD, combining marks removed, a few letters mapped
 *                   (ss, ae, oe, o-slash, eth, thorn, l-stroke)
 *   skipped         anything that is not A-Z: spaces, hyphens, apostrophes,
 *                   digits; Y is a consonant
 *   reduction       sum digits until one digit, returning 11, 22 or 33 whenever
 *                   an intermediate value lands on them (all three are kept)
 *   life path       the digits of MM, DD and YYYY summed together
 *   personal year   reduce(reduce(birth day) + reduce(birth month) + reduce(year))
 *   personal month  reduce(personal year + reduce(month))
 *   personal day    reduce(personal month + reduce(day))
 *
 * Every fixture below carries its letter or digit breakdown, so the expected
 * value can be audited without trusting the implementation.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  reduce, lettersSum, foldName, numerology, numerologyForDay, NUMBERS,
} from '../src/astro/numerology.js';

const NAMES = [
  { name: 'Victor', letters: [4, 9, 3, 2, 6, 9], expression: 33 },
  { name: 'Cameron', letters: [3, 1, 4, 5, 9, 6, 5], expression: 33 },
  { name: 'Lucas', letters: [3, 3, 3, 1, 1], expression: 11 },
  { name: 'Daisy', letters: [4, 1, 9, 1, 7], expression: 22 },
  { name: 'Ada', letters: [1, 4, 1], expression: 6 },
  { name: 'Grace', letters: [7, 9, 1, 3, 5], expression: 7 },
  { name: 'Leo', letters: [3, 5, 6], expression: 5 },
  { name: 'Mia', letters: [4, 9, 1], expression: 5 },
  { name: 'Zoe', letters: [8, 6, 5], expression: 1 },
  { name: 'Zoë', letters: [8, 6, 5], expression: 1 },
  { name: 'José', letters: [1, 6, 1, 5], expression: 4 },
  { name: 'Renée', letters: [9, 5, 5, 5, 5], expression: 11 },
  { name: 'Anne-Marie', letters: [1, 5, 5, 5, 4, 1, 9, 9, 5], expression: 8 },
  { name: "O'Neill", letters: [6, 5, 5, 9, 3, 3], expression: 4 },
  { name: 'Lynn', letters: [3, 7, 5, 5], expression: 2 },
  { name: 'Søren', letters: [1, 6, 9, 5, 5], expression: 8 },
  { name: 'Müller', letters: [4, 3, 3, 3, 5, 9], expression: 9 },
  { name: 'Þór', letters: [2, 8, 6, 9], expression: 7 },
  { name: 'Æsa', letters: [1, 5, 1, 1], expression: 8 },
  { name: 'Mary-Jane', letters: [4, 1, 9, 7, 1, 1, 5, 5], expression: 33 },
];

const DATES = [
  { date: '1990-12-07', digits: [1, 9, 9, 0, 1, 2, 0, 7], lifePath: 11 },
  { date: '1997-12-31', digits: [1, 9, 9, 7, 1, 2, 3, 1], lifePath: 33 },
  { date: '1990-05-12', digits: [1, 9, 9, 0, 0, 5, 1, 2], lifePath: 9 },
  { date: '2000-01-01', digits: [2, 0, 0, 0, 0, 1, 0, 1], lifePath: 4 },
  { date: '1984-02-29', digits: [1, 9, 8, 4, 0, 2, 2, 9], lifePath: 8 },
  { date: '1975-11-11', digits: [1, 9, 7, 5, 1, 1, 1, 1], lifePath: 8 },
  { date: '1969-07-20', digits: [1, 9, 6, 9, 0, 7, 2, 0], lifePath: 7 },
  { date: '2026-11-30', digits: [2, 0, 2, 6, 1, 1, 3, 0], lifePath: 6 },
  { date: '1945-05-08', digits: [1, 9, 4, 5, 0, 5, 0, 8], lifePath: 5 },
  { date: '1912-04-15', digits: [1, 9, 1, 2, 0, 4, 1, 5], lifePath: 5 },
  { date: '1888-08-08', digits: [1, 8, 8, 8, 0, 8, 0, 8], lifePath: 5 },
  { date: '2100-12-31', digits: [2, 1, 0, 0, 1, 2, 3, 1], lifePath: 1 },
  { date: '1999-09-09', digits: [1, 9, 9, 9, 0, 9, 0, 9], lifePath: 1 },
  { date: '1988-08-08', digits: [1, 9, 8, 8, 0, 8, 0, 8], lifePath: 6 },
  { date: '2011-11-11', digits: [2, 0, 1, 1, 1, 1, 1, 1], lifePath: 8 },
  { date: '2003-03-03', digits: [2, 0, 0, 3, 0, 3, 0, 3], lifePath: 11 },
  { date: '1955-10-05', digits: [1, 9, 5, 5, 1, 0, 0, 5], lifePath: 8 },
  { date: '1970-01-01', digits: [1, 9, 7, 0, 0, 1, 0, 1], lifePath: 1 },
  { date: '1980-06-15', digits: [1, 9, 8, 0, 0, 6, 1, 5], lifePath: 3 },
  { date: '1996-02-29', digits: [1, 9, 9, 6, 0, 2, 2, 9], lifePath: 11 },
];

const BIRTH_DAYS = [
  { day: 29, birthday: 11 },
  { day: 22, birthday: 22 },
  { day: 31, birthday: 4 },
  { day: 11, birthday: 11 },
  { day: 3, birthday: 3 },
  { day: 9, birthday: 9 },
  { day: 7, birthday: 7 },
  { day: 19, birthday: 1 },
  { day: 28, birthday: 1 },
  { day: 13, birthday: 4 },
];

const PERSONAL_DAYS = [
  // birth day, birth month, date -> personal year, month, day
  { day: 29, month: 12, date: '2026-11-30', year: 6, monthNum: 8, dayNum: 11 },
  { day: 15, month: 6, date: '2026-11-30', year: 4, monthNum: 6, dayNum: 9 },
  { day: 1, month: 1, date: '2026-01-01', year: 3, monthNum: 4, dayNum: 5 },
  { day: 11, month: 11, date: '2026-07-04', year: 5, monthNum: 3, dayNum: 7 },
  { day: 22, month: 9, date: '2025-12-31', year: 4, monthNum: 7, dayNum: 11 },
  { day: 7, month: 3, date: '2030-03-03', year: 6, monthNum: 9, dayNum: 3 },
  { day: 31, month: 5, date: '2026-11-01', year: 1, monthNum: 3, dayNum: 4 },
  { day: 2, month: 8, date: '2026-08-08', year: 11, monthNum: 1, dayNum: 9 },
];

const sum = (list) => list.reduce((a, b) => a + b, 0);

test('the fixture set is large enough to be a regression net', () => {
  const total = NAMES.length + DATES.length + BIRTH_DAYS.length + PERSONAL_DAYS.length;
  assert.ok(total >= 50, `only ${total} fixtures`);
});

test('letter sums match their hand-written breakdowns, and reduce as stated', () => {
  for (const entry of NAMES) {
    const expectedSum = sum(entry.letters);
    assert.equal(lettersSum(entry.name, 'all'), expectedSum,
      `${entry.name}: expected ${expectedSum} from ${entry.letters.join('+')}`);
    const got = reduce(expectedSum);
    assert.equal(got, entry.expression,
      `${entry.name}: ${expectedSum} should reduce to ${entry.expression}, got ${got}`);
  }
});

test('Y is a consonant, and the folding rules hold', () => {
  assert.equal(lettersSum('Lynn', 'vowels'), 0);
  assert.equal(lettersSum('Lynn', 'consonants'), 20);
  assert.equal(lettersSum('Daisy', 'vowels'), 10); // a + i
  assert.equal(lettersSum('Daisy', 'consonants'), 12); // d + s + y
  assert.equal(foldName('Zoë'), 'zoe');
  assert.equal(foldName('Anne-Marie'), 'anne-marie');
  assert.equal(foldName("O'Neill"), "o'neill");
  assert.equal(lettersSum("O'Neill", 'all'), 31); // the apostrophe is skipped
  assert.equal(lettersSum('Anne-Marie', 'all'), 44); // the hyphen is skipped
});

test('life path values match the hand-summed birth dates', () => {
  for (const entry of DATES) {
    const expectedSum = sum(entry.digits);
    const [y, m, d] = entry.date.split('-').map(Number);
    const profile = numerology({
      dateUTC: new Date(Date.UTC(y, m - 1, d, 12)),
      offset: 0,
      currentDate: new Date('2026-11-30T12:00:00Z'),
    });
    assert.equal(reduce(expectedSum), entry.lifePath,
      `${entry.date}: ${expectedSum} should reduce to ${entry.lifePath}`);
    assert.equal(profile.lifePath, entry.lifePath, `${entry.date} life path`);
  }
});

test('master numbers are kept at intermediate steps, including 33', () => {
  assert.equal(reduce(11), 11);
  assert.equal(reduce(22), 22);
  assert.equal(reduce(33), 33);
  assert.equal(reduce(38), 11); // 3+8 = 11, kept
  assert.equal(reduce(29), 11);
  assert.equal(reduce(1999), 1); // 28, then 10, then 1: no step lands on a master number
  assert.equal(reduce(0), 0);
});

test('birth day numbers match their reductions', () => {
  for (const entry of BIRTH_DAYS) {
    assert.equal(reduce(entry.day), entry.birthday, `day ${entry.day}`);
  }
});

test('personal year, month and day follow the documented steps', () => {
  for (const entry of PERSONAL_DAYS) {
    const [y, m, d] = entry.date.split('-').map(Number);
    const got = numerologyForDay(
      { birthDay: entry.day, birthMonth: entry.month },
      new Date(Date.UTC(y, m - 1, d, 12)),
    );
    assert.equal(got.personalYear, entry.year, `${entry.date} personal year`);
    assert.equal(got.personalMonth, entry.monthNum, `${entry.date} personal month`);
    assert.equal(got.personalDay, entry.dayNum, `${entry.date} personal day`);
  }
});

test('the daily personal year agrees with the dashboard personal year', () => {
  const day = new Date('2026-11-30T12:00:00Z');
  const profile = numerology({
    name: 'Ada Lovelace',
    dateUTC: new Date('1815-12-10T12:00:00Z'),
    offset: 0,
    currentDate: day,
  });
  const daily = numerologyForDay(profile, day);
  assert.equal(daily.personalYear, profile.personalYear);
  assert.ok(daily.personalDay >= 1 && daily.personalDay <= 33);
  assert.equal(daily.meaning.title, NUMBERS[daily.personalDay].title);
});

test('a name with no vowels has no soul-urge number rather than zero', () => {
  const profile = numerology({
    name: 'Lynn',
    dateUTC: new Date('1990-06-15T12:00:00Z'),
    offset: 0,
    currentDate: new Date('2026-11-30T12:00:00Z'),
  });
  assert.equal(profile.soul, null);
  assert.equal(profile.expression, 2);
});
