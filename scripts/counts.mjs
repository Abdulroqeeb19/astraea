import { buildNatalChart } from '../src/astro/chart.js';
import { buildMonth } from '../src/astro/forecast.js';
import { numerology } from '../src/astro/numerology.js';
const birth=new Date(Date.UTC(1990,5,15,18,32));
const natal=buildNatalChart({name:'Alex Rivera',dateUTC:birth,lat:40.7128,lon:-74.006,offset:-4,place:'New York'});
const num=numerology({name:'Alex Rivera',dateUTC:birth,offset:-4,currentDate:new Date()});
for (const [y,m] of [[2026,10],[2026,11],[2027,0],[2027,1],[2027,5]]) {
  const r=buildMonth(natal,y,m,-4,num);
  const c={green:0,yellow:0,red:0}; r.days.forEach(d=>c[d.color]++);
  console.log(y,m+1,c, 'scores', r.days.map(d=>d.score).join(','));
}
