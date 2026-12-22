/**
 * Document shell and shared blocks for the server-rendered pages.
 *
 * Each page is one self-contained HTML document: a small inline stylesheet, no
 * JavaScript, real semantic landmarks and one h1. That keeps first paint fast
 * and means a crawler that never runs JavaScript still gets the whole page.
 *
 * The CSP in worker/index.js already allows inline styles, and no page here
 * needs a script.
 */
import { NAV } from './config.js';
import { siteFooter } from '../../src/lib/site-footer.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

const CSS = `
*,*::before,*::after{box-sizing:border-box}
:root{color-scheme:light dark;
--bg:#0b1314;--bg2:#0f191a;--fg-rgb:231,239,239;
--panel:rgba(255,255,255,.035);--line:rgba(var(--gold-rgb),.24);
--hover:rgba(var(--fg-rgb),.06);--hover-line:rgba(var(--fg-rgb),.24);
--ink:#e7efef;--ink2:#c8d9d8;--muted:#93a9a8;--gold:#1F6F6B;--gold2:#5FB3AC;--gold-rgb:31,111,107;
--violet:#8A6420;--field:#131f20;
--serif:'Inter',-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;
--sans:Inter,system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;--max:1120px}
/* Follow the OS scheme, so a phone in light mode keeps the app's light look
   when it follows a link into a server-rendered page. */
@media (prefers-color-scheme: light){:root:not([data-theme]){--bg:#f6f9f9;--bg2:#edf3f2;--fg-rgb:15,31,30;
--panel:rgba(10,14,31,.04);--line:rgba(var(--gold-rgb),.30);
--ink:#0f1f1e;--ink2:#2c4443;--muted:#4b6362;--gold:#1F6F6B;--gold2:#1F6F6B;
--violet:#8A6420;--field:#edf3f2}}
:root[data-theme="light"]{color-scheme:light;--bg:#f6f9f9;--bg2:#edf3f2;--fg-rgb:15,31,30;
--panel:rgba(10,14,31,.04);--line:rgba(var(--gold-rgb),.30);
--ink:#0f1f1e;--ink2:#2c4443;--muted:#4b6362;--gold:#1F6F6B;--gold2:#1F6F6B;
--violet:#8A6420;--field:#edf3f2}
:root[data-theme="dark"]{color-scheme:dark}
@font-face{font-family:'Cormorant Garamond';font-style:normal;font-weight:400 600;font-display:swap;
src:url('/fonts/cormorant-garamond-400-normal.woff2') format('woff2')}
@font-face{font-family:Inter;font-style:normal;font-weight:400 600;font-display:swap;
src:url('/fonts/inter-400-normal.woff2') format('woff2')}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--ink2);font-family:var(--sans);font-size:16px;line-height:1.65}
a{color:var(--gold2);text-decoration:none;border-bottom:1px solid rgba(var(--gold-rgb),.28)}
a:hover,a:focus-visible{color:var(--ink);border-bottom-color:var(--gold)}
:focus-visible{outline:2px solid var(--gold2);outline-offset:3px;border-radius:2px}
::selection{background:var(--gold);color:#fff}
mark{background:var(--gold);color:#fff;padding:0 .15em;border-radius:3px}
.wrap{max-width:var(--max);margin:0 auto;padding:0 20px}
.skip{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.skip:focus{position:absolute;width:auto;height:auto;overflow:visible;clip-path:none;left:12px;top:12px;background:var(--ink);color:var(--bg);padding:12px 16px;z-index:9}
header.site{border-bottom:1px solid var(--line);background:var(--bg);position:sticky;top:0;z-index:5;min-height:64px}
.bar{display:flex;align-items:center;gap:16px;min-height:64px;flex-wrap:wrap;padding-block:12px}
.brand{display:flex;align-items:center;gap:12px;border:0;color:var(--ink);min-width:0}
.brand-mark{width:40px;height:40px;flex:0 0 auto;display:grid;place-items:center;border:1px solid var(--line);border-radius:50%;background:var(--panel)}
.brand-mark svg{width:24px;height:24px}
.brand b{font-family:var(--serif);font-size:22px;letter-spacing:.26em;font-weight:500;color:var(--ink);text-transform:uppercase}
.brand span{font-size:11px;letter-spacing:.2em;text-transform:uppercase;color:var(--muted)}
nav.site{margin-left:auto;display:flex;gap:6px;flex-wrap:wrap}
nav.site a{display:inline-flex;align-items:center;min-height:44px;padding:0 12px;font-size:14px;border:0;border-radius:8px;color:var(--ink2)}
nav.site details.nav-group{display:inline-block;position:relative}
nav.site details.nav-group summary{list-style:none;cursor:pointer;min-height:44px;display:inline-flex;align-items:center;padding:0 12px;font-size:14px;color:var(--ink2)}
nav.site details.nav-group[open] .nav-sub{display:block}
nav.site .nav-sub{display:none;position:absolute;top:100%;left:0;background:var(--bg);border:1px solid var(--line);border-radius:8px;padding:6px 0;min-width:160px;z-index:10}
nav.site .nav-sub a{display:block}
nav.site a:hover{background:var(--hover);color:var(--ink)}
nav.site a[aria-current=page]{background:rgba(var(--gold-rgb),.12);color:var(--gold2)}
nav.site details.nav-group.active>summary{color:var(--gold2)}
nav.site details.nav-group[open]>summary{background:var(--hover);color:var(--ink)}
nav.site details.nav-group[open]>summary:focus-visible{outline:2px solid var(--gold2);outline-offset:3px;border-radius:2px}
.theme-toggle{width:40px;height:40px;border-radius:50%;border:1px solid var(--line);background:var(--panel);color:var(--ink2);cursor:pointer;display:grid;place-items:center;padding:0;margin-left:6px}
.theme-toggle:hover{background:var(--hover);color:var(--ink)}
.theme-toggle .icon{width:18px;height:18px}
.theme-toggle .tt-sun{display:none}
:root[data-theme="light"] .theme-toggle .tt-sun{display:block}
:root[data-theme="light"] .theme-toggle .tt-moon{display:none}
@media (prefers-color-scheme: light){:root:not([data-theme]) .theme-toggle .tt-sun{display:block}
:root:not([data-theme]) .theme-toggle .tt-moon{display:none}}
main{padding:34px 0 10px;min-height:60vh}
.crumbs{font-size:13px;color:var(--muted);margin:0 0 18px}
.crumbs ol{list-style:none;display:flex;flex-wrap:wrap;gap:8px;margin:0;padding:0}
.crumbs li+li::before{content:'/';margin-right:8px;color:var(--muted)}
.crumbs a{border:0;color:var(--muted)}
.crumbs a:hover,.crumbs a:focus-visible{color:var(--ink);border-bottom:1px solid var(--gold)}
h1{font-family:var(--serif);font-weight:600;color:var(--ink);font-size:clamp(30px,5vw,46px);line-height:1.12;margin:0 0 14px;letter-spacing:-.01em}
h2{font-family:var(--serif);font-weight:600;color:var(--ink);font-size:clamp(22px,3vw,30px);line-height:1.2;margin:38px 0 10px}
h3{font-family:var(--serif);font-weight:600;color:var(--ink);font-size:20px;margin:24px 0 8px}
p{margin:0 0 14px;max-width:74ch}
.lede{font-size:18px;color:var(--ink2);max-width:70ch}
.eyebrow{font-size:11px;letter-spacing:.22em;text-transform:uppercase;color:var(--gold2);margin:0 0 10px}
.muted{color:var(--muted)}
.small{font-size:13.5px}
.card{background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:16px 18px;margin:16px 0}
.facts{background:var(--bg2);border:1px solid var(--line)}
.facts h2{margin-top:0;font-size:20px}
.facts ul{margin:0;padding-left:18px;display:grid;gap:8px}
.facts li{font-size:15px}
.grid{display:grid;gap:16px}
.g2{grid-template-columns:repeat(auto-fit,minmax(260px,1fr))}
.g3{grid-template-columns:repeat(auto-fit,minmax(190px,1fr))}
.g4{grid-template-columns:repeat(auto-fit,minmax(150px,1fr))}
.tile{display:block;background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:16px;color:var(--ink2);border-bottom:1px solid var(--line)}
.tile:hover{border-color:var(--hover-line);background:var(--hover)}
.tile b{display:block;font-family:var(--serif);font-size:20px;color:var(--ink);margin-bottom:4px}
.tile span{font-size:13px;color:var(--muted)}
table{width:100%;border-collapse:collapse;font-size:14px;margin:8px 0 4px}
caption{caption-side:top;text-align:left;font-size:13px;color:var(--muted);padding-bottom:8px}
th,td{text-align:left;padding:9px 8px;border-bottom:1px solid rgba(var(--gold-rgb),.1)}
th{font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:var(--muted);font-weight:500}
td.num,th.num{font-variant-numeric:tabular-nums slashed-zero}
code,pre,.mono{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-variant-numeric:slashed-zero}
.scroll{overflow-x:auto;-webkit-overflow-scrolling:touch}
.glyph{color:var(--gold2);font-family:'Noto Sans Symbols 2',var(--sans);font-variant-emoji:text}
.rx{color:var(--violet);font-size:11px;letter-spacing:.08em;margin-left:6px;text-transform:uppercase}
.pill{display:inline-flex;align-items:center;min-height:32px;padding:4px 11px;border-radius:999px;
border:1px solid var(--line);font-size:12.5px;color:var(--ink2);margin:0 6px 6px 0}
.pill.gold{color:var(--gold2);border-color:rgba(var(--gold-rgb),.45)}
.pill.violet{color:var(--violet);border-color:var(--line)}
.btn{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:0 22px;border-radius:999px;
background:var(--gold);color:#fff;font-weight:600;border:0;font-size:12.5px;letter-spacing:.1em;text-transform:uppercase;white-space:nowrap}
.btn:hover{color:#fff;filter:brightness(1.06)}
.btn:focus-visible{color:#fff;filter:none}
.btn.ghost:focus-visible{color:var(--ink)}
.btn.ghost{background:transparent;border:1px solid var(--line);color:var(--ink)}
.btn.ghost:hover{background:var(--hover);border-color:var(--line);color:var(--ink);filter:none}
.cta{display:flex;gap:12px;flex-wrap:wrap;align-items:center;margin:22px 0}
dl.faq{margin:0}
dl.faq dt{font-family:var(--serif);font-size:19px;color:var(--ink);margin-top:18px}
dl.faq dd{margin:6px 0 0;max-width:74ch}
.answer{font-size:17px;color:var(--ink);max-width:72ch}
.notice{border-left:2px solid var(--gold);padding:2px 0 2px 16px;color:var(--ink2);margin:18px 0}
footer.site{border-top:1px solid var(--line);margin-top:46px;padding:34px 0 40px;font-size:13.5px;color:var(--muted)}
footer.site .cols{display:grid;gap:24px;grid-template-columns:repeat(auto-fit,minmax(180px,1fr))}
footer.site h4{font-size:11px;letter-spacing:.2em;text-transform:uppercase;color:var(--gold2);margin:0 0 10px;font-weight:500}
footer.site ul{list-style:none;margin:0;padding:0;display:grid;gap:6px}
footer.site a{border:0;color:var(--ink2)}
footer.site a:hover{color:var(--ink)}
.legal{margin-top:26px;padding-top:18px;border-top:1px solid var(--line);font-size:12.5px;line-height:1.7}
@media (max-width:640px){
 .bar{gap:10px}
 .brand span{display:none}
 .brand b{font-size:19px;letter-spacing:.2em}
 nav.site{width:100%;margin-left:0;overflow-x:auto;flex-wrap:nowrap;padding-bottom:2px}
 nav.site a{white-space:nowrap;font-size:13px;padding:0 10px}
 main{padding-top:22px}
 .card{padding:12px 14px}
 table{font-size:13px}
 th,td{padding:7px 5px}
}
@media (prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}
`;

