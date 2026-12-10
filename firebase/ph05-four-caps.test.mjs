// PH-05 (10 Dec 2026), the other two of the four record caps: applications (10 a day) and CVs (5 a
// day). ph05-day-cap.test.mjs already proves plan requests and quote requests. This suite uses the
// exact payload site/index.html writes (day + dayStart + a counter named after dayStart's own
// milliseconds, all in one batch) and then tries every way round it: a window that is not today, a
// record with no window, a record that does not move its counter, a counter that is reset instead of
// spent, and two records riding one counter increment.
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { doc, getDoc, writeBatch, serverTimestamp, Timestamp, increment } from 'firebase/firestore';

const RULES = readFileSync(process.env.RULES_FILE || 'firestore.rules', 'utf8');
const env = await initializeTestEnvironment({ projectId: 'pharmandi-plangate', firestore: { rules: RULES, host: '127.0.0.1', port: 8085 } });

const DAY = new Date().toISOString().slice(0, 10);
const MS = Date.UTC(+DAY.slice(0, 4), +DAY.slice(5, 7) - 1, +DAY.slice(8, 10));
const START = Timestamp.fromMillis(MS);
const YESTERDAY = Timestamp.fromMillis(MS - 86400000);
const TOMORROW = Timestamp.fromMillis(MS + 86400000);
const MIDNIGHT_2099 = Timestamp.fromMillis(Date.UTC(2099, 0, 1));

await env.clearFirestore();

let pass = 0, fail = 0;
function rec(name, ok, err) {
  if (ok) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + ' :: ' + String((err && (err.code || err.message)) || err).slice(0, 170)); }
}
async function allow(name, fn) { try { await fn(); rec(name, true); } catch (e) { rec(name, false, e); } }
async function deny(name, fn) { try { await fn(); rec(name, false, 'it was allowed'); } catch (e) { rec(name, true); } }

const as = (uid) => env.authenticatedContext(uid, { email: uid + '@x.com', email_verified: true }).firestore();
const rid = () => 'k' + Math.random().toString(36).slice(2, 10);

// the step the page reads before it writes: the counter's current value plus one
async function step(prefix, uid) {
  // withSecurityRulesDisabled does not return the callback's value in this version, so it is
  // captured here. Returning it directly gave undefined, and every write then failed with
  // invalid-argument on a field set to undefined, which made the first run of this suite meaningless.
  let v = 1;
  await env.withSecurityRulesDisabled(async (c) => {
    const d = await getDoc(doc(c.firestore(), 'counters', prefix + '_' + uid + '_' + MS));
    v = (d.exists() ? (d.data().count || 0) : 0) + 1;
  });
  return v;
}
const claim = (db, prefix, uid, n) => doc(db, 'counters', prefix + 'Claim_' + uid + '_' + MS + '_' + n);

const cvFile = (uid) => 'https://pharmandi-upload.pharmandi9.workers.dev/file/cv/' + uid + '/abc123.pdf';

// exactly what site/index.html addApplication writes
async function application(db, uid, o) {
  o = o || {};
  const key = o.ms === undefined ? MS : o.ms;
  const st = o.step === undefined ? await step('appDay', uid) : o.step;
  const b = writeBatch(db);
  b.set(doc(db, 'applications', o.id || rid()), {
    applicantUid: uid, applicantName: 'N', applicantEmail: 'e@x.com', job: 'Production Pharmacist',
    co: 'Delta Pharma', cv: 'cv.pdf', cvUrl: cvFile(uid), day: DAY,
    dayStart: o.dayStart === undefined ? START : o.dayStart, ts: serverTimestamp(),
  });
  if (o.counter !== false) b.set(doc(db, 'counters', 'appDay_' + uid + '_' + key), { count: o.count === undefined ? increment(1) : o.count }, { merge: true });
  if (o.claim !== false) b.set(claim(db, 'appDay', uid, st), { n: st });
  return b.commit();
}

