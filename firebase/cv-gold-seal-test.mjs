// 17 Dec 2026: the gold seal opens the CVs, and only the account the owner approved for the company
// carrying it. The hole this suite was written for: goldSealed() read the slug off the caller's own
// card, and an account writes its own card, so any account could assert a yellow company's slug and
// read every CV. Run it against the rules file twice - once before the fix, once after - so the
// result is a before/after and not a claim.
//
//   cd firebase && RULES_FILE=../firebase/firestore.rules \
//     /tmp/emu/node_modules/.bin/firebase emulators:exec --only firestore --project demo-pharmandi \
//     --config firebase.json "node cv-gold-seal-test.mjs"
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { doc, setDoc, getDoc } from 'firebase/firestore';

const RULES = readFileSync(process.env.RULES_FILE || 'firestore.rules', 'utf8');
const env = await initializeTestEnvironment({
  projectId: 'pharmandi-gold-seal',
  firestore: { rules: RULES, host: '127.0.0.1', port: 8085 },
});
const results = [];
async function expect(id, name, want, fn) {
  try { await fn(); results.push({ id, name, want, ok: want === 'ALLOW', detail: want === 'ALLOW' ? '' : 'the read was allowed' }); }
  catch (e) { results.push({ id, name, want, ok: want === 'DENY', detail: String((e && e.message) || e).slice(0, 110) }); }
}
const as = (uid, email, verified = true) => env.authenticatedContext(uid, { email, email_verified: verified }).firestore();
const OWNER = 'uid-approved-owner';
const ATTACKER = 'uid-attacker';

await env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  // the company the owner approved for OWNER, carrying the gold seal
  await setDoc(doc(db, 'companies', 'yellow-co'), { name: 'Yellow Co', badge: 'yellow', approvedUid: OWNER, approvedBy: 'owner@pharmandi.com' });
  await setDoc(doc(db, 'companyOwners', 'yellow-co'), { approvedUid: OWNER, approvedBy: 'owner@pharmandi.com'  });
  // a company with a blue seal, so "sealed" is not enough on its own
  await setDoc(doc(db, 'companies', 'blue-co'), { name: 'Blue Co', badge: 'blue', approvedUid: ATTACKER });
  await setDoc(doc(db, 'companyOwners', 'blue-co'), { approvedUid: ATTACKER  });
  // one approved CV, public half and private half
  await setDoc(doc(db, 'cvs', 'cv1'), { applicantUid: 'uid-candidate', status: 'approved', cvName: 'cv.pdf' });
  await setDoc(doc(db, 'cvs_private', 'cv1'), { applicantUid: 'uid-candidate', email: 'cand@example.com', phone: '0100' });
  // the owner's own card carries its own company
  await setDoc(doc(db, 'companyCards', OWNER), { name: 'Yellow Co', claimCompany: 'yellow-co', contactEmail: 'boss@yellow-co.com', claimState: 'pending' });
  // the attacker writes the yellow company's slug onto its own card - the whole attack
  await setDoc(doc(db, 'companyCards', ATTACKER), { name: 'Anything', claimCompany: 'yellow-co', contactEmail: 'sam@other-co.com', claimState: 'pending' });
  await setDoc(doc(db, 'companyCards', 'uid-unverified'), { name: 'X', claimCompany: 'yellow-co', contactEmail: 'x@other-co.com', claimState: 'pending' });
  await setDoc(doc(db, 'companyCards', 'uid-bluer'), { name: 'B', claimCompany: 'blue-co', contactEmail: 'b@blue-co.com', claimState: 'pending' });
});

// GS-1..2: the attack
await expect('GS-1', 'an account asserting a yellow company it does not own reads no CV', 'DENY',
  () => getDoc(doc(as(ATTACKER, 'sam@other-co.com'), 'cvs', 'cv1')));
await expect('GS-2', 'the same account reads no private CV record', 'DENY',
  () => getDoc(doc(as(ATTACKER, 'sam@other-co.com'), 'cvs_private', 'cv1')));
// GS-3..4: the same assertion from an unverified address
await expect('GS-3', 'an unverified account asserting the same slug reads no CV', 'DENY',
  () => getDoc(doc(as('uid-unverified', 'x@other-co.com', false), 'cvs', 'cv1')));
await expect('GS-4', 'an unverified account asserting the same slug reads no private CV record', 'DENY',
  () => getDoc(doc(as('uid-unverified', 'x@other-co.com', false), 'cvs_private', 'cv1')));
// GS-5: a blue seal opens nothing, even for the account that owns it
await expect('GS-5', 'a blue-sealed company it does own still reads no CV', 'DENY',
  () => getDoc(doc(as('uid-bluer', 'b@blue-co.com'), 'cvs', 'cv1')));
// GS-6..7: the approved owner keeps the CVs
await expect('GS-6', 'the approved owner of the yellow company reads the CV', 'ALLOW',
  () => getDoc(doc(as(OWNER, 'boss@yellow-co.com'), 'cvs', 'cv1')));
await expect('GS-7', 'the approved owner reads the private CV record', 'ALLOW',
  () => getDoc(doc(as(OWNER, 'boss@yellow-co.com'), 'cvs_private', 'cv1')));
// GS-8: no card at all
await expect('GS-8', 'an account with no card at all reads no CV', 'DENY',
  () => getDoc(doc(as('uid-nobody', 'n@nowhere.com'), 'cvs', 'cv1')));

const pass = results.filter((r) => r.ok).length;
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'} ${r.id} ${r.name} (want ${r.want})${r.detail ? ' | ' + r.detail : ''}`);
console.log(`\n${pass}/${results.length} passed`);
await env.cleanup();
process.exit(pass === results.length ? 0 : 1);
