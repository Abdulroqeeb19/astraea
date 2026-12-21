import { dayZone, todayIn } from './timezone.js';
import { offsetForLocal } from './timezone.js';

export function dayOffsetFor(profile, now = new Date()) {
  const zone = dayZone(profile);
  if (!zone.tz) return Number(profile.offset);
  const w = todayIn(zone.tz, now);
  return offsetForLocal(zone.tz, w.year, w.month, w.day, w.hour, w.minute);
}
