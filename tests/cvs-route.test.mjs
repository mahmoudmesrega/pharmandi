/* NEW-08 (28 Dec 2026, his decision): /cvs.html stops returning 404 with a redirect to /#cvs and nothing
   else - no new design, no new content, no new section. Nothing on the site links to it; a real standalone
   CV page would be a design decision he has not asked for. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const page = readFileSync(new URL('../site/cvs.html', import.meta.url), 'utf8');

test('/cvs.html sends the visitor to the CV section, three ways', () => {
  assert.match(page, /<link rel="canonical" href="https:\/\/pharmandi\.com\/#cvs">/, 'canonical points at the section');
  assert.match(page, /<meta http-equiv="refresh" content="0; url=\/#cvs">/, 'works with JavaScript off');
  assert.match(page, /location\.replace\('\/#cvs'\)/, 'and with it on');
  assert.match(page, /<a href="\/#cvs">/, 'and a link for anyone who wants to click');
});

test('it carries no content of its own and stays out of the index', () => {
  assert.match(page, /<meta name="robots" content="noindex">/, 'a redirect is not a page to index');
  assert.ok(!/cvs-list|cv-card|data-cv/.test(page), 'no CV markup is invented here');
});
