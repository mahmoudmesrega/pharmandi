// A CV is live on submit: no approval step between the consent tick and a gold-seal company reading it.
//   RULES_FILE=firebase/firestore.rules node firebase/cv-publish-tests.mjs   (inside emulators:exec)
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { doc, setDoc, getDoc, writeBatch, serverTimestamp, Timestamp, increment } from 'firebase/firestore';

const RULES = readFileSync(process.env.RULES_FILE || 'firestore.rules', 'utf8');
const env = await initializeTestEnvironment({ projectId: 'pharmandi-cv-publish', firestore: { rules: RULES, host: '127.0.0.1', port: 8085 } });

const CAND = 'uid-candidate';
const CO = 'uid-gold-company';
const PLAIN = 'uid-plain-company';
const ADMIN = 'uid-admin';
const SLUG = 'gold-co';
const DAY = new Date().toISOString().slice(0, 10);
const DAY_START = Timestamp.fromMillis(Date.parse(DAY + 'T00:00:00Z'));
const out = [];
const rec = (id, name, want, got, note) => { out.push({ id, name, want, got, ok: want === got }); console.log(`${want === got ? 'PASS' : 'FAIL'} ${id} ${name} want=${want} got=${got}${note ? ' :: ' + note : ''}`); };
async function run(id, name, want, fn) { try { await fn(); rec(id, name, want, 'ALLOW'); } catch (e) { rec(id, name, want, 'DENY', String(e.message || e) + ' || ' + JSON.stringify(e.customData || null)); } }

const as = (uid) => env.authenticatedContext(uid, { email: uid + '@co.test', email_verified: true }).firestore();

await env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  await setDoc(doc(db, 'admins', ADMIN), { note: 'synthetic' });
  /* the gold seal: the account's card names the slug, the admin's approval binds the account to that
     company, and the company carries the yellow badge with no expiry */
  await setDoc(doc(db, 'companyCards', CO), { name: 'Gold Co', claimCompany: SLUG, listed: true, ts: 1 });
  await setDoc(doc(db, 'companyOwners', SLUG), { approvedUid: CO, approvedAt: 1, approvedBy: ADMIN });
  await setDoc(doc(db, 'companies', SLUG), { name: 'Gold Co', badge: 'yellow' });
  /* a company without the seal, to prove the gate still bites */
  await setDoc(doc(db, 'companyCards', PLAIN), { name: 'Plain Co', claimCompany: 'plain-co', listed: true, ts: 1 });
  await setDoc(doc(db, 'companies', 'plain-co'), { name: 'Plain Co', badge: 'blue' });
});

async function submitCv(id, { consent = true, status = 'approved' } = {}) {
  const db = as(CAND);
  const b = writeBatch(db);
  const pub = {
    name: 'Test Candidate', city: 'Shebin El-Kom', gov: 'Menoufia', qual: 'pharmacy', qualOther: '',
    exp: '1-3', role: 'QC analyst', dept: 'QC', roleKey: 'qc', level: 'specialist',
    expText: 'Three years in QC.', hasCv: true,
    cvUrl: 'https://pharmandi-upload.pharmandi9.workers.dev/file/cv/' + CAND + '/cv-test.pdf',
    ts: serverTimestamp(), applicantUid: CAND, status,
    day: DAY, dayStart: DAY_START,
  };
  if (consent) { pub.consentVersion = '2026-12-31'; pub.consentAt = serverTimestamp(); }
  b.set(doc(db, 'cvs', id), pub);
  b.set(doc(db, 'cvs_private', id), { applicantUid: CAND, email: 'cand@co.test', phone: '01000000000', cvName: 'cv.pdf', cvUrl: pub.cvUrl, ts: serverTimestamp() });
  b.set(doc(db, 'counters', 'cvDay_' + CAND + '_' + DAY_START.toMillis()), { count: increment(1) }, { merge: true });
  b.set(doc(db, 'cv_stats', 'pharmacy'), { n: increment(1) }, { merge: true });
  b.set(doc(db, 'cv_stats_private', 'pharmacy'), { via: id });
  await b.commit();
}

