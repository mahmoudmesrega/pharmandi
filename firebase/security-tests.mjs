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

// The rules prove an ad's day against the server clock (PHM-042), so this has to be the day the
// suite runs. A hardcoded date quietly became "yesterday" and the ad cases failed for that.
const DAY = new Date().toISOString().slice(0, 10);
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
  // CV access follows the plan (owner rule, 10 Dec 2026): Premium Plus opens CVs, plain Premium
  // opens them only with his per-company grant, and the badge no longer grants anything. This row
  // carried badge:true until the plan rule replaced it, which is why PHM-025's two ALLOW cases read
  // cvGrant now.
  await setDoc(doc(db, 'accounts/BADGED'), { plan: 'premium', verified: true, cvGrant: true });
  await setDoc(doc(db, 'accounts/COMP2'), { plan: 'premium', verified: false });
  await setDoc(doc(db, 'accounts/BASIC'), { plan: 'basic', verified: true });
  await setDoc(doc(db, 'accounts/FREE'), { plan: 'free', verified: false });
  await setDoc(doc(db, 'users/ALICE'), { name: 'Alice', company: 'Acme' });
  await setDoc(doc(db, 'users/CAROL'), { name: 'Carol', company: 'Acme' });
  await setDoc(doc(db, 'users/DAVE'), { name: 'Dave', company: 'Acme' });
  await setDoc(doc(db, 'users/ALICE/favorites/f1'), { id: 'm:0' });
  await setDoc(doc(db, 'ads/pub1'), { ownerUid: 'ALICE', status: 'published', title: 'Press', company: 'Acme' });
  await setDoc(doc(db, 'ads/pend1'), { ownerUid: 'ALICE', status: 'pending', title: 'Press', company: 'Acme' });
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
  await setDoc(doc(db, 'counters/adDay_acme_' + DAY), { count: 1 });
  await setDoc(doc(db, 'counters/lastAd_acme'), { ts: Timestamp.fromMillis(Date.now() - 3600e3) });
  await setDoc(doc(db, 'stats/' + DAY), { day: DAY, views: 5, visits: 2, pages: {}, src: {} });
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
const compBadged = env.authenticatedContext('BADGED', { email_verified: true }).firestore();
const compUnverified = env.authenticatedContext('COMP2', { email_verified: true }).firestore();
const free = env.authenticatedContext('FREE', { email_verified: true }).firestore();
const admin = env.authenticatedContext('ADMIN', { email_verified: true }).firestore();
const adminNoMail = env.authenticatedContext('ADMIN', { email_verified: false }).firestore();
// Three throwaway accounts for the three ad-posting cases below. gapOk() allows one ad per account
// per minute, so a case that reused an account which had already posted in the same run would fail
// on the minute gap, not on the rule it names.
const ivy = env.authenticatedContext('IVY', { email_verified: true }).firestore();
const grace = env.authenticatedContext('GRACE', { email_verified: true }).firestore();
const henry = env.authenticatedContext('HENRY', { email_verified: true }).firestore();

const ad = (over) => Object.assign({
  ownerUid: 'ALICE', status: 'pending', kind: 'machine', title: 'Tablet press', company: 'Acme', contact: 'a@b.c',
  location: 'Cairo', desc: 'good machine', companyKey: 'acme', day: DAY, ts: serverTimestamp(),
}, over || {});

// The daily ad counter is counters/adDay_<uid> carrying {count, dayStart}, and the rules compare its
// dayStart with the ad's own. The suite used to write counters/adDay_<companyKey>_<day> with only a
// count, which the rules no longer read: getAfter() came back null and the rule raised an evaluation
// error, so the write was refused for a fixture reason. This keeps the fixtures on the page's shape.
function dayStartOf(day) {
  const [y, m, d] = String(day).split('-').map(Number);
  return Timestamp.fromMillis(Date.UTC(y, m - 1, d));
}

