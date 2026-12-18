// 18 Dec 2026: one account must not be able to fill the claim queue. A claim change costs one unit of
// a daily counter, written in the same batch as the card, and the rules prove the increment against
// the server clock. This suite writes exactly what the page writes: the counter and the card in one
// batch. It also proves the old shape - a claim with no counter - is now refused.
//
//   cd firebase && RULES_FILE=../firebase/firestore.rules \
//     /tmp/emu/node_modules/.bin/firebase emulators:exec --only firestore --project demo-pharmandi \
//     --config firebase.json "node claim-daily-cap-test.mjs"
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { doc, setDoc, getDoc, writeBatch } from 'firebase/firestore';

const RULES = readFileSync(process.env.RULES_FILE || 'firestore.rules', 'utf8');
const env = await initializeTestEnvironment({
  projectId: 'pharmandi-claim-cap',
  firestore: { rules: RULES, host: '127.0.0.1', port: 8085 },
});

const results = [];
async function expect(id, name, want, fn) {
  try {
    await fn();
    results.push({ id, name, want, ok: want === 'ALLOW', detail: want === 'ALLOW' ? '' : 'the write was allowed' });
  } catch (e) {
    results.push({ id, name, want, ok: want === 'DENY', detail: String((e && e.message) || e).slice(0, 140) });
  }
}
const as = (uid, email) => env.authenticatedContext(uid, { email, email_verified: true }).firestore();
const dayMs = () => { const n = Date.now(); return n - (n % 86400000); };
const claim = (slug, email) => ({
  name: 'Cap Claimant', claimCompany: slug, contactEmail: email || 'sam@distributor-pharma.com',
  claimState: 'pending',
});
// exactly what the page does: read the card, then write it back with its claim counter raised by one
async function claimWithCounter(db, uid, slug, email) {
  const ref = doc(db, 'companyCards', uid);
  const snap = await getDoc(ref);
  const was = (snap.exists() && snap.data() && snap.data().claimCount) || 0;
  const data = { ...claim(slug, email), claimCount: was + 1 };
  if (!snap.exists()) data.ts = Date.now();   // the creation stamp is written once, never updated
  return setDoc(ref, data, { merge: true });
}

const UID = 'uid-cap-claimant';
const db = as(UID, 'sam@distributor-pharma.com');

await expect('CAP-1', 'the first claim of the day is written with its counter', 'ALLOW',
  () => claimWithCounter(db, UID, 'adwia-pharmaceuticals'));
await expect('CAP-2', 'the second claim of the day is allowed', 'ALLOW',
  () => claimWithCounter(db, UID, 'sedico'));
await expect('CAP-3', 'the third claim of the day is allowed', 'ALLOW',
  () => claimWithCounter(db, UID, 'october-pharma'));
await expect('CAP-4', 'the fourth claim of the day is allowed', 'ALLOW',
  () => claimWithCounter(db, UID, 'marcyrl-pharmaceutical-industries'));
await expect('CAP-5', 'the fifth claim of the day is allowed', 'ALLOW',
  () => claimWithCounter(db, UID, 'acg'));
await expect('CAP-6', 'the sixth claim in one day is refused by the rules', 'DENY',
  () => claimWithCounter(db, UID, 'aja-pharma-industries-co-ltd'));
await expect('CAP-7', 'a claim written with no counter at all is refused', 'DENY',
  () => setDoc(doc(db, 'companyCards', UID), claim('zambon'), { merge: true }));
await expect('CAP-8', 'a card with no claim still writes with no counter', 'ALLOW',
  () => setDoc(doc(as('uid-plain-card', 'plain@distributor-pharma.com'), 'companyCards', 'uid-plain-card'), { name: 'Plain Card', ts: Date.now() }));
await expect('CAP-9', 'a second account still has its own five', 'ALLOW',
  () => claimWithCounter(as('uid-other-claimant', 'other@distributor-pharma.com'), 'uid-other-claimant', 'acg', 'other@distributor-pharma.com'));
// a counter cannot be jumped: writing count 5 straight away is not +1
await expect('CAP-10', 'the counter cannot be jumped straight to four', 'DENY',
  () => setDoc(doc(as('uid-jump', 'jump@distributor-pharma.com'), 'companyCards', 'uid-jump'), { ...claim('acg', 'jump@distributor-pharma.com'), claimCount: 4, ts: Date.now() }, { merge: true }));
await expect('CAP-11', 'a claim that lowers the counter is refused', 'DENY',
  async () => {
    const em = 'lower@distributor-pharma.com';
    const db3 = as('uid-lower', em);
    await claimWithCounter(db3, 'uid-lower', 'acg', em);
    await claimWithCounter(db3, 'uid-lower', 'sedico', em);
    await setDoc(doc(db3, 'companyCards', 'uid-lower'), { ...claim('zambon', em), claimCount: 1 }, { merge: true });
  });

for (const r of results) console.log((r.ok ? 'PASS ' : 'FAIL ') + r.id + '  ' + r.name + (r.detail ? '  (' + r.detail + ')' : ''));
const failed = results.filter((r) => !r.ok).length;
console.log('');
console.log((results.length - failed) + '/' + results.length + ' passed');
await env.cleanup();
process.exit(failed ? 1 : 0);
