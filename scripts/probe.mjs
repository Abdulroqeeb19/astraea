import { buildNatalChart } from '../src/astro/chart.js';
import { positionsAt, houseCusps, inSignParts, nextMoonIngress, nextEclipses, moonPhase } from '../src/astro/astronomy.js';
const SIGNS=['Ari','Tau','Gem','Can','Leo','Vir','Lib','Sco','Sag','Cap','Aqu','Pis'];
const d=new Date(Date.UTC(1990,5,15,14-5,32));
const c=buildNatalChart({name:'Test',dateUTC:d,lat:40.7128,lon:-74.006,offset:-5,place:'New York'});
for(const p of c.placements){const q=inSignParts(p.lon);console.log(p.body.padEnd(9),SIGNS[p.sign],String(q.deg).padStart(2)+'°'+String(q.min).padStart(2,'0'),'h'+p.house,p.retro?'R':'');}
console.log('ASC',SIGNS[Math.floor(c.asc/30)], c.asc.toFixed(2),'MC',SIGNS[Math.floor(c.mc/30)],c.mc.toFixed(2));
console.log('cusps',c.cusps.slice(1).map(x=>SIGNS[Math.floor(x/30)]+Math.floor(x%30)).join(' '));
console.log('system',c.houseSystem,'ruler',c.chartRuler,'elements',c.balance.elements);
console.log('aspects',c.aspects.slice(0,8).map(a=>`${a.a}-${a.b} ${a.name} ${a.orb.toFixed(1)}`).join('\n'));
console.log('--- now', new Date().toISOString());
const now=new Date();
const p=positionsAt(now);
for(const b of Object.keys(p)){const q=inSignParts(p[b].lon);console.log(b.padEnd(9),SIGNS[p[b].sign],q.deg+'°'+q.min,p[b].retro?'R':'');}
console.log('phase',moonPhase(now));
console.log('ingress',nextMoonIngress(now));
console.log('eclipses',nextEclipses(now,14).map(e=>e.kind+' '+e.type+' '+e.date.toISOString().slice(0,10)));
