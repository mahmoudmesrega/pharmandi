// 17 Dec 2026: the owner's verification policy, tested on the emulator.
//
// His words (11:21 that day, "الاثنين مع بعض"): a claimant who proves an address on the company's own
// domain is verified automatically; every other claimant waits for his approval in the admin panel.
//
// Every case below states the rule it expects. "DENY" means the write must be refused; a case that
// lets it through fails. Nothing here touches a real project: the emulator is a throwaway and every
// document is synthetic.
//
//   cd firebase && firebase emulators:exec --only firestore --project demo-pharmandi \
//     --config firebase.json "node claim-verify-tests.mjs"
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { doc, setDoc, getDoc } from 'firebase/firestore';

const RULES = readFileSync(process.env.RULES_FILE || 'firestore.rules', 'utf8');
const env = await initializeTestEnvironment({
  projectId: 'pharmandi-claim-test',
  firestore: { rules: RULES, host: '127.0.0.1', port: 8085 },
});

const results = [];
const record = (id, name, want, ok, err) =>
  results.push({ id, name, want, ok, err: err ? String(err.message || err).slice(0, 140) : '' });

async function expect(id, name, want, fn) {
  try {
    // assertSucceeds resolves only when the write was allowed; assertFails resolves only when it was
    // refused. So a resolved promise is the expected outcome either way.
    await fn();
    record(id, name, want, true, '');
  } catch (e) {
    record(id, name, want, false, e);
  }
}

const AUG = 'aug-pharma';
const ADWIA = 'adwia-pharmaceuticals';
const OWNER_UID = 'uid-aug-owner';
const SAM_UID = 'uid-sam-claimant';
const OTHER_UID = 'uid-stranger';
const ADMIN_UID = 'uid-owner-admin';

// Seed: the admin's own documents. Written with the rules off, the way the console or the admin
// panel's privileged path writes them.
await env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  await setDoc(doc(db, 'admins', ADMIN_UID), { admin: true });
  // The domains are seeded from the directory's own records; a claimant can never write these.
  await setDoc(doc(db, 'companyDomains', AUG), { domain: 'aug-pharma.com' });
  await setDoc(doc(db, 'companyDomains', ADWIA), { domain: 'adwia.com' });
  // Two claimants' cards, the state the claim flow leaves them in.
  await setDoc(doc(db, 'companyCards', OWNER_UID), {
    name: 'AUG Pharma', claimCompany: AUG, contactEmail: 'ops@aug-pharma.com',
    claimState: 'pending', ts: 1,
  });
  await setDoc(doc(db, 'companyCards', SAM_UID), {
    name: 'Adwia Pharmaceuticals', claimCompany: ADWIA, contactEmail: 'sam@gmail.com',
    claimState: 'pending', ts: 1,
  });
});

const verified = (uid, email) =>
  env.authenticatedContext(uid, { email, email_verified: true }).firestore();
const unverified = (uid, email) =>
  env.authenticatedContext(uid, { email, email_verified: false }).firestore();
const admin = () => verified(ADMIN_UID, 'owner@pharmandi.com');

const approvalDoc = (uid) => ({
  name: 'AUG Pharma', approvedAt: Date.now(), approvedBy: 'auto-domain', approvedUid: uid,
});

// ---- The automatic path ------------------------------------------------------------------------
await expect('CV-1', 'own-domain claimant approves her own company automatically', 'ALLOW', () =>
  assertSucceeds(setDoc(doc(verified(OWNER_UID, 'ops@aug-pharma.com'), 'companies', AUG), approvalDoc(OWNER_UID))));

await expect('CV-2', 'the auto-approved owner may then edit her company page', 'ALLOW', () =>
  assertSucceeds(setDoc(doc(verified(OWNER_UID, 'ops@aug-pharma.com'), 'companyProfiles', AUG), {
    nameEn: 'AUG Pharma', oneLineEn: 'Egyptian pharmaceutical manufacturer.', updatedAt: Date.now(), updatedBy: OWNER_UID,
  })));

await expect('CV-3', 'the auto-approval record is readable and names the claimant', 'ALLOW', async () => {
  const snap = await getDoc(doc(env.unauthenticatedContext().firestore(), 'companies', AUG));
  const d = snap.data() || {};
  if (d.approvedUid !== OWNER_UID || d.approvedBy !== 'auto-domain') {
    throw new Error('approval did not record the claimant: ' + JSON.stringify(d));
  }
});

// ---- The same attempt from an address that is not on the company's domain ----------------------
await expect('CV-4', 'a gmail claimant cannot approve the same company automatically', 'DENY', () =>
  assertFails(setDoc(doc(verified(SAM_UID, 'sam@gmail.com'), 'companies', AUG), approvalDoc(SAM_UID))));