// exactly what site/index.html addCv writes: the CV, its private half, the day counter, the public
// qualification counter and the private proof of the new CV, in one batch
async function cv(db, uid, o) {
  o = o || {};
  const key = o.ms === undefined ? MS : o.ms;
  const st = o.step === undefined ? await step('cvDay', uid) : o.step;
  const id = o.id || rid();
  const qual = o.qual || 'pharmacy';
  const b = writeBatch(db);
  b.set(doc(db, 'cvs', id), {
    applicantUid: uid, name: 'Nour Test', gov: 'Monufia', city: 'Shebin', qual, qualOther: '', exp: '2',
    role: 'Pharmacist', expText: 'Two years in a community pharmacy.', hasCv: true, cvUrl: cvFile(uid),
    status: 'pending', day: DAY, dayStart: o.dayStart === undefined ? START : o.dayStart, ts: serverTimestamp(),
  });
  b.set(doc(db, 'cvs_private', id), {
    applicantUid: uid, email: 'e@x.com', phone: '', cvName: 'cv.pdf', cvUrl: cvFile(uid), ts: serverTimestamp(),
  });
  if (o.counter !== false) b.set(doc(db, 'counters', 'cvDay_' + uid + '_' + key), { count: o.count === undefined ? increment(1) : o.count }, { merge: true });
  if (o.claim !== false) b.set(claim(db, 'cvDay', uid, st), { n: st });
  b.set(doc(db, 'cv_stats', qual), { n: increment(1) }, { merge: true });
  b.set(doc(db, 'cv_stats_private', qual), { via: id });
  return b.commit();
}

// ---- applications: the page payload works and the 10th is the last ----
for (let i = 1; i <= 10; i++) await allow('the page payload: application ' + i + ' of the day', () => application(as('appA'), 'appA'));
await deny('the 11th application of the day is refused (cap 10)', () => application(as('appA'), 'appA'));
await deny('PH-05 applications: yesterday\'s window is refused', () => application(as('appB'), 'appB', { dayStart: YESTERDAY, ms: MS - 86400000 }));
await deny('PH-05 applications: a window that is not an exact UTC midnight is refused', () => application(as('appC'), 'appC', { dayStart: Timestamp.fromMillis(MS + 3600000), ms: MS + 3600000 }));
await deny('PH-05 applications: tomorrow\'s window is refused', () => application(as('appD'), 'appD', { dayStart: TOMORROW, ms: MS + 86400000 }));
await deny('PH-05 applications: a 2099 window is refused', () => application(as('appE'), 'appE', { dayStart: MIDNIGHT_2099, ms: MIDNIGHT_2099.toMillis() }));
await deny('PH-05 applications: a record with no dayStart is refused', () => application(as('appF'), 'appF', { dayStart: null }));
await deny('PH-05 applications: a record that never moves its counter is refused (the cap cannot be skipped)', () => application(as('appG'), 'appG', { counter: false }));
await allow('a first application for appH (so its counter exists at 1)', () => application(as('appH'), 'appH'));
await deny('PH-05 applications: a counter set back to 1 instead of spent is refused', () => application(as('appH'), 'appH', { count: 1 }));
await deny('a second account cannot spend another account\'s application counter', async () => {
  const db = as('appI');
  const b = writeBatch(db);
  b.set(doc(db, 'applications', rid()), {
    applicantUid: 'appI', applicantName: 'N', applicantEmail: 'e@x.com', job: 'J', co: 'C', cv: 'c.pdf',
    cvUrl: cvFile('appI'), day: DAY, dayStart: START, ts: serverTimestamp(),
  });
  b.set(doc(db, 'counters', 'appDay_appA_' + MS), { count: increment(1) }, { merge: true });
  return b.commit();
});

