/* The Gold Seal is one entitlement and every layer must ask the same question (his brief, 28 Dec 2026,
   section B). These tests read the three sources - the rules, the Upload Worker and the page - and fail if
   any of them grows its own answer again: a plan path, a grant path, an admin shortcut, or a seal without a
   lapse. They are static by design: the emulator suite proves behaviour, this proves the shape stays.
   Run: node --test tests/gold-seal-entitlement.test.mjs */
import { test } from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url).pathname;
const rules = readFileSync(root + 'firebase/firestore.rules', 'utf8');
const worker = readFileSync(root + 'workers/pharmandi-upload/worker.js', 'utf8');
const page = readFileSync(root + 'site/index.html', 'utf8');

function block(src, from, to) {
  const a = src.indexOf(from);
  const b = src.indexOf(to, a);
  assert.ok(a > -1 && b > a, `could not find ${from} .. ${to}`);
  return src.slice(a, b);
}

const cvAccess = block(rules, 'function cvAccess()', '\n    function ');
const goldSealed = block(rules, 'function goldSealed()', 'function cvAccess()');
const sealLive = block(rules, 'function sealLive()', 'function goldSealed()');
const cvReader = block(worker, 'async function cvReader(user)', 'async function goldSealed(user)');
const workerSeal = block(worker, 'async function goldSealed(user)', '\n}\n');

test('the rules CV gate is the Gold Seal and nothing else', () => {
  assert.match(cvAccess, /goldSealed\(\)/, 'cvAccess must ask goldSealed()');
  assert.doesNotMatch(cvAccess.replace(/\/\*[\s\S]*?\*\//g, ''), /premium|plus|cvGrant/, 'no plan or grant path may remain in cvAccess()');
});

test('the rules seal needs the owner binding, a yellow badge and a live seal', () => {
  assert.match(goldSealed, /ownsCompanyPage\(myClaimSlug\(\)\)/, 'the owner binding is required');
  assert.match(goldSealed, /badge[^\n]*yellow/, 'a yellow badge is required');
  assert.match(goldSealed, /sealLive\(\)/, 'the lapse test is required');
  assert.match(sealLive, /sealUntil/, 'sealLive reads sealUntil');
  assert.match(sealLive, /request\.time/, 'the lapse is measured against the server clock');
});

test('a seal is admin-written only, and never carries admin rights', () => {
  assert.match(rules, /allow update: if isAdmin\(\)\s*\n\s*&& request\.resource\.data\.diff\(resource\.data\)\.affectedKeys\(\)\.hasOnly\(\['name', 'verified', 'badge', 'approvedAt', 'sealSource', 'sealUntil'\]\)/,
    'the company document stays admin-only, with the two entitlement fields in the allowlist');
  assert.match(rules, /function isAdmin\(\)/, 'isAdmin exists');
  assert.doesNotMatch(goldSealed, /isAdmin|admins\//, 'the seal must not read the admin collection');
});

const stripComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

test('the upload worker answers with the same test', () => {
  assert.match(cvReader, /goldSealed\(user\)/, 'cvReader asks goldSealed');
  assert.doesNotMatch(stripComments(cvReader), /premium|plus|cvGrant/, 'no plan or grant path may remain in cvReader');
  assert.match(workerSeal, /badge'\) !== 'yellow'/, 'the worker reads the same yellow badge');
  assert.match(workerSeal, /sealUntil/, 'the worker honours the lapse');
  assert.match(workerSeal, /companyOwners\//, 'the worker reads the owner binding');
});

test('the page draws from the seal and does not invent admin', () => {
  const mySeal = block(page, 'function mySealOk(){', 'function hasGoldSeal');
  assert.match(mySeal, /yellow/, 'the page reads the yellow seal');
  assert.doesNotMatch(mySeal, /ownerMode|isOwner|isAdmin/, 'the seal is not admin');
});

test('the trial and the subscription are distinguishable on the document', () => {
  assert.match(rules, /sealSource in \['manual', 'subscription'\]/, 'sealSource is constrained to the two sources');
  assert.match(rules, /sealUntil' in d\) \|\| d\.sealUntil is int/, 'sealUntil is an int');
});
