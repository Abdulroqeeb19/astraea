/* Daily digest. Reuses the app's own chart and scoring code so the email can
   never disagree with what the calendar shows for the same day.

   Storage and delivery are passed in, so the loop runs the same way in the
   Worker that serves the app; nothing here touches the filesystem. */
import { buildNatalChart } from '../src/astro/chart.js';
import { buildMonth } from '../src/astro/forecast.js';
import { numerology } from '../src/astro/numerology.js';
import { offsetForLocal, todayIn, isValidZone } from '../src/lib/timezone.js';
import { digestEmail } from './templates.js';
import { maskEmail } from './log.js';

const HOUR = 3600000;
const pad = (n) => String(n).padStart(2, '0');

/** Zone the subscriber's day runs in: the device zone the app sent, then the birth place. */
export function dayZoneOf(profile) {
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

export async function sendDigest(sub, when = new Date(), deps) {
  const { send: deliver, appUrl } = deps;
  const unsubUrl = `${appUrl}/api/unsubscribe?t=${sub.token}`;
  const { day } = computeDigest(sub.profile, when);
  const mail = digestEmail({ day, reason: decidingReason(day), profile: sub.profile, appUrl, unsubUrl });
  const result = await deliver({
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

/**
 * Send today's mail to everyone who is due.
 *
 * One per subscriber per local day, never before the digest hour, and only to
 * addresses that confirmed and have not left.
 */
export async function runDigest({
  when = new Date(), force = false, subscribers = [], save, fail, send: deliver, appUrl, digestHour = 6, log = console,
}) {
  const report = { sent: 0, skipped: 0, failed: 0 };

  for (const sub of subscribers) {
    if (!sub.confirmedAt || sub.unsubscribedAt) { report.skipped++; continue; }
    let local;
    try { local = todayIn(dayZoneOf(sub.profile) || undefined, when); } catch { report.skipped++; continue; }
    const iso = `${local.year}-${pad(local.month)}-${pad(local.day)}`;
    if (!force && sub.lastSent === iso) { report.skipped++; continue; }
    if (!force && local.hour < digestHour) { report.skipped++; continue; }

    try {
      const result = await sendDigest(sub, when, { send: deliver, appUrl });
      await save(sub, { lastSent: result.iso, lastSentAt: new Date().toISOString() });
      report.sent++;
      log.log(`sent ${result.subject} -> ${maskEmail(sub.email)}`);
    } catch (err) {
      report.failed++;
      log.error(`failed ${maskEmail(sub.email)}: ${err.message}`);
      /* Keep the reason with the subscriber so the next run retries them and a
         repeated failure is visible in metrics, not just in a log line. */
      if (fail) {
        try { await fail(sub, err.message); } catch { /* the report already counts it */ }
      }
    }
  }
  return report;
}
