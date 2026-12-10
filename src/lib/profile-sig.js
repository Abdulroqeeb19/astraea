export const profileSig = (p) => [p.name, p.date, p.time, Number(p.offset), Number(p.lat), Number(p.lon),
  p.place, p.timezone, p.houseSystem, p.timeUnknown ? 'unknown' : 'timed'].join('|');

export const natalSig = (p) => [p.date, p.time, Number(p.offset), Number(p.lat), Number(p.lon),
  p.houseSystem || 'placidus'].join('|');
