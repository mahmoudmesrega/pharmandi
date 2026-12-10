// PH-05 (10 Dec 2026): the daily write caps used to ride on a date string the poster typed, so a
// poster could send a different string on every write and get a fresh counter each time. The window
// is now proved from a dayStart timestamp and the counter is named after that window's own
// millisecond value. This suite uses the payload the shipped page writes (day + dayStart + a counter
// keyed on the millisecond value) and then tries the old bypass against it.
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { doc, setDoc, writeBatch, serverTimestamp, Timestamp, increment } from 'firebase/firestore';

const RULES = readFileSync(process.env.RULES_FILE || 'firestore.rules', 'utf8');
const env = await initializeTestEnvironment({ projectId: 'pharmandi-plangate', firestore: { rules: RULES, host: '127.0.0.1', port: 8085 } });

const DAY = new Date().toISOString().slice(0, 10);
const MS = Date.UTC(+DAY.slice(0, 4), +DAY.slice(5, 7) - 1, +DAY.slice(8, 10));
const START = Timestamp.fromMillis(MS);
const YESTERDAY = Timestamp.fromMillis(MS - 86400000);

await env.clearFirestore();

let pass = 0, fail = 0;
function rec(name, ok, err) {
  if (ok) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + ' :: ' + String((err && (err.code || err.message)) || err).slice(0, 160)); }
}
async function allow(name, fn) { try { await fn(); rec(name, true); } catch (e) { rec(name, false, e); } }
async function deny(name, fn) { try { await fn(); rec(name, false, 'it was allowed'); } catch (e) { rec(name, true); } }

const as = (uid) => env.authenticatedContext(uid, { email: uid + '@x.com', email_verified: true }).firestore();

// exactly what site/index.html addPlanRequest writes: the record with day and dayStart, plus the
// counter named after dayStart's milliseconds, in one batch
function planReq(db, uid, opts) {
  const o = opts || {};
  const key = o.ms === undefined ? MS : o.ms;
  const b = writeBatch(db);
  b.set(doc(db, 'plan_requests', o.id || ('p' + Math.random().toString(36).slice(2, 8))), {
    plan: 'basic', planName: 'Basic', name: 'N', company: 'C', email: 'e@x.com', phone: '', note: '',
    status: 'new', requesterUid: uid, day: o.day === undefined ? DAY : o.day,
    dayStart: o.dayStart === undefined ? START : o.dayStart, ts: serverTimestamp(),
  });
  b.set(doc(db, 'counters', 'planDay_' + uid + '_' + key), { count: increment(1) }, { merge: true });
  return b.commit();
}
function quoteReq(db, uid, opts) {
  const o = opts || {};
  const key = o.ms === undefined ? MS : o.ms;
  const b = writeBatch(db);
  b.set(doc(db, 'requests', o.id || ('r' + Math.random().toString(36).slice(2, 8))), {
    requesterUid: uid, requesterName: 'N', requesterEmail: 'e@x.com', items: ['a'],
    day: DAY, dayStart: o.dayStart === undefined ? START : o.dayStart, ts: serverTimestamp(),
  });
  b.set(doc(db, 'counters', 'reqDay_' + uid + '_' + key), { count: increment(1) }, { merge: true });
  return b.commit();
}

// --- the shipped payload is allowed, and the cap it carries still binds ---
await allow('the page payload: first plan request of the day', () => planReq(as('cap1'), 'cap1'));
await allow('the page payload: second plan request', () => planReq(as('cap1'), 'cap1'));
await allow('the page payload: third plan request', () => planReq(as('cap1'), 'cap1'));
await deny('the fourth plan request of the day is refused (cap 3)', () => planReq(as('cap1'), 'cap1'));

// --- the old bypass, and the two ways to fake the window ---
await deny('PH-05 old bypass: a fresh date string in the counter key no longer mints a new counter',
  () => planReq(as('cap2'), 'cap2', { day: '2020-01-01', ms: Date.UTC(2020, 0, 1) }));
await deny('PH-05: a dayStart of yesterday is refused (the window must contain the server time)',
  () => planReq(as('cap3'), 'cap3', { dayStart: YESTERDAY, ms: MS - 86400000 }));
await deny('PH-05: a dayStart that is not an exact UTC midnight is refused',
  () => planReq(as('cap4'), 'cap4', { dayStart: Timestamp.fromMillis(MS + 3600000), ms: MS + 3600000 }));
await deny('PH-05: a dayStart in the future is refused',
  () => planReq(as('cap5'), 'cap5', { dayStart: Timestamp.fromMillis(MS + 86400000), ms: MS + 86400000 }));
await deny('PH-05: a record with no dayStart at all is refused',
  () => planReq(as('cap6'), 'cap6', { dayStart: null, ms: MS }));

// --- the same guard on quote requests, and the second account cannot ride the first one's counter ---
await allow('the page payload: a quote request with the proved window', () => quoteReq(as('cap7'), 'cap7'));
await deny('a second account cannot spend another account\'s counter', async () => {
  const db = as('cap8');
  const b = writeBatch(db);
  b.set(doc(db, 'requests', 'r8'), {
    requesterUid: 'cap8', requesterName: 'N', requesterEmail: 'e@x.com', items: ['a'],
    day: DAY, dayStart: START, ts: serverTimestamp(),
  });
  b.set(doc(db, 'counters', 'reqDay_cap1_' + MS), { count: increment(1) }, { merge: true });
  return b.commit();
});

// the ad path (PHM-042) proves the same window its own way and is covered by ad-payload.test.mjs,
// which this change does not touch.

console.log('\n' + pass + ' passed, ' + fail + ' failed');
await env.cleanup();
process.exit(fail ? 1 : 0);
