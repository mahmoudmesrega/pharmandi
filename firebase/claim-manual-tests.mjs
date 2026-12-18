// 17 Dec 2026: the claim flow as the owner settled it. Nothing verifies automatically; every claim
// comes to him and waits for his approval in the admin panel. This suite proves that shape against the
// real rules file, on a throwaway emulator.
//
//   cd firebase && firebase emulators:exec --only firestore --project demo-pharmandi \
//     --config firebase.json "node claim-manual-tests.mjs"
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { doc, setDoc, getDoc } from 'firebase/firestore';

const RULES = readFileSync(process.env.RULES_FILE || 'firestore.rules', 'utf8');
const env = await initializeTestEnvironment({
  projectId: 'pharmandi-claim-manual',
  firestore: { rules: RULES, host: '127.0.0.1', port: 8085 },
});

const results = [];
const record = (id, name, want, ok, err) =>
  results.push({ id, name, want, ok, err: err ? String(err.message || err).slice(0, 140) : '' });
async function expect(id, name, want, fn) {
  try {
    await fn();
    record(id, name, want, want === 'ALLOW', want === 'ALLOW' ? '' : 'the write was allowed');
  } catch (e) {
    record(id, name, want, want === 'DENY', e);
  }
}

const SLUG = 'adwia-pharmaceuticals';
const CLAIMANT = 'uid-claimant';
const OTHER = 'uid-stranger';
const ADMIN = 'uid-owner-admin';

await env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  await setDoc(doc(db, 'admins', ADMIN), { admin: true });
  await setDoc(doc(db, 'companyCards', CLAIMANT), {
    name: 'Adwia Pharmaceuticals', claimCompany: SLUG, contactEmail: 'sam@distributor-pharma.com',
    claimState: 'pending', ts: 1,
  });
});

const verified = (uid, email) => env.authenticatedContext(uid, { email, email_verified: true }).firestore();
const admin = () => verified(ADMIN, 'owner@pharmandi.com');

// ---- nothing approves itself ---------------------------------------------------------------------
await expect('CM-1', 'a claimant cannot create the approval on her own company', 'DENY', () =>
  setDoc(doc(verified(CLAIMANT, 'sam@adwia.com'), 'companies', SLUG),
    { name: 'Adwia Pharmaceuticals', approvedAt: Date.now(), approvedBy: 'auto-domain', approvedUid: CLAIMANT }));

// a different company, so this case cannot approve the one the later cases depend on
await expect('CM-2', 'a claimant cannot update an approval that exists', 'DENY', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'companies', 'acg'), { name: 'ACG', approvedAt: 1, approvedBy: ADMIN, approvedUid: 'uid-someone-else' });
  });
  await setDoc(doc(verified(CLAIMANT, 'sam@adwia.com'), 'companies', 'acg'), { approvedUid: CLAIMANT }, { merge: true });
});

await expect('CM-3', 'there is no domain collection to steer an approval with', 'DENY', () =>
  setDoc(doc(verified(CLAIMANT, 'sam@adwia.com'), 'companyDomains', SLUG), { domain: 'adwia.com' }));

await expect('CM-4', 'a waiting claim gets no edit rights', 'DENY', () =>
  setDoc(doc(verified(CLAIMANT, 'sam@adwia.com'), 'companyProfiles', SLUG), { nameEn: 'Adwia', updatedAt: Date.now(), updatedBy: CLAIMANT }));

await expect('CM-5', 'a waiting claim cannot write the Production record', 'DENY', () =>
  setDoc(doc(verified(CLAIMANT, 'sam@adwia.com'), 'companyProduction', SLUG), { items: ['x'], updatedAt: Date.now(), updatedBy: CLAIMANT }));

// ---- his approval is the only way in --------------------------------------------------------------
await expect('CM-6', 'the admin approves the claim', 'ALLOW', () =>
  setDoc(doc(admin(), 'companies', SLUG),
    { name: 'Adwia Pharmaceuticals', approvedAt: Date.now(), badge: 'blue' }, { merge: true }));
// 18 Dec 2026: the owner of the page lives on companyOwners, which only the admin can read.
await expect('CM-6b', 'and records who owns it on the private document', 'ALLOW', () =>
  setDoc(doc(admin(), 'companyOwners', SLUG),
    { approvedUid: CLAIMANT, approvedAt: Date.now(), approvedBy: ADMIN }, { merge: true }));

await expect('CM-7', 'after his approval the claimant edits her page', 'ALLOW', () =>
  setDoc(doc(verified(CLAIMANT, 'sam@adwia.com'), 'companyProfiles', SLUG), {
    nameEn: 'Adwia Pharmaceuticals', oneLineEn: 'Alexandria-based manufacturer.', updatedAt: Date.now(), updatedBy: CLAIMANT,
  }));

await expect('CM-8', 'and her Production record', 'ALLOW', () =>
  setDoc(doc(verified(CLAIMANT, 'sam@adwia.com'), 'companyProduction', SLUG), { items: ['Tablets line'], updatedAt: Date.now(), updatedBy: CLAIMANT }));