/* ------------------------------------------------------------------ */
/* structured data                                                     */
/* ------------------------------------------------------------------ */

/* Every id is built from the origin in `site`, so a page served on a custom
   domain describes that domain and not the one it was developed on. */
const orgId = (site) => `${site.url}/#organization`;
const siteId = (site) => `${site.url}/#website`;
const appId = (site) => `${site.url}/#app`;

/** Organization and WebSite. Both appear on every page, once. */
export function siteGraph(site) {
  return [
    {
      '@type': 'Organization',
      '@id': orgId(site),
      name: site.name,
      url: `${site.url}/`,
      description: site.description,
      sameAs: site.sameAs,
      logo: {
        '@type': 'ImageObject',
        url: `${site.url}/icon.svg`,
        width: 512,
        height: 512,
      },
    },
    {
      '@type': 'WebSite',
      '@id': siteId(site),
      url: `${site.url}/`,
      name: site.name,
      description: site.tagline,
      inLanguage: site.lang,
      publisher: { '@id': orgId(site) },
    },
  ];
}

/** The application itself. Used on the home page and the tool pages. */
export function appSchema(site) {
  return {
    '@type': 'WebApplication',
    '@id': appId(site),
    name: site.name,
    url: `${site.url}/`,
    applicationCategory: 'LifestyleApplication',
    operatingSystem: 'Any browser',
    browserRequirements: 'Requires JavaScript. Charts are computed on the device.',
    description: site.description,
    isAccessibleForFree: true,
    offers: {
      '@type': 'Offer',
      price: '0',
      priceCurrency: 'NGN',
      description: 'Reading the natal chart, calendar, sky events, playbook, numbers and journal is free.',
    },
    featureList: [
      'Tropical natal chart from birth date, time and place',
      'Placidus houses with a Porphyry fallback above the polar circle',
      'Aspects, dignities and element and modality balance',
      'Day-by-day cosmic calendar scored from transits, lunar phase and void-of-course time',
      'Electional search for a chosen activity and date range',
      'Current sky forecast and twelve months of sky events',
      'Pythagorean numerology from name and birth date',
      'Optional daily email digest with double opt-in',
    ],
    publisher: { '@id': orgId(site) },
    sameAs: site.sameAs,
  };
}

