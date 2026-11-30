# Search and AI visibility: audit, implementation and plan

This document is the audit that came first, the record of what was built, and the
work that is left. It is written against the app as it actually is, not against a
template.

Last reviewed: 29 November 2026.

---

## Phase 0: audit of the code before any change

### Rendering model

Astraea was a **client-rendered single page application**. One HTML document
(`index.html`) shipped a loader, one module script and one stylesheet. Every
view (Dashboard, Chart, Calendar, Sky events, Playbook, Numbers, Journal) was a
hash-driven state inside `src/main.js`, and nothing on screen existed in the
initial HTML.

Consequences that mattered:

- A crawler that does not run JavaScript received the words "Casting the
  chart..." and a title. There was no H1, no body copy, no links.
- The Worker served `dist/index.html` for **every** unknown path
  (`not_found_handling: single-page-application`), so any typo returned HTTP 200
  with the app shell. That is an unbounded duplicate-URL surface.
- There was no `robots.txt`, no sitemap, no canonical, no Open Graph, no JSON-LD,
  no feed, no public API and no analytics.

### Route inventory, as it was

| Path | Title | Meta description | Canonical | H1 | Content in initial HTML |
| --- | --- | --- | --- | --- | --- |
| `/` | Astraea - Natal Intelligence and Cosmic Calendar | yes | none | none | no, loader only |
| `/#today` | same as `/` | same | none | rendered after boot | no |
| `/#chart` | same | same | none | rendered after boot | no |
| `/#analysis` | same | same | none | rendered after boot | no |
| `/#vocation` | same | same | none | rendered after boot | no |
| `/#calendar` | same | same | none | rendered after boot | no |
| `/#events` | same | same | none | rendered after boot | no |
| `/#election` | same | same | none | rendered after boot | no |
| `/#playbook` | same | same | none | rendered after boot | no |
| `/#numerology` | same | same | none | rendered after boot | no |
| `/#journal` | same | same | none | rendered after boot | no |
| `/api/*` | n/a | n/a | n/a | n/a | JSON, correctly excluded |
| any other path | Astraea - ... | yes | none | none | app shell with HTTP 200 |

Every view shared one title and one description, and the hash fragments are not
separate URLs to a crawler at all. There was nothing to rank except `/`.

### Core Web Vitals

Lighthouse could not be run in this workspace: there is no Chrome or Chromium
binary and no Playwright browser cache, so a lab run would have been invented
rather than measured. What was measured is structural, from the production
build:

| Metric | Value | Note |
| --- | --- | --- |
| Initial JS for the app | 285.9 kB (101.05 kB gzip) | one module graph, no third-party scripts |
| Fonts | 4 woff2 files, self-hosted, `font-display: swap` | no third-party font host |
| Third-party requests | 0 | nothing external is loaded |
| Images above the fold | 0 | the wheel is inline SVG |
| Render-blocking resources on content pages | 0 | they ship inline CSS and no JS |

The risk in the old model was not transfer size, it was **LCP on a blank
frame**: the largest element could not paint until the module graph had parsed
and the first view had rendered. The public pages now paint their full document
with no script at all, which removes that risk by construction.

The numbers the owner should confirm on a real device, and where to get them,
are in the validation checklist at the end. INP and CLS cannot be judged from
the build alone.

### Prioritised backlog (impact against effort)

