// Claim resubmission - the patched rules, proved in the emulator.
//   cd /tmp/emu && npx firebase emulators:exec --only firestore --project demo-pharmandi \
//     --config /tmp/emu/firebase.json "node /tmp/emu/claim-resub-patched.mjs"
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { doc, getDoc, getDocs, collection, setDoc, updateDoc, deleteDoc, writeBatch, serverTimestamp, Timestamp } from 'firebase/firestore';

const RULES = readFileSync(process.env.RULES_FILE || 'firestore.rules', 'utf8');
const env = await initializeTestEnvironment({ projectId: 'pharmandi-resub-patched', firestore: { rules: RULES, host: '127.0.0.1', port: 8085 } });

const A = 'uid-claimant-a', B = 'uid-claimant-b', ADMIN = 'uid-admin';
const SLUG = 'qa-test-company';
const results = [];
const rec = (id, name, want, got, note) => { results.push({ id, name, want, got, ok: want === got, note: note || '' }); console.log(`${want === got ? 'PASS' : 'FAIL'} ${id} ${name} want=${want} got=${got}${note ? ' :: ' + note : ''}`); };
async function run(id, name, want, fn) { try { await fn(); rec(id, name, want, 'ALLOW'); } catch (e) { rec(id, name, want, 'DENY', String(e.message || e).slice(0, 130)); } }

const claim = (uid, status, extra = {}) => ({
  slug: SLUG, companyName: 'QA Test Company', uid, googleEmail: uid + '@example.com',
  workEmail: 'ops@qa-test-pharma.com', workEmailDomain: 'qa-test-pharma.com',
  name: 'QA Tester', role: 'Quality manager', status,
  createdAt: Timestamp.fromMillis(1000), updatedAt: Timestamp.fromMillis(1000),
  reviewedAt: status === 'pending' ? null : Timestamp.fromMillis(2000),
  reviewedBy: status === 'pending' ? '' : ADMIN,
  reviewNote: status === 'rejected' ? 'Domain does not match the company website' : '',
  ...extra,
});

async function reset() {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'admins', ADMIN), { note: 'synthetic' });
    await setDoc(doc(db, 'companies', SLUG), { name: 'QA Test Company' });
    await setDoc(doc(db, 'companyClaims', A + '__' + SLUG), claim(A, 'rejected'));
    await setDoc(doc(db, 'companyClaims', B + '__' + SLUG), claim(B, 'rejected'));
    await setDoc(doc(db, 'companyClaims', A + '__pending-co'), claim(A, 'pending', { slug: 'pending-co' }));
    await setDoc(doc(db, 'companyClaims', A + '__approved-co'), claim(A, 'approved', { slug: 'approved-co' }));
  });
}
const as = (uid) => env.authenticatedContext(uid, { email: uid + '@example.com', email_verified: true }).firestore();
const admin = () => env.authenticatedContext(ADMIN, { email: 'owner@pharmandi.com', email_verified: true }).firestore();

// the exact write the page makes
const DAY_START = Timestamp.fromMillis(Date.parse(new Date().toISOString().slice(0, 10) + 'T00:00:00Z'));
/* 31 Dec 2026: a resubmission now costs one unit of the account's daily claim counter, raised in the
   same batch, so the page's own shape is reproduced here. */
async function resubmit(uid, slug = SLUG, evId = null) {
  const db = as(uid);
  const cid = uid + '__' + slug;
  const b = writeBatch(db);
  const cref = doc(db, 'counters', 'claimDay_' + uid);
  const csnap = await getDoc(cref);
  const cur = csnap.exists() && csnap.data().dayStart && csnap.data().dayStart.toMillis() === DAY_START.toMillis()
    ? Number(csnap.data().count || 0) : 0;
  b.set(cref, { count: cur + 1, dayStart: DAY_START }, { merge: true });
  b.set(doc(db, 'companyClaimEvents', evId || (cid + '__' + Date.now())), {
    uid, slug, status: 'rejected', reviewedAt: Timestamp.fromMillis(2000), reviewedBy: ADMIN,
    reviewNote: 'Domain does not match the company website', workEmail: 'ops@qa-test-pharma.com',
    name: 'QA Tester', role: 'Quality manager', recordedAt: serverTimestamp(),
  });
  b.set(doc(db, 'companyClaims', cid), {
    status: 'pending', reviewedAt: null, reviewedBy: '', reviewNote: '',
    name: 'QA Tester', role: 'Quality manager', workEmail: 'ops@qa-test-pharma.com',
    workEmailDomain: 'qa-test-pharma.com', companyName: 'QA Test Company', updatedAt: serverTimestamp(),
  }, { merge: true });
  await b.commit();
}

await reset();
await run('P-1', 'claimant resubmits her own rejected claim (event + pending in one batch)', 'ALLOW', () => resubmit(A));

