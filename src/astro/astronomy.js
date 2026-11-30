/**
 * Low-level astronomical core.
 * Planetary positions come from astronomy-engine (VSOP/Moshier-grade accuracy).
 * Chiron is propagated from JPL SBDB osculating elements (2-body), Lilith from
 * the mean lunar apogee series (Meeus). Everything is geocentric, tropical,
 * apparent ecliptic longitude of date.
 */
import * as A from 'astronomy-engine';

export const DEG = Math.PI / 180;
export const norm360 = (d) => ((d % 360) + 360) % 360;
export const norm180 = (d) => {
  const x = norm360(d);
  return x > 180 ? x - 360 : x;
};

export const BODIES = [
  'Sun', 'Moon', 'Mercury', 'Venus', 'Mars', 'Jupiter',
  'Saturn', 'Uranus', 'Neptune', 'Pluto', 'Chiron', 'Lilith',
];

export const POINTS = [...BODIES, 'Ascendant', 'Midheaven'];

/* ------------------------------------------------------------------ */
/* Chiron - JPL SBDB osculating elements, epoch JD 2461200.5 (2026)    */
/* ------------------------------------------------------------------ */
const CHIRON = {
  epoch: 2461200.5,
  a: 13.68426760850124,
  e: 0.3797656311453571,
  i: 6.930574468846328,
  om: 209.2961258613147,
  w: 339.2878326589729,
  M0: 216.7198966018106,
  n: 0.0194702593257484,
};

