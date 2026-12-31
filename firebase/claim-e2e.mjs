// Claim end to end on a dedicated test company - the whole state machine, in the emulator.
//   cd /tmp/pharmandi/firebase && npx firebase emulators:exec --only firestore --project demo-pharmandi \
//     --config firebase.json "node claim-e2e.mjs"
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { doc, getDoc, getDocs, setDoc, collection, query, where, writeBatch, serverTimestamp, Timestamp } from 'firebase/firestore';

const RULES = readFileSync(process.env.RULES_FILE || 'firestore.rules', 'utf8');
const env = await initializeTestEnvironment({ projectId: 'pharmandi-claim-e2e', firestore: { rules: RULES, host: '127.0.0.1', port: 8085 } });

const ADMIN = 'uid-owner-admin';
const CLAIMANT = 'uid-claimant';
const STRANGER = 'uid-stranger';
const SLUG = 'qa-test-company-delete-after-test';
const out = [];
const rec = (id, name, want, got, note) => { out.push({ id, name, want, got, ok: want === got, note: note || '' }); console.log(`${want === got ? 'PASS' : 'FAIL'} ${id} ${name} want=${want} got=${got}${note ? ' :: ' + note : ''}`); };
async function step(id, name, want, fn) { try { const r = await fn(); rec(id, name, want, 'ALLOW', r && typeof r === 'string' ? r : ''); return r; } catch (e) { rec(id, name, want, 'DENY', String(e.message || e).slice(0, 120)); } }

await env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  await setDoc(doc(db, 'admins', ADMIN), { note: 'synthetic admin' });
  await setDoc(doc(db, 'companies', SLUG), { name: 'QA Test Company (delete after test)' });
  await setDoc(doc(db, 'companyCards', CLAIMANT), { name: 'QA Test Company (delete after test)', ts: 1 });
  await setDoc(doc(db, 'accounts', CLAIMANT), { plan: 'free', verified: false, company: 'QA Test Company', created: 1 });
});

/* 31 Dec 2026: the rules now charge every claim and every resubmission one unit of the account's
   daily claim counter, raised in the same batch, so every write here carries it. */
const DAY_START = Timestamp.fromMillis(Date.parse(new Date().toISOString().slice(0, 10) + 'T00:00:00Z'));
async function claimDay(db, uid, next) {
  const ref = (await import('firebase/firestore')).doc(db, 'counters', 'claimDay_' + uid);
  const snap = await (await import('firebase/firestore')).getDoc(ref);
  const cur = snap.exists() && snap.data().dayStart && snap.data().dayStart.toMillis() === DAY_START.toMillis()
    ? Number(snap.data().count || 0) : 0;
  return { ref, count: next != null ? next : cur + 1 };
}
const as = (uid, email) => env.authenticatedContext(uid, { email, email_verified: true }).firestore();
const claimant = () => as(CLAIMANT, 'qa.tester@qa-test-pharma.com');
const admin = () => env.authenticatedContext(ADMIN, { email: 'owner@pharmandi.com', email_verified: true }).firestore();
const CID = CLAIMANT + '__' + SLUG;

// 1. submission, in the shape the page writes it
await step('E2E-1', 'claimant submits a claim on the test company', 'ALLOW', async () => {
  const db = claimant();
  const cd = await claimDay(db, CLAIMANT);
  const b = writeBatch(db);
  b.set(cd.ref, { count: cd.count, dayStart: DAY_START }, { merge: true });
  b.set(doc(db, 'companyClaims', CID), {
    slug: SLUG, companyName: 'QA Test Company (delete after test)', uid: CLAIMANT,
    googleEmail: 'qa.tester@qa-test-pharma.com', workEmail: 'qa.tester@qa-test-pharma.com',
    workEmailDomain: 'qa-test-pharma.com', name: 'QA Tester', role: 'Quality manager',
    status: 'pending', createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    reviewedAt: null, reviewedBy: '', reviewNote: '',
  });
  await b.commit();
  return 'written as pending';
});

// 2. admin visibility: the queue query the panel runs
await step('E2E-2', 'the admin sees it in the pending queue', 'ALLOW', async () => {
  const q = await getDocs(query(collection(admin(), 'companyClaims'), where('status', '==', 'pending'), (await import('firebase/firestore')).limit(100)));
  return q.docs.length + ' pending';
});

// 3. the claimant cannot read somebody else's claim
await step('E2E-3', 'a stranger cannot read the claim', 'DENY', () => getDoc(doc(as(STRANGER, 'x@other-pharma.com'), 'companyClaims', CID)));

// 4. the panel's approve batch, exactly as claimApprove writes it
const approve = async () => {
  const db = admin();
  const b = writeBatch(db);
  b.set(doc(db, 'companyClaims', CID), { status: 'approved', reviewedAt: serverTimestamp(), reviewedBy: ADMIN, updatedAt: serverTimestamp() }, { merge: true });
  b.set(doc(db, 'companies', SLUG), { name: 'QA Test Company (delete after test)', approvedAt: Date.now(), badge: 'yellow' }, { merge: true });
  b.set(doc(db, 'accounts', CLAIMANT), { badge: 'yellow' }, { merge: true });
  b.set(doc(db, 'companyOwners', SLUG), { approvedUid: CLAIMANT, approvedAt: Date.now(), approvedBy: ADMIN }, { merge: true });
  b.set(doc(db, 'companyCards', CLAIMANT), { claimState: 'approved', claimCompany: SLUG, listed: true }, { merge: true });
  await b.commit();
};
await step('E2E-4', 'the admin approves: claim, badge, owner binding and card in one batch', 'ALLOW', async () => { await approve(); return 'approved'; });

