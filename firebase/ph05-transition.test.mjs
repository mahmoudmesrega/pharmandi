// PH-05 transition proof (10 Dec 2026). Run twice:
//   EXPECT=transition RULES_FILE=firestore.transition.rules node ph05-transition.test.mjs
//   EXPECT=strict     RULES_FILE=firestore.rules            node ph05-transition.test.mjs
// The first run proves the live page keeps working and the new page works, in the same ruleset.
// The second proves the strict version refuses the old shape once the page has been replaced.
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { doc, writeBatch, serverTimestamp, Timestamp, increment } from 'firebase/firestore';

const RULES = readFileSync(process.env.RULES_FILE || 'firestore.rules', 'utf8');
const TOLERANT = process.env.EXPECT === 'transition';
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
const rid = () => 'p' + Math.random().toString(36).slice(2, 8);

// the payload the page that is live right now writes: no dayStart, counter named after the date string
function livePage(db, uid, o) {
  o = o || {};
  const day = o.day || DAY;
  const b = writeBatch(db);
  b.set(doc(db, 'plan_requests', rid()), {
    plan: 'basic', planName: 'Basic', name: 'N', company: 'C', email: 'e@x.com', phone: '', note: '',
    status: 'new', requesterUid: uid, day, ts: serverTimestamp(),
  });
  b.set(doc(db, 'counters', 'planDay_' + uid + '_' + day), { count: increment(1) }, { merge: true });
  return b.commit();
}
// the payload the new page writes: dayStart proved, counter named after its milliseconds
function newPage(db, uid, o) {
  o = o || {};
  const b = writeBatch(db);
  b.set(doc(db, 'plan_requests', rid()), {
    plan: 'basic', planName: 'Basic', name: 'N', company: 'C', email: 'e@x.com', phone: '', note: '',
    status: 'new', requesterUid: uid, day: DAY,
    dayStart: o.dayStart === undefined ? START : o.dayStart, ts: serverTimestamp(),
  });
  b.set(doc(db, 'counters', 'planDay_' + uid + '_' + MS), { count: increment(1) }, { merge: true });
  return b.commit();
}

if (TOLERANT) {
  await allow('LIVE PAGE: a plan request with the old shape is accepted', () => livePage(as('live1'), 'live1'));
  await allow('LIVE PAGE: second', () => livePage(as('live1'), 'live1'));
  await allow('LIVE PAGE: third', () => livePage(as('live1'), 'live1'));
  await deny('LIVE PAGE: fourth refused, the cap still binds during the transition', () => livePage(as('live1'), 'live1'));
} else {
  await deny('STRICT: the old shape is refused once the page has been replaced', () => livePage(as('live1'), 'live1'));
}

await allow('NEW PAGE: first plan request with the proved window', () => newPage(as('new1'), 'new1'));
await allow('NEW PAGE: second', () => newPage(as('new1'), 'new1'));
await allow('NEW PAGE: third', () => newPage(as('new1'), 'new1'));
await deny('NEW PAGE: fourth refused at the cap', () => newPage(as('new1'), 'new1'));
await deny('NEW PAGE: yesterday\'s window refused', () => newPage(as('new2'), 'new2', { dayStart: YESTERDAY }));

if (TOLERANT) {
  await allow('TRANSITION: a fresh date string still mints a counter (the weakness the live page has today)',
    () => livePage(as('live2'), 'live2', { day: '2020-01-01' }));
} else {
  await deny('STRICT: a fresh date string no longer mints a counter', () => livePage(as('live2'), 'live2', { day: '2020-01-01' }));
}

console.log('\n' + (TOLERANT ? 'transition' : 'strict') + ': ' + pass + ' passed, ' + fail + ' failed');
await env.cleanup();
process.exit(fail ? 1 : 0);