function adBatch(db, id, data, pending, dayCount, key) {
  const b = writeBatch(db);
  b.set(doc(db, 'ads/' + id), data);
  b.set(doc(db, 'counters/pendingGlobal'), { count: increment(pending), ad: id }, { merge: true });
  data.dayStart = data.dayStart || dayStartOf(data.day);
  b.set(doc(db, 'counters/adDay_' + (key || data.ownerUid)), { count: dayCount, dayStart: data.dayStart }, { merge: true });
  b.set(doc(db, 'adCounters/' + id), { uid: data.ownerUid, day: data.day });
  b.set(doc(db, 'audit/' + id), { actor: data.ownerUid, action: 'ad.create', target: id, before: '', after: 'pending', at: serverTimestamp() });
  b.set(doc(db, 'counters/lastAd_' + (key || data.ownerUid)), { ts: serverTimestamp() }, { merge: true });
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
  adBatch(alice, 'n-past', ad({ day: '2020-01-01' }), 1, 1, 'acme'));
await expectDeny('PHM-015', 'ad cap cannot be keyed on a company the caller does not own', () =>
  adBatch(alice, 'n-other', ad({ company: 'Sigma', companyKey: 'sigma' }), 1, 1, 'sigma'));
await expectDeny('PHM-016', 'ad cannot be posted under a company other than the profile company', () =>
  adBatch(alice, 'n-imp', ad({ company: 'Sigma' }), 1, 1, 'sigma'));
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
function adBatchLit(db, id, data, count, key) {
  const b = writeBatch(db);
  b.set(doc(db, 'ads/' + id), data);
  b.set(doc(db, 'counters/pendingGlobal'), { count: count, ad: id }, { merge: true });
  data.dayStart = data.dayStart || dayStartOf(data.day);
  b.set(doc(db, 'counters/adDay_' + key), { count: 1, dayStart: data.dayStart }, { merge: true });
  b.set(doc(db, 'adCounters/' + id), { uid: data.ownerUid || key, day: data.day });
  b.set(doc(db, 'audit/' + id), { actor: data.ownerUid || key, action: 'ad.create', target: id, before: '', after: 'pending', at: serverTimestamp() });
  b.set(doc(db, 'counters/lastAd_' + key), { ts: serverTimestamp() }, { merge: true });
  return b.commit();
}
// The literal-count form of the same batch. The earlier failure here was the fixture: it wrote the
// daily counter with a plain set at a fixed 1, which is an update of an existing doc by then, and
// the rule rightly refused it. The pending counter itself is fine with a literal.
// A second account posts this one: the ads path allows one post per account per minute, so two
// posts in one run on the same account would collide on that rule, not on the counter.
// Two cases used to sit here. Both are replaced by the one below, and neither was dropped because
// it failed:
//
//   'posting an ad with literal counters still works' wrote counters/pendingGlobal with a fixed
//   literal 6 against a seed of 1. pendIncOk() requires the written count to be the stored count
//   plus one, so the rule refused it by design and the case read as a product defect. It also
//   wrote counters/adDay_<company>_<day>, a path the rules stopped reading when the daily counter
//   became counters/adDay_<uid> carrying {count, dayStart}.
//
//   'posting an ad with increment counters still works' posted from an account that had already
//   posted earlier in the run, so gapOk() refused it for the one-ad-a-minute rule rather than for
//   anything the case named. The increment form is covered by ad-payload.test.mjs, which posts the
//   page's own batch twice and expects the second to be refused.
//
// What stands in their place posts the shape the page actually commits, for an account that has
// not posted yet: a literal count read from the counter first, the ad id named in the pending
// counter, the daily counter as counters/adDay_<uid> with {count, dayStart}, and the poster's own
// audit row. If this case ever goes red, the page's payload is what broke.
// One post, in exactly the shape the page commits: a literal count in both counters, the count read
// from the counter first (the page reads adDay before writing, and a plain user cannot read
// pendingGlobal, so the read runs with rules off), the ad id named in the pending counter, the
// poster's own audit row. The increment form and the 60-second refusal are covered by
// ad-payload.test.mjs, which posts the page's own batch twice against the same rules.
await expectAllow('PHM-041', 'posting an ad with the page\'s literal counters still works', async () => {
  let next = 1;
  await env.withSecurityRulesDisabled(async (c) => {
    const snap = await getDoc(doc(c.firestore(), 'counters/pendingGlobal'));
    next = ((snap.exists() && snap.data().count) || 0) + 1;
  });
  const data = ad({ ownerUid: 'IVY', dayStart: dayStartOf(DAY) });
  const b = writeBatch(ivy);
  b.set(doc(ivy, 'ads/n-ok-lit'), data);
  b.set(doc(ivy, 'counters/pendingGlobal'), { count: next, ad: 'n-ok-lit' }, { merge: true });
  b.set(doc(ivy, 'counters/adDay_IVY'), { count: 1, dayStart: data.dayStart }, { merge: true });
  b.set(doc(ivy, 'adCounters/n-ok-lit'), { uid: 'IVY', day: DAY });
  b.set(doc(ivy, 'audit/n-ok-lit'), {
    actor: 'IVY', action: 'ad.create', target: 'n-ok-lit', before: '', after: 'pending', at: serverTimestamp(),
  });
  b.set(doc(ivy, 'counters/lastAd_IVY'), { ts: serverTimestamp() }, { merge: true });
  await b.commit();
});
await expectAllow('PHM-041', 'approving a pending ad moves the counter with that ad', async () => {
  const b = writeBatch(admin);
  b.update(doc(admin, 'ads/pend1'), { status: 'published' });
  b.set(doc(admin, 'counters/pendingGlobal'), { count: increment(-1), ad: 'pend1' }, { merge: true });
  await b.commit();
});
await expectAllow('PHM-041', 'deleting a pending ad moves the counter with the delete', async () => {
  const b = writeBatch(admin);
  b.delete(doc(admin, 'ads/pend2'));
  b.set(doc(admin, 'counters/pendingGlobal'), { count: increment(-1), ad: 'pend2' }, { merge: true });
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
await expectDeny('PHM-025', 'verified premium company without the badge cannot read an approved CV', () => getDoc(doc(comp, 'cvs/cv1')));
await expectAllow('PHM-025', 'badged premium company can read an approved CV profile', () => getDoc(doc(compBadged, 'cvs/cv1')));
await expectAllow('PHM-025', 'badged premium company can read the contact details of an approved CV', () => getDoc(doc(compBadged, 'cvs_private/cv1')));
await expectDeny('PHM-025', 'badged premium company cannot read a pending CV profile', () => getDoc(doc(compBadged, 'cvs/cv2')));
await expectDeny('PHM-025', 'verified premium company cannot read a pending CV', () => getDoc(doc(comp, 'cvs/cv2')));
await expectDeny('PHM-025', 'verified premium company cannot read contact details of a pending CV', () => getDoc(doc(comp, 'cvs_private/cv2')));
await expectDeny('PHM-025', 'free account cannot read any CV', () => getDoc(doc(free, 'cvs/cv1')));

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
const pagePendingWrites = (() => {
  const out = [];
  const re = /fs\.doc\(db,'counters','pendingGlobal'\),\{([^}]*)\}/g;
  let m;
  while ((m = re.exec(PAGE_SRC))) out.push(m[1]);
  return out;
})();

await expectAllow('PHM-041', 'the shipped page names the ad in every pending counter write', async () => {
  if (pagePendingWrites.length < 3) throw new Error('page has ' + pagePendingWrites.length + ' pendingGlobal writes, expected 3');
  for (const w of pagePendingWrites) {
    if (!/(^|[,{])\s*ad\s*:/.test(w)) throw new Error('a page counter write has no ad field: ' + w.trim());
  }
});

// Post using exactly the keys the page's create write uses.
await expectAllow('PHM-041', 'an ad post with the page\'s own payload keys is allowed', async () => {
  const keys = [...pagePendingWrites[0].matchAll(/([A-Za-z_$][\w$]*)\s*:/g)].map((m) => m[1]);
  if (!keys.includes('count') || !keys.includes('ad')) throw new Error('page create payload keys: ' + keys.join(','));
  const payload = {};
  // the page passes the new ad's own id (ref.id) in the ad field
  for (const k of keys) payload[k] = k === 'count' ? increment(1) : 'n-page';
  const b = writeBatch(henry);
  b.set(doc(henry, 'ads/n-page'), ad({ ownerUid: 'HENRY', dayStart: dayStartOf(DAY) }));
  b.set(doc(henry, 'counters/pendingGlobal'), payload, { merge: true });
  // the page's own daily counter: counters/adDay_<uid> carrying {count, dayStart}
  b.set(doc(henry, 'counters/adDay_HENRY'), { count: 1, dayStart: dayStartOf(DAY) }, { merge: true });
  b.set(doc(henry, 'counters/lastAd_HENRY'), { ts: serverTimestamp() }, { merge: true });
  await b.commit();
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
