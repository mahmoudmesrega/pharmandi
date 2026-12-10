// Does the shipped page's own ad batch still post? This reproduces the exact write the page builds
// (createAd in site/index.html) against the branch rules, path for path and key for key.
// The behaviour suite's ad fixtures still write counters/adDay_<company>_<day>, which the rules
// stopped reading when the counter became counters/adDay_<uid> with {count, dayStart}. That stale
// path makes getAfter() return null and the rule errors, which is what the three PHM-041 failures
// are. This file uses the page's paths instead.
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import {
  doc, setDoc, getDoc, writeBatch, increment, serverTimestamp, Timestamp,
} from 'firebase/firestore';

const env = await initializeTestEnvironment({
  projectId: 'pharmandi-test',
  firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8085 },
});

await env.withSecurityRulesDisabled(async (c) => {
  const d = c.firestore();
  await setDoc(doc(d, 'counters/pendingGlobal'), { count: 0 });
  await setDoc(doc(d, 'users/DAVE'), { name: 'Dave', company: 'Acme' });
});

const dave = env.authenticatedContext('DAVE', { email_verified: true }).firestore();
const anon = env.unauthenticatedContext().firestore();

const now = new Date();
const dayStart = Timestamp.fromMillis(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
const day = now.toISOString().slice(0, 10);

// The page's ad object for a machine listing, plus the five fields createAd adds.
function pageAd(over) {
  return Object.assign({
    kind: 'machine', section: '', cat: 'machine', cond: 'used',
    company: 'Acme', contact: '0100 000 0000', title: 'Tablet press', desc: 'Working press',
    location: 'Cairo', price: 100000, cur: 'EGP', images: [], logo: null, emp: '',
    status: 'pending', owner: '', ownerUid: 'DAVE', companyKey: 'acme', day, dayStart,
    ts: serverTimestamp(),
  }, over || {});
}

// The exact batch createAd commits.
function pageBatch(db, id, ad) {
  const b = writeBatch(db);
  b.set(doc(db, 'ads/' + id), ad);
  b.set(doc(db, 'counters/pendingGlobal'), { count: increment(1), ad: id }, { merge: true });
  b.set(doc(db, 'counters/adDay_DAVE'), { count: 1, dayStart }, { merge: true });
  b.set(doc(db, 'adCounters/' + id), { uid: 'DAVE', day });
  b.set(doc(db, 'counters/lastAd_DAVE'), { ts: serverTimestamp() }, { merge: true });
  b.set(doc(db, 'audit/' + id), {
    actor: 'DAVE', action: 'ad.create', target: id, before: '', after: 'pending', at: serverTimestamp(),
  });
  return b.commit();
}

const results = [];
const t = async (name, p) => {
  try { await p; results.push('PASS ' + name); } catch (e) { results.push('FAIL ' + name + ' :: ' + String(e.message).replace(/\s+/g, ' ').slice(0, 140)); }
};

await t('the page\'s own ad batch posts', assertSucceeds(pageBatch(dave, 'ad1', pageAd())));
await t('the ad is on the server', assertSucceeds(getDoc(doc(dave, 'ads/ad1'))));
await t('a second ad inside 60 s is refused', assertFails(pageBatch(dave, 'ad2', pageAd())));
await t('an ad with an extra key is refused', assertFails(pageBatch(dave, 'ad3', pageAd({ colour: 'blue' }))));
await t('an ad stamped with tomorrow is refused', assertFails(pageBatch(dave, 'ad4', pageAd({ dayStart: Timestamp.fromMillis(dayStart.toMillis() + 86400000) }))));
await t('an anonymous post is refused', assertFails(pageBatch(anon, 'ad5', pageAd({ ownerUid: 'DAVE' }))));

console.log(results.join('\n'));
const failed = results.filter((r) => r.startsWith('FAIL')).length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
await env.cleanup();
process.exit(failed ? 1 : 0);
