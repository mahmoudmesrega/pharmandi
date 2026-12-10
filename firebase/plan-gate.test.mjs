// The plan gate (owner rule, 10 Dec 2026, changed the same day to its current form): Premium and
// Premium Plus both open the CVs by themselves, Basic opens only with his per-company grant, and the
// admin's grant button can move exactly one field.
// Two cases below used to assert the opposite for plain Premium (no grant, no CVs). They were
// rewritten when he changed the rule, and the old assertions are recorded here rather than deleted.
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { doc, setDoc, getDoc, updateDoc } from 'firebase/firestore';

const RULES = readFileSync(process.env.RULES_FILE || 'firestore.rules', 'utf8');
const env = await initializeTestEnvironment({ projectId: 'pharmandi-plangate', firestore: { rules: RULES, host: '127.0.0.1', port: 8085 } });
const DAY = new Date().toISOString().slice(0, 10);
let pass = 0, fail = 0;
function rec(name, ok, err) {
  if (ok) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + ' :: ' + String((err && (err.code || err.message)) || err).slice(0, 140)); }
}
async function allow(name, fn) { try { await fn(); rec(name, true); } catch (e) { rec(name, false, e); } }
async function deny(name, fn) { try { await fn(); rec(name, false, 'it was allowed'); } catch (e) { rec(name, true); } }

const CV = { name: 'Ahmed Samir', city: 'Shebin', gov: 'Menoufia', qual: 'bachelor', qualOther: '', exp: '3',
  role: 'QC', expText: 'x', hasCv: true, cvUrl: '', ts: new Date(), applicantUid: 'cand1', status: 'approved', day: DAY };

await env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  for (const [uid, plan, extra] of [['plus1', 'plus', {}], ['prem1', 'premium', {}], ['prem2', 'premium', { cvGrant: true }], ['basic1', 'basic', {}], ['free1', 'free', {}]]) {
    await setDoc(doc(db, 'accounts', uid), Object.assign({ company: 'Co ' + uid, plan, verified: true }, extra));
  }
  await setDoc(doc(db, 'cvs', 'cv1'), CV);
  await setDoc(doc(db, 'admins', 'admin1'), { note: 'test' });
});

const as = (uid) => env.authenticatedContext(uid, { email: uid + '@x.com', email_verified: true }).firestore();

await allow('Premium Plus opens an approved CV', () => getDoc(doc(as('plus1'), 'cvs', 'cv1')));
await allow('Premium with his grant opens an approved CV', () => getDoc(doc(as('prem2'), 'cvs', 'cv1')));
await allow('Premium opens an approved CV with no grant (was: denied, before the rule changed)', () => getDoc(doc(as('prem1'), 'cvs', 'cv1')));
await allow('and Premium reads the phone and email with it', () => getDoc(doc(as('prem1'), 'cvs_private', 'cv1')));
await deny('Basic cannot open a CV', () => getDoc(doc(as('basic1'), 'cvs', 'cv1')));
await deny('a signed-out visitor cannot open a CV', () => getDoc(doc(env.unauthenticatedContext().firestore(), 'cvs', 'cv1')));


// the admin button: one field, boolean, Premium only
await allow('the admin opens CVs for a Premium company', () => updateDoc(doc(as('admin1'), 'accounts', 'prem1'), { cvGrant: true }));
await deny('the admin cannot move the plan with the same button', () => updateDoc(doc(as('admin1'), 'accounts', 'prem1'), { plan: 'plus' }));
// Changed 10 Dec 2026 on the owner's word ("an admin button so that he can make a company see the
// CVs or not... he checks the company himself"). This case used to assert the opposite - that the
// admin could not grant on a Basic account - because cvGrant only counted on Premium. It now counts
// on any plan, so the grant is allowed and the cases below prove it opens the CVs.
await allow('the admin grants CV access to a Basic account', () => updateDoc(doc(as('admin1'), 'accounts', 'basic1'), { cvGrant: true }));
await allow('a Basic company with his grant opens an approved CV', () => getDoc(doc(as('basic1'), 'cvs', 'cv1')));
await allow('and reads the phone and email with it', () => getDoc(doc(as('basic1'), 'cvs_private', 'cv1')));
await allow('the admin closes it again', () => updateDoc(doc(as('admin1'), 'accounts', 'basic1'), { cvGrant: false }));
await deny('and the same Basic company is refused once it is closed', () => getDoc(doc(as('basic1'), 'cvs', 'cv1')));
await deny('a free account without a grant cannot open a CV', () => getDoc(doc(as('free1'), 'cvs', 'cv1')));
await allow('the admin can grant on a free account too', () => updateDoc(doc(as('admin1'), 'accounts', 'free1'), { cvGrant: true }));
await allow('and that free account then opens the CV', () => getDoc(doc(as('free1'), 'cvs', 'cv1')));
await deny('a non-admin cannot grant CV access', () => updateDoc(doc(as('prem1'), 'accounts', 'prem1'), { cvGrant: true }));

await env.cleanup();
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
