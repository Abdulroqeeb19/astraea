import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ALL_REMEDIES } from '../src/lib/remedies.js';

const APPROVED_SOURCE_DOMAINS = [
  'abjournals.org',
  'academicjournals.org',
  'archive.org',
  'arcjournals.org',
  'astrostyle.com',
  'astrology.com',
  'books.google.com',
  'doi.org',
  'en.khanacademy.org',
  'en.wikisource.org',
  'feliciabender.com',
  'globalcritical.barefield.ua.edu',
  'igbostudies.org',
  'journals.ezenwaohaetorc.org',
  'journals.unizik.edu.ng',
  'link.springer.com',
  'penelope.uchicago.edu',
  'quran.com',
  'resources.metmuseum.org',
  'science.nasa.gov',
  'sunnah.com',
  'theconversation.com',
  'www.ajol.info',
  'www.biblegateway.com',
  'www.contemplativeoutreach.org',
  'www.ignatianspirituality.com',
  'www.ijih.org',
  'www.nhs.uk',
  'www.nhsinform.scot',
  'www.oca.org',
  'www.scirp.net',
  'www.usccb.org',
];

function isApprovedHost(hostname) {
  const host = hostname.toLowerCase();
  return APPROVED_SOURCE_DOMAINS.some((domain) => host === domain || host.endsWith(`.${domain}`));
}

test('every remedy has at least one source with one approved URL', () => {
  for (const remedy of ALL_REMEDIES) {
    assert.ok(Array.isArray(remedy.sources) && remedy.sources.length > 0, `${remedy.id} has no sources`);
    for (const [index, source] of remedy.sources.entries()) {
      const label = `${remedy.id} source ${index + 1}`;
      assert.equal(typeof source, 'string', `${label} is not text`);
      assert.ok(source.trim().length > 0, `${label} is empty`);
      const urls = source.match(/https?:\/\/\S+/g) || [];
      assert.equal(urls.length, 1, `${label} must contain exactly one http(s) URL`);
      let url;
      try {
        url = new URL(urls[0].replace(/[),.;]+$/, ''));
      } catch (error) {
        assert.fail(`${label} has an invalid URL: ${urls[0]}`);
      }
      assert.ok(url.protocol === 'http:' || url.protocol === 'https:', `${label} is not an http(s) URL`);
      assert.ok(isApprovedHost(url.hostname), `${label} uses unapproved domain ${url.hostname}`);
    }
  }
});
