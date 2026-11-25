import { findOuterAspects, collectEvents } from '../src/astro/forecast.js';
import { longitudeAt, norm180, Astronomy } from '../src/astro/astronomy.js';
const now=new Date();
const d=(s)=>Astronomy.MakeTime(new Date(s));
// raw separations sample
for(const [a,b] of [['Saturn','Neptune'],['Uranus','Pluto'],['Jupiter','Saturn']]){
  const vals=[];
  for(const s of ['2026-11-24','2027-02-01','2027-05-01','2027-08-01']){
    vals.push(a+'/'+b+' '+norm180(longitudeAt(b,d(s))-longitudeAt(a,d(s))).toFixed(1));
  }
  console.log(vals.join(' | '));
}
const res=findOuterAspects(now,12);
console.log('outer aspects found',res.length);
res.slice(0,10).forEach(r=>console.log(r.a,r.asp.name,r.b,r.when.toISOString().slice(0,10)));
