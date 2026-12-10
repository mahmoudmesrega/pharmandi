// H1 (10 Dec 2026): the four record caps, verified against the rules file that is deployed plus the
// change under test. Each record must be created at <uid>_<step>, where step is the day counter's
// value after the batch. A batch cannot create two records because both would need the same document
// id, and Firestore refuses a batch that writes one document twice. A page that does not know the
// step cannot write at all, which is the failure we want.
//
// Every writer below uses the payload site/index.html writes.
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
const cvFile = (uid) => 'https://pharmandi-upload.pharmandi9.workers.dev/file/cv/' + uid + '/abc123.pdf';

// the step the page reads before it writes. withSecurityRulesDisabled does not return the callback's
// value in this version, so it is captured here.
async function step(prefix, uid) {
  let v = 1;
  await env.withSecurityRulesDisabled(async (c) => {
    const d = await getDoc(doc(c.firestore(), 'counters', prefix + '_' + uid + '_' + MS));
    v = (d.exists() ? (d.data().count || 0) : 0) + 1;
  });
  return v;
}

function appRec(db, uid, id) {
  return { applicantUid: uid, applicantName: 'N', applicantEmail: 'e@x.com', job: 'Production Pharmacist', co: 'Delta Pharma', cv: 'cv.pdf', cvUrl: cvFile(uid), day: DAY, dayStart: START, ts: serverTimestamp() };
}
function cvRec(db, uid) {
  return { applicantUid: uid, name: 'Nour Test', gov: 'Monufia', city: 'Shebin', qual: 'pharmacy', qualOther: '', exp: '2', role: 'Pharmacist', expText: 'Two years.', hasCv: true, cvUrl: cvFile(uid), status: 'pending', day: DAY, dayStart: START, ts: serverTimestamp() };
}

async function application(uid, o) {
  o = o || {};
  const db = as(uid);
  const st = o.step === undefined ? await step('appDay', uid) : o.step;
  const id = o.id === undefined ? uid + '_' + st : o.id;
  const b = writeBatch(db);
  b.set(doc(db, 'applications', id), Object.assign(appRec(db, uid), o.dayStart === undefined ? {} : { dayStart: o.dayStart }));
  if (o.counter !== false) b.set(doc(db, 'counters', 'appDay_' + uid + '_' + MS), { count: o.count === undefined ? increment(1) : o.count }, { merge: true });
  return b.commit();
}
async function cv(uid, o) {
  o = o || {};
  const db = as(uid);
  const st = o.step === undefined ? await step('cvDay', uid) : o.step;
  const id = o.id === undefined ? uid + '_' + st : o.id;
  const b = writeBatch(db);
  b.set(doc(db, 'cvs', id), Object.assign(cvRec(db, uid), o.dayStart === undefined ? {} : { dayStart: o.dayStart }));
  b.set(doc(db, 'cvs_private', id), { applicantUid: uid, email: 'e@x.com', phone: '', cvName: 'cv.pdf', cvUrl: cvFile(uid), ts: serverTimestamp() });
  if (o.counter !== false) b.set(doc(db, 'counters', 'cvDay_' + uid + '_' + MS), { count: o.count === undefined ? increment(1) : o.count }, { merge: true });
  b.set(doc(db, 'cv_stats', 'pharmacy'), { n: increment(1) }, { merge: true });
  b.set(doc(db, 'cv_stats_private', 'pharmacy'), { via: id });
  return b.commit();
}
async function quote(uid, o) {
  o = o || {};
  const db = as(uid);
  const st = o.step === undefined ? await step('reqDay', uid) : o.step;
  const id = o.id === undefined ? uid + '_' + st : o.id;
  const b = writeBatch(db);
  b.set(doc(db, 'requests', id), { requesterUid: uid, requesterName: 'N', requesterEmail: 'e@x.com', items: ['a'], day: DAY, dayStart: START, ts: serverTimestamp() });
  if (o.counter !== false) b.set(doc(db, 'counters', 'reqDay_' + uid + '_' + MS), { count: increment(1) }, { merge: true });
  return b.commit();
}
async function plan(uid, o) {
  o = o || {};
  const db = as(uid);
  const st = o.step === undefined ? await step('planDay', uid) : o.step;
  const id = o.id === undefined ? uid + '_' + st : o.id;
  const b = writeBatch(db);
  b.set(doc(db, 'plan_requests', id), { plan: 'basic', planName: 'Basic', name: 'N', company: 'C', email: 'e@x.com', phone: '', note: '', status: 'new', requesterUid: uid, day: DAY, dayStart: START, ts: serverTimestamp() });
  if (o.counter !== false) b.set(doc(db, 'counters', 'planDay_' + uid + '_' + MS), { count: increment(1) }, { merge: true });
  return b.commit();
}

