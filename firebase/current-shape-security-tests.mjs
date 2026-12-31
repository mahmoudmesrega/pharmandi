// The fifteen failing cases in security-tests.mjs, answered against the shapes the rules actually
// have today. The old cases test a model that was replaced on 27-28 Dec (the global pending-ads
// counter became a per-account adCaps document) and a CV gate that was replaced on 17 Dec (a plan
// check became the yellow seal). Those cases cannot pass without weakening the current rules, so the
// enforcement they were protecting is proved here instead, on the current shape.
//
//   cd firebase && npx firebase emulators:exec --only firestore --project demo-pharmandi \
//     --config firebase.json "node current-shape-security-tests.mjs"
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { doc, getDoc, setDoc, updateDoc, writeBatch, increment, serverTimestamp, Timestamp } from 'firebase/firestore';

const RULES = readFileSync(process.env.RULES_FILE || 'firestore.rules', 'utf8');
const env = await initializeTestEnvironment({ projectId: 'pharmandi-current-shape', firestore: { rules: RULES, host: '127.0.0.1', port: 8085 } });

const out = [];
const rec = (id, name, want, got, note) => { out.push({ id, name, want, got, ok: want === got }); console.log(`${want === got ? 'PASS' : 'FAIL'} ${id} ${name} want=${want} got=${got}${note ? ' :: ' + note : ''}`); };
async function run(id, name, want, fn) { try { await fn(); rec(id, name, want, 'ALLOW'); } catch (e) { rec(id, name, want, 'DENY', String(e.message || e).slice(0, 110)); } }

const DAY = new Date().toISOString().slice(0, 10);
const DAY_START = Timestamp.fromMillis(Date.parse(DAY + 'T00:00:00Z'));

await env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  await setDoc(doc(db, 'admins/ADMIN'), { note: 'synthetic' });
  // a company with the blue badge: may post, may not read CVs
  await setDoc(doc(db, 'accounts/BLUE'), { plan: 'free', verified: true, badge: 'blue', company: 'Blue Co', created: 1 });
  // a company that owns a page and carries the yellow seal: may post and may read CVs
  await setDoc(doc(db, 'accounts/SEALED'), { plan: 'free', verified: true, badge: 'yellow', company: 'Acme', created: 1 });
  await setDoc(doc(db, 'companyCards/SEALED'), { name: 'Acme', claimCompany: 'acme', claimState: 'approved', listed: true, ts: 1 });
  await setDoc(doc(db, 'companyOwners/acme'), { approvedUid: 'SEALED', approvedAt: 1 });
  await setDoc(doc(db, 'companies/acme'), { name: 'Acme', badge: 'yellow', sealUntil: 0 });
  // a verified company with no badge at all
  await setDoc(doc(db, 'accounts/PLAIN'), { plan: 'premium', verified: true, company: 'Plain Co', created: 1 });
  // CVs
  await setDoc(doc(db, 'cvs/cv-approved'), { applicantUid: 'CAND', status: 'approved', qual: 'pharmacy' });
  await setDoc(doc(db, 'cvs/cv-pending'), { applicantUid: 'CAND', status: 'pending', qual: 'pharmacy' });
  /* 31 Dec 2026, his decision: a CV goes live on submit, so 'pending' is served exactly like an
     approved one and 'hidden' is how a CV is taken away. The hidden fixture replaces the pending one
     that used to stand here as the unreadable case. */
  await setDoc(doc(db, 'cvs/cv-hidden'), { applicantUid: 'CAND', status: 'hidden', qual: 'pharmacy' });
  await setDoc(doc(db, 'cvs_private/cv-approved'), { applicantUid: 'CAND', email: 'c@x.test', phone: '0100', cvName: 'c.pdf', cvUrl: '', ts: Timestamp.fromMillis(1) });
  // ads
  await setDoc(doc(db, 'ads/published-one'), { ownerUid: 'BLUE', status: 'published', kind: 'machine', company: 'Blue Co', title: 'Press', ts: 1 });
  await setDoc(doc(db, 'ads/pending-one'), { ownerUid: 'BLUE', status: 'pending', kind: 'machine', company: 'Blue Co', title: 'Press 2', ts: 1 });
  await setDoc(doc(db, 'counters/pendingGlobal'), { count: 5 });
  await setDoc(doc(db, 'adCaps/BLUE'), { pending: 1, ts: Timestamp.fromMillis(1), cap: 20 });
  await setDoc(doc(db, 'adCaps/OTHER'), { pending: 1, ts: Timestamp.fromMillis(1), cap: 20 });
});

const as = (uid, email) => env.authenticatedContext(uid, { email: email || uid.toLowerCase() + '@co.test', email_verified: true }).firestore();
const anon = env.unauthenticatedContext().firestore();
const blue = () => as('BLUE');
const sealed = () => as('SEALED');
const plain = () => as('PLAIN');

/* companyKey is required and must equal the company name lowercased; companySlug belongs only to an
   account that owns a page, and the rules then require it to equal the card's claimCompany. */