const adminDb = admin();
const afterDoc = await getDoc(doc(adminDb, 'companyClaims', A + '__' + SLUG));
const after = { claim: afterDoc.exists() ? afterDoc.data() : null };
rec('P-2', 'after resubmission the claim is pending and the decision fields are clear', 'clean', (after.claim.status === 'pending' && after.claim.reviewedBy === '' && after.claim.reviewNote === '' && after.claim.reviewedAt === null) ? 'clean' : JSON.stringify(after.claim).slice(0, 200));

const historyKept = (await getDocs(collection(adminDb, 'companyClaimEvents'))).docs.map((d) => d.data());
const kept = historyKept.length && historyKept[0].status === 'rejected' && historyKept[0].reviewNote ? 'kept' : 'lost';
rec('P-3', 'the rejected decision survives as a companyClaimEvents record', 'kept', kept, historyKept.length + ' record(s)');

await reset();
await run('P-4', 'a pending claim cannot be resubmitted', 'DENY', () => resubmit(A, 'pending-co'));
await run('P-5', 'an approved claim cannot be resubmitted', 'DENY', () => resubmit(A, 'approved-co'));
await run('P-6', 'a stranger cannot resubmit somebody else\'s claim', 'DENY', async () => {
  const db = as(B);
  await setDoc(doc(db, 'companyClaims', A + '__' + SLUG), { status: 'pending', reviewedBy: '', reviewNote: '', reviewedAt: null, updatedAt: serverTimestamp() }, { merge: true });
});
await run('P-7', 'the claimant cannot move her claim straight to approved', 'DENY', async () => {
  const db = as(A);
  await setDoc(doc(db, 'companyClaims', A + '__' + SLUG), { status: 'approved', reviewedAt: serverTimestamp(), reviewedBy: 'me', updatedAt: serverTimestamp() }, { merge: true });
});
await run('P-8', 'the claimant cannot point her claim at another company', 'DENY', async () => {
  const db = as(A);
  await setDoc(doc(db, 'companyClaims', A + '__' + SLUG), { slug: 'someone-elses-company', status: 'pending', updatedAt: serverTimestamp() }, { merge: true });
});
await run('P-9', 'the claimant cannot rewrite the review fields while resubmitting', 'DENY', async () => {
  const db = as(A);
  await setDoc(doc(db, 'companyClaims', A + '__' + SLUG), { status: 'pending', reviewNote: 'looks fine to me', updatedAt: serverTimestamp() }, { merge: true });
});
const evDocs = (await getDocs(collection(adminDb, 'companyClaimEvents'))).docs;
const evId = evDocs.length ? evDocs[0].id : null;
await run('P-10', 'the history record cannot be edited by the claimant', 'DENY', async () => {
  if (!evId) throw new Error('no event written to try');
  await updateDoc(doc(as(A), 'companyClaimEvents', evId), { reviewNote: 'changed' });
});
await run('P-11', 'the history record cannot be deleted by the claimant', 'DENY', async () => {
  if (!evId) throw new Error('no event written to try');
  await deleteDoc(doc(as(A), 'companyClaimEvents', evId));
});
await run('P-12', 'a stranger cannot write a history record', 'DENY', async () => {
  const db = as(B);
  await setDoc(doc(db, 'companyClaimEvents', A + '__' + SLUG + '__' + Date.now()), { uid: A, slug: SLUG, status: 'rejected', reviewedAt: null, reviewedBy: '', reviewNote: '', workEmail: '', name: 'x', role: 'y', recordedAt: serverTimestamp() });
});

// admin paths
await reset();
await run('P-13', 'admin rejects a claim', 'ALLOW', () => setDoc(doc(admin(), 'companyClaims', A + '__' + SLUG), { status: 'rejected', reviewedAt: serverTimestamp(), reviewedBy: ADMIN, reviewNote: 'not the company domain', updatedAt: serverTimestamp() }, { merge: true }));
await run('P-14', 'admin approves a claim whose company nobody owns yet', 'ALLOW', () => setDoc(doc(admin(), 'companyClaims', A + '__' + SLUG), { status: 'approved', reviewedAt: serverTimestamp(), reviewedBy: ADMIN, updatedAt: serverTimestamp() }, { merge: true }));
await run('P-15', 'admin cannot approve a second owner over an existing one', 'DENY', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => { await setDoc(doc(ctx.firestore(), 'companyOwners', SLUG), { approvedUid: A, approvedAt: 1 }); });
  await setDoc(doc(admin(), 'companyClaims', B + '__' + SLUG), { status: 'approved', reviewedAt: serverTimestamp(), reviewedBy: ADMIN, updatedAt: serverTimestamp() }, { merge: true });
});

console.log('\nSUMMARY ' + JSON.stringify({ total: results.length, pass: results.filter((r) => r.ok).length, fail: results.filter((r) => !r.ok).length }));
console.log('FAILED ' + JSON.stringify(results.filter((r) => !r.ok).map((r) => r.id + ' want=' + r.want + ' got=' + r.got)));
process.exit(0);
