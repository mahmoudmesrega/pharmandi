// PH-13 repro: the page's own reads after a reload, in the order onBeAuth makes them.
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { doc, getDoc, setDoc, collection, getDocs, query, where } from 'firebase/firestore';

const RULES = readFileSync(process.env.RULES_FILE || 'firestore.rules', 'utf8');
const env = await initializeTestEnvironment({ projectId: 'pharmandi-ph13', firestore: { rules: RULES, host: '127.0.0.1', port: 8085 } });
const A = 'userA';
const DAY = new Date().toISOString().slice(0, 10);

await env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  await setDoc(doc(db, 'users', A), { name: 'A', email: 'a@x.com', phone: '', company: 'Acme', created: Date.now() });
  await setDoc(doc(db, 'users', A, 'data', 'lists'), { fav: [], cart: [] });
  await setDoc(doc(db, 'ads', 'adPending'), {
    kind: 'job', section: '', cat: 'production', cond: null, company: 'Acme', contact: 'a@x.com',
    title: 'QC analyst', desc: 'd', location: 'Cairo', price: null, cur: null, images: [],
    logo: null, emp: 'full', status: 'pending', owner: 'a@x.com', ownerUid: A, companyKey: 'acme',
    day: DAY, dayStart: new Date(DAY + 'T00:00:00Z'), ts: new Date(),
  });
  await setDoc(doc(db, 'ads', 'adPub'), {
    kind: 'job', section: '', cat: 'production', cond: null, company: 'Other', contact: 'o@x.com',
    title: 'Other job', desc: 'd', location: 'Cairo', price: null, cur: null, images: [],
    logo: null, emp: 'full', status: 'published', owner: 'o@x.com', ownerUid: 'userB', companyKey: 'other',
    day: DAY, dayStart: new Date(DAY + 'T00:00:00Z'), ts: new Date(),
  });
});

const db = env.authenticatedContext(A, { email: 'a@x.com', email_verified: true }).firestore();
const steps = [
  ['getProfile users/A', () => getDoc(doc(db, 'users', A))],
  ['getLists users/A/data/lists', () => getDoc(doc(db, 'users', A, 'data', 'lists'))],
  ['listMine requests', () => getDocs(query(collection(db, 'requests'), where('requesterUid', '==', A)))],
  ['listMine applications', () => getDocs(query(collection(db, 'applications'), where('applicantUid', '==', A)))],
  ['isAdmin admins/A', () => getDoc(doc(db, 'admins', A))],
  ['myCompany accounts/A', () => getDoc(doc(db, 'accounts', A))],
  ['ads published', () => getDocs(query(collection(db, 'ads'), where('status', '==', 'published')))],
  ['ads own (pending included)', () => getDocs(query(collection(db, 'ads'), where('ownerUid', '==', A)))],
];
for (const [name, fn] of steps) {
  try {
    const r = await fn();
    const n = r.docs ? r.docs.length : (r.exists() ? 1 : 0);
    const ids = r.docs ? r.docs.map((d) => d.id).join(',') : (r.exists() ? 'exists' : 'missing');
    console.log(`OK   ${name} -> ${n} ${ids}`);
  } catch (e) {
    console.log(`DENY ${name} -> ${String(e.code || '')} ${String(e.message || e).slice(0, 200)}`);
  }
}
await env.cleanup();