| # | Item | Impact | Effort | Status |
| --- | --- | --- | --- | --- |
| 1 | Server-render the public pages so crawlers get full HTML | very high | high | done |
| 2 | Real 404 for unknown paths, canonical redirects | high | low | done |
| 3 | robots.txt with the named AI crawlers, from one config | high | low | done |
| 4 | Sitemap with lastmod generated from the route list | high | low | done |
| 5 | Unique title, description, canonical, OG and Twitter per page | high | medium | done |
| 6 | JSON-LD: Organization, WebSite, WebApplication, BreadcrumbList, Article, FAQPage, Dataset | high | medium | done |
| 7 | Pillar and cluster pages with question headings and 40 to 60 word answers | high | high | done |
| 8 | Ephemeris, retrogrades and forecast pages computed from the real sky | high | medium | done |
| 9 | Public JSON API, OpenAPI spec, Atom feed | medium | medium | done |
| 10 | Privacy, terms, contact, about, methodology, editorial policy | high for trust | medium | done |
| 11 | IndexNow key route and submit script | medium | low | done |
| 12 | Analytics events and Search Console verification | high for iteration | low | not done, needs owner accounts |
| 13 | Pages for each planet and each house | medium | medium | deliberately not shipped yet |
| 14 | Weekly and monthly horoscope as separate URLs | low | medium | folded into one strong page per sign |
| 15 | Birth data in share-link URLs | medium risk | low | flagged, needs a decision |

Two backlog items were deliberately **not** built, on the rule that fewer strong
pages beat many weak ones:

- **Planet and house pages.** Twelve houses and ten planets would be 22 pages of
  near-identical structure with no unique data behind them. They are worth
  building when each can carry a real worked example from a chart.
- **Separate weekly and monthly horoscope URLs.** The daily, weekly and monthly
  readings for a sign share one dataset and one audience. Shipping three thin
  URLs per sign would have produced 36 pages that mostly repeat. Each sign has
  one page with all three sections and anchors, which answers the intent without
  the duplication.

### One finding that needs a decision from the owner

`src/lib/share.js` puts the whole birth profile (name, date, time, coordinates,
place) into a **URL fragment** for a share link. The fragment is never sent to a
server, so this is not an exposure to the backend, and it is user-initiated. It
does contradict the brief's rule that birth data must never be in a URL, and a
copied link is a URL. Nothing was changed here because share links are existing
behaviour that a user may already have sent. Options are in the roadmap.

---

## Phase 1 to 6: what was built

All of it lives in `worker/seo/` and is served by the existing Worker, so there
is no second host, no build step for content and no cron.

| File | What it holds |
| --- | --- |
| `worker/seo/config.js` | Site identity, the single editable crawler allowlist, the route registry, navigation |
| `worker/seo/sky.js` | Cached per-UTC-day sky, week, month, station scan, whole-sign houses |
| `worker/seo/signs.js` | The written copy for each sign, and the house themes |
| `worker/seo/render.js` | Document shell, inline design system, JSON-LD builders, key facts, FAQ block |
| `worker/seo/pages.js` | One builder per page, all astronomy computed at request time |
| `worker/seo/feeds.js` | sitemap, robots, llms.txt, Atom, public sky JSON, OpenAPI |
| `worker/seo/index.js` | Routing, canonical redirects, 404, IndexNow key, app footer links |

### URLs

Clean, lowercase, hyphenated, and one canonical each:

```
/astrology
/natal-chart
/natal-chart/how-to-read-your-birth-chart
/horoscope
/horoscope/aries  ... /horoscope/pisces
/ephemeris
/ephemeris/retrogrades
/forecast
/numerology
/numerology/life-path-number
/daily-digest
/about
/methodology
/editorial-policy
/privacy
/terms
/contact
/sitemap.xml
/robots.txt
/llms.txt
/feed.xml
/api/sky/today
/api/openapi.json
```

`/` is unchanged and is still the app. It gained a real heading, a paragraph,
Open Graph tags, `Organization`, `WebSite` and `WebApplication` JSON-LD, font
preloads, and a visible footer of ordinary links into the site, because a single
page app otherwise gives a crawler no path inwards.

### The public origin

No absolute URL is a constant. Every canonical, `og:url`, JSON-LD id, sitemap
`<loc>`, robots `Sitemap:` line, feed id and link, `llms.txt` link, OpenAPI
server and mailed link is built from `siteOrigin(env, url)` in
`worker/seo/config.js`:

1. `APP_URL` when the deployment sets it, because that is the owner's stated
   public origin;
2. otherwise the origin of the request being answered, exactly as it arrived.

