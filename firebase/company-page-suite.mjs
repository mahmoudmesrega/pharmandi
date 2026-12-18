// The company page layer: who may write a company's own documents, and what happens when a badge
// exists with no owner row. Written for the owner-document split of 18 Dec 2026, which moved
// approvedUid off the world-readable companies/{key} onto companyOwners/{key}.
//   cd firebase && RULES_FILE=firestore.rules firebase emulators:exec --only firestore \
//     --project demo-pharmandi --config firebase.json "node company-page-suite.mjs"
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { doc, setDoc, getDoc, deleteDoc, collection, getDocs } from 'firebase/firestore';

const RULES = readFileSync(process.env.RULES_FILE || 'firestore.rules', 'utf8');
const env = await initializeTestEnvironment({ projectId: 'pharmandi-company-page', firestore: { rules: RULES, host: '127.0.0.1', port: 8085 } });

const OWNER = 'uid-owner', OTHER = 'uid-other', ADMIN = 'uid-admin';
const SLUG = 'acg';
const ver = (uid, email) => env.authenticatedContext(uid, { email, email_verified: true }).firestore();
const unver = (uid) => env.authenticatedContext(uid, { email: uid + '@co.test', email_verified: false }).firestore();
const admin = () => env.authenticatedContext(ADMIN, { email: 'owner@pharmandi.test', email_verified: true }).firestore();
const anon = env.unauthenticatedContext().firestore();

await env.withSecurityRulesDisabled(async (ctx) => {
  const f = ctx.firestore();
  await setDoc(doc(f, 'admins', ADMIN), {});
  await setDoc(doc(f, 'companies', SLUG), { name: 'ACG', badge: 'yellow', approvedAt: 1 });
  await setDoc(doc(f, 'companyOwners', SLUG), { approvedUid: OWNER, approvedBy: ADMIN });
  await setDoc(doc(f, 'companyCards', OWNER), { name: 'ACG', claimCompany: SLUG, claimState: 'approved' });
  await setDoc(doc(f, 'companyCards', OTHER), { name: 'Other Co', claimCompany: 'other', claimState: 'approved' });
  await setDoc(doc(f, 'accounts', OWNER), { plan: 'free', verified: true, suspended: false });
  await setDoc(doc(f, 'accounts', OTHER), { plan: 'free', verified: true, suspended: false });
  await setDoc(doc(f, 'cvs', 'cv1'), { applicantUid: 'cand', status: 'approved', qual: 'bachelor' });
  await setDoc(doc(f, 'cvs_private', 'cv1'), { applicantUid: 'cand', email: 'c@x.test', phone: '0100' });
});

