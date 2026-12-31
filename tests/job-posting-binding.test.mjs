/* His rule (3:40 27 Dec, and his brief section D): only a company carrying the gold seal posts job ads, and
   an unrelated account must not speak as a company it does not own. Moderation is not authorization - an ad
   waiting in the queue has already claimed the company's name.

   What the rule now says (firebase/firestore.rules, okAd): a marketplace ad (kind 'machine') is unchanged -
   any verified, unsuspended account may post one, pending approval. A job ad (kind 'job') must carry a
   companyUid equal to the poster's own uid, the poster must hold the gold seal, and the name on the ad must
   be the name on the poster's own card. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const rules = readFileSync(new URL('../firebase/firestore.rules', import.meta.url), 'utf8');
const okAd = rules.match(/function okAd\(d\) \{[\s\S]*?\n {4}\}/)[0];

test('a job ad is bound to the poster own sealed company page', () => {
  assert.match(okAd, /&& \(d\.kind == 'machine' \|\| \(/, 'the marketplace ad is exempt and only that');
  assert.match(okAd, /d\.keys\(\)\.hasAny\(\['companyUid'\]\)\s*\n\s*&& goldSealed\(\)/,
    'a job ad must carry the binding and the poster must hold the gold seal');
  assert.match(okAd, /get\(\/databases\/\$\(database\)\/documents\/companyCards\/\$\(request\.auth\.uid\)\)\.data\.get\('name', ''\) == d\.company/,
    'and the name on the ad must be the name on the poster own card');
});

test('the existing binding rule still holds for any ad that carries a companyUid', () => {
  assert.match(okAd, /d\.companyUid == request\.auth\.uid/, 'the uid on the ad is the poster');
  assert.match(okAd, /exists\(\/databases\/\$\(database\)\/documents\/companyCards\/\$\(d\.companyUid\)\)/,
    'the card must exist');
});

test('marketplace ads keep their rule: verified, unsuspended, pending, no company claimed', () => {
  const ads = rules.match(/match \/ads\/\{adId\} \{[\s\S]*?\n {4}\}/)[0];
  assert.match(ads, /allow create: if verifiedUser\(\) && notSuspended\(\) && okAd\(request\.resource\.data\)/,
    'the create gate itself is unchanged');
  assert.match(okAd, /d\.status == 'pending'/, 'still pending until the admin approves it');
  /* the exemption is a disjunction: the seal branch is reached only when kind is not 'machine' */
  assert.match(okAd, /d\.kind == 'machine' \|\| \(\s*\n\s*d\.keys\(\)\.hasAny/, 'machine ads short-circuit before the seal test');
});
