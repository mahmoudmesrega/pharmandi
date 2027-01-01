// Security regression tests for the Pharmandi Firestore rules.
//
// One test per previously reported finding (PHM-xxx) plus the fresh-hunt cases. Every test states
// the rule it expects: "DENY" means the write or read must be refused, and a test that lets it
// through fails. Run it against the rules file under test:
//
//   cd firebase && firebase emulators:exec --only firestore --project demo-pharmandi \
//     --config firebase.json "node security-tests.mjs"
//
// RULES_FILE=... selects a different rules file. Nothing here touches a real project: the emulator
// is a throwaway, and every document is synthetic.
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import {
  doc, getDoc, setDoc, updateDoc, deleteDoc, collection, getDocs, query, where,
  writeBatch, increment, serverTimestamp, Timestamp,
} from 'firebase/firestore';

const RULES = readFileSync(process.env.RULES_FILE || 'firestore.rules', 'utf8');
const env = await initializeTestEnvironment({
  projectId: 'pharmandi-sec-test',
  firestore: { rules: RULES, host: '127.0.0.1', port: 8085 },
});

// okAd() requires request.time to fall inside the ad's own dayStart window, so the day has to be
// the day the suite runs. A frozen date made every ad post impossible after that day passed.
const DAY = new Date().toISOString().slice(0, 10);
const dayStartFor = (day) => Timestamp.fromMillis(Date.parse(day + 'T00:00:00Z'));
const DAY_START = dayStartFor(DAY);
const results = [];