`APP_URL` is normalised, so `example.com`, `www.example.com`,
`https://example.com/` and `https://www.example.com/chart` are the same origin. A
bare host is read as https, an explicit `http://` is kept for local work, and a
value that is not an http(s) origin is ignored rather than published.

### Attaching a custom domain

Nothing in the code names a domain, so attaching one is a configuration step,
not a deploy of new code:

1. Point the domain at the deployment, apex (`example.com`) or `www`
   (`www.example.com`); either works.
2. Set `APP_URL` to the name that should be canonical, with or without the
   scheme.
3. Forget the old host. The canonical, `og:url`, JSON-LD ids, sitemap, robots
   `Sitemap:` line, feed, `llms.txt` and the app shell all move to `APP_URL` on
the next request, and the IndexNow script submits the new host's sitemap.

The other name of the same domain is 301'd to the configured one: with
`APP_URL=https://example.com`, `https://www.example.com/astrology` answers 301 to
`https://example.com/astrology`, and with `APP_URL=https://www.example.com` the
redirect runs the other way. Only that twin name is redirected. A preview URL or
the original deployment host still serves the site, with a canonical pointing at
`APP_URL`, so the deployment stays reviewable before the domain is switched.
Because the redirect is limited to the two names of one domain, a site attached
only at `www.example.com` is never sent to an apex that does not resolve. With no
`APP_URL` the host that answered is canonical and no host redirect runs at all.

Path redirects stay on the host that answered, so a capitalised path or a
trailing slash on a preview URL does not bounce the reader to production.

The app shell is the one part `APP_URL` cannot reach directly, because
`index.html` is built before the domain is known. Its canonical and Open Graph
URLs are written against the build origin and the Worker rewrites that exact
string to the live origin as it serves the document. A deployment on
`astraea.example` therefore never publishes a `freebuff.site` canonical, and a
test covers the apex case, the www case, the unrelated preview host, the no
`APP_URL` fallback and the app shell rewrite.

### Redirects and status codes

- The other name of the `APP_URL` domain: 301 to the configured name, and only
  when `APP_URL` is set.
- A trailing slash: 301 to the version without it.
- An uppercase path: 301 to lowercase.
- An unknown path: **404** with a real page, no longer a 200 app shell.
- `/api/*`: unchanged, still owned by `worker/api.js` and still JSON.

### Structured data

`Organization` and `WebSite` on every page. `WebApplication` on the hub and the
tool pages. `BreadcrumbList` on every inner page. `Article` on the guide,
forecast and methodology pages with `datePublished` and `dateModified`.
`FAQPage` wherever a visible FAQ exists. `Dataset` on the two ephemeris pages,
with `variableMeasured` and the measurement technique.

`sameAs` lists only the one profile that exists:
`https://github.com/Abdulroqeeb19/astraea`. No social handles were invented.

### Content architecture

The hub (`/astrology`) links to every cluster. Each sign page carries today, this
week and this month, all generated from the same sky. The ephemeris page carries
today's ten positions and a day-by-day table for the month. Retrogrades carries
the current state and the next 150 days of computed stations. Forecast carries
the aspects in force and the week's Moon path.

Entity names come from one module (`src/data/content.js`), so a sign, planet or
house is named identically in the app and on the site. Terms are defined where
they first appear.

### Cite-worthy assets

- The method: apparent geocentric longitudes, tropical zodiac, Placidus with an
  automatic Porphyry fallback above the polar circle, Chiron from JPL SBDB
  elements, Lilith as the mean lunar apogee, mean nodes, Part of Fortune by sect.
- The accuracy: under 20 arcseconds for the planets and under 10 for the angles
  against the Swiss Ephemeris at six instants, with the tolerances published and
  the comparison in the test suite.
- The line between computed and written, stated on `/editorial-policy`.
- A real worked chart on `/natal-chart`, computed at request time, that anyone
  can check against another ephemeris.

### Answer-engine formatting

Question-style H2s above 40 to 60 word answers on every pillar and tool page,
numbered steps on the guide, tables for positions and houses, and a visible FAQ
of four to six real questions on each. No FAQ was written to match a query that
has no answer on the page.

