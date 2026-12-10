// Accounts bootstrap (10 Dec 2026): a company creating its profile creates its own accounts row, and
// can only ever create it as a free, unverified account. Everything the plan gate reads must stay
// unwritable by the company itself.
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { doc, setDoc, getDoc } from 'firebase/firestore';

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
const FREE = { plan: 'free', verified: false, company: 'New Pharma Co', created: 1765000000000 };

await env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  await setDoc(doc(db, 'accounts', 'oldprem'), { company: 'Old Prem', plan: 'premium', verified: true });
  await setDoc(doc(db, 'accounts', 'plus1'), { company: 'Co plus', plan: 'plus', verified: true });
  await setDoc(doc(db, 'cvs', 'cv1'), CV);
});

const as = (uid) => env.authenticatedContext(uid, { email: uid + '@x.com', email_verified: true }).firestore();

// the path that ships: sign-up / first profile save creates the row as free and unverified
await allow('a company creates its own row as free and unverified', () => setDoc(doc(as('new1'), 'accounts', 'new1'), FREE));
await allow('the same call with an empty company (sign-up) is allowed', () => setDoc(doc(as('new2'), 'accounts', 'new2'), { plan: 'free', verified: false, company: '', created: 1765000000000 }));
await allow('the company can read back its own new row', () => getDoc(doc(as('new1'), 'accounts', 'new1')));

// the plan and the badge cannot be self-granted
await deny('cannot create itself as plus', () => setDoc(doc(as('new3'), 'accounts', 'new3'), Object.assign({}, FREE, { plan: 'plus' })));
await deny('cannot create itself as premium', () => setDoc(doc(as('new3'), 'accounts', 'new3'), Object.assign({}, FREE, { plan: 'premium' })));
await deny('cannot create itself already verified', () => setDoc(doc(as('new3'), 'accounts', 'new3'), Object.assign({}, FREE, { verified: true })));
await deny('cannot create itself with a cvGrant', () => setDoc(doc(as('new3'), 'accounts', 'new3'), Object.assign({}, FREE, { cvGrant: true })));
await deny('cannot create itself with an unknown field', () => setDoc(doc(as('new3'), 'accounts', 'new3'), Object.assign({}, FREE, { role: 'admin' })));
await deny('cannot create itself with a 121-character company name', () => setDoc(doc(as('new3'), 'accounts', 'new3'), Object.assign({}, FREE, { company: 'x'.repeat(121) })));
await deny('cannot create itself with a non-numeric created', () => setDoc(doc(as('new3'), 'accounts', 'new3'), Object.assign({}, FREE, { created: 'now' })));

// and cannot be used to reach anything that already exists
await deny('cannot create a row for another uid', () => setDoc(doc(as('new4'), 'accounts', 'new5'), FREE));
await deny('a signed-out visitor cannot create a row', () => setDoc(doc(env.unauthenticatedContext().firestore(), 'accounts', 'new6'), FREE));
await deny('cannot overwrite an existing premium row through the create path', () => setDoc(doc(as('oldprem'), 'accounts', 'oldprem'), FREE));
await deny('the row it just created cannot then be moved to plus', () => setDoc(doc(as('new1'), 'accounts', 'new1'), Object.assign({}, FREE, { plan: 'plus' })));

// the CV gate is unchanged by the bootstrap: a free account still sees nothing
await allow('a plus account still opens an approved CV', () => getDoc(doc(as('plus1'), 'cvs', 'cv1')));
await deny('a free account still cannot open a CV', () => getDoc(doc(as('new1'), 'cvs', 'cv1')));
await deny('a free account cannot read the CV private record', () => getDoc(doc(as('new1'), 'cvs_private', 'cv1')));

await env.cleanup();
console.log((fail ? 'FAILED ' : 'OK ') + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
