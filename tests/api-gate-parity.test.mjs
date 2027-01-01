/* 28 Dec 2026, his brief (section B): one Gold Seal entitlement, and every restricted service reads the
   same test. CVs were already covered by scripts/test-ph37-cv-gate-parity.mjs; the API records were not,
   and the page and the rules had drifted apart. This test states what each layer does today, so a future
   change to either one has to be deliberate.

   THE DIVERGENCE IT RECORDS: the rules' apiData read is isAdmin() || (signedIn() && notSuspended() &&
   goldSealed()) - the seal alone. The page's apiGateState() additionally requires ACCT.verified===true.
   The page is therefore stricter than the database: nobody sees the API records on the page who the rules
   would refuse, but the page is deciding something the rules do not. Which side moves is his call, so this
   test pins today's state instead of changing it. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const rules = readFileSync(new URL('../firebase/firestore.rules', import.meta.url), 'utf8');
const page = readFileSync(new URL('../site/index.html', import.meta.url), 'utf8');

/* One seal test per runtime, and both restricted services read it. The runtimes cannot share code - rules
   language, browser script and Worker are three different places - so parity is asserted, not imported. */
test('the rules have one seal test, and the CV read and the API read both call it', () => {
  assert.equal((rules.match(/function goldSealed\(\)/g) || []).length, 1, 'one goldSealed() in the rules');
  const cv = rules.match(/function cvAccess\(\) \{[\s\S]*?\n {4}\}/);
  assert.ok(cv, 'cvAccess() is defined');
  assert.match(cv[0], /goldSealed\(\)/, 'cvAccess() reads the one seal test');
  /* 1 Jan 2027: the apiData read IS the seal test again, because that is what the deployed ruleset has
     always said and the repo had drifted from it. What this replaced, quoted so nobody reads the change
     as a tightening to go green:
       assert.match(rules, /match \/apiData\/\{docId\} \{[\s\S]*?allow read: if true;/,
         'the apiData read is open, by his 31 Dec decision');
     That assertion rested on a 31 Dec comment in firestore.rules attributing the open catalogue to him.
     There is no record of that decision, and the deployed rules never served it: read signed out on the
     live site on 1 January, the APIs page shows the approved-companies gate, not the records. Making the
     catalogue public is a rules change that needs his explicit approval and a deploy of those rules
     before this test is loosened to match - never a test edit first. */
  assert.match(rules, /match \/apiData\/\{docId\} \{[\s\S]*?allow read: if isAdmin\(\) \|\| \(signedIn\(\) && notSuspended\(\) && goldSealed\(\)\);/,
    'the apiData read is the seal test, exactly as the deployed ruleset has it');
  assert.match(rules, /match \/apiData\/\{docId\} \{[\s\S]*?allow write: if false;/,
    'and nobody writes the API records from the page');
});

test('the page has one seal test, and the API gate and the CV view both read it', () => {
  assert.equal((page.match(/function mySealOk\(\)/g) || []).length, 1, 'one mySealOk() in the page');
  const api = page.match(/function apiGateState\(\)\{[\s\S]*?\n\}/);
  assert.ok(api && /hasGoldSeal\(\)/.test(api[0]), 'the API gate reads hasGoldSeal()');
  const cv = page.match(/function cvViewer\(\)\{[\s\S]*?\n\}/);
  assert.ok(cv && /mySealOk\(\)|hasGoldSeal\(\)/.test(cv[0]), 'the CV view reads the seal test');
});

/* 28 Dec 2026: the page used to add ACCT.verified to the API gate, which the rules do not test. The page
   now matches the rules, and this test keeps it that way in both directions. */
test('the API gate is the seal alone, on both sides: email verification is not part of it', () => {
  const api = page.match(/function apiGateState\(\)\{[\s\S]*?\n\}/)[0];
  assert.ok(!/a\.verified\s*===/.test(api), 'the page gate no longer tests verification');
  const block = rules.match(/match \/apiData\/\{docId\} \{[\s\S]*?\n {4}\}/)[0];
  assert.ok(!/verified/i.test(block), 'the rules do not test email verification on the API records');
});
