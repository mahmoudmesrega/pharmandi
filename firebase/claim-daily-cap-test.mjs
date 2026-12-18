// 18 Dec 2026: one account must not be able to fill the claim queue, and a legitimate company must not
// be locked out of its own card. Claims are capped at five a day on the same pattern the applications,
// requests, CVs and plan requests use: the card stamps the UTC midnight of its window in dayStart, the
// counter counters/claimDay_<uid> is raised in the same batch, and the rules prove both.
// PH-55: the free-mail test used to run on every self update, which locked a free-mail account out of
// its own card once the card carried a claim. It now runs only when a claim field changes.
//
//   cd firebase && RULES_FILE=../firebase/firestore.rules \
//     /tmp/emu/node_modules/.bin/firebase emulators:exec --only firestore --project demo-pharmandi \
//     --config firebase.json "node claim-daily-cap-test.mjs"
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { doc, setDoc, getDoc, writeBatch, Timestamp } from 'firebase/firestore';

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
    results.push({ id, name, want, ok: want === 'DENY', detail: String((e && e.message) || e).slice(0, 120) });
  }
}
const as = (uid, email) => env.authenticatedContext(uid, { email, email_verified: true }).firestore();
const midnight = () => { const n = Date.now(); return n - (n % 86400000); };
const claim = (slug, email) => ({ name: 'Cap Claimant', claimCompany: slug, contactEmail: email, claimState: 'pending' });

// exactly what the page does now: stamp the window, raise the counter, write the card, one batch
async function claimWithCounter(db, uid, slug, email) {
  const ms = midnight();
  const ref = doc(db, 'companyCards', uid);
  const cref = doc(db, 'counters', 'claimDay_' + uid);
  const snap = await getDoc(ref);
  const csnap = await getDoc(cref);
  const prevDay = (snap.exists() && snap.data() && snap.data().dayStart && snap.data().dayStart.toMillis) ? snap.data().dayStart.toMillis() : null;
  const next = (prevDay === ms && csnap.exists() && csnap.data()) ? (csnap.data().count || 0) + 1 : 1;
  const data = { ...claim(slug, email), dayStart: Timestamp.fromMillis(ms) };
  if (!snap.exists()) data.ts = Date.now();
  const b = writeBatch(db);
  b.set(cref, { count: next, dayStart: Timestamp.fromMillis(ms) }, { merge: true });
  b.set(ref, data, { merge: true });
  return b.commit();
}

const UID = 'uid-cap-claimant';
const EM = 'sam@distributor-pharma.com';
const db = as(UID, EM);

await expect('CAP-1', 'the first claim of the day is written with its counter', 'ALLOW', () => claimWithCounter(db, UID, 'adwia-pharmaceuticals', EM));
await expect('CAP-2', 'the second claim of the day is allowed', 'ALLOW', () => claimWithCounter(db, UID, 'sedico', EM));
await expect('CAP-3', 'the third claim of the day is allowed', 'ALLOW', () => claimWithCounter(db, UID, 'october-pharma', EM));
await expect('CAP-4', 'the fourth claim of the day is allowed', 'ALLOW', () => claimWithCounter(db, UID, 'marcyrl-pharmaceutical-industries', EM));
await expect('CAP-5', 'the fifth claim of the day is allowed', 'ALLOW', () => claimWithCounter(db, UID, 'acg', EM));
await expect('CAP-6', 'the sixth claim in one day is refused', 'DENY', () => claimWithCounter(db, UID, 'aja-pharma-industries-co-ltd', EM));
await expect('CAP-7', 'a claim written with no counter at all is refused', 'DENY',
  () => setDoc(doc(db, 'companyCards', UID), { ...claim('zambon', EM), dayStart: Timestamp.fromMillis(midnight()) }, { merge: true }));
await expect('CAP-8', 'a card with no claim still writes with no counter', 'ALLOW',
  () => setDoc(doc(as('uid-plain-card', 'plain@distributor-pharma.com'), 'companyCards', 'uid-plain-card'), { name: 'Plain Card', ts: Date.now() }));
await expect('CAP-9', 'a second account has its own five', 'ALLOW',
  () => claimWithCounter(as('uid-other', 'other@distributor-pharma.com'), 'uid-other', 'acg', 'other@distributor-pharma.com'));
await expect('CAP-10', 'the counter cannot be jumped straight to four', 'DENY',
  async () => {
    const em = 'jump@distributor-pharma.com';
    const db2 = as('uid-jump', em);
    const ms = midnight();
    const b = writeBatch(db2);
    b.set(doc(db2, 'counters', 'claimDay_uid-jump'), { count: 4, dayStart: Timestamp.fromMillis(ms) }, { merge: true });
    b.set(doc(db2, 'companyCards', 'uid-jump'), { ...claim('acg', em), dayStart: Timestamp.fromMillis(ms), ts: Date.now() }, { merge: true });
    await b.commit();
  });
// PH-55: a free-mail account that already holds a claim can still edit the rest of its card
await env.withSecurityRulesDisabled(async (ctx) => {
  const d = ctx.firestore();
  await setDoc(doc(d, 'companyCards', 'uid-gmail-claim'), { name: 'Gmail Claimant', claimCompany: 'sedico', contactEmail: 'gm@gmail.com', claimState: 'pending', city: 'Cairo', ts: 1 });
});
const gmail = as('uid-gmail-claim', 'gm@gmail.com');
await expect('PH55-1', 'a free-mail account with an existing claim can change its city', 'ALLOW',
  () => setDoc(doc(gmail, 'companyCards', 'uid-gmail-claim'), { city: 'Alexandria' }, { merge: true }));
await expect('PH55-2', 'the same account still cannot open a new claim', 'DENY',
  () => claimWithCounter(gmail, 'uid-gmail-claim', 'acg', 'gm@gmail.com'));
await expect('PH55-3', 'the same account can clear its own claim', 'ALLOW',
  () => setDoc(doc(gmail, 'companyCards', 'uid-gmail-claim'), { claimCompany: '', claimState: '' }, { merge: true }));
await expect('PH55-4', 'a work-address holder can still change a claim', 'ALLOW',
  () => claimWithCounter(as('uid-work-claim', 'w@distributor-pharma.com'), 'uid-work-claim', 'acg', 'w@distributor-pharma.com'));

for (const r of results) console.log((r.ok ? 'PASS ' : 'FAIL ') + r.id + '  ' + r.name + (r.detail ? '  (' + r.detail + ')' : ''));
const failed = results.filter((r) => !r.ok).length;
console.log('');
console.log((results.length - failed) + '/' + results.length + ' passed');
await env.cleanup();
process.exit(failed ? 1 : 0);