let fails = 0;
const results = [];
async function expect(id, name, want, fn) {
  let got;
  try { await fn(); got = 'ALLOW'; } catch (e) { got = 'DENY'; }
  const ok = got === want;
  if (!ok) fails++;
  results.push({ id, name, want, got, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${id} ${name}  (expected ${want}, got ${got})`);
}
const prof = (extra = {}) => ({ nameEn: 'ACG', oneLineEn: 'Alexandria.', updatedAt: Date.now(), updatedBy: OWNER, ...extra });
const sect = (items, uid = OWNER) => ({ items, updatedAt: Date.now(), updatedBy: uid });
const contacts = (uid = OWNER) => ({ phone: ['+201000000000'], email: 'x@acg.test', contactPerson: 'A', updatedAt: Date.now(), updatedBy: uid });

// ---- the owner, by way of the owner document
await expect('CP-01', 'the approved owner writes the page profile', 'ALLOW', () => setDoc(doc(ver(OWNER, 'o@acg.test'), 'companyProfiles', SLUG), prof(), { merge: true }));
await expect('CP-02', 'and the production record', 'ALLOW', () => setDoc(doc(ver(OWNER, 'o@acg.test'), 'companyProduction', SLUG), sect(['Tablet line']), { merge: true }));
await expect('CP-03', 'and the quality record', 'ALLOW', () => setDoc(doc(ver(OWNER, 'o@acg.test'), 'companyQuality', SLUG), sect(['HPLC']), { merge: true }));
await expect('CP-04', 'and the contacts record', 'ALLOW', () => setDoc(doc(ver(OWNER, 'o@acg.test'), 'companyContacts', SLUG), contacts(), { merge: true }));
await expect('CP-05', 'and reads its own contacts', 'ALLOW', () => getDoc(doc(ver(OWNER, 'o@acg.test'), 'companyContacts', SLUG)));

// ---- everybody else
await expect('CP-06', 'a company that owns a different page cannot write this one', 'DENY', () => setDoc(doc(ver(OTHER, 'x@other.test'), 'companyProfiles', SLUG), prof({ updatedBy: OTHER }), { merge: true }));
await expect('CP-07', 'a signed-out visitor cannot write it', 'DENY', () => setDoc(doc(anon, 'companyProfiles', SLUG), prof(), { merge: true }));
await expect('CP-08', 'an unverified address cannot write it even as the owner', 'DENY', () => setDoc(doc(unver(OWNER), 'companyProfiles', SLUG), prof(), { merge: true }));
await expect('CP-09', 'a signed-out visitor cannot read the contacts', 'DENY', () => getDoc(doc(anon, 'companyContacts', SLUG)));
await expect('CP-10', 'but the public profile is readable by anyone', 'ALLOW', () => getDoc(doc(anon, 'companyProfiles', SLUG)));

// ---- the owner document is the only binding
await expect('CP-11', 'writing approvedUid onto the public company document is refused', 'DENY', () => setDoc(doc(ver(OWNER, 'o@acg.test'), 'companies', SLUG), { approvedUid: OWNER }, { merge: true }));
await expect('CP-12', 'and even the admin cannot put it back there', 'DENY', () => setDoc(doc(admin(), 'companies', SLUG), { approvedUid: OTHER }, { merge: true }));
await expect('CP-13', 'a company cannot write its own owner document', 'DENY', () => setDoc(doc(ver(OWNER, 'o@acg.test'), 'companyOwners', SLUG), { approvedUid: OTHER }, { merge: true }));
await expect('CP-14', 'the admin can', 'ALLOW', () => setDoc(doc(admin(), 'companyOwners', SLUG), { approvedUid: OWNER, approvedBy: ADMIN }, { merge: true }));

// ---- a badge with no owner row: the safe direction, pinned
const LONELY = 'lonely-co';
await env.withSecurityRulesDisabled(async (ctx) => {
  const f = ctx.firestore();
  await setDoc(doc(f, 'companies', LONELY), { name: 'Lonely Co', badge: 'yellow', approvedAt: 1 });
  await setDoc(doc(f, 'companyCards', OWNER), { name: 'ACG', claimCompany: SLUG, claimState: 'approved' });
  // an account that claims the badged company with no owner row
  await setDoc(doc(f, 'companyCards', 'uid-lonely'), { name: 'Lonely Co', claimCompany: LONELY, claimState: 'approved' });
  await setDoc(doc(f, 'accounts', 'uid-lonely'), { plan: 'free', verified: true, suspended: false });
});
await expect('CP-15', 'a gold badge with no owner row opens no CV even to the account that claims it', 'DENY', () => getDoc(doc(ver('uid-lonely', 'l@lonely.test'), 'cvs_private', 'cv1')));
await expect('CP-15b', 'and that claimant still cannot edit the badged page', 'DENY', () => setDoc(doc(ver('uid-lonely', 'l@lonely.test'), 'companyProfiles', LONELY), prof({ updatedBy: 'uid-lonely' }), { merge: true }));
await expect('CP-16', 'and that company cannot edit the badged page', 'DENY', () => setDoc(doc(ver(OTHER, 'x@other.test'), 'companyProfiles', LONELY), prof({ updatedBy: OTHER }), { merge: true }));
await expect('CP-17', 'and a signed-out visitor cannot read the private CV either', 'DENY', () => getDoc(doc(anon, 'cvs_private', 'cv1')));
await expect('CP-18', 'while the approved owner of the sealed company can read it', 'ALLOW', () => getDoc(doc(ver(OWNER, 'o@acg.test'), 'cvs_private', 'cv1')));

// ---- the public directory
await expect('CP-19', 'the public company document is readable and carries the badge', 'ALLOW', async () => {
  const d = await getDoc(doc(anon, 'companies', SLUG));
  if (!d.exists() || d.data().badge !== 'yellow') throw new Error('no badge');
  if ('approvedUid' in d.data()) throw new Error('the public document still carries a uid');
});
await expect('CP-20', 'the owner document is not readable by a visitor', 'DENY', () => getDoc(doc(anon, 'companyOwners', SLUG)));
// the upload Worker reads the owner row with the caller's own token, so the owner must be able to read it
await expect('CP-20b', 'but the approved owner reads its own owner row', 'ALLOW', async () => {
  const d = await getDoc(doc(ver(OWNER, 'o@acg.test'), 'companyOwners', SLUG));
  if (!d.exists() || d.data().approvedUid !== OWNER) throw new Error('no row');
});
await expect('CP-20c', 'and another company cannot read it', 'DENY', () => getDoc(doc(ver(OTHER, 'x@other.test'), 'companyOwners', SLUG)));

// ---- suspension still bites on the company page layer
await env.withSecurityRulesDisabled(async (ctx) => { await setDoc(doc(ctx.firestore(), 'accounts', OWNER), { plan: 'free', verified: true, suspended: true }); });
await expect('CP-21', 'a suspended owner cannot write its page', 'DENY', () => setDoc(doc(ver(OWNER, 'o@acg.test'), 'companyProfiles', SLUG), prof(), { merge: true }));

// ---- nothing a company writes can carry a badge or a claim state
await expect('CP-22', 'a profile write carrying a badge is refused', 'DENY', () => setDoc(doc(ver(OWNER, 'o@acg.test'), 'companyProfiles', SLUG), prof({ badge: 'yellow' }), { merge: true }));
await expect('CP-23', 'a section write carrying a claimState is refused', 'DENY', () => setDoc(doc(ver(OWNER, 'o@acg.test'), 'companyQuality', SLUG), { ...sect(['x']), claimState: 'verified' }, { merge: true }));

await env.cleanup();
console.log(`\n${results.length - fails}/${results.length} passed`);
process.exit(fails ? 1 : 0);
