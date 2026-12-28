import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ALL_REMEDIES, SOURCES } from '../src/lib/remedies.js';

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
  'najp.journal.unizik.edu.ng',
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

test('every source record has an approved URL', () => {
  assert.ok(Array.isArray(SOURCES) && SOURCES.length > 0);
  for (const source of SOURCES) {
    let url;
    try { url = new URL(source.url); } catch (e) { assert.fail(`${source.id} has invalid URL`); }
    assert.ok(url.protocol === 'http:' || url.protocol === 'https:', `${source.id} is not http(s)`);
    assert.ok(isApprovedHost(url.hostname), `${source.id} uses unapproved domain ${url.hostname}`);
  }
});

test('every remedy has at least one source ref pointing to an existing source', () => {
  const ids = new Set(SOURCES.map((s) => s.id));
  for (const remedy of ALL_REMEDIES) {
    assert.ok(Array.isArray(remedy.source_refs) && remedy.source_refs.length > 0, `${remedy.id} has no source refs`);
    for (const ref of remedy.source_refs) {
      assert.ok(ids.has(ref.source_id), `${remedy.id} references missing source ${ref.source_id}`);
    }
  }
});