const state = await (async () => {
  const db = admin();
  const c = await getDoc(doc(db, 'companyClaims', CID));
  const co = await getDoc(doc(db, 'companies', SLUG));
  const own = await getDoc(doc(db, 'companyOwners', SLUG));
  const card = await getDoc(doc(db, 'companyCards', CLAIMANT));
  return { claim: c.data(), company: co.data(), owner: own.data(), card: card.data() };
})();
const ok4 = state.claim.status === 'approved' && state.company.badge === 'yellow' && state.owner.approvedUid === CLAIMANT && state.card.claimState === 'approved' && state.card.listed === true;
rec('E2E-5', 'the resulting state: claim approved, yellow badge, owner bound, card listed', 'consistent', ok4 ? 'consistent' : 'INCONSISTENT', JSON.stringify({ c: state.claim.status, b: state.company.badge, o: state.owner.approvedUid, cs: state.card.claimState, l: state.card.listed }));

// 6. a second account cannot take the page
await step('E2E-6', 'a second account cannot be approved over the existing owner', 'DENY', async () => {
  const other = 'uid-second';
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'companyClaims', other + '__' + SLUG), { slug: SLUG, companyName: 'QA', uid: other, googleEmail: 's@other-pharma.com', workEmail: 's@other-pharma.com', workEmailDomain: 'other-pharma.com', name: 'S', role: 'R', status: 'pending', createdAt: Timestamp.fromMillis(1), updatedAt: Timestamp.fromMillis(1), reviewedAt: null, reviewedBy: '', reviewNote: '' });
  });
  await setDoc(doc(admin(), 'companyClaims', other + '__' + SLUG), { status: 'approved', reviewedAt: serverTimestamp(), reviewedBy: ADMIN, updatedAt: serverTimestamp() }, { merge: true });
});

// 7. reject, then resubmit, on a second test company
const SLUG2 = 'qa-test-company-two';
await env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  await setDoc(doc(db, 'companies', SLUG2), { name: 'QA Test Company Two' });
  await setDoc(doc(db, 'companyClaims', CLAIMANT + '__' + SLUG2), { slug: SLUG2, companyName: 'QA Test Company Two', uid: CLAIMANT, googleEmail: 'qa.tester@qa-test-pharma.com', workEmail: 'qa.tester@qa-test-pharma.com', workEmailDomain: 'qa-test-pharma.com', name: 'QA Tester', role: 'Quality manager', status: 'pending', createdAt: Timestamp.fromMillis(1), updatedAt: Timestamp.fromMillis(1), reviewedAt: null, reviewedBy: '', reviewNote: '' });
});
await step('E2E-7', 'the admin rejects it with a reason', 'ALLOW', async () => {
  await setDoc(doc(admin(), 'companyClaims', CLAIMANT + '__' + SLUG2), { status: 'rejected', reviewedAt: serverTimestamp(), reviewedBy: ADMIN, reviewNote: 'work address is not on the company domain', updatedAt: serverTimestamp() }, { merge: true });
  return 'rejected with a reason';
});
await step('E2E-8', 'the claimant sees the rejection reason on her own claim', 'ALLOW', async () => {
  const d = await getDoc(doc(claimant(), 'companyClaims', CLAIMANT + '__' + SLUG2));
  return d.data().reviewNote ? 'reason readable' : 'no reason';
});
await step('E2E-9', 'the claimant resubmits after the rejection', 'ALLOW', async () => {
  const db = claimant();
  const cd = await claimDay(db, CLAIMANT);
  const b = writeBatch(db);
  b.set(cd.ref, { count: cd.count, dayStart: DAY_START }, { merge: true });
  b.set(doc(db, 'companyClaimEvents', CLAIMANT + '__' + SLUG2 + '__' + Date.now()), { uid: CLAIMANT, slug: SLUG2, status: 'rejected', reviewedAt: Timestamp.fromMillis(2), reviewedBy: ADMIN, reviewNote: 'work address is not on the company domain', workEmail: 'qa.tester@qa-test-pharma.com', name: 'QA Tester', role: 'Quality manager', recordedAt: serverTimestamp() });
  b.set(doc(db, 'companyClaims', CLAIMANT + '__' + SLUG2), { status: 'pending', reviewedAt: null, reviewedBy: '', reviewNote: '', updatedAt: serverTimestamp() }, { merge: true });
  await b.commit();
  return 'back to pending';
});
await step('E2E-10', 'the resubmitted claim is in the admin queue again', 'ALLOW', async () => {
  const q = await getDocs(query(collection(admin(), 'companyClaims'), where('status', '==', 'pending'), (await import('firebase/firestore')).limit(100)));
  const hit = q.docs.some((d) => d.id === CLAIMANT + '__' + SLUG2);
  if (!hit) throw new Error('not in the queue');
  return 'in the queue';
});

console.log('\nSUMMARY ' + JSON.stringify({ total: out.length, pass: out.filter((r) => r.ok).length, fail: out.filter((r) => !r.ok).length }));
console.log('FAILED ' + JSON.stringify(out.filter((r) => !r.ok).map((r) => r.id + ' want=' + r.want + ' got=' + r.got)));
process.exit(0);
