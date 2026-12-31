// 18 Dec 2026, the owner's rule: the site is open to everyone except the API and the CVs, which are for
// companies he has verified by hand. The API used to be a public file; it now lives in apiData/ and this
// suite proves the rule in both directions, plus suspension and the signed-out caller.
//
//   cd firebase && RULES_FILE=../firebase/firestore.rules \
//     /tmp/emu/node_modules/.bin/firebase emulators:exec --only firestore --project demo-pharmandi \
//     --config firebase.json "node api-gate-test.mjs"
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { doc, setDoc, getDoc, getDocs, collection } from 'firebase/firestore';

const RULES = readFileSync(process.env.RULES_FILE || 'firestore.rules', 'utf8');
const env = await initializeTestEnvironment({
  projectId: 'pharmandi-api-gate',
  firestore: { rules: RULES, host: '127.0.0.1', port: 8085 },
});

const results = [];
async function expect(id, name, want, fn) {
  try {
    const out = await fn();
    results.push({ id, name, want, ok: want === 'ALLOW', detail: want === 'ALLOW' ? '' : 'the read was allowed' });
    return out;
  } catch (e) {
    results.push({ id, name, want, ok: want === 'DENY', detail: String((e && e.message) || e).slice(0, 120) });
    return null;
  }
}
const as = (uid, email) => env.authenticatedContext(uid, { email, email_verified: true }).firestore();

/* 26 Dec 2026: these fixtures were a release behind the rules they test. Read of apiData now needs a
   company page of one's own and the yellow seal on it (goldSealed()), and the fixtures still built the
   older shape - a verified account on a paid plan - so the suite proved a rule that no longer exists.
   The shape below is the one the site writes: a card claiming a slug, the owner row for that slug, and
   the seal on the company document. The cases assert exactly what they asserted before. */
await env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  await setDoc(doc(db, 'apiData', 'sup-000'), { kind: 'sup', items: [{ co: 'Acme API', s: 'Egypt', t: 'api' }] });
  await setDoc(doc(db, 'apiData', 'unv-000'), { kind: 'unv', items: [{ a: 'WHO record' }] });
  // a company with the seal: card -> claimed slug -> owner row -> yellow badge
  await setDoc(doc(db, 'companyCards', 'uid-sealed'), { claimCompany: 'acme-pharma' });
  await setDoc(doc(db, 'companyOwners', 'acme-pharma'), { approvedUid: 'uid-sealed' });
  await setDoc(doc(db, 'companies', 'acme-pharma'), { name: 'Acme Pharma', badge: 'yellow' });
  // a company with a page of its own and no seal
  await setDoc(doc(db, 'companyCards', 'uid-plain'), { claimCompany: 'plain-pharma' });
  await setDoc(doc(db, 'companyOwners', 'plain-pharma'), { approvedUid: 'uid-plain' });
  await setDoc(doc(db, 'companies', 'plain-pharma'), { name: 'Plain Pharma', badge: '' });
  // a sealed company the owner has suspended
  await setDoc(doc(db, 'companyCards', 'uid-suspended'), { claimCompany: 'susp-pharma' });
  await setDoc(doc(db, 'companyOwners', 'susp-pharma'), { approvedUid: 'uid-suspended' });
  await setDoc(doc(db, 'companies', 'susp-pharma'), { name: 'Susp Pharma', badge: 'yellow' });
  await setDoc(doc(db, 'accounts', 'uid-suspended'), { suspended: true });
});

const signedOut = env.unauthenticatedContext().firestore();
await expect('API-1', 'a signed-out visitor cannot read the API records', 'DENY',
  () => getDoc(doc(signedOut, 'apiData', 'sup-000')));
await expect('API-2', 'a signed-out visitor cannot list them either', 'DENY',
  () => getDocs(collection(signedOut, 'apiData')));
await expect('API-3', 'a signed-in company without the seal is refused', 'DENY',
  () => getDocs(collection(as('uid-plain', 'plain@distributor-pharma.com'), 'apiData')));
await expect('API-4', 'a sealed company reads the records', 'ALLOW',
  () => getDocs(collection(as('uid-sealed', 'sealed@distributor-pharma.com'), 'apiData')));
const one = await expect('API-5', 'a sealed company reads a single chunk', 'ALLOW',
  () => getDoc(doc(as('uid-sealed', 'sealed@distributor-pharma.com'), 'apiData', 'sup-000')));
if (one) console.log('      read back: ' + JSON.stringify((one.data() || {}).items));
await expect('API-6', 'a suspended company is refused even though it carries the seal', 'DENY',
  () => getDocs(collection(as('uid-suspended', 'suspended@distributor-pharma.com'), 'apiData')));
await expect('API-7', 'a sealed company still cannot write the API records', 'DENY',
  () => setDoc(doc(as('uid-sealed', 'sealed@distributor-pharma.com'), 'apiData', 'sup-000'), { kind: 'sup', items: [] }));
await expect('API-8', 'a company without the seal cannot write them either', 'DENY',
  () => setDoc(doc(as('uid-plain', 'plain@distributor-pharma.com'), 'apiData', 'unv-000'), { kind: 'unv', items: [] }));
// the CV gate still answers the same way it did: same predicate, one notion of "verified"
await expect('API-9', 'the CV list stays closed to a company without the seal', 'DENY',
  () => getDocs(collection(as('uid-plain', 'plain@distributor-pharma.com'), 'cvs')));

for (const r of results) console.log((r.ok ? 'PASS ' : 'FAIL ') + r.id + '  ' + r.name + (r.detail ? '  (' + r.detail + ')' : ''));
const failed = results.filter((r) => !r.ok).length;
console.log('');
console.log((results.length - failed) + '/' + results.length + ' passed');
await env.cleanup();
process.exit(failed ? 1 : 0);