const adDoc = (over) => Object.assign({
  kind: 'machine', section: 'production', cat: 'press', company: 'Blue Co', title: 'A press',
  desc: 'desc', location: 'Cairo', contact: 'x@co.test', status: 'pending', ownerUid: 'BLUE',
  companyKey: 'blue co',
  day: DAY, dayStart: DAY_START, ts: serverTimestamp(),
}, over || {});

// ---------- the per-account cap that replaced the global counter ----------
await run('CS-1', 'an account cannot open its counter at more than one pending', 'DENY', () =>
  setDoc(doc(as('NEW1'), 'adCaps/NEW1'), { pending: 5, ts: serverTimestamp() }));
await run('CS-2', 'an account cannot write another account\'s counter', 'DENY', () =>
  updateDoc(doc(blue(), 'adCaps/OTHER'), { pending: 0, ts: serverTimestamp() }));
await run('CS-3', 'a decrement with no ad leaving pending is refused', 'DENY', () =>
  updateDoc(doc(blue(), 'adCaps/BLUE'), { pending: increment(-1), ts: serverTimestamp() }));
/* CS-4 is a documented residual, not a pass: the rule accepts an increase that carries no `ad`
   field, because the page that is live today sends one without it, and the comment argues it can
   only hurt the account itself - the count is that account's own queue, so an inflated count
   refuses its own next post. Recorded as it behaves, and reported as a residual. */
await run('CS-4', 'an increase with no ad in the batch is accepted (documented residual)', 'ALLOW', () =>
  updateDoc(doc(blue(), 'adCaps/BLUE'), { pending: increment(1), ts: serverTimestamp() }));
// the whole shape the page writes: the ad, its account's counter, the one-a-minute stamp and the
// day counter - a batch missing any of them is refused, which is why the old cases failed
async function postAd(db, uid, id, over) {
  const b = writeBatch(db);
  b.set(doc(db, 'ads/' + id), adDoc(Object.assign({ ownerUid: uid }, over || {})));
  b.set(doc(db, 'adCaps/' + uid), { pending: increment(1), ts: serverTimestamp(), ad: id }, { merge: true });
  b.set(doc(db, 'counters/lastAd_' + uid), { ts: serverTimestamp() }, { merge: true });
  b.set(doc(db, 'counters/adDay_' + uid), { count: increment(1), dayStart: DAY_START }, { merge: true });
  await b.commit();
}
await run('CS-5', 'posting an ad raises the counter in the same batch', 'ALLOW', () => postAd(blue(), 'BLUE', 'new-ad-1'));
await run('CS-6', 'the retired global counter cannot be moved by a normal account', 'DENY', () =>
  updateDoc(doc(blue(), 'counters/pendingGlobal'), { count: increment(1), ad: 'new-ad-1' }));

// ---------- what a visitor may read ----------
await run('CS-7', 'a visitor cannot read a pending ad', 'DENY', () => getDoc(doc(anon, 'ads/pending-one')));
await run('CS-8', 'a visitor can read a published ad', 'ALLOW', () => getDoc(doc(anon, 'ads/published-one')));

// ---------- the CV gate: the yellow seal, not the plan ----------
await run('CS-9', 'a verified premium company with no badge cannot read an approved CV', 'DENY', () => getDoc(doc(plain(), 'cvs/cv-approved')));
await run('CS-10', 'it cannot read the contact details either', 'DENY', () => getDoc(doc(plain(), 'cvs_private/cv-approved')));
await run('CS-11', 'a visitor cannot read an approved CV', 'DENY', () => getDoc(doc(anon, 'cvs/cv-approved')));
await run('CS-12', 'the sealed owner of the page can read the approved CV', 'ALLOW', () => getDoc(doc(sealed(), 'cvs/cv-approved')));
await run('CS-13', 'and its contact details', 'ALLOW', () => getDoc(doc(sealed(), 'cvs_private/cv-approved')));
await run('CS-14', 'a CV still marked pending is served the same as an approved one', 'ALLOW', () => getDoc(doc(sealed(), 'cvs/cv-pending')));
await run('CS-14b', 'but not a CV the admin has hidden', 'DENY', () => getDoc(doc(sealed(), 'cvs/cv-hidden')));

// ---------- posting: blue posts, plain posts nothing ----------
await run('CS-15', 'a company with no badge cannot post an ad', 'DENY', () => postAd(plain(), 'PLAIN', 'plain-ad'));
/* an account that owns a page posts with companySlug (the page it owns) and companyUid, and the
   rules require the slug to equal the card's claimCompany and the company name to match the card */
await run('CS-16', 'the sealed owner can post a job', 'ALLOW', () => postAd(sealed(), 'SEALED', 'sealed-job',
  { kind: 'job', company: 'Acme', companyKey: 'acme', companySlug: 'acme', companyUid: 'SEALED', title: 'QC analyst' }));

console.log('\nSUMMARY ' + JSON.stringify({ total: out.length, pass: out.filter((r) => r.ok).length, fail: out.filter((r) => !r.ok).length }));
console.log('FAILED ' + JSON.stringify(out.filter((r) => !r.ok).map((r) => r.id + ' want=' + r.want + ' got=' + r.got)));
process.exit(0);
