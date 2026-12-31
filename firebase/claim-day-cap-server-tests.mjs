// The daily claim cap, enforced by the rules rather than the page.
//   cd firebase && npx firebase emulators:exec --only firestore --project demo-pharmandi \
//     --config firebase.json "node claim-day-cap-server-tests.mjs"
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { doc, getDoc, setDoc, writeBatch, serverTimestamp, Timestamp } from 'firebase/firestore';

const RULES = readFileSync(process.env.RULES_FILE || 'firestore.rules', 'utf8');
const env = await initializeTestEnvironment({ projectId: 'pharmandi-claim-cap', firestore: { rules: RULES, host: '127.0.0.1', port: 8085 } });

const out = [];
const rec = (id, name, want, got, note) => { out.push({ id, name, want, got, ok: want === got }); console.log(`${want === got ? 'PASS' : 'FAIL'} ${id} ${name} want=${want} got=${got}${note ? ' :: ' + note : ''}`); };
async function run(id, name, want, fn) { try { await fn(); rec(id, name, want, 'ALLOW'); } catch (e) { rec(id, name, want, 'DENY', String(e.message || e).slice(0, 100)); } }

const DAY_START = Timestamp.fromMillis(Date.parse(new Date().toISOString().slice(0, 10) + 'T00:00:00Z'));
const as = (uid) => env.authenticatedContext(uid, { email: uid.toLowerCase() + '@co.test', email_verified: true }).firestore();
const claim = (uid, slug) => ({
  slug, companyName: 'QA ' + slug, uid, googleEmail: uid.toLowerCase() + '@co.test',
  workEmail: 'qa@' + slug + '.test', workEmailDomain: slug + '.test', name: 'QA', role: 'Tester',
  status: 'pending', createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  reviewedAt: null, reviewedBy: '', reviewNote: '',
});

// the page's own shape: counter raised and claim written in one commit
async function submit(uid, slug, opts = {}) {
  const db = as(uid);
  const b = writeBatch(db);
  const cref = doc(db, 'counters', 'claimDay_' + uid);
  const snap = opts.noRead ? null : await getDoc(cref).catch(() => null);
  const cur = (snap && snap.exists() && snap.data().dayStart && snap.data().dayStart.toMillis() === DAY_START.toMillis())
    ? Number(snap.data().count || 0) : 0;
  const dayStart = opts.dayStart || DAY_START;
  const count = opts.count != null ? opts.count : cur + 1;
  if (!opts.noCounter) b.set(cref, { count, dayStart }, { merge: true });
  b.set(doc(db, 'companyClaims', uid + '__' + slug), claim(uid, slug));
  await b.commit();
}

await run('CAP-1', 'the first claim of the day is accepted', 'ALLOW', () => submit('U1', 'co-1'));
await run('CAP-2', 'the fifth is accepted', 'ALLOW', async () => { await submit('U1', 'co-2'); await submit('U1', 'co-3'); await submit('U1', 'co-4'); await submit('U1', 'co-5'); });
await run('CAP-3', 'the sixth in the same day is refused by the rules', 'DENY', () => submit('U1', 'co-6'));
let c1 = null;
await env.withSecurityRulesDisabled(async (ctx) => { const s = await getDoc(doc(ctx.firestore(), 'counters', 'claimDay_U1')); c1 = s.exists() ? s.data() : null; });
rec('CAP-4', 'the counter stopped at five', '5', String(c1 && c1.count), 'dayStart ' + (c1 && c1.dayStart ? c1.dayStart.toDate().toISOString() : 'none'));

await run('CAP-5', 'a claim with no counter in the batch is refused', 'DENY', () => submit('U2', 'co-1', { noCounter: true }));
await run('CAP-6', 'a counter jumped ahead of the server count is refused', 'DENY', () => submit('U3', 'co-1', { count: 4 }));
await run('CAP-7', 'a counter stamped with a future day is refused', 'DENY', () => submit('U4', 'co-1', { dayStart: Timestamp.fromMillis(DAY_START.toMillis() + 86400000) }));
await run('CAP-8', 'another account has its own five', 'ALLOW', () => submit('U5', 'co-1'));
await run('CAP-9', 'a claim cannot be replayed as a second document to dodge the counter', 'DENY', async () => {
  const db = as('U1');
  const b = writeBatch(db);
  b.set(doc(db, 'companyClaims', 'U1__co-7'), claim('U1', 'co-7'));
  await b.commit();
});
await run('CAP-10', 'a resubmission also costs a unit, so it is refused at the cap', 'DENY', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'companyClaims', 'U1__co-1'), Object.assign(claim('U1', 'co-1'), { status: 'rejected', reviewedAt: Timestamp.fromMillis(1), reviewedBy: 'ADMIN', reviewNote: 'no', createdAt: Timestamp.fromMillis(1) }));
  });
  const db = as('U1');
  const b = writeBatch(db);
  b.set(doc(db, 'counters', 'claimDay_U1'), { count: 6, dayStart: DAY_START }, { merge: true });
  b.set(doc(db, 'companyClaimEvents', 'U1__co-1__' + Date.now()), { uid: 'U1', slug: 'co-1', status: 'rejected', reviewedAt: null, reviewedBy: '', reviewNote: 'no', workEmail: 'qa@co-1.test', name: 'QA', role: 'Tester', recordedAt: serverTimestamp() });
  b.set(doc(db, 'companyClaims', 'U1__co-1'), { status: 'pending', reviewedAt: null, reviewedBy: '', reviewNote: '', updatedAt: serverTimestamp() }, { merge: true });
  await b.commit();
});

console.log('\nSUMMARY ' + JSON.stringify({ total: out.length, pass: out.filter((r) => r.ok).length, fail: out.filter((r) => !r.ok).length }));
console.log('FAILED ' + JSON.stringify(out.filter((r) => !r.ok).map((r) => r.id + ' want=' + r.want + ' got=' + r.got)));
process.exit(0);