### Machine surfaces

- `GET /api/sky/today`: ten bodies, lunar state, retrogrades, no personal data,
  60 requests per 10 minutes per address, `Access-Control-Allow-Origin: *`.
- `GET /api/openapi.json`: OpenAPI 3.1 for that route and `/api/health`.
- `GET /feed.xml`: Atom, one entry per sign plus the sky and lunations, updated
  daily.
- `GET /llms.txt`: a plain-text map. Treated as low cost and unproven, not as a
  ranking lever.

### IndexNow

`worker/seo/index.js` serves `/<INDEXNOW_KEY>.txt` when the secret is set, and
`scripts/indexnow.mjs` reads the live sitemap, verifies that key file, then
submits the URL list. Until the secret exists the route returns 404 and the
script refuses to run.

---

## Keyword to URL map

Six core terms, each with one page that owns it and long-tail variants that are
answered on that page rather than split into thin URLs.

### astrology

| Intent | URL | Notes |
| --- | --- | --- |
| what astrology is and what is computed here | `/astrology` | pillar, key facts, FAQ |
| astrology chart meaning | `/natal-chart/how-to-read-your-birth-chart` | how to read a chart |
| is astrology accurate | `/methodology` | measured accuracy |
| free astrology app | `/` | the app |

### natal chart

| Intent | URL | Notes |
| --- | --- | --- |
| free natal chart calculator | `/natal-chart` | tool page, worked example |
| what is a natal chart | `/natal-chart` | H2 with a direct answer |
| how to read a birth chart | `/natal-chart/how-to-read-your-birth-chart` | guide |
| natal chart houses explained | `/natal-chart/how-to-read-your-birth-chart` | step 2 |
| birth chart with unknown birth time | `/natal-chart` | FAQ entry |
| placidus vs whole sign | `/natal-chart` | FAQ entry |

### horoscope

| Intent | URL | Notes |
| --- | --- | --- |
| daily horoscope | `/horoscope` | index, all twelve |
| aries horoscope today | `/horoscope/aries` | one page per sign |
| taurus weekly horoscope | `/horoscope/taurus` | week section on the sign page |
| leo monthly horoscope | `/horoscope/leo` | month section on the sign page |
| are horoscopes real or calculated | `/horoscope` | explains the method |

### ephemeris

| Intent | URL | Notes |
| --- | --- | --- |
| planetary positions today | `/ephemeris` | today's table |
| ephemeris this month | `/ephemeris` | day-by-day table |
| what is an ephemeris | `/ephemeris` | FAQ |
| mercury retrograde dates | `/ephemeris/retrogrades` | computed stations |
| which planets are retrograde | `/ephemeris/retrogrades` | current state |

### forecast

| Intent | URL | Notes |
| --- | --- | --- |
| current sky | `/forecast` | aspects in force |
| astrology transits today | `/forecast` | aspect table |
| void of course moon meaning | `/forecast` | FAQ |
| what is a transit | `/forecast` | direct answer |

### numerology

| Intent | URL | Notes |
| --- | --- | --- |
| life path number calculator | `/numerology/life-path-number` | server-side calculator |
| what is my life path number | `/numerology/life-path-number` | answer block |
| life path 11 meaning | `/numerology` | number table |
| numerology from name and date | `/numerology` | explains all five numbers |

---

## Validation checklist

Run these against the deployed origin. Each one has a pass condition.

**Sitemap and robots**

- `curl -sI https://HOST/sitemap.xml` returns 200 and `application/xml`.
- `curl -s https://HOST/robots.txt` lists each crawler and one `Sitemap:` line.
- `curl -s https://HOST/robots.txt | grep -c "User-agent"` matches the config
  length. Adding a crawler to `worker/seo/config.js` must change this number.
- Every `<loc>` in the sitemap returns 200. `/horoscope/aries` is a good spot
  check that the dynamic routes are wired.

**Redirects and status**

