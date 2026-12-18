// 17 Dec 2026, the owner's rule: a free mailbox can never open a claim, and the control is the rules
// file, not the page. This suite bypasses the page entirely: it writes the claim document straight to
// Firestore as the signed-in account, which is exactly what the page does and what a caller who skips
// the page does too.
//
//   cd firebase && RULES_FILE=../firebase/firestore.rules \
//     /tmp/emu/node_modules/.bin/firebase emulators:exec --only firestore --project demo-pharmandi \
//     --config firebase.json "node claim-free-domain-test.mjs"
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { doc, setDoc, writeBatch, Timestamp } from 'firebase/firestore';

const RULES = readFileSync(process.env.RULES_FILE || 'firestore.rules', 'utf8');
const env = await initializeTestEnvironment({
  projectId: 'pharmandi-claim-freedomain',
  firestore: { rules: RULES, host: '127.0.0.1', port: 8085 },
});

const results = [];
async function expect(id, name, want, fn) {
  try {
    await fn();
    results.push({ id, name, want, ok: want === 'ALLOW', detail: want === 'ALLOW' ? '' : 'the write was allowed' });
  } catch (e) {
    results.push({ id, name, want, ok: want === 'DENY', detail: String((e && e.message) || e).slice(0, 120) });
  }
}
const as = (uid, email) => env.authenticatedContext(uid, { email, email_verified: true }).firestore();
const SLUG = 'adwia-pharmaceuticals';
const claim = (email, extra = {}) => ({
  name: 'Sam Claimant', claimCompany: SLUG, contactEmail: email, claimState: 'pending', ts: 1, ...extra,
});

await env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  await setDoc(doc(db, 'admins', 'uid-owner-admin'), { admin: true });
  await setDoc(doc(db, 'companyCards', 'uid-existing-gmail'), { name: 'Old Card', ts: 1 });
});

// 1. a free address cannot create a claim
await expect('FD-1', 'a gmail account creating a claim is refused by the rules', 'DENY',
  () => setDoc(doc(as('uid-gmail-1', 'sam.claimant@gmail.com'), 'companyCards', 'uid-gmail-1'), claim('sam.claimant@gmail.com')));
// 2. the same for a second free provider
await expect('FD-2', 'a yahoo account creating a claim is refused by the rules', 'DENY',
  () => setDoc(doc(as('uid-yahoo', 'sam@yahoo.com'), 'companyCards', 'uid-yahoo'), claim('sam@yahoo.com')));
await expect('FD-3', 'an outlook account creating a claim is refused by the rules', 'DENY',
  () => setDoc(doc(as('uid-outlook', 'sam@outlook.com'), 'companyCards', 'uid-outlook'), claim('sam@outlook.com')));
// 3. and cannot add a claim to a card that already exists
await expect('FD-4', 'a gmail account adding a claim to an existing card is refused', 'DENY',
  () => setDoc(doc(as('uid-existing-gmail', 'sam@gmail.com'), 'companyCards', 'uid-existing-gmail'), claim('sam@gmail.com'), { merge: true }));
// 4. a work address still claims
// 18 Dec 2026: a claim now costs one unit of the daily counter and stamps its window, so a normal claim
// writes the counter in the same batch, exactly as the page does. The domain rule is what this case is
// about; the cap has its own suite.
await expect('FD-5', 'a work address creating a claim is allowed', 'ALLOW',
  async () => {
    const db5 = as('uid-work', 'sam@distributor-pharma.com');
    const ms = Date.now() - (Date.now() % 86400000);
    const b = writeBatch(db5);
    b.set(doc(db5, 'counters', 'claimDay_uid-work'), { count: 1, dayStart: Timestamp.fromMillis(ms) }, { merge: true });
    b.set(doc(db5, 'companyCards', 'uid-work'), { ...claim('sam@distributor-pharma.com'), dayStart: Timestamp.fromMillis(ms) });
    await b.commit();
  });
// 5. a card that is not a claim is still writable from a free address
await expect('FD-6', 'a gmail account writing a card with no claim is still allowed', 'ALLOW',
  () => setDoc(doc(as('uid-gmail-2', 'someone@gmail.com'), 'companyCards', 'uid-gmail-2'), { name: 'Plain Card', ts: 2 }));
// 6. a work address cannot smuggle a free one in as the contact
await expect('FD-7', 'a work account writing a gmail contactEmail is refused', 'DENY',
  () => setDoc(doc(as('uid-work-2', 'sam@distributor-pharma.com'), 'companyCards', 'uid-work-2'), claim('other@gmail.com')));
// 7. the admin approval path is untouched
await expect('FD-8', 'the admin can still approve a claim', 'ALLOW',
  () => setDoc(doc(as('uid-owner-admin', 'owner@pharmandi.com'), 'companyCards', 'uid-work'), { claimState: 'approved' }, { merge: true }));

const pass = results.filter((r) => r.ok).length;
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'} ${r.id} ${r.name} (want ${r.want})${r.detail ? ' | ' + r.detail : ''}`);
console.log(`\n${pass}/${results.length} passed`);
await env.cleanup();
process.exit(pass === results.length ? 0 : 1);
