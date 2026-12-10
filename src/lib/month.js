import * as F from '../astro/forecast.js';
import { natalSig } from './profile-sig.js';
import { dayOffsetFor } from './day.js';

export const monthCache = new Map();
export function resetMonthCache() { monthCache.clear(); }

export const monthFor = (p, natal, num, y, m) => {
  const offset = dayOffsetFor(p);
  const key = `${natalSig(p)}|${y}-${m}|${p.name}|${p.timeUnknown ? 'noon' : 'timed'}|${offset}`;
  const hit = monthCache.get(key);
  if (hit) return hit;
  const data = F.buildMonth(natal, y, m, offset, num);
  monthCache.set(key, data);
  if (monthCache.size > 8) monthCache.delete(monthCache.keys().next().value);
  return data;
};