function solveKepler(M, e) {
  // robust bisection: E - e sinE is monotonic and E lies in [M-e, M+e]
  const Mr = M * DEG;
  let lo = Mr - e - 1e-9;
  let hi = Mr + e + 1e-9;
  for (let k = 0; k < 80; k++) {
    const mid = (lo + hi) / 2;
    if (mid - e * Math.sin(mid) < Mr) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

function meanObliquity(time) {
  const T = time.tt / 36525.0; // astronomy-engine reports TT as days since J2000
  const arcsec = 84381.448 - 46.815 * T - 0.00059 * T * T + 0.001813 * T * T * T;
  return arcsec / 3600;
}

const jdTT = (time) => 2451545.0 + time.tt;

function chironLongitude(time) {
  const M = norm360(CHIRON.M0 + CHIRON.n * (jdTT(time) - CHIRON.epoch));
  const E = solveKepler(M, CHIRON.e);
  // position in orbital plane
  const xv = CHIRON.a * (Math.cos(E) - CHIRON.e);
  const yv = CHIRON.a * Math.sqrt(1 - CHIRON.e * CHIRON.e) * Math.sin(E);
  const w = CHIRON.w * DEG, om = CHIRON.om * DEG, inc = CHIRON.i * DEG;
  // rotate to J2000 ecliptic
  const cw = Math.cos(w), sw = Math.sin(w);
  const co = Math.cos(om), so = Math.sin(om);
  const ci = Math.cos(inc), si = Math.sin(inc);
  const x1 = xv * cw - yv * sw;
  const y1 = xv * sw + yv * cw;
  const xe = x1 * co - y1 * ci * so;
  const ye = x1 * so + y1 * ci * co;
  const ze = y1 * si;
  // ecliptic J2000 -> equatorial J2000
  const eps = 23.4392911 * DEG;
  const xq = xe;
  const yq = ye * Math.cos(eps) - ze * Math.sin(eps);
  const zq = ye * Math.sin(eps) + ze * Math.cos(eps);
  const earth = A.HelioVector(A.Body.Earth, time);
  const gx = xq - earth.x;
  const gy = yq - earth.y;
  const gz = zq - earth.z;
  const ecl = A.Ecliptic(new A.Vector(gx, gy, gz, time));
  return norm360(ecl.elon);
}

/** Mean lunar nodes (Meeus, Astronomical Algorithms). The south node is the exact opposition. */
export function meanNode(dateUTC) {
  const T = A.MakeTime(dateUTC).tt / 36525.0;
  const north = norm360(
    125.0445479 - 1934.1362891 * T + 0.0020754 * T * T + (T ** 3) / 467441 - (T ** 4) / 60616000,
  );
  return { north, south: norm360(north + 180) };
}

/** Mean Black Moon Lilith - mean lunar apogee (Meeus, Astronomical Algorithms). */
function lilithLongitude(time) {
  const T = time.tt / 36525.0;
  const perigee =
    83.3532465 + 4069.0137287 * T - 0.01032 * T * T - (T * T * T) / 80053 + (T ** 4) / 18999000;
  return norm360(perigee + 180);
}

/* ------------------------------------------------------------------ */
/* Positions                                                           */
/* ------------------------------------------------------------------ */
export function longitudeAt(body, time) {
  if (body === 'Lilith') return lilithLongitude(time);
  if (body === 'Chiron') return chironLongitude(time);
  return norm360(A.Ecliptic(A.GeoVector(A.Body[body], time, true)).elon);
}

export function signIndex(lon) {
  return Math.floor(norm360(lon) / 30);
}

/** Whole-degree / minute string inside a sign, e.g. 17°24' */
export function inSignParts(lon) {
  const l = norm360(lon);
  const d = l % 30;
  let deg = Math.floor(d);
  let min = Math.round((d - deg) * 60);
  if (min === 60) { min = 0; deg += 1; }
  return { deg, min };
}

export function positionsAt(dateUTC, bodies = BODIES) {
  const time = A.MakeTime(dateUTC);
  const out = {};
  const dt = 0.5;
  for (const body of bodies) {
    const lon = longitudeAt(body, time);
    const before = longitudeAt(body, A.MakeTime(new Date(dateUTC.getTime() - dt * 86400000)));
    const after = longitudeAt(body, A.MakeTime(new Date(dateUTC.getTime() + dt * 86400000)));
    const speed = norm180(after - before) / (2 * dt);
    out[body] = {
      body,
      lon,
      speed,
      retro: speed < 0 && body !== 'Sun' && body !== 'Moon',
      sign: signIndex(lon),
      ...inSignParts(lon),
    };
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Moon phase, sidereal time, ingress                                 */
/* ------------------------------------------------------------------ */
export function moonPhase(dateUTC) {
  const time = A.MakeTime(dateUTC);
  const angle = norm360(A.MoonPhase(time));
  const illum = (1 - Math.cos(angle * DEG)) / 2;
  return { angle, illumination: illum };
}

/** TT minus UT, in seconds, from the library's own delta T model. */
export function deltaTSeconds(dateUTC) {
  const t = A.MakeTime(dateUTC);
  return (t.tt - t.ut) * 86400;
}

export function gast(dateUTC) {
  return A.SiderealTime(A.MakeTime(dateUTC)); // hours
}

/** Next time the Moon changes sign after `dateUTC`. */
export function nextMoonIngress(dateUTC) {
  const time = A.MakeTime(dateUTC);
  const startSign = signIndex(longitudeAt('Moon', time));
  let t = new Date(dateUTC.getTime() + 3600 * 1000);
  for (let i = 0; i < 24 * 8; i++) {
    const s = signIndex(longitudeAt('Moon', A.MakeTime(t)));
    if (s !== startSign) {
      // refine to the minute
      let lo = t.getTime() - 3600 * 1000;
      let hi = t.getTime();
      for (let k = 0; k < 22; k++) {
        const mid = (lo + hi) / 2;
        const sm = signIndex(longitudeAt('Moon', A.MakeTime(new Date(mid))));
        if (sm === startSign) lo = mid; else hi = mid;
      }
      return { time: new Date(hi), sign: s };
    }
    t = new Date(t.getTime() + 3600 * 1000);
  }
  return null;
}

export function searchMoonPhase(targetLon, fromUTC, limitDays = 40) {
  const res = A.SearchMoonPhase(targetLon, A.MakeTime(fromUTC), limitDays);
  return res ? res.date : null;
}

export function nextEclipses(fromUTC, months = 14) {
  const out = [];
  let t = A.MakeTime(fromUTC);
  const limit = new Date(fromUTC.getTime() + months * 30.44 * 86400000);
  for (let i = 0; i < 6; i++) {
    const lunar = A.NextLunarEclipse(t);
    if (lunar && lunar.peak.date < limit) {
      out.push({
        kind: 'lunar',
        type: lunar.kind,
        date: lunar.peak.date,
        obscuration: lunar.obscuration,
        sign: signIndex(longitudeAt('Moon', lunar.peak)),
      });
      t = lunar.peak;
      // move slightly past to find the next one
      t = A.MakeTime(new Date(lunar.peak.date.getTime() + 86400000 * 2));
    } else break;
  }
  let ts = A.MakeTime(fromUTC);
  for (let i = 0; i < 6; i++) {
    const solar = A.NextGlobalSolarEclipse(ts);
    if (solar && solar.peak.date < limit) {
      out.push({
        kind: 'solar',
        type: solar.kind,
        date: solar.peak.date,
        obscuration: solar.obscuration,
        sign: signIndex(longitudeAt('Sun', solar.peak)),
      });
      ts = A.MakeTime(new Date(solar.peak.date.getTime() + 86400000 * 2));
    } else break;
  }
  return out.sort((a, b) => a.date - b.date);
}

/* ------------------------------------------------------------------ */
/* Houses                                                             */
/* ------------------------------------------------------------------ */
function raDecOfEcliptic(lon, eps) {
  const l = lon * DEG, e = eps * DEG;
  const ra = Math.atan2(Math.sin(l) * Math.cos(e), Math.cos(l));
  const dec = Math.asin(Math.sin(e) * Math.sin(l));
  return { ra: norm360(ra / DEG), dec: dec / DEG };
}

function meanObliquityDeg(dateUTC) {
  return meanObliquity(A.MakeTime(dateUTC));
}

/** Placidus cusp by numerical solution of the semi-arc condition. */
function placidusRoots(ramc, lat, eps, kind) {
  const phi = lat * DEG;
  const f = (lon) => {
    const { ra, dec } = raDecOfEcliptic(lon, eps);
    const H = norm180(ramc - ra); // hour angle, 0 at the meridian
    const cosSD = -Math.tan(phi) * Math.tan(dec * DEG);
    if (Math.abs(cosSD) > 1) return null;
    const SD = Math.acos(cosSD) / DEG;
    const SN = 180 - SD;
    const want = kind === 11 ? -SD / 3
      : kind === 12 ? (-2 * SD) / 3
      : kind === 2 ? -(SD + SN / 3)
      : -(SD + (2 * SN) / 3);
    return norm180(H - want);
  };
  const roots = [];
  const steps = 2880;
  let prev = f(0);
  for (let i = 1; i <= steps; i++) {
    const lon = (i * 360) / steps;
    const cur = f(lon);
    if (prev !== null && cur !== null && Math.sign(cur) !== Math.sign(prev)) {
      let lo = ((i - 1) * 360) / steps, hi = lon, flo = prev;
      for (let k = 0; k < 40; k++) {
        const mid = (lo + hi) / 2;
        const fm = f(mid);
        if (fm === null) break;
        if (Math.sign(fm) === Math.sign(flo)) { lo = mid; flo = fm; } else hi = mid;
      }
      roots.push(norm360((lo + hi) / 2));
    }
    prev = cur;
  }
  return roots;
}

function inForwardArc(lon, from, to) {
  const span = norm360(to - from);
  const pos = norm360(lon - from);
  return pos <= span - 0.001;
}

function placidusCusp(ramc, lat, eps, kind, from, to) {
  const roots = placidusRoots(ramc, lat, eps, kind);
  if (!roots.length) return null;
  const inside = roots.filter((r) => inForwardArc(r, from, to));
  if (inside.length) return inside[0];
  return null;
}

export function houseCusps(dateUTC, lat, lon, system = 'placidus') {
  const eps = meanObliquityDeg(dateUTC);
  const ramc = norm360(gast(dateUTC) * 15 + lon); // east longitude positive
  const phi = lat * DEG;
  // Ascendant
  let asc = norm360(
    Math.atan2(
      Math.cos(ramc * DEG),
      -(Math.sin(ramc * DEG) * Math.cos(eps * DEG) + Math.tan(phi) * Math.sin(eps * DEG)),
    ) / DEG,
  );
  // The closed form lands on whichever ecliptic/horizon intersection the
  // arctangent branch picks. Inside the polar circle that can be the setting
  // point, so keep the root that is actually rising: the ascendant lies east of
  // the meridian, which means a negative hour angle.
  if (norm180(ramc - raDecOfEcliptic(asc, eps).ra) > 0) asc = norm360(asc + 180);
  // Midheaven
  const mc = norm360(Math.atan2(Math.sin(ramc * DEG), Math.cos(ramc * DEG) * Math.cos(eps * DEG)) / DEG);

  let cusps = null;
  let used = system;

  /* Placidus divides the semi-arcs, which stops existing at the latitude where
     the ecliptic becomes circumpolar: |lat| >= 90 - obliquity. Within half a
     degree of that line the semi-arcs are numerically unstable and the cusps
     stop being Placidus cusps, so the fallback starts there rather than at the
     mathematical limit. */
  const placidusLimit = 90 - eps - 0.5;
  if (system === 'placidus' && Math.abs(lat) < placidusLimit) {
    const ic = norm360(mc + 180);
    const c11 = placidusCusp(ramc, lat, eps, 11, mc, asc);
    const c12 = c11 !== null ? placidusCusp(ramc, lat, eps, 12, c11, asc) : null;
    const c2 = placidusCusp(ramc, lat, eps, 2, asc, ic);
    const c3 = c2 !== null ? placidusCusp(ramc, lat, eps, 3, c2, ic) : null;
    if ([c11, c12, c2, c3].every((v) => v !== null)) {
      const arr = new Array(13);
      arr[1] = asc; arr[10] = mc;
      arr[11] = c11; arr[12] = c12; arr[2] = c2; arr[3] = c3;
      arr[4] = norm360(mc + 180); arr[5] = norm360(c11 + 180);
      arr[6] = norm360(c12 + 180); arr[7] = norm360(asc + 180);
      arr[8] = norm360(c2 + 180); arr[9] = norm360(c3 + 180);
      // sanity: cusps must advance monotonically around the zodiac
      let ok = true;
      for (let i = 1; i <= 12; i++) {
        const cur = arr[i], nxt = arr[i === 12 ? 1 : i + 1];
        const span = norm360(nxt - cur);
        if (span <= 0.0001 || span > 170) ok = false;
      }
      if (ok) cusps = arr;
    }
  }

  if (!cusps) {
    // Porphyry fallback (also used above 66° latitude)
    used = system === 'placidus' ? 'porphyry' : system;
    const ic = norm360(mc + 180), dsc = norm360(asc + 180);
    const arcMC = norm360(asc - mc);
    const arcIC = norm360(ic - asc);
    const arr = new Array(13);
    arr[1] = asc; arr[4] = ic; arr[7] = dsc; arr[10] = mc;
    arr[11] = norm360(mc + arcMC / 3);
    arr[12] = norm360(mc + (2 * arcMC) / 3);
    arr[2] = norm360(asc + arcIC / 3);
    arr[3] = norm360(asc + (2 * arcIC) / 3);
    arr[5] = norm360(arr[11] + 180); arr[6] = norm360(arr[12] + 180);
    arr[8] = norm360(arr[2] + 180); arr[9] = norm360(arr[3] + 180);
    cusps = arr;
  }

  return { cusps, asc, mc, system: used, ramc };
}

export function wholeSignCusps(asc) {
  const start = Math.floor(norm360(asc) / 30) * 30;
  const cusps = new Array(13);
  for (let i = 1; i <= 12; i++) cusps[i] = norm360(start + (i - 1) * 30);
  return cusps;
}

export function houseOf(lon, cusps) {
  for (let i = 1; i <= 12; i++) {
    const a = cusps[i];
    const b = cusps[i === 12 ? 1 : i + 1];
    const span = norm360(b - a);
    const pos = norm360(lon - a);
    if (pos >= 0 && pos < span) return i;
  }
  return 12;
}

export { A as Astronomy };
