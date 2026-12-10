// PH-04, permanent: a company can take down its own ad, with the audit row the page sends.
//
// The claim this settles: "the Remove button fails because the audit row in the same batch is refused
// to a non-admin". It is refused for the admin action list, but the rules carry a branch for the
// poster's own delete. These three cases run the exact batch BE.deleteAd builds, as a non-admin owner,
// against the rules file under test:
//
//   cd firebase && RULES_FILE=firestore.rules node ph04-own-delete.test.mjs
//
// The emulator has to be running (see run_suites.sh). Every document here is synthetic.
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { doc, setDoc, writeBatch, increment, serverTimestamp, collection } from 'firebase/firestore';

const RULES = readFileSync(process.env.RULES_FILE || 'firestore.rules', 'utf8');
const env = await initializeTestEnvironment({ projectId: 'pharmandi-ph04', firestore: { rules: RULES, host: '127.0.0.1', port: 8085 } });
const A = 'ownerA';
const DAY = new Date().toISOString().slice(0, 10);
let pass = 0;
let fail = 0;

async function seed(id, status) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'ads', id), {
      kind: 'job', section: '', cat: 'production', cond: null, company: 'Acme', contact: 'a@x.com',
      title: 'QC analyst', desc: 'd', location: 'Cairo', price: null, cur: null, images: [], logo: null,
      emp: 'full', status, owner: 'a@x.com', ownerUid: A, companyKey: 'acme', day: DAY,
      dayStart: new Date(DAY + 'T00:00:00Z'), ts: new Date(),
    });
    await setDoc(doc(db, 'counters', 'pendingGlobal'), { count: 1, ad: id }, { merge: true });
  });
}

// exactly BE.deleteAd: read the ad, delete it, decrement when it was pending, append the audit row
async function pageDelete(db, id, wasPending, withAudit = true) {
  const b = writeBatch(db);
  b.delete(doc(db, 'ads', id));
  if (wasPending) b.set(doc(db, 'counters', 'pendingGlobal'), { count: increment(-1), ad: id }, { merge: true });
  if (withAudit) {
    b.set(doc(collection(db, 'audit')), {
      actor: A, action: 'ad.delete', target: String(id),
      before: wasPending ? 'pending' : 'published', after: 'deleted', at: serverTimestamp(),
    });
  }
  await b.commit();
}

function record(name, ok, err) {
  if (ok) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + ' :: ' + String((err && (err.code || err.message)) || err).slice(0, 140)); }
}

const db = env.authenticatedContext(A, { email: 'a@x.com', email_verified: true }).firestore();

await seed('adPending', 'pending');
try { await pageDelete(db, 'adPending', true); record('PH-04 an owner deletes their own PENDING ad with the audit row and the counter decrement', true); }
catch (e) { record('PH-04 an owner deletes their own PENDING ad with the audit row and the counter decrement', false, e); }

await seed('adPub', 'published');
try { await pageDelete(db, 'adPub', false); record('PH-04 an owner deletes their own PUBLISHED ad with the audit row', true); }
catch (e) { record('PH-04 an owner deletes their own PUBLISHED ad with the audit row', false, e); }

await seed('adNoAudit', 'pending');
try { await pageDelete(db, 'adNoAudit', true, false); record('PH-04 the same delete with no audit row is allowed too, so the row is not what decides it', true); }
catch (e) { record('PH-04 the same delete with no audit row is allowed too, so the row is not what decides it', false, e); }

// the negative that keeps the branch honest: a stranger cannot delete somebody else's ad, with or
// without a row that claims otherwise
await seed('adOther', 'pending');
await env.withSecurityRulesDisabled(async (ctx) => {
  const d = ctx.firestore();
  await setDoc(doc(d, 'ads', 'adOther'), { ownerUid: 'someoneElse' }, { merge: true });
});
const stranger = env.authenticatedContext('stranger', { email: 's@x.com', email_verified: true }).firestore();
try { await pageDelete(stranger, 'adOther', true); record('PH-04 a stranger cannot delete an ad they do not own', false, 'it was allowed'); }
catch (e) { record('PH-04 a stranger cannot delete an ad they do not own', true, e); }

await env.cleanup();
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
