// CV access gate (PH-03, owner decision 10 Dec 2026) and the candidate's own read (D7).
// Run with the Firestore emulator on 127.0.0.1:8085 from the firebase/ directory:
//   firebase emulators:start --only firestore --project pharmandi-test
//   node cv-gate.test.mjs
//
// The account rows are written with the rules disabled because `accounts` is console-only in
// production (allow write: if false); the badge is a field Pharmandi grants from the console.
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { doc, getDoc, setDoc } from 'firebase/firestore';

const env = await initializeTestEnvironment({
  projectId: 'pharmandi-test',
  firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8085 },
});

await env.withSecurityRulesDisabled(async (c) => {
  const d = c.firestore();
  await setDoc(doc(d, 'admins/ADMIN'), { ok: true });
  // Premium with his per-company grant: may open an approved CV. The badge alone no longer grants
  // access (owner rule 10 Dec 2026: Premium Plus opens CVs, plain Premium needs his grant); this
  // fixture used badge:true until then, which is why cases 1a and 1b changed.
  await setDoc(doc(d, 'accounts/BADGED'), { verified: true, plan: 'premium', cvGrant: true, company: 'Badged Co' });
  // Verified company with no badge: the trial rule says it may not open a CV.
  await setDoc(doc(d, 'accounts/PLAIN'), { verified: true, company: 'Plain Co' });
  // Premium with no grant: since the owner's second rule of 10 Dec 2026 Premium opens by itself.
  await setDoc(doc(d, 'accounts/PREM'), { verified: true, plan: 'premium', company: 'Prem Co' });
  // Basic plan, verified: no access at all.
  await setDoc(doc(d, 'accounts/BASIC'), { verified: true, plan: 'basic', company: 'Basic Co' });
  // Basic with his per-company grant: he can open CVs for a Basic company himself.
  await setDoc(doc(d, 'accounts/BASICG'), { verified: true, plan: 'basic', cvGrant: true, company: 'Basic Granted Co' });
  await setDoc(doc(d, 'cvs/approved1'), { applicantUid: 'CAND', status: 'approved', name: 'Candidate', city: 'cairo', gov: 'cairo', qual: 'pharm', qualOther: '', exp: '1-3', role: 'pharmacist', expText: '', hasCv: true, cvUrl: 'https://pharmandi-upload.pharmandi9.workers.dev/file/cv/CAND/abc123.pdf', ts: 1, day: '2026-12-10' });
  await setDoc(doc(d, 'cvs/pending1'), { applicantUid: 'CAND', status: 'pending', name: 'Candidate', city: 'cairo', gov: 'cairo', qual: 'pharm', qualOther: '', exp: '1-3', role: 'pharmacist', expText: '', hasCv: true, cvUrl: 'https://pharmandi-upload.pharmandi9.workers.dev/file/cv/CAND/abc124.pdf', ts: 2, day: '2026-12-10' });
  await setDoc(doc(d, 'cvs_private/approved1'), { applicantUid: 'CAND', email: 'c@example.com', phone: '', cvName: 'cv.pdf', cvUrl: 'https://pharmandi-upload.pharmandi9.workers.dev/file/cv/CAND/abc123.pdf', ts: 1 });
});

const as = (uid, extra = {}) => env.authenticatedContext(uid, { email_verified: true, ...extra }).firestore();
const badged = as('BADGED');
const plain = as('PLAIN');
const basic = as('BASIC');
const prem = as('PREM');
const basicg = as('BASICG');
const cand = as('CAND');
const admin = as('ADMIN');
const anon = env.unauthenticatedContext().firestore();

const results = [];
const t = async (name, p) => {
  try { await p; results.push('PASS ' + name); } catch (e) { results.push('FAIL ' + name + ' :: ' + String(e.message).slice(0, 90)); }
};

// Case 1: a badged Premium company opens an approved CV, record and private half.
await t('1a badged company reads an approved CV', assertSucceeds(getDoc(doc(badged, 'cvs/approved1'))));
await t('1b badged company reads its private half', assertSucceeds(getDoc(doc(badged, 'cvs_private/approved1'))));

// Case 2: a verified company without the badge is refused, record and private half.
await t('2a verified unbadged company denied an approved CV', assertFails(getDoc(doc(plain, 'cvs/approved1'))));
await t('2b verified unbadged company denied the private half', assertFails(getDoc(doc(plain, 'cvs_private/approved1'))));

// Case 2c-2d: Premium with no grant opens an approved CV by itself (owner rule 10 Dec 2026).
await t('2c Premium without a grant reads an approved CV', assertSucceeds(getDoc(doc(prem, 'cvs/approved1'))));
await t('2d Premium without a grant reads its private half', assertSucceeds(getDoc(doc(prem, 'cvs_private/approved1'))));

// Case 3: Basic has no access at all, and a badged company cannot open a CV that is not approved.
await t('3a Basic plan denied an approved CV', assertFails(getDoc(doc(basic, 'cvs/approved1'))));
await t('3a2 Basic plan denied the private half', assertFails(getDoc(doc(basic, 'cvs_private/approved1'))));
await t('3a3 Basic with his grant reads an approved CV', assertSucceeds(getDoc(doc(basicg, 'cvs/approved1'))));
await t('3a4 Basic with his grant reads the private half', assertSucceeds(getDoc(doc(basicg, 'cvs_private/approved1'))));
await t('3b badged company denied a pending CV', assertFails(getDoc(doc(badged, 'cvs/pending1'))));

// Case 4: the candidate always opens their own CV (D7); the public never does.
await t('4a candidate reads own approved CV', assertSucceeds(getDoc(doc(cand, 'cvs/approved1'))));
await t('4b candidate reads own pending CV', assertSucceeds(getDoc(doc(cand, 'cvs/pending1'))));
await t('4c candidate reads own private half', assertSucceeds(getDoc(doc(cand, 'cvs_private/approved1'))));
await t('4d anonymous denied an approved CV', assertFails(getDoc(doc(anon, 'cvs/approved1'))));

// Case 5: the admin opens any CV, approved or not.
await t('5a admin reads an approved CV', assertSucceeds(getDoc(doc(admin, 'cvs/approved1'))));
await t('5b admin reads a pending CV', assertSucceeds(getDoc(doc(admin, 'cvs/pending1'))));

console.log(results.join('\n'));
const failed = results.filter((r) => r.startsWith('FAIL')).length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
await env.cleanup();
process.exit(failed ? 1 : 0);
