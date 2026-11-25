import * as A from 'astronomy-engine';
const DEG=Math.PI/180, n360=d=>((d%360)+360)%360;
const CH={epoch:2461200.5,a:13.68426760850124,e:0.3797656311453571,i:6.930574468846328,om:209.2961258613147,w:339.2878326589729,M0:216.7198966018106,n:0.0194702593257484};
const t=A.MakeTime(new Date('2026-06-10T00:00:00Z'));
const M=n360(CH.M0+CH.n*(t.tt-CH.epoch));
console.log('M',M);
function kepler(M,e){const Mr=M*DEG;let E=Mr+e*Math.sin(Mr)*(1+e*Math.cos(Mr));for(let k=0;k<20;k++){const d=(E-e*Math.sin(E)-Mr)/(1-e*Math.cos(E));E-=d;}return E;}
const E=kepler(M,CH.e); console.log('E',E/DEG);
const xv=CH.a*(Math.cos(E)-CH.e), yv=CH.a*Math.sqrt(1-CH.e*CH.e)*Math.sin(E);
console.log('xv,yv',xv,yv,'r',Math.hypot(xv,yv));
const w=CH.w*DEG,om=CH.om*DEG,inc=CH.i*DEG;
const x1=xv*Math.cos(w)-yv*Math.sin(w), y1=xv*Math.sin(w)+yv*Math.cos(w);
const xe=x1*Math.cos(om)-y1*Math.cos(inc)*Math.sin(om);
const ye=x1*Math.sin(om)+y1*Math.cos(inc)*Math.cos(om);
const ze=y1*Math.sin(inc);
console.log('helio ecl lon',n360(Math.atan2(ye,xe)/DEG),'lat',Math.asin(ze/Math.hypot(xe,ye,ze))/DEG,'r',Math.hypot(xe,ye,ze));
