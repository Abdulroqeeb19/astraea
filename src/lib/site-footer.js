/**
 * One footer for the app and the public pages.
 *
 * Links are grouped by the section labels used in the app header, so a reader
 * meets the same names in the header, the phone bar and the footer.
 */
import { APP_ROUTES } from './app-routes.js';

const COLUMNS = [
  {
    title: 'Everyday',
    links: [
      ['Today', APP_ROUTES.today],
      ['Numbers', APP_ROUTES.numerology],
      ['Journal', APP_ROUTES.journal],
    ],
  },
  {
    title: 'Chart',
    links: [
      ['Chart', APP_ROUTES.chart],
      ['Analysis', APP_ROUTES.analysis],
      ['Money and work', APP_ROUTES.vocation],
      ['Playbook', APP_ROUTES.playbook],
      ['Remedies', APP_ROUTES.remedies],
      ['Synastry', APP_ROUTES.synastry],
    ],
  },
  {
    title: 'Timing',
    links: [
      ['Calendar', APP_ROUTES.calendar],
      ['Sky events', APP_ROUTES.events],
      ['Best dates', APP_ROUTES.election],
    ],
  },
  {
    title: 'Learn',
    links: [
      ['Astrology', '/astrology'],
      ['Natal chart', '/natal-chart'],
      ['How to read your birth chart', '/natal-chart/how-to-read-your-birth-chart'],
      ['Horoscope', '/horoscope'],
      ['Ephemeris', '/ephemeris'],
      ['Retrogrades', '/ephemeris/retrogrades'],
      ['Forecast', '/forecast'],
      ['Numerology', '/numerology'],
      ['Daily email', '/daily-digest'],
    ],
  },
  {
    title: 'Trust',
    links: [
      ['About', '/about'],
      ['Methodology', '/methodology'],
      ['Editorial policy', '/editorial-policy'],
      ['Corrections', '/corrections'],
      ['Privacy', '/privacy'],
      ['Terms', '/terms'],
      ['Contact', '/contact'],
    ],
  },
];

export function siteFooter() {
  return `<footer class="site"><div class="wrap">
  <div class="cols">
    <div class="foot-brand">
      <h4>Cosmoryth</h4>
      <p class="small">A natal chart cast in your browser and compared with the current sky.</p>
      <p class="small"><a href="/">Open the app</a></p>
    </div>
    ${COLUMNS.map((col) => `<div><h4>${col.title}</h4><ul>
      ${col.links.map(([label, href]) => `<li><a href="${href}">${label}</a></li>`).join('\n      ')}
    </ul></div>`).join('\n    ')}
  </div>
  <p class="legal">Astrology is offered for entertainment and reflection; it is not medical, legal, financial or safety advice. A timing and reflection tool, not a verdict.</p>
</div></footer>`;
}
