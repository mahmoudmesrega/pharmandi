// The CV consent rule: no agreement, no CV.
//   cd firebase && RULES_FILE=firestore.rules npx firebase emulators:exec --only firestore \
//     --project demo-pharmandi --config firebase.json "node cv-consent-tests.mjs"
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { doc, setDoc, writeBatch, serverTimestamp, Timestamp, increment } from 'firebase/firestore';

const RULES = readFileSync(process.env.RULES_FILE || 'firestore.rules', 'utf8');
const env = await initializeTestEnvironment({ projectId: 'pharmandi-cv-consent', firestore: { rules: RULES, host: '127.0.0.1', port: 8085 } });

const UID = 'uid-candidate';
const DAY = new Date().toISOString().slice(0, 10);
const DAY_START = Timestamp.fromMillis(Date.parse(DAY + 'T00:00:00Z'));
const out = [];
const rec = (id, name, want, got, note) => { out.push({ id, name, want, got, ok: want === got }); console.log(`${want === got ? 'PASS' : 'FAIL'} ${id} ${name} want=${want} got=${got}${note ? ' :: ' + note : ''}`); };
async function run(id, name, want, fn) { try { await fn(); rec(id, name, want, 'ALLOW'); } catch (e) { rec(id, name, want, 'DENY', String(e.message || e).slice(0, 120)); } }

const as = () => env.authenticatedContext(UID, { email: 'cand@co.test', email_verified: true }).firestore();

// exactly what the page's addCv writes, with the consent fields as parameters
async function submitCv({ consentVersion, consentAt, status = 'approved' }) {
  const db = as();
  const id = 'cv-' + Math.random().toString(36).slice(2, 10);
  const b = writeBatch(db);
  const pub = {
    name: 'Test Candidate', city: 'Shebin El-Kom', gov: 'Menoufia', qual: 'pharmacy', qualOther: '',
    exp: '1-3', role: 'QC analyst', dept: 'QC', roleKey: 'qc', level: 'specialist',
    expText: 'Three years in QC.', hasCv: true,
    cvUrl: 'https://pharmandi-upload.pharmandi9.workers.dev/file/cv/' + UID + '/cv-test.pdf',
    ts: serverTimestamp(), applicantUid: UID, status,
    day: DAY, dayStart: DAY_START,
  };
  /* the key is left out entirely, not set to undefined: an undefined field is refused by the client
     before the server sees it, which would make the test prove nothing about the rules */
  if (consentVersion !== null) pub.consentVersion = consentVersion;
  if (consentAt !== null) pub.consentAt = consentAt;
  b.set(doc(db, 'cvs', id), pub);
  b.set(doc(db, 'cvs_private', id), { applicantUid: UID, email: 'cand@co.test', phone: '01000000000', cvName: 'cv.pdf', cvUrl: pub.cvUrl, ts: serverTimestamp() });
  b.set(doc(db, 'counters', 'cvDay_' + UID + '_' + DAY_START.toMillis()), { count: increment(1) }, { merge: true });
  b.set(doc(db, 'cv_stats', 'pharmacy'), { n: increment(1) }, { merge: true });
  b.set(doc(db, 'cv_stats_private', 'pharmacy'), { via: id });
  await b.commit();
}

await run('CC-1', 'a CV submitted with the policy version and the server time is accepted', 'ALLOW', () => submitCv({ consentVersion: 'privacy-2026-12-31', consentAt: serverTimestamp() }));
await run('CC-2', 'a CV with no consent fields at all is refused', 'DENY', () => submitCv({ consentVersion: null, consentAt: null }));
await run('CC-3', 'a CV with an empty policy version is refused', 'DENY', () => submitCv({ consentVersion: '', consentAt: serverTimestamp() }));
await run('CC-4', 'a CV whose consent time comes from the device is refused', 'DENY', () => submitCv({ consentVersion: 'privacy-2026-12-31', consentAt: Timestamp.fromMillis(Date.now() - 86400000) }));
await run('CC-5', 'a CV that names a policy version but no time is refused', 'DENY', () => submitCv({ consentVersion: 'privacy-2026-12-31', consentAt: null }));
/* 31 Dec 2026, his decision: the page now writes a CV as approved on submit. 'pending' is still
   accepted so a cached copy of the older page keeps working through the deploy. Nothing else is. */
await run('CC-6', 'a CV submitted by the current page is written as approved', 'ALLOW', () => submitCv({ consentVersion: 'privacy-2026-12-31', consentAt: serverTimestamp(), status: 'approved' }));
await run('CC-7', 'a cached older page writing pending is still accepted', 'ALLOW', () => submitCv({ consentVersion: 'privacy-2026-12-31', consentAt: serverTimestamp(), status: 'pending' }));
await run('CC-8', 'a CV created already hidden or rejected is refused', 'DENY', () => submitCv({ consentVersion: 'privacy-2026-12-31', consentAt: serverTimestamp(), status: 'hidden' }));

console.log('\nSUMMARY ' + JSON.stringify({ total: out.length, pass: out.filter((r) => r.ok).length, fail: out.filter((r) => !r.ok).length }));
console.log('FAILED ' + JSON.stringify(out.filter((r) => !r.ok).map((r) => r.id)));
process.exit(0);
