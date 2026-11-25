import { buildNatalChart } from '../src/astro/chart.js';
import { buildMonth, analyseDay } from '../src/astro/forecast.js';
import { numerology } from '../src/astro/numerology.js';
const birth=new Date(Date.UTC(1990,5,15,18,32));
const natal=buildNatalChart({name:'Ada Example',dateUTC:birth,lat:40.7128,lon:-74.006,offset:-4,place:'New York'});
const num=numerology({name:'Ada Example',dateUTC:birth,offset:-4,currentDate:new Date()});
const counts={green:0,yellow:0,red:0};
const t0=Date.now();
for(let m=0;m<12;m++){
  const d=new Date(2026,10+m,1);
  const res=buildMonth(natal,d.getFullYear(),d.getMonth(),-4,num);
  for(const day of res.days){counts[day.color]++;}
  if(m===0){for(const day of res.days.slice(0,10))console.log(day.iso,day.color,day.score,day.moon.signName,day.moon.phase,'VOC',Math.round(day.moon.vocPct*100)+'%');}
}
console.log(counts,'time',Date.now()-t0,'ms');