await expect('CM-9', 'and her Quality record', 'ALLOW', () =>
  setDoc(doc(verified(CLAIMANT, 'sam@adwia.com'), 'companyQuality', SLUG), { items: ['ISO 9001'], updatedAt: Date.now(), updatedBy: CLAIMANT }));

await expect('CM-10', 'her contacts record is readable by her', 'ALLOW', async () => {
  await setDoc(doc(verified(CLAIMANT, 'sam@adwia.com'), 'companyContacts', SLUG), { phone: ['+20 2 1'], email: 'sam@adwia.com', updatedAt: Date.now(), updatedBy: CLAIMANT });
  const snap = await getDoc(doc(verified(CLAIMANT, 'sam@adwia.com'), 'companyContacts', SLUG));
  if (!snap.exists()) throw new Error('contacts not readable');
});

await expect('CM-11', 'a stranger cannot read her contacts record', 'DENY', () =>
  getDoc(doc(verified(OTHER, 'other@elsewhere.com'), 'companyContacts', SLUG)));

// ---- what an approved company still cannot do ------------------------------------------------------
await expect('CM-12', 'an approved company cannot write its own badge', 'DENY', () =>
  setDoc(doc(verified(CLAIMANT, 'sam@adwia.com'), 'companies', SLUG), { badge: 'blue' }, { merge: true }));

await expect('CM-13', 'an approved company cannot write a verified flag', 'DENY', () =>
  setDoc(doc(verified(CLAIMANT, 'sam@adwia.com'), 'companies', SLUG), { verified: true }, { merge: true }));

await expect('CM-14', 'an approved company cannot move its own claim state', 'DENY', () =>
  setDoc(doc(verified(CLAIMANT, 'sam@adwia.com'), 'companyCards', CLAIMANT), { claimState: 'verified' }, { merge: true }));

await expect('CM-15', 'a second account cannot edit the approved page', 'DENY', () =>
  setDoc(doc(verified(OTHER, 'other@elsewhere.com'), 'companyProfiles', SLUG), { nameEn: 'Hijacked', updatedAt: Date.now(), updatedBy: OTHER }));

await expect('CM-16', 'an approved company cannot move its approval to another uid', 'DENY', () =>
  setDoc(doc(verified(CLAIMANT, 'sam@adwia.com'), 'companyOwners', SLUG), { approvedUid: OTHER }, { merge: true }));

await expect('CM-17', 'the admin keeps his own badge power', 'ALLOW', () =>
  setDoc(doc(admin(), 'companies', SLUG), { badge: 'blue' }, { merge: true }));

// ---- the CVs follow the gold seal, and only the gold seal -----------------------------------------
const GOLD = 'uid-gold-company';
const BLUE = 'uid-blue-company';
await env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  await setDoc(doc(db, 'companyCards', GOLD), { name: 'Gold Co', claimCompany: 'gold-co', claimState: 'approved', ts: 1 });
  await setDoc(doc(db, 'companyCards', BLUE), { name: 'Blue Co', claimCompany: 'blue-co', claimState: 'approved', ts: 1 });
  await setDoc(doc(db, 'companies', 'gold-co'), { name: 'Gold Co', approvedAt: 1, approvedBy: ADMIN, approvedUid: GOLD, badge: 'yellow' });
  await setDoc(doc(db, 'companyOwners', 'gold-co'), { approvedUid: GOLD, approvedBy: ADMIN });
  await setDoc(doc(db, 'companies', 'blue-co'), { name: 'Blue Co', approvedAt: 1, approvedBy: ADMIN, approvedUid: BLUE, badge: 'blue' });
  await setDoc(doc(db, 'companyOwners', 'blue-co'), { approvedUid: BLUE, approvedBy: ADMIN });
  // the candidate record the CVs live in
  await setDoc(doc(db, 'cvs', 'cv-1'), { name: 'Candidate', status: 'approved', qual: 'pharmacist', ts: 1 });
});

await expect('CV-1', 'a gold-sealed company reads the CVs with nothing else on its account', 'ALLOW', async () => {
  const snap = await getDoc(doc(verified(GOLD, 'hr@gold-co.com'), 'cvs', 'cv-1'));
  if (!snap.exists()) throw new Error('no record');
});

await expect('CV-2', 'a blue-only company is refused the same record', 'DENY', () =>
  getDoc(doc(verified(BLUE, 'hr@blue-co.com'), 'cvs', 'cv-1')));

await expect('CV-3', 'a suspended gold company is refused as well', 'DENY', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'accounts', GOLD), { plan: 'free', suspended: true });
  });
  await getDoc(doc(verified(GOLD, 'hr@gold-co.com'), 'cvs', 'cv-1'));
});

await expect('CV-4', 'the owner still reads everything', 'ALLOW', async () => {
  const snap = await getDoc(doc(admin(), 'cvs', 'cv-1'));
  if (!snap.exists()) throw new Error('no record');
});

await env.cleanup();
const pass = results.filter((r) => r.ok).length;
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'} ${r.id} ${r.name} (expected ${r.want})${r.ok ? '' : ' :: ' + r.err}`);
console.log(`\n${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
