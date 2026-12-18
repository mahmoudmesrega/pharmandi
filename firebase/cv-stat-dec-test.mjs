// Finding I of the deep review: the public CV counter could only go up, so a deleted CV left its
// number behind and the page kept counting CVs the site no longer held. This proves the decrement
// path I added and that nothing else can move the counter down.
//   cd firebase && RULES_FILE=firestore.rules firebase emulators:exec --only firestore \
//     --project demo-pharmandi --config firebase.json "node cv-stat-dec-test.mjs"
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { doc, getDoc, setDoc, deleteDoc, writeBatch, increment } from 'firebase/firestore';

const RULES = readFileSync(process.env.RULES_FILE || 'firestore.rules', 'utf8');
const env = await initializeTestEnvironment({ projectId: 'pharmandi-cv-dec', firestore: { rules: RULES, host: '127.0.0.1', port: 8085 } });

let fails = 0;
const ok = (n, c, d = '') => { if (!c) fails++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${d ? '  [' + d + ']' : ''}`); };

// the documents a CV deletion finds in place, written past the rules so the fixture is not the subject
await env.withSecurityRulesDisabled(async (ctx) => {
  const f = ctx.firestore();
  await setDoc(doc(f, 'cvs', 'CV1'), { applicantUid: 'U1', status: 'approved', qual: 'bachelor' });
  await setDoc(doc(f, 'cvs', 'CV2'), { applicantUid: 'OTHER', status: 'approved', qual: 'bachelor' });
  await setDoc(doc(f, 'cv_stats', 'bachelor'), { n: 2 });
  await setDoc(doc(f, 'cv_stats_private', 'bachelor'), { via: 'CV1' });
  await setDoc(doc(f, 'admins', 'adm1'), {});
  await setDoc(doc(f, 'companies', 'acg'), { name: 'ACG', badge: 'yellow', approvedAt: 1 });
  await setDoc(doc(f, 'companyOwners', 'acg'), { approvedUid: 'uid-owner', approvedBy: 'admin' });
});

const db = env.authenticatedContext('U1', { email: 'u1@co.test', email_verified: true }).firestore();
const other = env.authenticatedContext('U2', { email: 'u2@co.test', email_verified: true }).firestore();
const anon = env.unauthenticatedContext().firestore();
const adminOwner = env.authenticatedContext('adm1', { email: 'a@pharmandi.test', email_verified: true }).firestore();

// 1. the owner deletes their CV and lowers the counter in one batch
let b = writeBatch(db);
b.delete(doc(db, 'cvs', 'CV1'));
b.set(doc(db, 'cv_stats', 'bachelor'), { n: increment(-1) }, { merge: true });
b.set(doc(db, 'cv_stats_private', 'bachelor'), { via: 'CV1' }, { merge: true });
try { await b.commit(); ok('deleting your own CV lowers the counter', true); } catch (e) { ok('deleting your own CV lowers the counter', false, String(e.message || e.code).slice(0, 200)); }
const after = await getDoc(doc(anon, 'cv_stats', 'bachelor'));
ok('the counter went from two to one', after.exists() && Number(after.data().n) === 1, after.exists() ? String(after.data().n) : 'missing');

// 2. a decrement with nothing deleted behind it is refused
b = writeBatch(db);
b.set(doc(db, 'cv_stats', 'bachelor'), { n: increment(-1) }, { merge: true });
b.set(doc(db, 'cv_stats_private', 'bachelor'), { via: 'CV-NOT-THERE' }, { merge: true });
try { await b.commit(); ok('a decrement with no deletion behind it is refused', false, 'it was allowed'); } catch (e) { ok('a decrement with no deletion behind it is refused', true); }

// 3. another account cannot lower the counter by deleting a CV that is not theirs
b = writeBatch(other);
b.delete(doc(other, 'cvs', 'CV2'));
b.set(doc(other, 'cv_stats', 'bachelor'), { n: increment(-1) }, { merge: true });
b.set(doc(other, 'cv_stats_private', 'bachelor'), { via: 'CV2' }, { merge: true });
try { await b.commit(); ok('another account cannot lower the counter', false, 'it was allowed'); } catch (e) { ok('another account cannot lower the counter', true); }

// 4. the private half stays unreadable to a visitor
const priv = await getDoc(doc(anon, 'cv_stats_private', 'bachelor')).then(() => 'read').catch(() => 'refused');
ok('the private half stays unreadable', priv === 'refused', priv);

// 5. the owner document: the badge write puts it here, and only the admin can read it
const pubBadge = await getDoc(doc(anon, 'companies', 'acg')).then(d => d.exists() ? JSON.stringify(d.data()) : 'missing').catch(() => 'refused');
ok('a visitor still reads the public badge', pubBadge.indexOf('yellow') > 0, pubBadge.slice(0, 80));
const pubOwner = await getDoc(doc(anon, 'companyOwners', 'acg')).then(() => 'read').catch(() => 'refused');
ok('and cannot read who owns it', pubOwner === 'refused', pubOwner);
const adminRead = await getDoc(doc(adminOwner, 'companyOwners', 'acg')).then(d => d.exists() ? String(d.data().approvedUid) : 'missing').catch(() => 'refused');
ok('the admin reads it', adminRead === 'uid-owner', adminRead);

await env.cleanup();
console.log(fails ? `\n${fails} check(s) failed` : '\nall CV counter checks passed');
process.exit(fails ? 1 : 0);