// ---- applications, cap 10 ----
for (let i = 1; i <= 10; i++) await allow('applications: record ' + i + ' of the day at <uid>_' + i, () => application('appA'));
await deny('applications: the 11th of the day is refused (cap 10)', () => application('appA'));
await deny('applications: yesterday\'s window is refused', () => application('appB', { dayStart: YESTERDAY }));
await deny('applications: a 2099 window is refused', () => application('appC', { dayStart: MIDNIGHT_2099 }));
await deny('applications: a random document id is refused (a page that does not know the step cannot write)', () => application('appD', { id: 'random-' + Math.random().toString(36).slice(2, 8) }));
await deny('applications: FLOOD, two records in one batch is refused', async () => {
  const uid = 'appE', db = as(uid), st = await step('appDay', uid);
  const b = writeBatch(db);
  b.set(doc(db, 'applications', uid + '_' + st), appRec(db, uid));
  b.set(doc(db, 'applications', uid + '_' + (st + 1)), appRec(db, uid));
  b.set(doc(db, 'counters', 'appDay_' + uid + '_' + MS), { count: increment(1) }, { merge: true });
  return b.commit();
});
await deny('applications: a record that never moves its counter is refused', () => application('appF', { counter: false }));

// ---- CVs, cap 5 ----
for (let i = 1; i <= 5; i++) await allow('CVs: record ' + i + ' of the day at <uid>_' + i, () => cv('cvA'));
await deny('CVs: the 6th of the day is refused (cap 5)', () => cv('cvA'));
await deny('CVs: yesterday\'s window is refused', () => cv('cvB', { dayStart: YESTERDAY }));
await deny('CVs: tomorrow\'s window is refused', () => cv('cvC', { dayStart: TOMORROW }));
await deny('CVs: a 2099 window is refused', () => cv('cvD', { dayStart: MIDNIGHT_2099 }));
await deny('CVs: a random document id is refused (stale page cannot write)', () => cv('cvE', { id: 'random-' + Math.random().toString(36).slice(2, 8) }));
await deny('CVs: FLOOD, two records in one batch is refused', async () => {
  const uid = 'cvG', db = as(uid), st = await step('cvDay', uid);
  const b = writeBatch(db);
  for (const n of [st, st + 1]) {
    const id = uid + '_' + n;
    b.set(doc(db, 'cvs', id), cvRec(db, uid));
    b.set(doc(db, 'cvs_private', id), { applicantUid: uid, email: 'e@x.com', phone: '', cvName: 'cv.pdf', cvUrl: cvFile(uid), ts: serverTimestamp() });
  }
  b.set(doc(db, 'counters', 'cvDay_' + uid + '_' + MS), { count: increment(1) }, { merge: true });
  b.set(doc(db, 'cv_stats', 'pharmacy'), { n: increment(1) }, { merge: true });
  b.set(doc(db, 'cv_stats_private', 'pharmacy'), { via: uid + '_' + (st + 1) });
  return b.commit();
});
await deny('CVs: the day counter cannot be walked down to buy allowance back', async () => {
  const db = as('cvA');
  const b = writeBatch(db);
  b.set(doc(db, 'counters', 'cvDay_cvA_' + MS), { count: increment(-1) }, { merge: true });
  return b.commit();
});
// retry: the same id again is refused, and the document is there, so the page treats it as done
await allow('retry: the first attempt of a CV lands', () => cv('cvH'));
await deny('retry: sending the same id again is refused instead of double-writing', () => cv('cvH', { step: 1 }));
await allow('retry: the record from the first attempt is still there, which is what the page checks', async () => {
  const d = await getDoc(doc(env.authenticatedContext('cvH', { email: 'a@x.com', email_verified: true }).firestore(), 'cvs', 'cvH_1'));
  if (!d.exists()) throw new Error('missing');
});

// ---- quote requests, cap 10 ----
for (let i = 1; i <= 10; i++) await allow('quote requests: record ' + i + ' of the day', () => quote('reqA'));
await deny('quote requests: the 11th of the day is refused (cap 10)', () => quote('reqA'));
await deny('quote requests: a random document id is refused', () => quote('reqB', { id: 'random-' + Math.random().toString(36).slice(2, 8) }));
await deny('quote requests: FLOOD, two records in one batch is refused', async () => {
  const uid = 'reqC', db = as(uid), st = await step('reqDay', uid);
  const b = writeBatch(db);
  for (const n of [st, st + 1]) b.set(doc(db, 'requests', uid + '_' + n), { requesterUid: uid, requesterName: 'N', requesterEmail: 'e@x.com', items: ['a'], day: DAY, dayStart: START, ts: serverTimestamp() });
  b.set(doc(db, 'counters', 'reqDay_' + uid + '_' + MS), { count: increment(1) }, { merge: true });
  return b.commit();
});

// ---- plan requests, cap 3 ----
for (let i = 1; i <= 3; i++) await allow('plan requests: record ' + i + ' of the day', () => plan('plA'));
await deny('plan requests: the 4th of the day is refused (cap 3)', () => plan('plA'));
await deny('plan requests: a random document id is refused', () => plan('plB', { id: 'random-' + Math.random().toString(36).slice(2, 8) }));
await deny('plan requests: FLOOD, two records in one batch is refused', async () => {
  const uid = 'plC', db = as(uid), st = await step('planDay', uid);
  const b = writeBatch(db);
  for (const n of [st, st + 1]) b.set(doc(db, 'plan_requests', uid + '_' + n), { plan: 'basic', planName: 'Basic', name: 'N', company: 'C', email: 'e@x.com', phone: '', note: '', status: 'new', requesterUid: uid, day: DAY, dayStart: START, ts: serverTimestamp() });
  b.set(doc(db, 'counters', 'planDay_' + uid + '_' + MS), { count: increment(1) }, { merge: true });
  return b.commit();
});

console.log('\n' + pass + ' passed, ' + fail + ' failed');