- `curl -sI https://HOST/natal-chart/` returns 301 to `/natal-chart`.
- `curl -sI https://HOST/Natal-Chart` returns 301 to `/natal-chart`.
- `curl -sI https://HOST/no-such-page` returns **404**, not 200.
- Only one `<link rel="canonical">` per page.

**Rich results**

- Paste `/natal-chart`, `/natal-chart/how-to-read-your-birth-chart`,
  `/ephemeris` and `/horoscope/aries` into the Rich Results Test. Expected:
  no errors, FAQ and breadcrumb eligible, Article eligible on the guide.
- Paste the same URLs into the schema.org validator and confirm `Dataset` and
  `WebApplication` are recognised.

**Core Web Vitals**

- Lighthouse mobile on `/astrology`, `/natal-chart` and `/horoscope/aries`.
  Targets: LCP under 2.5 s, INP under 200 ms, CLS under 0.1.
- Confirm the content pages issue no JavaScript request at all in the network
  panel. That is the point of server rendering them.
- Field data only becomes meaningful after a few weeks of traffic; lab runs are
  a smoke test, not the metric.

**Mobile**

- 360 px width: no horizontal scroll on any page, including the ephemeris table
  (it scrolls inside its own container).
- Tap targets at least 44 px: the header links are 44 px minimum by CSS.
- Keyboard: tab through the header, the skip link and the life path form.

**Search consoles**

- Add the property to Google Search Console, verify with the DNS or HTML method,
  submit `/sitemap.xml`.
- Add the site to Bing Webmaster Tools, which imports from Search Console, and
  submit the same sitemap.
- Set `INDEXNOW_KEY` as a project secret, then run
  `INDEXNOW_KEY=... node scripts/indexnow.mjs --dry` and then without `--dry`.

---

## 90-day roadmap

### Days 1 to 14: get indexed and measured

- Deploy, then verify `/sitemap.xml`, `/robots.txt` and a real 404 in production.
- Google Search Console and Bing Webmaster Tools; submit the sitemap.
- Set `INDEXNOW_KEY`, run the submit script once.
- Add analytics events. The app already has the funnel (landing, chart cast,
  digest signup, share); it needs `chart_generated`, `digest_signup` and `share`
  wired to whatever analytics the owner chooses. This is the one Phase 9 item
  that is not built, because it needs an account decision.
- Build the prompt-tracking sheet: 30 to 50 queries across the six core terms,
  tested monthly in ChatGPT, Gemini, Perplexity and Google AI Overviews, logging
  mentioned, cited or absent, and which competitors appear.

### Days 15 to 45: depth where the data is

- Add a worked example to each sign page drawn from a real chart, so the copy is
  backed by a computation rather than only a description.
- Add `/ephemeris/2027` and a yearly retrograde calendar. It is the one original
  data asset that earns links in December and January.
- Decide the share-link question: keep the fragment, move it to an uploaded
  short link, or generate a chart PNG for sharing. Whichever is chosen, update
  `/privacy` in the same commit.
- Build planet and house pages **only** with a real chart example each.

### Days 46 to 90: authority, not more pages

- Directory and app listings: Product Hunt, AlternativeTo, relevant astrology
  and developer directories, with one consistent name and description.
- Guest content and digital PR built on the retrograde calendar and the accuracy
  test, not on opinion.
- Review the prompt-tracking sheet: promote the pages that get cited, merge or
  rewrite the ones that never appear.
- Re-measure. If a page has impressions but no clicks, the title and description
  are the problem, not the content.

---

## What was not done, and why

- **Lighthouse was not run here.** No browser binary in this workspace. The
  checklist above says exactly where to run it.
- **Search Console and Bing Webmaster were not set up.** They need the owner's
  account, and the site must be verified from it.
- **No analytics were added.** Choosing a provider is the owner's call, and
  adding one without asking would put a third-party script on a page whose whole
  security model is `script-src 'self'`.
- **The share-link finding was reported, not changed.** It touches user data and
  existing URLs.
- **No edge rules were applied.** `EDGE-PROTECTION.md` covers that, and it needs
  a Cloudflare zone the owner controls.