export function breadcrumbSchema(site, trail) {
  return {
    '@type': 'BreadcrumbList',
    itemListElement: trail.map((item, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: item.label,
      ...(item.path ? { item: `${site.url}${item.path}` } : {}),
    })),
  };
}

export function articleSchema(site, { path, headline, description, published, modified }) {
  return {
    '@type': 'Article',
    '@id': `${site.url}${path}#article`,
    headline,
    description,
    datePublished: published,
    dateModified: modified || published,
    inLanguage: site.lang,
    mainEntityOfPage: { '@type': 'WebPage', '@id': `${site.url}${path}` },
    author: { '@id': orgId(site) },
    publisher: { '@id': orgId(site) },
    isAccessibleForFree: true,
  };
}

export function faqSchema(items) {
  return {
    '@type': 'FAQPage',
    mainEntity: items.map((f) => ({
      '@type': 'Question',
      name: f.q,
      acceptedAnswer: { '@type': 'Answer', text: f.a },
    })),
  };
}

/** A table of computed values, announced as a dataset with its method. */
export function datasetSchema(site, { name, description, path, modified, variables }) {
  return {
    '@type': 'Dataset',
    name,
    description,
    url: `${site.url}${path}`,
    creator: { '@id': orgId(site) },
    isAccessibleForFree: true,
    dateModified: modified,
    license: `${site.url}/terms`,
    variableMeasured: variables,
    measurementTechnique: 'Apparent geocentric ecliptic longitude computed with astronomy-engine; tropical zodiac.',
  };
}

