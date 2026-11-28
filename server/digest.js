/* Daily digest. Reuses the app's own chart and scoring code so the email can
   never disagree with what the calendar shows for the same day. */
import { buildNatalChart } from '../src/astro/chart.js';
import { buildMonth } from '../src/astro/forecast.js';
import { numerology } from '../src/astro/numerology.js';
import { offsetForLocal, todayIn, isValidZone } from '../src/lib/timezone.js';
import { readDb, update } from './store.js';
import { send } from './mailer.js';
import { digestEmail } from './templates.js';

const HOUR = 3600000;
const pad = (n) => String(n).padStart(2, '0');

/** Zone the subscriber's day runs in: the device zone the app sent, then the birth place. */
function dayZoneOf(profile) {
  const day = profile && profile.dayTimezone;
  if (day && isValidZone(day)) return day;
  const birth = profile && profile.timezone;
  return birth && isValidZone(birth) ? birth : '';
}

function offsetAt(tz, fallback, y, m, d, hh = 12, mm = 0) {
  if (tz && isValidZone(tz)) return offsetForLocal(tz, y, m, d, hh, mm);
  return Number(fallback ?? 0);
}

/** The colour for one subscriber on one local date. */
export function computeDigest(profile, when = new Date()) {
  if (!profile || !profile.date) throw new Error('profile has no birth date');
  const zone = dayZoneOf(profile);
  const t = todayIn(zone || undefined, when);

  const [by, bm, bd] = String(profile.date).split('-').map(Number);
  const [bh, bmin] = String(profile.time || '12:00').split(':').map(Number);
  const birthOffset = offsetAt(profile.timezone, profile.offset, by, bm, bd, bh || 0, bmin || 0);
  const birthUTC = new Date(Date.UTC(by, bm - 1, bd, bh || 0, bmin || 0) - birthOffset * HOUR);

  const natal = buildNatalChart({
    name: profile.name || '',
    dateUTC: birthUTC,
    lat: Number(profile.lat),
    lon: Number(profile.lon),
    offset: birthOffset,
    place: profile.place || '',
    houseSystem: profile.houseSystem || 'placidus',
  });

  const offsetToday = offsetAt(zone, profile.offset, t.year, t.month, t.day);
  const num = numerology({
    name: profile.name || '',
    dateUTC: birthUTC,
    offset: birthOffset,
    currentDate: new Date(Date.UTC(t.year, t.month - 1, t.day, 12) - offsetToday * HOUR),
  });

  const monthData = buildMonth(natal, t.year, t.month - 1, offsetToday, num);
  const iso = `${t.year}-${pad(t.month)}-${pad(t.day)}`;
  const day = monthData.days.find((d) => d.iso === iso);
  if (!day) throw new Error(`no day entry for ${iso}`);

  return { day, natal, local: t, offset: offsetToday, iso };
}

/**
 * The one reason to print: the factor that decided the day. Picking the largest
 * absolute weight can hand a positive line to a red day, so match the colour first.
 */
export function decidingReason(day) {
  const list = Array.isArray(day.reasons) ? day.reasons : [];
  if (!list.length) return null;
  const want = day.color === 'red' ? -1 : day.color === 'green' ? 1 : 0;
  if (!want) return list[0];
  const matching = list.filter((r) => Math.sign(r.delta) === want);
  return (matching.length ? matching : list)
    .slice()
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))[0];
}

export async function sendDigest(sub, when = new Date()) {
  const appUrl = (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');
  const unsubUrl = `${appUrl}/api/unsubscribe?t=${sub.token}`;
  const { day } = computeDigest(sub.profile, when);
  const mail = digestEmail({ day, reason: decidingReason(day), profile: sub.profile, appUrl, unsubUrl });
  const result = await send({
    to: sub.email,
    subject: mail.subject,
    html: mail.html,
    text: mail.text,
    headers: {
      'List-Unsubscribe': `<${unsubUrl}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    },
  });
  return { ...result, iso: day.iso, subject: mail.subject };
}

export async function runDigest({ when = new Date(), force = false } = {}) {
  const digestHour = Number(process.env.DIGEST_HOUR || 6);
  const db = readDb();
  const report = { sent: 0, skipped: 0, failed: 0 };

  for (const sub of db.subscribers) {
    if (!sub.confirmedAt || sub.unsubscribedAt) { report.skipped++; continue; }
    let local;
    try { local = todayIn(dayZoneOf(sub.profile) || undefined, when); } catch { report.skipped++; continue; }
    const iso = `${local.year}-${pad(local.month)}-${pad(local.day)}`;
    if (!force && sub.lastSent === iso) { report.skipped++; continue; }
    if (!force && local.hour < digestHour) { report.skipped++; continue; }

    try {
      const result = await sendDigest(sub, when);
      update((next) => {
        const row = next.subscribers.find((s) => s.id === sub.id);
        if (row) { row.lastSent = result.iso; row.lastSentAt = new Date().toISOString(); }
      });
      report.sent++;
      console.log(`sent ${result.subject} -> ${sub.email}${result.delivered ? '' : ` (outbox: ${result.outbox})`}`);
    } catch (err) {
      report.failed++;
      console.error(`failed ${sub.email}: ${err.message}`);
    }
  }
  return report;
}

/* ---------------- CLI ---------------- */
const isCli = import.meta.url === `file://${process.argv[1]}`;
if (isCli) {
  const { loadEnv } = await import('./env.js');
  loadEnv();
  const args = process.argv.slice(2);
  const dry = args.includes('--dry-run');

  if (dry || args.includes('--preview')) {
    const flag = args.indexOf('--profile');
    const file = flag >= 0 ? args[flag + 1] : null;
    const profile = file
      ? JSON.parse((await import('node:fs')).readFileSync(file, 'utf8'))
      : {
        name: 'Alex Rivera', date: '1990-06-15', time: '14:32',
        lat: 40.7128, lon: -74.006, place: 'New York, NY',
        timezone: 'America/New_York', houseSystem: 'placidus',
      };
    const { day } = computeDigest(profile);
    const mail = digestEmail({
      day, reason: decidingReason(day), profile,
      appUrl: process.env.APP_URL || 'http://localhost:3000',
      unsubUrl: `${process.env.APP_URL || 'http://localhost:3000'}/api/unsubscribe?t=preview`,
    });
    console.log(`ISO     ${day.iso}`);
    console.log(`COLOUR  ${day.color} (${day.label} ${day.score})`);
    console.log(`SUBJECT ${mail.subject}`);
    console.log('-----');
    console.log(mail.text);
  } else {
    const report = await runDigest({ force: args.includes('--force') });
    console.log(`digest run: ${report.sent} sent, ${report.skipped} skipped, ${report.failed} failed`);
    if (report.failed) process.exitCode = 1;
  }
}
