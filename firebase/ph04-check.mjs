// PH-04 check: does a company's own Remove button work against the shipped rules?
// The page's deleteAd() sends one batch: delete ads/<id>, the pendingGlobal decrement when the ad is
// pending, and an audit row with action 'ad.delete'. This runs exactly that, as a non-admin owner.
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { doc, setDoc, writeBatch, deleteDoc, increment, serverTimestamp, Timestamp, collection, getDocs } from 'firebase/firestore';

const RULES = readFileSync(process.env.RULES_FILE || 'firestore.rules', 'utf8');
const env = await initializeTestEnvironment({ projectId: 'pharmandi-ph04', firestore: { rules: RULES, host: '127.0.0.1', port: 8085 } });
const A = 'ownerA';
const DAY = new Date().toISOString().slice(0, 10);

async function seed(id, status, ownerUid) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'ads', id), {
      kind: 'job', section: '', cat: 'production', cond: null, company: 'Acme', contact: 'a@x.com',
      title: 'QC analyst', desc: 'd', location: 'Cairo', price: null, cur: null, images: [], logo: null,
      emp: 'full', status, owner: 'a@x.com', ownerUid, companyKey: 'acme', day: DAY,
      dayStart: new Date(DAY + 'T00:00:00Z'), ts: new Date(),
    });
    await setDoc(doc(db, 'counters', 'pendingGlobal'), { count: 1, ad: id }, { merge: true });
  });
}

// exactly what BE.deleteAd does, with the audit row BE.auditAppend adds
async function pageDelete(db, id, wasPending) {
  const b = writeBatch(db);
  b.delete(doc(db, 'ads', id));
  if (wasPending) b.set(doc(db, 'counters', 'pendingGlobal'), { count: increment(-1), ad: id }, { merge: true });
  const ref = doc(collection(db, 'audit'));
  b.set(ref, {
    actor: 'ownerA', action: 'ad.delete', target: String(id), before: wasPending ? 'pending' : 'published',
    after: 'deleted', at: serverTimestamp(),
  });
  await b.commit();
}

const db = env.authenticatedContext(A, { email: 'a@x.com', email_verified: true }).firestore();

await seed('adPending', 'pending', A);
try { await pageDelete(db, 'adPending', true); console.log('ALLOW  the owner deletes their own PENDING ad with the audit row and the counter decrement'); }
catch (e) { console.log('DENY   the owner deletes their own PENDING ad :: ' + String(e.code || '') + ' ' + String(e.message || e).slice(0, 160)); }

await seed('adPub', 'published', A);
try { await pageDelete(db, 'adPub', false); console.log('ALLOW  the owner deletes their own PUBLISHED ad with the audit row'); }
catch (e) { console.log('DENY   the owner deletes their own PUBLISHED ad :: ' + String(e.code || '') + ' ' + String(e.message || e).slice(0, 160)); }

// the same delete without the audit row, to separate which half the rules object to
await seed('adNoAudit', 'pending', A);
try {
  const b = writeBatch(db);
  b.delete(doc(db, 'ads', 'adNoAudit'));
  b.set(doc(db, 'counters', 'pendingGlobal'), { count: increment(-1), ad: 'adNoAudit' }, { merge: true });
  await b.commit();
  console.log('ALLOW  the same delete with NO audit row');
} catch (e) { console.log('DENY   the same delete with NO audit row :: ' + String(e.message || e).slice(0, 160)); }

await env.cleanup();
