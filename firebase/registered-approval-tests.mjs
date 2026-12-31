// Registered-company approval - the batch the panel commits, proved against the rules.
//   firebase emulators:exec --only firestore --config /tmp/emu/firebase.json \
//     "RULES_FILE=firebase/firestore.rules node firebase/registered-approval-tests.mjs"
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { doc, getDoc, setDoc, writeBatch, serverTimestamp, Timestamp } from 'firebase/firestore';

const RULES = readFileSync(process.env.RULES_FILE || 'firestore.rules', 'utf8');
const env = await initializeTestEnvironment({ projectId: 'pharmandi-reg-approval', firestore: { rules: RULES, host: '127.0.0.1', port: 8085 } });

const ADMIN = 'uid-admin';
const OWNER = 'uid-registered-owner';
const OTHER = 'uid-other-owner';
const SLUG = 'qa-test-company';
const results = [];
const rec = (id, name, want, got, note) => { results.push({ id, name, want, got, ok: want === got }); console.log(`${want === got ? 'PASS' : 'FAIL'} ${id} ${name} want=${want} got=${got}${note ? ' :: ' + note : ''}`); };
async function run(id, name, want, fn) { try { await fn(); rec(id, name, want, 'ALLOW'); } catch (e) { rec(id, name, want, 'DENY', String(e.message || e).slice(0, 120)); } }

const claim = (uid, status, extra = {}) => ({
  slug: SLUG, companyName: 'QA Test Company', uid, googleEmail: uid + '@example.com',
  workEmail: 'ops@qa-test-pharma.com', workEmailDomain: 'qa-test-pharma.com',
  name: 'QA Tester', role: 'Quality manager', status,
  createdAt: Timestamp.fromMillis(1000), updatedAt: Timestamp.fromMillis(1000),
  reviewedAt: status === 'pending' ? null : Timestamp.fromMillis(2000),
  reviewedBy: status === 'pending' ? '' : ADMIN,
  reviewNote: '', ...extra,
});

async function reset() {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'admins', ADMIN), { note: 'synthetic' });
    await setDoc(doc(db, 'companyClaims', OWNER + '__' + SLUG), claim(OWNER, 'pending'));
    await setDoc(doc(db, 'companyCards', OWNER), { name: 'QA Test Company', claimState: 'pending', listed: false });
    /* R-6 leaves an owner on the page, and an owner is exactly what the approval refuses to overwrite -
       so the reset has to clear it or every later case is testing the guard instead of the approval. */
    await setDoc(doc(db, 'companyOwners', SLUG), { approvedUid: '', approvedAt: 0, approvedBy: '' });
  });
}
const admin = () => env.authenticatedContext(ADMIN, { email: 'owner@pharmandi.com', email_verified: true }).firestore();
const owner = () => env.authenticatedContext(OWNER, { email: 'owner@qa-test-pharma.com', email_verified: true }).firestore();

/* the exact batch BE.approveClaim now commits: the four documents it always wrote, plus the pending
   claim for that page written to rejected with its reason, in the same commit. */
async function approve(db, slug = SLUG, uid = OWNER, extra = null) {
  const b = writeBatch(db);
  b.set(doc(db, 'companies', slug), { name: 'QA Test Company', approvedAt: Date.now(), badge: 'blue' }, { merge: true });
  b.set(doc(db, 'accounts', uid), { badge: 'blue' }, { merge: true });
  b.set(doc(db, 'companyOwners', slug), { approvedUid: uid, approvedAt: Date.now(), approvedBy: ADMIN }, { merge: true });
  b.set(doc(db, 'companyCards', uid), { claimState: 'approved' }, { merge: true });
  b.set(doc(db, 'companyClaims', uid + '__' + slug), {
    status: 'rejected', reviewedAt: serverTimestamp(), reviewedBy: ADMIN,
    reviewNote: 'اعتُمدت الشركة كشركة مسجّلة، فلم تعد هذه المطالبة لازمة.\nThe company was approved as a registered company, so this claim is not needed.',
    updatedAt: serverTimestamp(),
  }, { merge: true });
  b.set(doc(db, 'pageRequests', slug), { slug, name: 'QA Test Company', uid, status: 'queued', requestedBy: ADMIN }, { merge: true });
  if (extra) extra(b, db);
  await b.commit();
}

await reset();
await run('R-1', 'admin approves a registered company and clears the waiting claim in one batch', 'ALLOW', () => approve(admin()));
{
  const db = admin();
  const c = await getDoc(doc(db, 'companyClaims', OWNER + '__' + SLUG));
  const d = c.data() || {};
  rec('R-2', 'the cleared claim reads back rejected with the reason kept', 'rejected+reason',
    (String(d.status) === 'rejected' && String(d.reviewNote || '').indexOf('اعتُمدت') === 0) ? 'rejected+reason' : 'wrong:' + String(d.status));
  const o = await getDoc(doc(db, 'companyOwners', SLUG));
  rec('R-3', 'the owner binding names the approved account', OWNER, String((o.data() || {}).approvedUid || ''));
  const co = await getDoc(doc(db, 'companies', SLUG));
  rec('R-4', 'the company document carries the badge the page paints', 'blue', String((co.data() || {}).badge || ''));
}
await run('R-5', 'the claimant cannot run the same batch', 'DENY', () => approve(owner()));
await reset();
await env.withSecurityRulesDisabled(async (ctx) => {
  await setDoc(doc(ctx.firestore(), 'companyOwners', SLUG), { approvedUid: OTHER, approvedAt: 1, approvedBy: ADMIN });
});
await run('R-6', 'the approval cannot hand an owned page to a second account', 'DENY', () => approve(admin()));
await reset();
await run('R-7', 'the claimant cannot clear her own waiting claim with a decision', 'DENY', () => {
  const db = owner();
  const b = writeBatch(db);
  b.set(doc(db, 'companyClaims', OWNER + '__' + SLUG), { status: 'rejected', reviewedBy: OWNER, reviewNote: 'mine', reviewedAt: serverTimestamp(), updatedAt: serverTimestamp() }, { merge: true });
  return b.commit();
});

await reset();
await run('R-8', 'the admin asks for the page in the same batch', 'ALLOW', async () => {
  await approve(admin());
  const r = await getDoc(doc(admin(), 'pageRequests', SLUG));
  rec('R-9', 'the request reads back queued for that company', 'queued', String((r.data() || {}).status || 'missing'));
});
await run('R-10', 'a signed-in account that is not an admin cannot ask for a page', 'DENY', () => {
  const db = owner();
  return setDoc(doc(db, 'pageRequests', 'someone-else'), { slug: 'someone-else', name: 'X', uid: OWNER, status: 'queued', requestedBy: OWNER });
});
await run('R-11', 'the admin cannot mark a request done by hand', 'DENY', () =>
  setDoc(doc(admin(), 'pageRequests', SLUG), { status: 'done' }, { merge: true }));

const failed = results.filter(r => !r.ok).map(r => `${r.id} want=${r.want} got=${r.got}`);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
if (failed.length) { console.log('FAILED', JSON.stringify(failed)); process.exitCode = 1; }
await env.cleanup();