await run('P-1', 'a CV submitted with consent is created', 'ALLOW', () => submitCv('cv-live-1'));
await run('P-2', 'a gold-seal company reads it with no admin action in between', 'ALLOW', () => getDoc(doc(as(CO), 'cvs/cv-live-1')));
await run('P-3', 'and its contact details too', 'ALLOW', () => getDoc(doc(as(CO), 'cvs_private/cv-live-1')));
await run('P-4', 'a company without the seal still cannot read it', 'DENY', () => getDoc(doc(as(PLAIN), 'cvs/cv-live-1')));
/* 31 Dec 2026: the change ships in two steps. Deploy A accepts the consent fields without requiring
   them, so a cached old page keeps working; deploy B requires them. The check follows the ruleset it is
   run against rather than assuming one of the two shapes. */
const CONSENT_REQUIRED = !/deploy A: the consent fields are accepted but not yet required/.test(RULES);
await run('P-5', CONSENT_REQUIRED ? 'a CV submitted without consent cannot be created' : 'during deploy A a CV without consent is still accepted (the fields are optional until B)',
  CONSENT_REQUIRED ? 'DENY' : 'ALLOW', () => submitCv('cv-noconsent-1', { consent: false }));
await run('P-6', 'the admin hides the live CV', 'ALLOW', () =>
  setDoc(doc(as(ADMIN), 'cvs/cv-live-1'), { status: 'hidden' }, { merge: true }));
await run('P-7', 'the hidden CV is no longer readable by the gold-seal company', 'DENY', () => getDoc(doc(as(CO), 'cvs/cv-live-1')));
await run('P-8', 'and its contact details are gone with it', 'DENY', () => getDoc(doc(as(CO), 'cvs_private/cv-live-1')));
await run('P-9', 'the applicant can still read her own hidden CV', 'ALLOW', () => getDoc(doc(as(CAND), 'cvs/cv-live-1')));
await run('P-10', 'the admin puts it back and the company can read it again', 'ALLOW', async () => {
  await setDoc(doc(as(ADMIN), 'cvs/cv-live-1'), { status: 'approved' }, { merge: true });
  await getDoc(doc(as(CO), 'cvs/cv-live-1'));
});
await run('P-11', 'a gold-seal company can report a CV', 'ALLOW', () =>
  setDoc(doc(as(CO), 'cvReports/rep-1'), { cvId: 'cv-live-1', reason: 'not a real CV', by: CO, ts: serverTimestamp() }));
await run('P-12', 'a company without the seal cannot file a report', 'DENY', () =>
  setDoc(doc(as(PLAIN), 'cvReports/rep-2'), { cvId: 'cv-live-1', reason: 'x', by: PLAIN, ts: serverTimestamp() }));
await run('P-13', 'the admin can read the reports', 'ALLOW', () => getDoc(doc(as(ADMIN), 'cvReports/rep-1')));
await run('P-14', 'a report cannot be edited afterwards', 'DENY', () =>
  setDoc(doc(as(CO), 'cvReports/rep-1'), { reason: 'changed my mind' }, { merge: true }));
await run('P-15', 'an existing approved CV from before the change still reads', 'ALLOW', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'cvs/cv-old'), { name: 'Old Candidate', applicantUid: 'uid-old', status: 'approved', hasCv: true, ts: Timestamp.fromMillis(1), consentVersion: 'v0' });
  });
  await getDoc(doc(as(CO), 'cvs/cv-old'));
});

const failed = out.filter(r => !r.ok).map(r => `${r.id} want=${r.want} got=${r.got}`);
console.log(`\n${out.length - failed.length}/${out.length} passed`);
if (failed.length) { console.log('FAILED', JSON.stringify(failed)); process.exitCode = 1; }
await env.cleanup();