function scriptLd(graph) {
  /* JSON is escaped so a stray </script> in data cannot close the tag. */
  const json = JSON.stringify({ '@context': 'https://schema.org', '@graph': graph })
    .replace(/</g, '\\u003c');
  return `<script type="application/ld+json">${json}</script>`;
}

/* ------------------------------------------------------------------ */
/* page shell                                                          */
/* ------------------------------------------------------------------ */

function header(current) {
  return `<header class="site">
  <div class="wrap bar">
    <a class="brand" href="/"><span class="brand-mark"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><circle cx="12" cy="12" r="4.2" /><ellipse cx="12" cy="12" rx="10.5" ry="4" transform="rotate(-24 12 12)" /><circle cx="19.6" cy="7.6" r="1.1" fill="currentColor" stroke="none" /></svg></span><b>COSMORYTH</b><span>Natal chart, current sky</span></a>
    <nav class="site" aria-label="Primary">
      ${NAV.map((g) => {
        if (g.links.length === 1) {
          const [href, label] = g.links[0];
          const active = href === current || (href !== '/' && current.startsWith(`${href}/`));
          return `<a href="${href}"${active ? ' aria-current="page"' : ''}>${esc(label)}</a>`;
        }
        const active = g.links.some(([href]) => href === current || (href !== '/' && current.startsWith(`${href}/`)));
        /* The active group is marked, not opened. A menu opens on a press and
           closes on an outside click, Escape or a link press. */
        return `<details class="nav-group${active ? ' active' : ''}">
          <summary>${esc(g.label)}</summary>
          <div class="nav-sub">${g.links.map(([href, label]) => {
            const subActive = href === current;
            return `<a href="${href}"${subActive ? ' aria-current="page"' : ''}>${esc(label)}</a>`;
          }).join('')}</div>
        </details>`;
      }).join('')}
    </nav>
    <button class="theme-toggle" type="button" data-theme-toggle aria-label="Switch to light mode" title="Switch to light mode">
      <svg class="icon tt-sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true">
        <circle cx="12" cy="12" r="4.2" />
        <path d="M12 2.4v2.2M12 19.4v2.2M2.4 12h2.2M19.4 12h2.2M5.2 5.2l1.6 1.6M17.2 17.2l1.6 1.6M5.2 18.8l1.6-1.6M17.2 6.8l1.6-1.6" />
      </svg>
      <svg class="icon tt-moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true">
        <path d="M20 14.6A8.6 8.6 0 0 1 9.4 4a8.6 8.6 0 1 0 10.6 10.6Z" />
      </svg>
    </button>
  </div>
</header>
<a class="skip" href="#main">Skip to content</a>`;
}

