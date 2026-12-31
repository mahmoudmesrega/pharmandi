/* AUD-11 (his 27 Dec brief): the CV tab a company sees must be either built on the database rules or hidden
   until it is ready - "do not implement a client-only filter as a substitute for database authorization".

   What the branch does, and what this pins:
   - the list is fetched only for an entitled viewer (cvViewer().ok): the admin, or a sealed verified company;
   - everyone else gets the lock card, so there is no list to filter in the browser;
   - the rules decide the read: isAdmin() || isSelf(applicantUid) || (cvAccess() && status == 'approved'),
     so a company can never read another company's pending or rejected CV whatever the page draws. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const page = readFileSync(new URL('../site/index.html', import.meta.url), 'utf8');
const rules = readFileSync(new URL('../firebase/firestore.rules', import.meta.url), 'utf8');

test('the whole list is fetched only for an entitled viewer', () => {
  const load = page.match(/function cvLoad\(\)\{[\s\S]*?\n\}/)[0];
  assert.match(load, /if\(ownerMode && BE\.listCvsAll\) p = BE\.listCvsAll\(\);/,
    'the admin reads everything, and only the admin');
  assert.match(load, /else if\(v\.ok\) p = BE\.listCvs\(\);/, 'the company list needs cvViewer().ok');
  assert.match(load, /else p = \(ACCT&&ACCT\.uid&&BE\.myCvs\) \? BE\.myCvs\(ACCT\.uid\)/,
    'everyone else reads their own rows by uid, never the collection');
});

test('without entitlement the page draws the lock card and no list', () => {
  const render = page.match(/function renderCvs\(\)\{[\s\S]*?\n\}/)[0];
  assert.match(render, /if\(!v\.ok\)\{[^}]*cvLockCard\(\); return; \}/,
    'the not-entitled branch returns after the lock card, before any list is built');
  assert.ok(render.indexOf('cvLockCard()') < render.indexOf('var list=CVS.filter'),
    'the lock card comes before the list construction');
});

test('the rules, not the page, decide who reads a CV', () => {
  const block = rules.match(/match \/cvs\/\{cvId\} \{[\s\S]*?\n {4}\}/)[0];
  assert.match(block, /allow read: if isAdmin\(\) \|\| isSelf\(resource\.data\.applicantUid\)/,
    'the admin and the applicant');
  /* 31 Dec 2026 (5e057ee9): a CV is live on submit, so a sealed company reads approved and pending
     ones; 'hidden' and 'rejected' are the admin's two ways of taking one away and neither is served. */
  assert.match(block, /\|\| \(cvAccess\(\) && resource\.data\.status in \['approved','pending'\]\)/,
    'a sealed company sees approved and pending CVs - hidden and rejected are refused by the database');
});

test('the seal test behind cvAccess is the gold seal, with no plan or grant path', () => {
  const cv = rules.match(/function cvAccess\(\) \{[\s\S]*?\n {4}\}/)[0];
  assert.match(cv, /goldSealed\(\)/, 'cvAccess reads goldSealed()');
  assert.ok(!/cvGrant|premium|plus/.test(cv), 'no paid-plan or grant branch is left in the CV rule');
});
