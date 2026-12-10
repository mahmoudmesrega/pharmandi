// Verify action (10 Dec 2026): the admin marks an account verified or unverified, that one boolean
// and nothing else. A company can never verify itself, and the plan cannot ride along.
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { doc, setDoc, updateDoc } from 'firebase/firestore';

const RULES = readFileSync(process.env.RULES_FILE || 'firestore.rules', 'utf8');
const env = await initializeTestEnvironment({ projectId: 'pharmandi-plangate', firestore: { rules: RULES, host: '127.0.0.1', port: 8085 } });
let pass = 0, fail = 0;
function rec(name, ok, err) {
  if (ok) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + ' :: ' + String((err && (err.code || err.message)) || err).slice(0, 140)); }
}
async function allow(name, fn) { try { await fn(); rec(name, true); } catch (e) { rec(name, false, e); } }
async function deny(name, fn) { try { await fn(); rec(name, false, 'it was allowed'); } catch (e) { rec(name, true); } }

await env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  await setDoc(doc(db, 'accounts', 'co1'), { company: 'Co one', plan: 'free', verified: false, created: 1765000000000 });
  await setDoc(doc(db, 'accounts', 'co2'), { company: 'Co two', plan: 'premium', verified: true, created: 1765000000000 });
  await setDoc(doc(db, 'accounts', 'co3'), { company: 'Co three', plan: 'free', verified: false, created: 1765000000000 });
  await setDoc(doc(db, 'admins', 'admin1'), { note: 'test' });
});
const as = (uid) => env.authenticatedContext(uid, { email: uid + '@x.com', email_verified: true }).firestore();

await allow('the admin verifies a company', () => updateDoc(doc(as('admin1'), 'accounts', 'co1'), { verified: true }));
await allow('the admin un-verifies a company', () => updateDoc(doc(as('admin1'), 'accounts', 'co2'), { verified: false }));
await deny('the admin cannot verify and change the plan in one call', () => updateDoc(doc(as('admin1'), 'accounts', 'co1'), { verified: false, plan: 'plus' }));
await deny('the admin cannot verify and grant CVs in one call', () => updateDoc(doc(as('admin1'), 'accounts', 'co3'), { verified: true, cvGrant: true }));
await deny('the admin cannot set verification to a string', () => updateDoc(doc(as('admin1'), 'accounts', 'co1'), { verified: 'yes' }));
await deny('the admin cannot touch a company profile field', () => updateDoc(doc(as('admin1'), 'accounts', 'co1'), { company: 'Renamed' }));
await deny('a company cannot verify itself', () => updateDoc(doc(as('co1'), 'accounts', 'co1'), { verified: true }));
await deny('a company cannot verify another company', () => updateDoc(doc(as('co1'), 'accounts', 'co2'), { verified: true }));
await deny('a signed-out visitor cannot verify anyone', () => updateDoc(doc(env.unauthenticatedContext().firestore(), 'accounts', 'co1'), { verified: true }));

await env.cleanup();
console.log((fail ? 'FAILED ' : 'OK ') + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
