import { buildNatalChart } from '../src/astro/chart.js';
import { buildMonth } from '../src/astro/forecast.js';
import { numerology } from '../src/astro/numerology.js';
const birth=new Date(Date.UTC(1990,5,15,18,32));
const natal=buildNatalChart({name:'Ada Example',dateUTC:birth,lat:40.7128,lon:-74.006,offset:-4,place:'New York'});
const num=numerology({name:'Ada Example',dateUTC:birth,offset:-4,currentDate:new Date()});
const agg={}; let n=0; const scores=[];
for(let m=0;m<12;m++){
  const d=new Date(2026,10+m,1);
  const res=buildMonth(natal,d.getFullYear(),d.getMonth(),-4,num);
  for(const day of res.days){n++;scores.push(day.score);for(const [k,v] of Object.entries(day.components)){agg[k]=(agg[k]||0)+v;}}
}
for(const [k,v] of Object.entries(agg))console.log(k.padEnd(11),(v/n).toFixed(2));
scores.sort((a,b)=>a-b);
console.log('n',n,'min',scores[0],'p10',scores[Math.floor(n*.1)],'p25',scores[Math.floor(n*.25)],'median',scores[Math.floor(n*.5)],'p75',scores[Math.floor(n*.75)],'p90',scores[Math.floor(n*.9)],'max',scores[n-1]);
console.log('mean',(scores.reduce((a,b)=>a+b,0)/n).toFixed(1));