await expect('CV-5', 'a gmail claimant gets no edit rights while the claim waits', 'DENY', () =>
  assertFails(setDoc(doc(verified(SAM_UID, 'sam@gmail.com'), 'companyProfiles', ADWIA), {
    nameEn: 'Adwia', updatedAt: Date.now(), updatedBy: SAM_UID,
  })));

await expect('CV-6', 'an unconfirmed address on the company domain cannot auto-approve', 'DENY', () =>
  assertFails(setDoc(doc(unverified(OWNER_UID, 'ops@aug-pharma.com'), 'companies', AUG), approvalDoc(OWNER_UID))));

await expect('CV-7', 'a claimant cannot write the domain that decides her own approval', 'DENY', () =>
  assertFails(setDoc(doc(verified(SAM_UID, 'sam@gmail.com'), 'companyDomains', ADWIA), { domain: 'gmail.com' })));

await expect('CV-8', 'a claimant cannot point another company at her own domain', 'DENY', () =>
  assertFails(setDoc(doc(verified(SAM_UID, 'sam@gmail.com'), 'companyDomains', 'acg'), { domain: 'gmail.com' })));

// ---- The manual path ---------------------------------------------------------------------------
await expect('CV-9', 'the admin approves the gmail claimant by hand', 'ALLOW', () =>
  assertSucceeds(setDoc(doc(admin(), 'companies', ADWIA), {
    name: 'Adwia Pharmaceuticals', approvedAt: Date.now(), approvedBy: ADMIN_UID, approvedUid: SAM_UID,
  }, { merge: true })));

await expect('CV-10', 'after his approval the claimant edits her own page', 'ALLOW', () =>
  assertSucceeds(setDoc(doc(verified(SAM_UID, 'sam@gmail.com'), 'companyProfiles', ADWIA), {
    nameEn: 'Adwia Pharmaceuticals', oneLineEn: 'Alexandria-based manufacturer.', updatedAt: Date.now(), updatedBy: SAM_UID,
  })));

// ---- What an approved company still cannot do ---------------------------------------------------
await expect('CV-11', 'an approved company cannot write its own badge into companies', 'DENY', () =>
  assertFails(setDoc(doc(verified(SAM_UID, 'sam@gmail.com'), 'companies', ADWIA), { badge: 'blue' }, { merge: true })));

await expect('CV-12', 'an approved company cannot write a verified flag', 'DENY', () =>
  assertFails(setDoc(doc(verified(SAM_UID, 'sam@gmail.com'), 'companies', ADWIA), { verified: true }, { merge: true })));

await expect('CV-13', 'an approved company cannot move its own claim state', 'DENY', () =>
  assertFails(setDoc(doc(verified(SAM_UID, 'sam@gmail.com'), 'companyCards', SAM_UID), { claimState: 'verified' }, { merge: true })));

await expect('CV-14', 'a second account cannot edit the approved company page', 'DENY', () =>
  assertFails(setDoc(doc(verified(OTHER_UID, 'other@aug-pharma.com'), 'companyProfiles', AUG), {
    nameEn: 'Hijacked', updatedAt: Date.now(), updatedBy: OTHER_UID,
  })));

await expect('CV-15', 'an approved company cannot move its own approval to another uid', 'DENY', () =>
  assertFails(setDoc(doc(verified(OWNER_UID, 'ops@aug-pharma.com'), 'companies', AUG),
    { approvedUid: OTHER_UID }, { merge: true })));

await expect('CV-16', 'Production belongs to the same approved owner', 'ALLOW', () =>
  assertSucceeds(setDoc(doc(verified(OWNER_UID, 'ops@aug-pharma.com'), 'companyProduction', AUG), {
    items: ['Tablets line'], updatedAt: Date.now(), updatedBy: OWNER_UID,
  })));

await expect('CV-17', 'a stranger cannot write the Production record', 'DENY', () =>
  assertFails(setDoc(doc(verified(OTHER_UID, 'other@aug-pharma.com'), 'companyProduction', AUG), {
    items: ['x'], updatedAt: Date.now(), updatedBy: OTHER_UID,
  })));

await expect('CV-18', 'the admin keeps his own approval power over an auto-approved company', 'ALLOW', () =>
  assertSucceeds(setDoc(doc(admin(), 'companies', AUG), { badge: 'blue' }, { merge: true })));

await env.cleanup();

const pass = results.filter((r) => r.ok).length;
for (const r of results) {
  console.log(`${r.ok ? 'PASS' : 'FAIL'} ${r.id} ${r.name} (expected ${r.want})${r.ok ? '' : ' :: ' + r.err}`);
}
console.log(`\n${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
