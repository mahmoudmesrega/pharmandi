/* The data-loss bug found on the live site, 28 Dec 2026: a company that has never saved from the dashboard
   has no companyProfiles document, so the form opened with every field blank over a record full of content,
   and a save from that form wrote the blanks over fields the company never saw.

   The fix has two halves and both are pinned here: the form opens with the record's own values when the
   database has nothing, and a save sends only the fields the person actually changed. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const page = readFileSync(new URL('../site/index.html', import.meta.url), 'utf8');
const build = readFileSync(new URL('../scripts/build-site.mjs', import.meta.url), 'utf8');

test('the build publishes the record fields the dashboard needs, per company', () => {
  assert.match(build, /dist\/data\/co/, 'a per-company folder is written into dist/data');
  assert.match(build, /dashboards\[slug\] = \{/, 'one entry per company');
  for (const k of ['nameAr', 'nameEn', 'oneLineAr', 'oneLineEn', 'addressAr', 'addressEn', 'site', 'phone', 'email', 'founded', 'logo'])
    assert.match(build, new RegExp(k + ':'), 'the record JSON carries ' + k);
});

test('the dashboard opens with the record when the database has nothing', () => {
  assert.match(page, /if\(!PROF \|\| !Object\.keys\(PROF\)\.length\)\{[\s\S]{0,400}fetch\('\/data\/co\//,
    'an empty profile falls back to the published record');
  assert.match(page, /PROF\.__fromRecord=true/, 'and the form knows where the values came from');
});

test('a save sends only what changed', () => {
  assert.match(page, /var changed=\{\};[\s\S]{0,500}if\(!Object\.keys\(changed\)\.length\)/, 'nothing changed is not a write');
  assert.match(page, /d=changed;/, 'the save body is the changed fields only');
  const fn = page.match(/function savePage\(\)\{[\s\S]*?\n  \}/)[0];
  assert.ok(fn.indexOf('d=changed;') < fn.indexOf('BE.saveCompanyProfile'), 'the filter runs before the write');
});

test('the snapshot is taken when the form is filled, not when it is saved', () => {
  const load = page.match(/function load\(\)\{[\s\S]*?\n  \}/)[0];
  assert.match(load, /fillPage\(\); snap\(\);/, 'the snapshot is taken right after the form is filled');
});