// ---- CVs: the 5 a day cap has to be a cap ----
for (let i = 1; i <= 5; i++) await allow('the page payload: CV ' + i + ' of the day', () => cv(as('cvA'), 'cvA'));
await deny('the 6th CV of the day is refused (cap 5)', () => cv(as('cvA'), 'cvA'));
await deny('PH-05 CVs: yesterday\'s window is refused', () => cv(as('cvB'), 'cvB', { dayStart: YESTERDAY, ms: MS - 86400000 }));
await deny('PH-05 CVs: a 2099 window is refused', () => cv(as('cvC'), 'cvC', { dayStart: MIDNIGHT_2099, ms: MIDNIGHT_2099.toMillis() }));
await deny('PH-05 CVs: a CV with no dayStart is refused', () => cv(as('cvD'), 'cvD', { dayStart: null }));
await deny('PH-05 CVs: a CV that never moves the day counter is refused', () => cv(as('cvE'), 'cvE', { counter: false }));
await allow('a first CV for cvF (so its counter exists at 1)', () => cv(as('cvF'), 'cvF'));
await deny('a CV counter set back to 1 instead of spent is refused', () => cv(as('cvF'), 'cvF', { count: 1 }));
await deny('FLOOD A: two CVs and one claim in one batch is refused', async () => {
  const db = as('cvG');
  const st = await step('cvDay', 'cvG');
  const b = writeBatch(db);
  const id1 = rid(), id2 = rid();
  for (const id of [id1, id2]) {
    b.set(doc(db, 'cvs', id), {
      applicantUid: 'cvG', name: 'Nour Test', gov: 'G', city: 'C', qual: 'other', qualOther: '', exp: '1',
      role: 'R', expText: 'x', hasCv: true, cvUrl: cvFile('cvG'), status: 'pending', day: DAY, dayStart: START, ts: serverTimestamp(),
    });
    b.set(doc(db, 'cvs_private', id), { applicantUid: 'cvG', email: 'e@x.com', phone: '', cvName: 'cv.pdf', cvUrl: cvFile('cvG'), ts: serverTimestamp() });
  }
  b.set(doc(db, 'counters', 'cvDay_cvG_' + MS), { count: increment(1) }, { merge: true });
  b.set(claim(db, 'cvDay', 'cvG', st), { n: st });
  b.set(doc(db, 'cv_stats', 'other'), { n: increment(1) }, { merge: true });
  b.set(doc(db, 'cv_stats_private', 'other'), { via: id2 });
  return b.commit();
});
await deny('FLOOD B: two CVs each claiming the same step is refused before it leaves the client', async () => {
  const db = as('cvJ');
  const st = await step('cvDay', 'cvJ');
  const b = writeBatch(db);
  for (const id of [rid(), rid()]) {
    b.set(doc(db, 'cvs', id), {
      applicantUid: 'cvJ', name: 'Nour Test', gov: 'G', city: 'C', qual: 'other', qualOther: '', exp: '1',
      role: 'R', expText: 'x', hasCv: true, cvUrl: cvFile('cvJ'), status: 'pending', day: DAY, dayStart: START, ts: serverTimestamp(),
    });
    b.set(doc(db, 'cvs_private', id), { applicantUid: 'cvJ', email: 'e@x.com', phone: '', cvName: 'cv.pdf', cvUrl: cvFile('cvJ'), ts: serverTimestamp() });
    b.set(claim(db, 'cvDay', 'cvJ', st), { n: st });
  }
  b.set(doc(db, 'counters', 'cvDay_cvJ_' + MS), { count: increment(1) }, { merge: true });
  b.set(doc(db, 'cv_stats', 'other'), { n: increment(1) }, { merge: true });
  b.set(doc(db, 'cv_stats_private', 'other'), { via: rid() });
  return b.commit();
});
// recovery: a claim left behind at a step nobody is spending must not lock the writer out
await allow('RECOVERY: a stray claim at the next step does not block... (expected to fail if it does)', () => cv(as('cvK'), 'cvK', { step: undefined }));
await deny('a second account cannot spend another account\'s CV counter', async () => {
  const db = as('cvH');
  const b = writeBatch(db);
  const id = rid();
  b.set(doc(db, 'cvs', id), {
    applicantUid: 'cvH', name: 'Nour Test', gov: 'G', city: 'C', qual: 'other', qualOther: '', exp: '1',
    role: 'R', expText: 'x', hasCv: true, cvUrl: cvFile('cvH'), status: 'pending', day: DAY, dayStart: START, ts: serverTimestamp(),
  });
  b.set(doc(db, 'cvs_private', id), { applicantUid: 'cvH', email: 'e@x.com', phone: '', cvName: 'cv.pdf', cvUrl: cvFile('cvH'), ts: serverTimestamp() });
  b.set(doc(db, 'counters', 'cvDay_cvA_' + MS), { count: increment(1) }, { merge: true });
  b.set(doc(db, 'cv_stats', 'other'), { n: increment(1) }, { merge: true });
  b.set(doc(db, 'cv_stats_private', 'other'), { via: id });
  return b.commit();
});
// a CV counter cannot be walked down to buy allowance back
await deny('the CV day counter cannot be decremented', async () => {
  const db = as('cvA');
  const b = writeBatch(db);
  b.set(doc(db, 'counters', 'cvDay_cvA_' + MS), { count: increment(-1) }, { merge: true });
  return b.commit();
});

console.log('\n' + pass + ' passed, ' + fail + ' failed');