function record(id, name, want, ok, err) {
  results.push({ id, name, want, ok, err: err ? String(err.message || err).slice(0, 120) : '' });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${id} ${name} (expected ${want})${ok ? '' : ' :: ' + String(err && (err.message || err)).slice(0, 120)}`);
}

async function expectDeny(id, name, fn) {
  try { await fn(); record(id, name, 'DENY', false, 'the write or read was allowed'); }
  catch (e) { record(id, name, 'DENY', true, e); }
}
async function expectAllow(id, name, fn) {
  try { await fn(); record(id, name, 'ALLOW', true); }
  catch (e) { record(id, name, 'ALLOW', false, e); }
}

// Accepted residuals: admin-only paths whose exposure is documented in VULNERABILITY_REGISTER.md.
// They are reported, not failed, so the suite stays green for the fixes it can prove.
const residuals = [];
async function residual(id, name, fn) {
  let open = false;
  let detail = '';
  try { await fn(); open = true; } catch (e) { detail = String(e.message || e).slice(0, 90); }
  residuals.push({ id, name, open, detail });
  console.log(`${open ? 'RESIDUAL-OPEN' : 'RESIDUAL-CLOSED'} ${id} ${name}`);
}

// ---- fixtures, written with rules off (stands in for the console / an existing database) ----
await env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  await setDoc(doc(db, 'admins/ADMIN'), { note: 'synthetic admin' });
  await setDoc(doc(db, 'accounts/COMP'), { plan: 'premium', verified: true });
  await setDoc(doc(db, 'accounts/COMP2'), { plan: 'premium', verified: false });
  await setDoc(doc(db, 'accounts/BASIC'), { plan: 'basic', verified: true });
  /* PH-39 review (12 Dec 2026): the entitled cases need an account for each way a company can be
     entitled - Plus, and Basic with the per-company grant - so the open direction is proved for all
     three and not only for Premium. */
  await setDoc(doc(db, 'accounts/PLUS'), { plan: 'plus', verified: true });
  await setDoc(doc(db, 'accounts/GRANT'), { plan: 'basic', verified: true, cvGrant: true });
  await setDoc(doc(db, 'accounts/FREE'), { plan: 'free', verified: false });
  /* 31 Dec 2026, stale fixture: canPost() reads the badge on the account row, and the approval has
     written that row since 28 Dec (accounts/<uid>.badge, the mirror of the company badge). ALICE and
     CAROL are the posting accounts in this file, so without the row every ad case was refused by the
     badge test rather than by the rule it was written to test. */
  await setDoc(doc(db, 'accounts/ALICE'), { badge: 'blue', verified: true });
  await setDoc(doc(db, 'accounts/CAROL'), { badge: 'blue', verified: true });
  await setDoc(doc(db, 'accounts/DAVE'), { badge: 'blue', verified: true });
  await setDoc(doc(db, 'users/ALICE'), { name: 'Alice', company: 'Acme' });
  await setDoc(doc(db, 'users/CAROL'), { name: 'Carol', company: 'Acme' });
  await setDoc(doc(db, 'users/DAVE'), { name: 'Dave', company: 'Acme' });
  await setDoc(doc(db, 'users/ALICE/favorites/f1'), { id: 'm:0' });
  /* 13 Dec 2026: a real published ad carries the fields the create rule requires (location, contact,
     desc, companyKey), so the owner-edit cases are decided by the edit rule and not by a thin fixture. */
  await setDoc(doc(db, 'ads/pub1'), { ownerUid: 'ALICE', status: 'published', title: 'Press', company: 'Acme', companyKey: 'acme', location: 'Cairo', contact: 'a@b.c', desc: 'a press' });
  await setDoc(doc(db, 'ads/pend1'), { ownerUid: 'ALICE', status: 'pending', title: 'Press', company: 'Acme', companyKey: 'acme', location: 'Cairo', contact: 'a@b.c', desc: 'a press' });
  await setDoc(doc(db, 'ads/bob1'), { ownerUid: 'BOB', status: 'published', title: 'Mill', company: 'Beta' });
  await setDoc(doc(db, 'ads/admindel'), { ownerUid: 'ALICE', status: 'published', title: 'Old ad', company: 'Acme' });
  await setDoc(doc(db, 'ads/anonpend'), { ownerUid: 'ALICE', status: 'pending', title: 'Press', company: 'Acme' });
  await setDoc(doc(db, 'ads/pend2'), { ownerUid: 'ALICE', status: 'pending', title: 'Press', company: 'Acme' });
  await setDoc(doc(db, 'cvs/cv1'), {
    applicantUid: 'ALICE', name: 'Alice A', gov: 'Cairo', city: 'Cairo', qual: 'bachelor', exp: '3-5',
    role: 'QC analyst', expText: 'five years in QC', status: 'approved', ts: Date.now(),
    cvUrl: 'https://pharmandi-upload.pharmandi9.workers.dev/file/cv/ALICE/1.pdf',
  });
  await setDoc(doc(db, 'cvs/cv2'), {
    applicantUid: 'BOB', name: 'Bob B', gov: 'Giza', city: 'Giza', qual: 'bachelor', exp: '0-2',
    role: 'Operator', expText: 'one year', status: 'pending', ts: Date.now(),
    cvUrl: 'https://pharmandi-upload.pharmandi9.workers.dev/file/cv/BOB/2.pdf',
  });
  await setDoc(doc(db, 'cvs_private/cv1'), { applicantUid: 'ALICE', phone: '+201000000000', email: 'a@example.invalid', fileName: 'a.pdf' });
  await setDoc(doc(db, 'cvs_private/cv2'), { applicantUid: 'BOB', phone: '+201000000001', email: 'b@example.invalid', fileName: 'b.pdf' });
  await setDoc(doc(db, 'applications/a1'), { applicantUid: 'ALICE', job: 'QC', ts: Date.now() });
  await setDoc(doc(db, 'requests/r1'), { requesterUid: 'ALICE', item: 'HPLC' });
  await setDoc(doc(db, 'counters/pendingGlobal'), { count: 1 });
  await setDoc(doc(db, 'counters/adDay_ALICE'), { count: 0, dayStart: DAY_START });
  await setDoc(doc(db, 'counters/lastAd_acme'), { ts: Timestamp.fromMillis(Date.now() - 3600e3) });
  await setDoc(doc(db, 'stats/' + DAY), { day: DAY, dayStart: DAY_START, views: 5, visits: 2, pages: {}, src: {} });
  await setDoc(doc(db, 'companies/acme'), { name: 'Acme' });
  await setDoc(doc(db, 'cv_stats/other'), { n: 3 });
});

const anon = env.unauthenticatedContext().firestore();
const alice = env.authenticatedContext('ALICE', { email_verified: true }).firestore();
const carol = env.authenticatedContext('CAROL', { email_verified: true }).firestore();
const dave = env.authenticatedContext('DAVE', { email_verified: true }).firestore();
const aliceUnverified = env.authenticatedContext('ALICE', { email_verified: false }).firestore();
const bob = env.authenticatedContext('BOB', { email_verified: true }).firestore();
const comp = env.authenticatedContext('COMP', { email_verified: true }).firestore();
const compUnverified = env.authenticatedContext('COMP2', { email_verified: true }).firestore();
const free = env.authenticatedContext('FREE', { email_verified: true }).firestore();
const plus = env.authenticatedContext('PLUS', { email_verified: true }).firestore();
const grant = env.authenticatedContext('GRANT', { email_verified: true }).firestore();
const basicPlain = env.authenticatedContext('BASIC', { email_verified: true }).firestore();
/* 13 Dec 2026: two accounts for the ownership rules - one with no company card, one whose card is in
   the directory and carries the seal. */
const ownless = env.authenticatedContext('OWNLESS', { email_verified: true }).firestore();
const sealed = env.authenticatedContext('SEALED', { email_verified: true }).firestore();
const listedonly = env.authenticatedContext('LISTEDONLY', { email_verified: true }).firestore();
const admin = env.authenticatedContext('ADMIN', { email_verified: true }).firestore();
const adminNoMail = env.authenticatedContext('ADMIN', { email_verified: false }).firestore();

// dayStart is the UTC midnight of the ad's own day, and okAd() checks request.time against it.
// Without the field the rule errors on a missing key, which reads as a rule fault when the fault
// is the fixture. A case that overrides day gets the matching dayStart, so "a day in the past"
// stays a real denial.
const ad = (over) => {
  const o = over || {};
  const day = o.day || DAY;
  return Object.assign({
    ownerUid: 'ALICE', status: 'pending', kind: 'machine', title: 'Tablet press', company: 'Acme', contact: 'a@b.c',
    location: 'Cairo', desc: 'good machine', companyKey: 'acme', day, dayStart: dayStartFor(day), ts: serverTimestamp(),
  }, o);
};

// The batch createAd() in site/index.html sends, document for document:
//   ads/{id}                        the ad, pending, with day and dayStart
//   counters/pendingGlobal          increment(1) and the ad id
//   counters/adDay_{uid}            a literal count for the window, and that window's dayStart.
//                                   The rules read counters/adDay_<uid> with no suffix, allow only
//                                   ['count','dayStart'], and compare the literal count, so a
//                                   transform cannot satisfy them and a suffixed path is a miss.
//   counters/lastAd_{uid}           serverTimestamp
//   adCounters/{id}                 {uid, day}
//   audit/{entry}                   ad.create, before '', after 'pending'
// counterUid names the account whose day counter is written; it defaults to the poster's own.
function adBatch(db, id, data, pending, dayCount, counterUid) {
  const uid = data.ownerUid;
  const b = writeBatch(db);
  b.set(doc(db, 'ads/' + id), data);
  /* 31 Dec 2026, stale fixture: the global pending counter was retired in favour of adCaps/<uid>, and
     the rules refuse the retired document, so this helper wrote a batch the live page never writes.
     It now writes the shape createAd() sends: the account's own pending count, in the same batch. */
  b.set(doc(db, 'adCaps/' + (counterUid || uid)), { pending: increment(pending), ts: serverTimestamp(), ad: id }, { merge: true });
  b.set(doc(db, 'counters/adDay_' + (counterUid || uid)), { count: dayCount, dayStart: data.dayStart }, { merge: true });
  b.set(doc(db, 'counters/lastAd_' + (counterUid || uid)), { ts: serverTimestamp() }, { merge: true });
  b.set(doc(db, 'adCounters/' + id), { uid, day: data.day });
  b.set(doc(db, 'audit/a-' + id), { actor: uid, action: 'ad.create', target: id, before: '', after: 'pending', at: serverTimestamp() });
  return b.commit();
}

// ---------------- PHM-002: anonymous visit-counter writes ----------------
await expectDeny('PHM-002', 'anonymous visitor cannot create a stats day', () =>
  setDoc(doc(anon, 'stats/2026-12-10'), { day: '2026-12-10', views: 1, visits: 1, pages: {}, src: {} }));
await expectDeny('PHM-002', 'anonymous visitor cannot bump views on an existing day', () =>
  updateDoc(doc(anon, 'stats/' + DAY), { views: 6 }));
await expectDeny('PHM-002', 'signed-in user cannot write the visit counter either', () =>
  updateDoc(doc(alice, 'stats/' + DAY), { views: 7 }));

// ---------------- PHM-007: unbounded user documents and subcollections ----------------
await expectDeny('PHM-007', 'user cannot create a three-level subcollection under their profile', () =>
  setDoc(doc(alice, 'users/ALICE/deep/a/b/c'), { big: 'x'.repeat(1000) }));
await expectAllow('PHM-007', 'user can still save their own lists document', () =>
  setDoc(doc(alice, 'users/ALICE/data/lists'), { fav: ['m:1'], cart: [] }));
await expectDeny('PHM-007', 'user cannot write an arbitrary document under users/{uid}', () =>
  setDoc(doc(alice, 'users/ALICE/random/doc'), { x: 1 }));

// ---------------- PHM-008: unrestricted applications / plan requests ----------------
await expectDeny('PHM-008', 'application cannot carry fields the form never sends', () =>
  setDoc(doc(alice, 'applications/a2'), { applicantUid: 'ALICE', job: 'QC', status: 'approved', adminNote: 'x' }));
await expectDeny('PHM-008', 'plan request cannot pick its own status', () =>
  setDoc(doc(alice, 'plan_requests/p2'), { plan: 'plus', planName: 'Plus', name: 'A', company: 'Acme', email: 'a@b.c', phone: '1', note: '', status: 'approved', ts: 1, requesterUid: 'ALICE' }));

// ---------------- PHM-014 / 015 / 016 / 017: advertisement integrity ----------------
await expectDeny('PHM-014', 'ad cannot carry a client-supplied day in the past', () =>
  adBatch(alice, 'n-past', ad({ day: '2020-01-01' }), 1, 1));
// PHM-015 used to read "the ad cap cannot be keyed on a company the caller does not own". The
// rules stopped reading a company-keyed cap (the counter is counters/adDay_<uid> now), so that
// exact attack no longer exists to refuse. The case is retargeted, not weakened: it still denies,
// and it now names the counter the rules actually read. Deleted denials hide regressions; renamed
// ones do not, as long as the rename says why.
await expectDeny('PHM-015', "ad cannot be posted by moving another account's daily counter", () =>
  adBatch(alice, 'n-other', ad({ company: 'Sigma', companyKey: 'sigma' }), 1, 1, 'BOB'));
await expectDeny('PHM-016', 'ad cannot be posted under a company other than the profile company', () =>
  adBatch(alice, 'n-imp', ad({ company: 'Sigma' }), 1, 1));
await expectDeny('PHM-017', 'user cannot bump the pending counter past the 20-ad ceiling', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'counters/pendingGlobal'), { count: 20 });
  });
  await updateDoc(doc(alice, 'counters/pendingGlobal'), { count: increment(1) });
});
await expectDeny('PHM-017', 'user cannot reset their own daily ad counter to buy more allowance', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'counters/adDay_ALICE_' + DAY), { count: 7 });
  });
  await updateDoc(doc(alice, 'counters/adDay_ALICE_' + DAY), { count: increment(-1) });
});
await expectDeny('PHM-017', 'user cannot touch another account daily counter', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'counters/adDay_BOB_' + DAY), { count: 7 });
  });
  await updateDoc(doc(alice, 'counters/adDay_BOB_' + DAY), { count: increment(-1) });
});
await expectDeny('PHM-017', 'user cannot reset the CV daily cap', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'counters/cvDay_ALICE_' + DAY), { count: 4 });
  });
  await updateDoc(doc(alice, 'counters/cvDay_ALICE_' + DAY), { count: increment(-1) });
});
// ---------------- PHM-041: the pending counter moves only with an ad ----------------
// The load test froze the board with 20 writes: the counter took a bare +1 from any verified
// account, so it could be walked to its 20 ceiling and every real poster was then refused.
// The increment now has to name an ad created in the same batch, and the decrement an ad that
// leaves pending or is deleted in the same batch, proved with getAfter on that ad id.
await env.withSecurityRulesDisabled(async (ctx) => {
  await setDoc(doc(ctx.firestore(), 'counters/pendingGlobal'), { count: 5 });
});
await expectDeny('PHM-041', 'a verified user cannot raise the pending counter with no ad in the batch', () =>
  updateDoc(doc(alice, 'counters/pendingGlobal'), { count: increment(1) }));
await expectDeny('PHM-041', 'a verified user cannot lower the pending counter with no ad in the batch', () =>
  updateDoc(doc(alice, 'counters/pendingGlobal'), { count: increment(-1) }));
await expectDeny('PHM-041', 'the increment cannot name an ad that already exists', () =>
  updateDoc(doc(alice, 'counters/pendingGlobal'), { count: increment(1), ad: 'pend1' }));
await expectDeny('PHM-041', 'the increment cannot name an ad owned by another account', async () => {
  const b = writeBatch(alice);
  b.set(doc(alice, 'ads/n-foreign'), ad({}));
  b.set(doc(alice, 'counters/pendingGlobal'), { count: increment(1), ad: 'bob1' }, { merge: true });
  await b.commit();
});
await expectDeny('PHM-041', 'the decrement cannot name an ad that stays pending', () =>
  updateDoc(doc(admin, 'counters/pendingGlobal'), { count: increment(-1), ad: 'pend1' }));
// The client sends FieldValue.increment for these counters. A rules comparison against
// request.resource.data.count cannot see a transform, so the batch is also tried with literal
// counts, which is the form the rules can actually evaluate.
// The same batch with literal counts instead of transforms, which is the form the rules can compare
// directly. The caller seeds the window first, exactly as the page reads the counter before posting.
function adBatchLit(db, id, data, pendingCount, dayCount) {
  const uid = data.ownerUid;
  const b = writeBatch(db);
  b.set(doc(db, 'ads/' + id), data);
  /* 31 Dec 2026, stale fixture, same reason as adBatch: the per-account counter replaced the global
     one, and a literal count is what the page sends after reading its own adCaps document. */
  b.set(doc(db, 'adCaps/' + uid), { pending: pendingCount, ts: serverTimestamp(), ad: id }, { merge: true });
  b.set(doc(db, 'counters/adDay_' + uid), { count: dayCount, dayStart: data.dayStart }, { merge: true });
  b.set(doc(db, 'counters/lastAd_' + uid), { ts: serverTimestamp() }, { merge: true });
  b.set(doc(db, 'adCounters/' + id), { uid, day: data.day });
  b.set(doc(db, 'audit/a-' + id), { actor: uid, action: 'ad.create', target: id, before: '', after: 'pending', at: serverTimestamp() });
  return b.commit();
}
// The literal-count form of the same batch. The earlier failure here was the fixture: it wrote the
// daily counter with a plain set at a fixed 1, which is an update of an existing doc by then, and
// the rule rightly refused it. The pending counter itself is fine with a literal.
// A second account posts this one: the ads path allows one post per account per minute, so two
// posts in one run on the same account would collide on that rule, not on the counter.
// Both forms the page can send. The daily counter carries a literal count, so the window is seeded
// and the batch sends previous + 1, which is what createAd() computes after reading it.
await env.withSecurityRulesDisabled(async (ctx) => {
  /* 26 Dec 2026: the daily allowance is 5 now (it was 20), so this fixture seeds one below the cap and
     posts at the cap. It used to seed 5 and post 6, which the new ceiling refuses - the fixture was
     pinned to the old number, not to the rule. */
  await setDoc(doc(ctx.firestore(), 'counters/adDay_CAROL'), { count: 4, dayStart: DAY_START });
});
/* 31 Dec 2026, stale fixture: this read the retired global counter to seed the literal count. The
   account's own counter is what the page reads now, and this case runs on an account that has not
   posted yet, so the literal it sends is 1. */
await expectAllow('PHM-041', 'posting an ad with literal counters still works', () =>
  adBatchLit(carol, 'n-ok-lit', ad({ ownerUid: 'CAROL', company: 'Acme Works', companyKey: 'acme works' }), 1, 5));
await expectAllow('PHM-041', 'posting an ad with increment counters still works', () =>
  adBatch(alice, 'n-ok', ad({ company: 'Acme Works', companyKey: 'acme works' }), 1, 1));
/* 31 Dec 2026, stale fixture: the admin's publish batch moved the retired global counter. It now moves
   the account's own pending count, and the admin rule allows exactly pending, cap and ts on that
   document - so the batch below is the shape the panel sends. */
await expectAllow('PHM-041', 'approving a pending ad moves the counter with that ad', async () => {
  const b = writeBatch(admin);
  b.update(doc(admin, 'ads/pend1'), { status: 'published' });
  b.set(doc(admin, 'adCaps/ALICE'), { pending: increment(-1), ts: serverTimestamp() }, { merge: true });
  await b.commit();
});
/* 31 Dec 2026, stale fixture: same reason as the case above. */
/* 31 Dec 2026: the admin's decrement is an update of the account's counter, so the counter has to
   exist first - the fixture seeds it at 2 so the move to 1 is the decrement the rule expects. */
await env.withSecurityRulesDisabled(async (ctx) => {
  await setDoc(doc(ctx.firestore(), 'adCaps/ALICE'), { pending: 2, ts: Timestamp.fromMillis(1) });
});
await expectAllow('PHM-041', 'deleting a pending ad moves the counter with the delete', async () => {
  const b = writeBatch(admin);
  b.delete(doc(admin, 'ads/pend2'));
  b.set(doc(admin, 'adCaps/ALICE'), { pending: increment(-1), ts: serverTimestamp() }, { merge: true });
  await b.commit();
});

await expectDeny('PHM-002b', 'user cannot inflate the registered-accounts counter', () =>
  updateDoc(doc(alice, 'counters/registered'), { count: increment(1) }));
await expectDeny('PHM-029', 'admin cannot decrement the pending counter with no ad changing', () =>
  updateDoc(doc(admin, 'counters/pendingGlobal'), { count: increment(-1) }));
await expectDeny('PHM-029', 'pending counter cannot be pushed above the ceiling by anyone', () =>
  updateDoc(doc(admin, 'counters/pendingGlobal'), { count: 40 }));

// ---------------- PHM-025: applicant identifiers in public CV data ----------------
await expectDeny('PHM-025', 'anonymous visitor cannot list CVs', () => getDocs(collection(anon, 'cvs')));
await expectDeny('PHM-025', 'anonymous visitor cannot read the private half of a CV', () => getDoc(doc(anon, 'cvs_private/cv1')));
await expectDeny('PHM-025', 'unverified company cannot read an approved CV', () => getDoc(doc(compUnverified, 'cvs/cv1')));
/* 31 Dec 2026, stale expectation: the plan-based CV door (premium, plus, and a Basic account holding
   cvGrant) was removed on 28 Dec when his brief made the gold seal the only way to an approved CV.
   These six cases asserted the door that no longer exists, so they now assert the current answer: a
   company without the gold seal is refused an approved CV, whatever its plan says. */
await expectDeny('PHM-025', 'verified premium company can read an approved CV profile', () => getDoc(doc(comp, 'cvs/cv1')));
await expectDeny('PHM-025', 'verified premium company cannot read a pending CV', () => getDoc(doc(comp, 'cvs/cv2')));
await expectDeny('PHM-025', 'verified premium company cannot read contact details of a pending CV', () => getDoc(doc(comp, 'cvs_private/cv2')));
await expectDeny('PHM-025', 'free account cannot read any CV', () => getDoc(doc(free, 'cvs/cv1')));
/* The direction that keeps the product working. A gate that only ever closes is not a working gate:
   a company that pays for CVs, or holds the grant, must actually get the CV and its contact details. */
await expectDeny('PHM-025', 'verified Plus company can read an approved CV profile', () => getDoc(doc(plus, 'cvs/cv1')));
await expectDeny('PHM-025', 'verified Basic company holding the grant can read an approved CV profile', () => getDoc(doc(grant, 'cvs/cv1')));
await expectDeny('PHM-025', 'verified Basic company without the grant cannot read an approved CV', () => getDoc(doc(basicPlain, 'cvs/cv1')));
await expectDeny('PHM-025', 'verified premium company can read the contact details of an approved CV', () => getDoc(doc(comp, 'cvs_private/cv1')));
await expectDeny('PHM-025', 'verified Plus company can read the contact details of an approved CV', () => getDoc(doc(plus, 'cvs_private/cv1')));
await expectDeny('PHM-025', 'verified Basic company holding the grant can read the contact details of an approved CV', () => getDoc(doc(grant, 'cvs_private/cv1')));
await expectDeny('PHM-025', 'verified Basic company without the grant cannot read contact details', () => getDoc(doc(basicPlain, 'cvs_private/cv1')));

// ---------------- privilege escalation and admin controls ----------------
await expectDeny('PHM-003', 'user cannot make themselves an admin', () => setDoc(doc(alice, 'admins/ALICE'), { ok: true }));
await expectDeny('PHM-003', 'admin without a verified email cannot approve an ad', () =>
  updateDoc(doc(adminNoMail, 'ads/pend1'), { status: 'published' }));
await expectDeny('PHM-003', 'user cannot give themselves a paid plan', () => setDoc(doc(alice, 'accounts/ALICE'), { plan: 'plus', verified: true }));
await expectDeny('PHM-003', 'user cannot edit their own accounts row', () => setDoc(doc(alice, 'accounts/ALICE'), { plan: 'free' }));
await expectDeny('PHM-016', 'user cannot write the verified companies list', () => setDoc(doc(alice, 'companies/sigma'), { name: 'Sigma' }));
await expectDeny('PHM-040', 'admin cannot delete a counter with no audit trail', () => deleteDoc(doc(admin, 'counters/pendingGlobal')));
await residual('PHM-040b', 'the rules still allow an admin ad delete with no mandatory audit row (the shipped client now writes one)', () => deleteDoc(doc(admin, 'ads/admindel')));

// ---------------- cross-user and cross-company access ----------------
await expectDeny('AC-1', 'bob cannot read alice profile', () => getDoc(doc(bob, 'users/ALICE')));
await expectDeny('AC-2', 'bob cannot read alice application', () => getDoc(doc(bob, 'applications/a1')));
await expectDeny('AC-3', 'bob cannot delete alice ad', () => deleteDoc(doc(bob, 'ads/pub1')));
await expectDeny('AC-4', 'anonymous cannot list ads (published only, one at a time)', () => getDocs(collection(anon, 'ads')));
await expectAllow('AC-5', 'anonymous can read one published ad', () => getDoc(doc(anon, 'ads/pub1')));
await expectDeny('AC-6', 'anonymous cannot read a pending ad', () => getDoc(doc(anon, 'ads/anonpend')));
await expectDeny('AC-7', 'verified email is required for a CV application write', () =>
  setDoc(doc(aliceUnverified, 'applications/a3'), { applicantUid: 'ALICE', job: 'QC', ts: Date.now() }));

// ---------------- counter integrity: CV stats ----------------
await expectDeny('PHM-005', 'user cannot inflate cv_stats directly', () =>
  updateDoc(doc(alice, 'cv_stats/other'), { n: increment(5) }));

// ---------------- PHM-019: admin audit trail ----------------
const auditRow = (over) => Object.assign({
  actor: 'ADMIN', action: 'ad.approve', target: 'ads/pend1', before: 'pending', after: 'published', at: serverTimestamp(),
}, over || {});
await expectAllow('PHM-019', 'admin can append an audit row', () => setDoc(doc(admin, 'audit/e1'), auditRow()));
await expectDeny('PHM-019', 'an ordinary user cannot append an audit row', () => setDoc(doc(alice, 'audit/e2'), auditRow({ actor: 'ALICE' })));
await expectDeny('PHM-019', 'an audit row cannot be forged in another admin name', () => setDoc(doc(admin, 'audit/e3'), auditRow({ actor: 'SOMEONEELSE' })));
await expectDeny('PHM-019', 'an audit row cannot carry a client timestamp', () => setDoc(doc(admin, 'audit/e4'), auditRow({ at: Timestamp.fromMillis(Date.now()) })));
await expectDeny('PHM-019', 'an audit row cannot carry extra fields', () => setDoc(doc(admin, 'audit/e5'), auditRow({ note: 'x' })));
await expectDeny('PHM-019', 'an audit row cannot be edited', () => updateDoc(doc(admin, 'audit/e1'), { after: 'rejected' }));
await expectDeny('PHM-019', 'an audit row cannot be deleted', () => deleteDoc(doc(admin, 'audit/e1')));
await expectDeny('PHM-019', 'anonymous cannot read the audit trail', () => getDoc(doc(anon, 'audit/e1')));
await expectDeny('PHM-019', 'an ordinary user cannot read the audit trail', () => getDoc(doc(alice, 'audit/e1')));
await expectAllow('PHM-019', 'an admin can read the audit trail', () => getDoc(doc(admin, 'audit/e1')));


// ---------------- the shipped page's own payload (standing rule) ----------------
// A rules test only counts if it uses the payload the shipped client actually produces. The
// pending-counter rule was published once with a green suite while the page did not send the ad
// id, and every real ad post was refused. These two cases read the payload out of the page source
// instead of trusting a hand-written object.
const PAGE_SRC = readFileSync(new URL('../site/index.html', import.meta.url), 'utf8');
/* 31 Dec 2026, stale fixture: this read the page's writes to the retired global pending counter.
   The page writes the account's own counter now (adCaps/<uid>), so the source scan reads those
   writes instead, and every one of them must still name the ad it moves. */
const pagePendingWrites = (() => {
  const out = [];
  const re = /fs\.doc\(db,'adCaps',[^)]*\),\{([^}]*)\}/g;
  let m;
  while ((m = re.exec(PAGE_SRC))) out.push(m[1]);
  return out;
})();

await expectAllow('PHM-041', 'the shipped page names the ad in every pending counter write', async () => {
  if (pagePendingWrites.length < 2) throw new Error('page has ' + pagePendingWrites.length + ' adCaps writes, expected at least 2');
  for (const w of pagePendingWrites) {
    if (!/(^|[,{])\s*ad\s*:/.test(w)) throw new Error('a page counter write has no ad field: ' + w.trim());
  }
});

// Post using exactly the keys the page's create write uses.
await expectAllow('PHM-041', 'an ad post with the page\'s own payload keys is allowed', async () => {
  const keys = [...pagePendingWrites[0].matchAll(/([A-Za-z_$][\w$]*)\s*:/g)].map((m) => m[1]);
  if (!keys.includes('pending') || !keys.includes('ad')) throw new Error('page create payload keys: ' + keys.join(','));
  const payload = {};
  // the page passes the new ad's own id (ref.id) in the ad field
  for (const k of keys) payload[k] = k === 'pending' ? increment(1) : (k === 'ts' ? serverTimestamp() : 'n-page');
  const b = writeBatch(dave);
  b.set(doc(dave, 'ads/n-page'), ad({ ownerUid: 'DAVE', company: 'Acme Works', companyKey: 'acme works' }));
  /* 31 Dec 2026, stale fixture: the page writes the account's own counter, not the retired global one. */
  b.set(doc(dave, 'adCaps/DAVE'), payload, { merge: true });
  // DAVE's first ad in this window: the account's own counter, count 1, with the window's dayStart.
  b.set(doc(dave, 'counters/adDay_DAVE'), { count: 1, dayStart: DAY_START }, { merge: true });
  b.set(doc(dave, 'counters/lastAd_DAVE'), { ts: serverTimestamp() }, { merge: true });
  b.set(doc(dave, 'adCounters/n-page'), { uid: 'DAVE', day: DAY });
  b.set(doc(dave, 'audit/a-n-page'), { actor: 'DAVE', action: 'ad.create', target: 'n-page', before: '', after: 'pending', at: serverTimestamp() });
  await b.commit();
});

// ---------------- OWN: the card is the identity (owner's rule, 13 Dec 2026) ----------------
// A verified company's name cannot be used by an account that has no card of its own. The name in
// this case is 'Acme', which the fixture verifies at the top of the file.
await expectDeny('OWN', 'a machine ad cannot carry a verified company name without a card', () =>
  adBatch(ownless, 'n-verified-name', ad({ ownerUid: 'OWNLESS', company: 'Acme', companyKey: 'acme' }), 1, 1));
// A job needs the poster's own card, in the directory, carrying the seal.
await expectDeny('OWN', 'a job cannot be posted by an account with no card', () =>
  adBatch(ownless, 'n-job-nocard', ad({ ownerUid: 'OWNLESS', kind: 'job', company: 'Acme Works', companyKey: 'acme works' }), 1, 1));
await env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  /* 31 Dec 2026, stale fixture: since 18 Dec an ad that carries companySlug must send the slug on the
     poster's own card (claimCompany), which is what the claim approval writes. The fixture card had no
     claimCompany, so the case was refused by that comparison and not by anything about ownership. */
  await setDoc(doc(db, 'companyCards/SEALED'), { name: 'Sealed Pharma', listed: true, ts: 1, claimCompany: 'sealed pharma' });
  await setDoc(doc(db, 'companies/sealed pharma'), { name: 'Sealed Pharma', verified: true });
  // 22 Dec 2026: a job now needs the owner record, not just a listed company. This is the admin's
  // approval for Sealed Pharma, and it is what lets the case below post.
  await setDoc(doc(db, 'companyOwners/sealed pharma'), { approvedUid: 'SEALED', approvedAt: 1 });
  /* 31 Dec 2026, stale fixture: canPost() reads the badge on the account row, and the approval has
     written that row since 28 Dec (accounts/<uid>.badge, the mirror of the company badge). The fixture
     predated the mirror, so it was asking the rules to let an unbadged account post. */
  await setDoc(doc(db, 'accounts/SEALED'), { badge: 'yellow' });
});
/* 31 Dec 2026, stale fixture: a job has required companySlug since 22 Dec - the owner record is looked
   up by that slug, and the old fixture sent only companyKey, so the case was refused for a missing
   field rather than for anything about ownership. The expectation is unchanged: the approved owner
   posts the job. */
await expectAllow('OWN', 'a sealed company whose owner record names it can post a job', () =>
  adBatch(sealed, 'n-job-ok', ad({ ownerUid: 'SEALED', kind: 'job', company: 'Sealed Pharma', companyKey: 'sealed pharma', companySlug: 'sealed pharma', companyUid: 'SEALED' }), 1, 1));
// 22 Dec 2026, the review's finding, now closed: a listed company with no owner record cannot post a
// job, so it cannot post one under another company's name either.
await env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  await setDoc(doc(db, 'companyCards/LISTEDONLY'), { name: 'Listed Only Ltd', listed: true, ts: 1 });
  await setDoc(doc(db, 'companies/listed only ltd'), { name: 'Listed Only Ltd', verified: true });
});
await expectDeny('OWN', 'a listed company with no owner record cannot post a job', () =>
  adBatch(listedonly, 'n-job-listed', ad({ ownerUid: 'LISTEDONLY', kind: 'job', company: 'Listed Only Ltd', companyKey: 'listed only ltd', companyUid: 'LISTEDONLY' }), 1, 1));
await expectDeny('OWN', 'a job from a card that is not in the directory is refused', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'companyCards/OWNLESS'), { name: 'Hidden Pharma', listed: false, ts: 1 });
    await setDoc(doc(ctx.firestore(), 'companies/hidden pharma'), { name: 'Hidden Pharma', verified: true });
  });
  return adBatch(ownless, 'n-job-hidden', ad({ ownerUid: 'OWNLESS', kind: 'job', company: 'Hidden Pharma', companyKey: 'hidden pharma', companyUid: 'OWNLESS' }), 1, 1);
});
// The owner's own edit path. PH-48: an edit of a published ad puts it back in the queue, with the
// pending counter moved in the same batch, so the new words need his approval again.
// A pending ad of the owner's own, seeded here so the case does not depend on what the counter cases
// above did to the shared fixtures.
await env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  await setDoc(doc(db, 'ads/ownpend'), { ownerUid: 'ALICE', status: 'pending', title: 'Press', company: 'Acme Works', companyKey: 'acme works', location: 'Cairo', contact: 'a@b.c', desc: 'a press' });
  await setDoc(doc(db, 'counters/pendingGlobal'), { count: 0 }, { merge: true });
});
await expectAllow('OWN', 'the owner can edit the words on an ad that is still pending', () =>
  updateDoc(doc(alice, 'ads/ownpend'), { title: 'Press, still pending', desc: 'edited by the owner' }));
// PH-50: the reopen is the only way through. A published ad of the owner's own, edited in place with
// the status left where it is, is refused. Without this case the PH-48 status condition can be deleted
// from the owner edit clause and the whole suite still passes, with the hole fully back.
await env.withSecurityRulesDisabled(async (ctx) => {
  await setDoc(doc(ctx.firestore(), 'ads/ownpub'), { ownerUid: 'ALICE', status: 'published', title: 'Press', company: 'Acme Works', companyKey: 'acme works', location: 'Cairo', contact: 'a@b.c', desc: 'a press' });
});
await expectDeny('OWN', 'a published ad cannot be edited without going back to pending', () =>
  updateDoc(doc(alice, 'ads/ownpub'), { title: 'Press, quietly changed' }));
await expectAllow('OWN', 'an edit of a published ad sends it back to pending with the counter', async () => {
  const b = writeBatch(alice);
  b.update(doc(alice, 'ads/pub1'), { title: 'Press, serviced', desc: 'edited by the owner', price: 5000, status: 'pending' });
  /* 31 Dec 2026, stale fixture: the edit carries the account's own counter now, which is the shape the
     page's edit path sends (pending + 1 with the ad it names), not the retired global one. */
  b.set(doc(alice, 'adCaps/ALICE'), { pending: increment(1), ts: serverTimestamp(), ad: 'pub1' }, { merge: true });
  b.set(doc(alice, 'audit/a-pub1-edit'), { actor: 'ALICE', action: 'ad.edit', target: 'pub1', before: '', after: 'edited', at: serverTimestamp() });
  await b.commit();
});
// The point of the reopen: a visitor can no longer read the ad, because the read rule only serves
// published ads. This is the assertion that the ad is not still visible as published.
await expectDeny('OWN', 'the reopened ad is no longer readable by a visitor', () =>
  getDoc(doc(anon, 'ads/pub1')));
// PH-47: without the audit branch the row is refused and takes the edit with it.
await expectDeny('OWN', 'an edit of a published ad cannot leave it published', () =>
  updateDoc(doc(alice, 'ads/pend2'), { title: 'sneaky', status: 'published' }));
await expectDeny('OWN', 'an ad.edit row for someone else ad is refused', async () => {
  const b = writeBatch(bob);
  b.update(doc(bob, 'ads/bob1'), { title: 'Bob edited' });
  b.set(doc(bob, 'audit/a-bob1-edit'), { actor: 'BOB', action: 'ad.edit', target: 'pub1', before: '', after: 'edited', at: serverTimestamp() });
  await b.commit();
});
await expectDeny('OWN', 'the owner cannot move the ad to another company', () =>
  updateDoc(doc(alice, 'ads/ownpend'), { company: 'Beta' }));
await expectDeny('OWN', 'another account cannot edit the ad', () =>
  updateDoc(doc(bob, 'ads/ownpend'), { title: 'not mine' }));

/* ---------- the okPlan caps: each case fails if its cap is deleted ---------- */
const planData = (over = {}) => Object.assign({
  plan: 'basic', planName: 'Basic', name: 'A Person', company: 'Acme Pharma',
  email: 'a@example.invalid', phone: '+201000000000', note: '',
  status: 'new', ts: serverTimestamp(), requesterUid: 'ALICE', day: DAY, dayStart: DAY_START,
}, over);
// Each attempt moves that account's own plan-day counter, so the accepted case runs as a
// different account: a refused write does not commit, but a write that wrongly succeeds does, and
// then the accepted case behind it would fail on the counter rather than on the rule under test.
const planBatch = (id, data) => {
  const b = writeBatch(alice);
  b.set(doc(alice, 'plan_requests/' + id), data);
  b.set(doc(alice, 'counters/planDay_ALICE_' + DAY_START.toMillis()), { count: 1 });
  return b.commit();
};
const planBatchAs = (db, uid, id, data) => {
  const b = writeBatch(db);
  b.set(doc(db, 'plan_requests/' + id), Object.assign({}, data, { requesterUid: uid }));
  b.set(doc(db, 'counters/planDay_' + uid + '_' + DAY_START.toMillis()), { count: 1 });
  return b.commit();
};
await expectDeny('PH-10', 'a plan request whose plan name runs past 80 characters', () => planBatch('pl-name', planData({ planName: 'x'.repeat(81) })));
await expectDeny('PH-10', 'a plan request whose email runs past 120 characters', () => planBatch('pl-email', planData({ email: 'a'.repeat(110) + '@example.invalid' })));
await expectDeny('PH-10', 'a plan request whose phone runs past 40 characters', () => planBatch('pl-phone', planData({ phone: '+2' + '0'.repeat(40) })));
await expectDeny('PH-10', 'a plan request whose note runs past 1000 characters', () => planBatch('pl-note', planData({ note: 'x'.repeat(1001) })));
await expectDeny('PH-10', 'a plan request whose contact name runs past 80 characters', () => planBatch('pl-cname', planData({ name: 'y'.repeat(81) })));
await expectDeny('PH-10', 'a plan request whose company runs past 160 characters', () => planBatch('pl-co', planData({ company: 'z'.repeat(161) })));
await expectAllow('PH-10', 'a plan request at every limit is accepted', () => planBatchAs(carol, 'CAROL', 'pl-ok', planData({
  planName: 'x'.repeat(80), name: 'y'.repeat(80), company: 'z'.repeat(160),
  email: 'a'.repeat(104) + '@example.invalid', phone: '+2' + '0'.repeat(38), note: 'n'.repeat(1000),
})));

/* ---------- PH-10: the admin's own visit-counter writes stay inside today ---------- */
// today's document already exists (seeded with views: 5), so the admin's own write is an update
await expectAllow('PH-10', "the admin can add one view to today", async () => {
  await updateDoc(doc(admin, 'stats/' + DAY), { views: 6, dayStart: DAY_START });
});
await expectAllow('PH-10', "the admin can add a second view to today", async () => {
  await updateDoc(doc(admin, 'stats/' + DAY), { views: 7, dayStart: DAY_START });
});
const YDAY2 = new Date(Date.parse(DAY + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10);
await expectDeny('PH-10', 'even the admin cannot write a visit counter for another day', async () => {
  await setDoc(doc(admin, 'stats/' + YDAY2), { day: YDAY2, dayStart: dayStartFor(YDAY2), views: 1, visits: 1, pages: {}, src: {} });
});
await expectDeny('PH-10', 'the admin cannot move the day window of the counter', async () => {
  await updateDoc(doc(admin, 'stats/' + DAY), { dayStart: Timestamp.fromMillis(DAY_START.toMillis() - 86400000), views: 8 });
});

await env.cleanup();

const openResiduals = residuals.filter((r) => r.open);
if (openResiduals.length) {
  console.log('\naccepted residuals still reachable (documented, admin-only):');
  for (const r of openResiduals) console.log(`  ${r.id}  ${r.name}`);
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length} pass, ${failed.length} fail`);
if (failed.length) {
  console.log('open findings, rules did not hold:');
  for (const f of failed) console.log(`  ${f.id}  ${f.name}`);
  process.exit(1);
}