function footer() {
  return siteFooter();
}

/**
 * One complete document.
 * `jsonLd` is an array of graph nodes; the site graph is always included.
 * `noindex` marks a page that must stay out of every index.
 */
export function layout({
  title, description, path, body, jsonLd = [], noindex = false, ogType = 'website',
  trail = null, extraHead = '', site,
}) {
  if (!site || !site.url) throw new Error(`layout needs a site origin (${path})`);
  const url = `${site.url}${path === '/' ? '/' : path}`;
  const graph = [...siteGraph(site), ...jsonLd, ...(trail && trail.length > 1 ? [breadcrumbSchema(site, trail)] : [])];
  const img = `${site.url}/og.jpg`;
  return `<!doctype html>
<html lang="${site.lang}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}" />
<link rel="canonical" href="${url}" />
${noindex
    ? '<meta name="robots" content="noindex, nofollow" />'
    : '<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1" />'}
<meta name="theme-color" content="#0B1314" media="(prefers-color-scheme: dark)" />
    <meta name="theme-color" content="#F6F9F9" media="(prefers-color-scheme: light)" />
<meta property="og:type" content="${ogType}" />
<meta property="og:site_name" content="${esc(site.name)}" />
<meta property="og:title" content="${esc(title)}" />
<meta property="og:description" content="${esc(description)}" />
<meta property="og:url" content="${url}" />
<meta property="og:locale" content="en" />
<meta property="og:image" content="${img}" />
<meta property="og:image:alt" content="Cosmoryth: natal chart, current sky and cosmic calendar" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="${esc(title)}" />
<meta name="twitter:description" content="${esc(description)}" />
<meta name="twitter:image" content="${img}" />
<link rel="sitemap" type="application/xml" href="/sitemap.xml" />
<link rel="alternate" type="application/atom+xml" title="Cosmoryth: daily sky" href="/feed.xml" />
<link rel="alternate" type="application/json" title="Today's sky" href="/api/sky/today" />
<link rel="preload" href="/fonts/inter-400-normal.woff2" as="font" type="font/woff2" crossorigin />
<link rel="preload" href="/fonts/cormorant-garamond-400-normal.woff2" as="font" type="font/woff2" crossorigin />
<link rel="icon" href="/icon.svg" type="image/svg+xml" />
${extraHead}
<script data-seo-theme>
(function(){
  var K='cosmoryth.theme.v1';
  try{var v=localStorage.getItem(K);if(v==='light'||v==='dark')document.documentElement.dataset.theme=v;}catch(e){}
  function now(){return document.documentElement.dataset.theme||(window.matchMedia&&window.matchMedia('(prefers-color-scheme: light)').matches?'light':'dark');}
  function sync(){
    var next=now()==='dark'?'light':'dark';
    document.querySelectorAll('[data-theme-toggle]').forEach(function(b){
      var L='Switch to '+next+' mode';
      b.setAttribute('aria-label',L);
      b.setAttribute('title',L);
    });
  }
  function set(next){
    document.documentElement.dataset.theme=next;
    try{localStorage.setItem(K,next);}catch(e){}
    document.querySelectorAll('meta[name="theme-color"]').forEach(function(m){m.setAttribute('content',next==='dark'?'#0B1314':'#F6F9F9');});
    sync();
  }
  /* Menus in the public header close on an outside click, Escape and a link
     press, and only one stays open at a time. */
  function closeMenus(except){
    document.querySelectorAll('nav.site details.nav-group[open]').forEach(function(d){
      if(d!==except)d.removeAttribute('open');
    });
  }
  function ready(){
    sync();
    document.addEventListener('click',function(e){
      var t=e.target&&e.target.closest?e.target.closest('[data-theme-toggle]'):null;
      if(t){set(now()==='dark'?'light':'dark');return;}
      var group=e.target&&e.target.closest?e.target.closest('nav.site details.nav-group'):null;
      closeMenus(group);
      if(group&&e.target.closest('a'))group.removeAttribute('open');
    });
    document.addEventListener('toggle',function(e){
      var d=e.target;
      if(d&&d.matches&&d.matches('nav.site details.nav-group')&&d.open)closeMenus(d);
    },true);
    document.addEventListener('keydown',function(e){
      if(e.key!=='Escape'&&e.key!=='Esc')return;
      var open=document.querySelector('nav.site details.nav-group[open]');
      if(!open)return;
      open.removeAttribute('open');
      var s=open.querySelector('summary');
      if(s)s.focus();
    });
    if(window.matchMedia){
      var mq=window.matchMedia('(prefers-color-scheme: light)');
      var follow=function(){if(!document.documentElement.dataset.theme)sync();};
      if(mq.addEventListener)mq.addEventListener('change',follow);else if(mq.addListener)mq.addListener(follow);
    }
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',ready);else ready();
})();
</script>
<style>${CSS}</style>
${scriptLd(graph)}
</head>
<body>
${header(path)}
<main id="main" class="wrap">
${trail && trail.length > 1 ? `<nav class="crumbs" aria-label="Breadcrumb"><ol>${trail.map((t, i) => {
    const last = i === trail.length - 1;
    return `<li>${last || !t.path ? `<span aria-current="page">${esc(t.label)}</span>` : `<a href="${t.path}">${esc(t.label)}</a>`}</li>`;
  }).join('')}</ol></nav>` : ''}
${body}
</main>
${footer()}
</body>
</html>`;
}

/* ------------------------------------------------------------------ */
/* shared blocks                                                       */
/* ------------------------------------------------------------------ */

/** The quotable block at the top of a pillar page. */
export function keyFacts(title, facts) {
  return `<section class="card facts" aria-labelledby="kf">
  <h2 id="kf">${esc(title)}</h2>
  <ul>${facts.map((f) => `<li>${f}</li>`).join('')}</ul>
</section>`;
}

/** A direct answer, 40 to 60 words, directly under a question heading. */
export function answer(text) {
  return `<p class="answer">${text}</p>`;
}

export function faqBlock(items, heading = 'Questions') {
  return `<section aria-labelledby="faq">
  <h2 id="faq">${esc(heading)}</h2>
  <dl class="faq">${items.map((f) => `<dt>${esc(f.q)}</dt><dd>${f.a}</dd>`).join('')}</dl>
</section>`;
}

