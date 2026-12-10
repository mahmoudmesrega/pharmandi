// Public company cards (10 Dec 2026): anyone may read the display copy, a company may keep its own
// card's text current, and only the admin can set the plan badge. The CV flag and the verification
// state must never be writable here.
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { doc, setDoc, getDoc, updateDoc, deleteDoc } from 'firebase/firestore';

const RULES = readFileSync(process.env.RULES_FILE || 'firestore.rules', 'utf8');
const env = await initializeTestEnvironment({ projectId: 'pharmandi-plangate', firestore: { rules: RULES, host: '127.0.0.1', port: 8085 } });
let pass = 0, fail = 0;
function rec(n, ok, e) { if (ok) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + ' :: ' + String((e && (e.code || e.message)) || e).slice(0, 140)); } }
async function allow(n, f) { try { await f(); rec(n, true); } catch (e) { rec(n, false, e); } }
async function deny(n, f) { try { await f(); rec(n, false, 'it was allowed'); } catch (e) { rec(n, true); } }

const CARD = { name: 'Nile Pharma', country: 'Egypt', city: 'Cairo', ts: 1765000000000 };
// Start from an empty project: a second run against a warm emulator would otherwise hit documents the
// first run left behind and read a create as an update.
await env.clearFirestore();
await env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  await setDoc(doc(db, 'companyCards', 'co1'), CARD);
  await setDoc(doc(db, 'admins', 'admin1'), { note: 'test' });
});
const as = (uid) => env.authenticatedContext(uid, { email: uid + '@x.com', email_verified: true }).firestore();

await allow('a signed-out visitor reads a card', () => getDoc(doc(env.unauthenticatedContext().firestore(), 'companyCards', 'co1')));
await allow('a company creates its own card', () => setDoc(doc(as('co2'), 'companyCards', 'co2'), { name: 'Delta Labs', country: 'Egypt', city: 'Giza', ts: 1765000000000 }));
await allow('a company updates its own card text', () => updateDoc(doc(as('co1'), 'companyCards', 'co1'), { city: 'Alexandria' }));
await deny('a company cannot create its card with a plan', () => setDoc(doc(as('co3'), 'companyCards', 'co3'), { name: 'X', country: 'Egypt', city: 'Cairo', ts: 1765000000000, plan: 'plus' }));
await deny('a company cannot set its own plan later', () => updateDoc(doc(as('co1'), 'companyCards', 'co1'), { plan: 'plus' }));
await deny('a company cannot create a card for another uid', () => setDoc(doc(as('co2'), 'companyCards', 'co9'), CARD));
await deny('a company cannot put a cv flag on its card', () => updateDoc(doc(as('co1'), 'companyCards', 'co1'), { cvGrant: true }));
await allow('the admin sets the plan badge', () => updateDoc(doc(as('admin1'), 'companyCards', 'co1'), { plan: 'premium' }));
await deny('the admin cannot set an invented plan', () => updateDoc(doc(as('admin1'), 'companyCards', 'co1'), { plan: 'gold' }));
await deny('the admin cannot rename a company through the plan rule', () => updateDoc(doc(as('admin1'), 'companyCards', 'co1'), { plan: 'plus', name: 'Renamed' }));
await deny('a company cannot delete its card', () => deleteDoc(doc(as('co1'), 'companyCards', 'co1')));
await allow('the admin can delete a card', () => deleteDoc(doc(as('admin1'), 'companyCards', 'co2')));

// Owner 10 Dec 2026: the card carries the company's own logo and website. Both are optional, both
// are open to any registered company whatever its plan, and both are constrained so a card can never
// be pointed at an arbitrary address or a script URL.
const LOGO = 'https://pharmandi-upload.pharmandi9.workers.dev/file/logo/2026/12/abc.png';
const SITE = 'https://example.com';
await allow('a company creates its card with a logo and a website', () => setDoc(doc(as('co4'), 'companyCards', 'co4'), { name: 'Sinai Labs', country: 'Egypt', city: 'Ismailia', ts: 1765000000000, logoUrl: LOGO, siteUrl: SITE }));
await allow('a company keeps its own logo and website current', () => updateDoc(doc(as('co4'), 'companyCards', 'co4'), { logoUrl: LOGO, siteUrl: 'https://sinai.example.org/about' }));
await deny('a logo on any other host is refused', () => updateDoc(doc(as('co4'), 'companyCards', 'co4'), { logoUrl: 'https://evil.example/logo.png' }));
await deny('a logo served over plain http is refused', () => updateDoc(doc(as('co4'), 'companyCards', 'co4'), { logoUrl: 'http://pharmandi-upload.pharmandi9.workers.dev/file/logo/2026/12/abc.png' }));
await deny('a website over plain http is refused', () => updateDoc(doc(as('co4'), 'companyCards', 'co4'), { siteUrl: 'http://example.com' }));
await deny('a javascript: address is refused as a website', () => updateDoc(doc(as('co4'), 'companyCards', 'co4'), { siteUrl: 'javascript:alert(1)' }));
await deny('a website longer than 200 characters is refused', () => updateDoc(doc(as('co4'), 'companyCards', 'co4'), { siteUrl: 'https://example.com/' + 'a'.repeat(220) }));
await deny('a logo longer than 300 characters is refused', () => updateDoc(doc(as('co4'), 'companyCards', 'co4'), { logoUrl: LOGO + 'a'.repeat(320) }));
// A different logo address than the one already stored, so the change really does touch logoUrl and
// the plan rule has to refuse it (writing the same value again is not a changed key).
await deny('the admin cannot write a logo through the plan rule', () => updateDoc(doc(as('admin1'), 'companyCards', 'co4'), { plan: 'premium', logoUrl: 'https://pharmandi-upload.pharmandi9.workers.dev/file/logo/2026/12/def.png' }));
await allow('a visitor reads the logo and website on the card', async () => {
  const d = await getDoc(doc(env.unauthenticatedContext().firestore(), 'companyCards', 'co4'));
  if (!d.exists() || !d.data().siteUrl || !d.data().logoUrl) throw new Error('missing fields');
});

await env.cleanup();
console.log((fail ? 'FAILED ' : 'OK ') + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
