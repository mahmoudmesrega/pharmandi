// 17 Dec 2026: a company the owner suspends keeps its data and loses the keys. Before this, the four
// page write paths and the owner's own ad renew/edit/delete never asked, so a suspended company went
// on editing everything while the page said it was suspended. This suite bypasses the page and the
// panel entirely: it writes and reads straight at the rules.
//
//   cd firebase && RULES_FILE=../firebase/firestore.rules \
//     /tmp/emu/node_modules/.bin/firebase emulators:exec --only firestore --project demo-pharmandi \
//     --config firebase.json "node suspension-test.mjs"
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { doc, setDoc, getDoc, updateDoc } from 'firebase/firestore';

const RULES = readFileSync(process.env.RULES_FILE || 'firestore.rules', 'utf8');
const env = await initializeTestEnvironment({
  projectId: 'pharmandi-suspension',
  firestore: { rules: RULES, host: '127.0.0.1', port: 8085 },
});
const results = [];
async function expect(id, name, want, fn) {
  try { await fn(); results.push({ id, name, want, ok: want === 'ALLOW', detail: want === 'ALLOW' ? '' : 'the write was allowed' }); }
  catch (e) { results.push({ id, name, want, ok: want === 'DENY', detail: String((e && e.message) || e).slice(0, 100) }); }
}
const as = (uid, email) => env.authenticatedContext(uid, { email, email_verified: true }).firestore();
const SUS = 'uid-suspended';
const OK = 'uid-approved';
const ADM = 'uid-admin';
const S1 = 'suspended-co', S2 = 'approved-co';

await env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  await setDoc(doc(db, 'admins', ADM), { admin: true });
  await setDoc(doc(db, 'companies', S1), { name: 'Suspended Co', badge: 'yellow', approvedUid: SUS });
  await setDoc(doc(db, 'companyOwners', S1), { approvedUid: SUS  });
  await setDoc(doc(db, 'companies', S2), { name: 'Approved Co', badge: 'yellow', approvedUid: OK });
  await setDoc(doc(db, 'companyOwners', S2), { approvedUid: OK  });
  await setDoc(doc(db, 'accounts', SUS), { plan: 'premium', verified: true, suspended: true });
  await setDoc(doc(db, 'accounts', OK), { plan: 'premium', verified: true });
  await setDoc(doc(db, 'companyCards', SUS), { name: 'Suspended Co', claimCompany: S1, contactEmail: 'a@suspended-co.com', claimState: 'approved' });
  await setDoc(doc(db, 'companyCards', OK), { name: 'Approved Co', claimCompany: S2, contactEmail: 'a@approved-co.com', claimState: 'approved' });
  await setDoc(doc(db, 'cvs', 'cv1'), { applicantUid: 'uid-cand', status: 'approved', cvName: 'cv.pdf' });
  await setDoc(doc(db, 'cvs_private', 'cv1'), { applicantUid: 'uid-cand', email: 'c@example.com', phone: '0100' });
  await setDoc(doc(db, 'ads', 'ad-sus'), { ownerUid: SUS, status: 'published', title: 'Old words', day: 'd1', ts: 1 });
});

const prof = { nameEn: 'Suspended Co' };
const contacts = { phone: ['0100'], email: 'a@suspended-co.com' };
const section = { items: ['line one'] };
const sus = () => as(SUS, 'a@suspended-co.com');
const ok = () => as(OK, 'a@approved-co.com');

// the suspended company, on every path the page uses
await expect('SU-1', 'a suspended company cannot save its profile', 'DENY', () => setDoc(doc(sus(), 'companyProfiles', S1), prof, { merge: true }));
await expect('SU-2', 'a suspended company cannot save its contacts', 'DENY', () => setDoc(doc(sus(), 'companyContacts', S1), contacts, { merge: true }));
await expect('SU-3', 'a suspended company cannot save its production page', 'DENY', () => setDoc(doc(sus(), 'companyProduction', S1), section, { merge: true }));
await expect('SU-4', 'a suspended company cannot save its quality page', 'DENY', () => setDoc(doc(sus(), 'companyQuality', S1), section, { merge: true }));
await expect('SU-5', 'a suspended company cannot renew its ad', 'DENY', () => updateDoc(doc(sus(), 'ads', 'ad-sus'), { ts: 2, day: 'd2' }));
await expect('SU-6', 'a suspended company cannot edit the words of its ad', 'DENY', () => updateDoc(doc(sus(), 'ads', 'ad-sus'), { title: 'New words', status: 'pending' }));
await expect('SU-7', 'a suspended company cannot delete its ad', 'DENY', () => updateDoc(doc(sus(), 'ads', 'ad-sus'), { status: 'published' }).then(() => setDoc(doc(sus(), 'ads', 'ad-sus'), {})));
await expect('SU-8', 'a suspended company cannot post a new ad', 'DENY', () => setDoc(doc(sus(), 'ads', 'ad-new'), { ownerUid: SUS, status: 'pending', title: 'x', day: 'd1', ts: 1 }));
await expect('SU-9', 'a suspended gold company reads no CV', 'DENY', () => getDoc(doc(sus(), 'cvs', 'cv1')));
await expect('SU-10', 'a suspended gold company reads no private CV record', 'DENY', () => getDoc(doc(sus(), 'cvs_private', 'cv1')));

// a normal approved company keeps everything
await expect('SU-11', 'an approved company still saves its profile', 'ALLOW', () => setDoc(doc(ok(), 'companyProfiles', S2), prof, { merge: true }));
await expect('SU-12', 'an approved company still saves its contacts', 'ALLOW', () => setDoc(doc(ok(), 'companyContacts', S2), contacts, { merge: true }));
await expect('SU-13', 'an approved company still saves its production page', 'ALLOW', () => setDoc(doc(ok(), 'companyProduction', S2), section, { merge: true }));
await expect('SU-14', 'an approved company still saves its quality page', 'ALLOW', () => setDoc(doc(ok(), 'companyQuality', S2), section, { merge: true }));
await expect('SU-15', 'an approved company still reads the CVs through its gold seal', 'ALLOW', () => getDoc(doc(ok(), 'cvs', 'cv1')));
await expect('SU-16', 'the admin can still write a suspended company page', 'ALLOW', () => setDoc(doc(as(ADM, 'owner@pharmandi.com'), 'companyProfiles', S1), prof, { merge: true }));

const pass = results.filter((r) => r.ok).length;
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'} ${r.id} ${r.name} (want ${r.want})${r.detail ? ' | ' + r.detail : ''}`);
console.log(`\n${pass}/${results.length} passed`);
await env.cleanup();
process.exit(pass === results.length ? 0 : 1);
