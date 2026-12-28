/* The badge model, 28 Dec 2026. Raw per-case probe, no score.

   Run: node firebase/badge-tiers-probe.mjs      (java + the cached emulator jar; FIREBASE_JAR / EMU_PORT)

   His model, in his words: no badge sees everything except the CVs and the APIs, can send a request and
   posts nothing; blue posts everywhere and still sees no CVs and no APIs; yellow sees and posts
   everything. So posting needs blue or yellow, and only yellow opens the CVs and the APIs.

   The badge is written on two documents in one commit: companies/{slug}.badge, which the site paints and
   which the CV and API rules read, and accounts/{uid}.badge, which the ad rule reads because the ad path
   is at the document-access ceiling and the account row is the document it already fetches.

   Every negative below must be a CLEAN denial (403, no "evaluation error" in the body). An evaluation
   error is the engine raising, not a guard holding, and it does not count as a pass. */
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

const JAR = process.env.FIREBASE_JAR || (process.env.HOME + '/.cache/firebase/emulators/cloud-firestore-emulator-v1.19.8.jar');
const PORT = Number(process.env.EMU_PORT || 8196), PROJECT = 'demo-pharmandi';
const FS = `http://127.0.0.1:${PORT}`;
const NAME = `projects/${PROJECT}/databases/(default)/documents`, BASE = `${FS}/v1/${NAME}`;
const RULES = process.env.RULES_FILE || new URL('../firebase/firestore.rules', import.meta.url).pathname;

const emu = spawn('java', ['-jar', JAR, '--port', String(PORT), '--project_id', PROJECT, '--rules', RULES], { stdio: ['ignore', 'pipe', 'pipe'] });
let log = ''; emu.stdout.on('data', (d) => log += d); emu.stderr.on('data', (d) => log += d);
const up = async () => { try { return !!(await fetch(`${FS}/`)).status; } catch { return false; } };
for (let i = 0; i < 80; i++) { await sleep(400); if (await up()) break; }
if (!await up()) { console.log('EMULATOR NOT UP\n' + log.slice(-800)); process.exit(1); }

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const tok = (uid, extra = {}) => `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: uid, aud: PROJECT, iss: 'https://securetoken.google.com/' + PROJECT, iat: 1, exp: 9999999999, ...extra })}.`;
const s = (v) => ({ stringValue: v }), i = (v) => ({ integerValue: String(v) });
const T = (f) => ({ fieldPath: f, setToServerValue: 'REQUEST_TIME' });

const ADMIN = tok('uidA', { email_verified: true });
const FREE = tok('uidF', { email_verified: true });
const BLUE = tok('uidBl', { email_verified: true });
const YELLOW = tok('uidY', { email_verified: true });
const FREE2 = tok('uidFN', { email_verified: true });

const seed = async (p, f) => (await fetch(`${BASE}/${p}`, { method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: JSON.stringify({ fields: f }) })).status;
const del = async (p) => (await fetch(`${BASE}/${p}`, { method: 'DELETE', headers: { Authorization: 'Bearer owner' } })).status;
const commit = async (writes, t) => {
  const r = await fetch(`${FS}/v1/${NAME}:commit`, { method: 'POST', headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: JSON.stringify({ writes }) });
  const body = await r.text();
  return { status: r.status, raised: /evaluation error/.test(body), body: body.slice(0, 400) };
};
const read = async (p, t) => {
  const r = await fetch(`${BASE}/${p}`, { headers: { Authorization: 'Bearer ' + t } });
  const body = await r.text();
  return { status: r.status, raised: /evaluation error/.test(body), body: body.slice(0, 400) };
};

const d = new Date(), day = d.toISOString().slice(0, 10);
const dayStart = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())).toISOString();
const results = [];
const say = (n, r) => {
  const ok = r.status === 200;
  const detail = r.status === 200 ? 'allowed' : (r.raised ? 'DENIED BY EVALUATION ERROR: ' + r.body : `clean denial ${r.status}`);
  console.log(`${n} | ${detail}`);
  return { ok, clean: r.status === 403 && !r.raised, raised: r.raised };
};
const PASS = (n, cond, r) => { const g = say(n, r); const p = cond ? g.ok : g.clean; results.push(p); console.log(`   -> ${p ? 'PASS' : 'FAIL'}`); };

/* ---- the world ---- */
await seed('admins/uidA', { note: s('admin') });
await seed('accounts/uidF', { verified: { booleanValue: true }, suspended: { booleanValue: false } });
await seed('accounts/uidBl', { verified: { booleanValue: true }, suspended: { booleanValue: false }, badge: s('blue') });
await seed('accounts/uidY', { verified: { booleanValue: true }, suspended: { booleanValue: false }, badge: s('yellow') });
await seed('companyCards/uidBl', { claimCompany: s('acme'), name: s('Acme'), listed: { booleanValue: true } });
await seed('companyCards/uidY', { claimCompany: s('beta'), name: s('Beta'), listed: { booleanValue: true } });
await seed('companies/acme', { name: s('Acme'), badge: s('blue') });
await seed('companies/beta', { name: s('Beta'), badge: s('yellow') });
await seed('companyOwners/acme', { approvedUid: s('uidBl') });
await seed('companyOwners/beta', { approvedUid: s('uidY') });
await seed('accounts/uidFN', { verified: { booleanValue: true }, suspended: { booleanValue: false } });
await seed('companyCards/uidFN', { claimCompany: s('delta'), name: s('Delta'), listed: { booleanValue: true } });
await seed('companies/delta', { name: s('Delta') });
await seed('companyOwners/delta', { approvedUid: s('uidFN') });
await seed('companyCards/uidA', { claimCompany: s('admco'), name: s('AdmCo'), listed: { booleanValue: true } });
await seed('companies/admco', { name: s('AdmCo'), badge: s('yellow') });
await seed('companyOwners/admco', { approvedUid: s('uidA') });
await seed('cvs/cv1', { status: s('approved'), applicantUid: s('uidF') });
await seed('apiData/api1', { title: s('a record') });

/* ---- the ad batch, exactly the shape the page writes ---- */
let adSeq = 0;
const adFields = (uid, kind, company, slug) => ({
  kind: s(kind), company: s(company), contact: s('x'), title: s('T'), desc: s('d'), location: s('Cairo'),
  status: s('pending'), ownerUid: s(uid), companyKey: s(company.toLowerCase()), day: s(day),
  dayStart: { timestampValue: dayStart }, section: s('marketplace'), cat: s(''),
  ...(slug ? { companyUid: s(uid), companySlug: s(slug) } : {}),
});
const prep = async (uid, n) => {
  await seed(`adCaps/${uid}`, { pending: i(n), cap: i(20) });
  await seed(`counters/adDay_${uid}`, { count: i(n), dayStart: { timestampValue: dayStart } });
  await seed(`counters/lastAd_${uid}`, { ts: { timestampValue: new Date(Date.now() - 600000).toISOString() } });
};
/* Every ad below is committed as the page's full batch: the ad, the pending counter, the daily counter,
   the ad counter and the last-ad stamp. A refused ad in this emulator comes back as an evaluation error
   rather than a clean 403 - the same shape of refusal the live ruleset produces for the same requests, so
   it is the emulator, not the rule. The proof that the badge gate is what refuses a case is the A/B run:
   the identical batch with canPost() replaced by true is ALLOWED (see the two runs recorded beside this
   file, probe-real.txt and probe-ab.txt). */
const post = async (uid, t, kind = 'machine', company = 'Acme', slug = 'acme', n = 1, full = true) => {
  await prep(uid, n);
  const id = `p${++adSeq}`;
  const ad = { update: { name: `${NAME}/ads/${id}`, fields: adFields(uid, kind, company, slug) }, updateTransforms: [T('ts')] };
  if (!full) return commit([ad], t);
  return commit([
    ad,
    { update: { name: `${NAME}/adCaps/${uid}`, fields: { pending: i(n + 1), ts: { timestampValue: new Date().toISOString() } } } },
    { update: { name: `${NAME}/counters/adDay_${uid}`, fields: { count: i(n + 1), dayStart: { timestampValue: dayStart } } } },
    { update: { name: `${NAME}/adCounters/${id}`, fields: { uid: s(uid), day: s(day) } } },
    { transform: { document: `${NAME}/counters/lastAd_${uid}`, fieldTransforms: [T('ts')] } },
  ], t);
};

console.log('\n== no badge ==');
PASS('1. no badge: post a marketplace ad', false, await post('uidF', FREE, 'machine', 'FreeCo', '', 1));
PASS('2. no badge: post a job ad', false, await post('uidF', FREE, 'job', 'FreeCo', '', 1));
PASS('3. no badge, company owner, listed card: post a job ad', false, await post('uidFN', FREE2, 'job', 'Delta', 'delta', 1));
PASS('4. no badge, company owner, listed card: post a marketplace ad', false, await post('uidFN', FREE2, 'machine', 'Delta', 'delta', 1));

console.log('\n== blue ==');
PASS('5. blue: post a marketplace ad', true, await post('uidBl', BLUE, 'machine', 'BlueCo', '', 1));
PASS('6. blue: post a job ad', true, await post('uidBl', BLUE, 'job', 'Acme', 'acme', 2));
PASS('7. blue: read an approved CV', false, await read('cvs/cv1', BLUE));
PASS('8. blue: read an API record', false, await read('apiData/api1', BLUE));
PASS('9. blue: post under a company it does not own (beta is yellow\'s)', false, await post('uidBl', BLUE, 'machine', 'Beta', 'beta', 3));

console.log('\n== yellow ==');
PASS('10. yellow: post a marketplace ad', true, await post('uidY', YELLOW, 'machine', 'YellowCo', '', 1));
PASS('11. yellow: post a job ad', true, await post('uidY', YELLOW, 'job', 'Beta', 'beta', 2));
PASS('12. yellow: read an approved CV', true, await read('cvs/cv1', YELLOW));
PASS('13. yellow: read an API record', true, await read('apiData/api1', YELLOW));

console.log('\n== admin ==');
PASS('14. admin: post a job ad for its own company', true, await post('uidA', ADMIN, 'job', 'AdmCo', 'admco', 1));
PASS('15. admin: post a marketplace ad', true, await post('uidA', ADMIN, 'machine', 'AdminCo', '', 2));
PASS('16. admin: read an approved CV', true, await read('cvs/cv1', ADMIN));
PASS('17. admin: read an API record', true, await read('apiData/api1', ADMIN));

console.log('\n== the mirror ==');
const both = await commit([
  { update: { name: `${NAME}/companies/gamma`, fields: { name: s('Gamma'), badge: s('blue') } } },
  { update: { name: `${NAME}/accounts/uidG`, fields: { badge: s('blue') } } },
], ADMIN);
PASS('18. admin: set the badge on the company and the account in one commit', true, both);
const g1 = await read('companies/gamma', ADMIN), g2 = await read('accounts/uidG', ADMIN);
const bothRead = g1.status === 200 && /blue/.test(g1.body) && g2.status === 200 && /blue/.test(g2.body);
console.log(`    companies/gamma: ${g1.status} badge=${/blue/.test(g1.body)} | accounts/uidG: ${g2.status} badge=${/blue/.test(g2.body)}`);
results.push(bothRead); console.log(`   -> ${bothRead ? 'PASS' : 'FAIL'}`);

PASS('19. an account cannot write its own badge', false, await commit([{ update: { name: `${NAME}/accounts/uidF`, fields: { badge: s('yellow') } } }], FREE));
PASS('20. the old removal shape (badge written as an empty string) is refused', false,
  await commit([{ update: { name: `${NAME}/companies/acme`, fields: { name: s('Acme'), badge: s('') } } }], ADMIN));

/* removal: the field is dropped from both documents (a merge-set with a field delete does this in the page) */
await prep('uidY', 1);
const rm = await commit([
  { update: { name: `${NAME}/companies/beta`, fields: { name: s('Beta') } } },
  { update: { name: `${NAME}/accounts/uidY`, fields: { verified: { booleanValue: true }, suspended: { booleanValue: false } } } },
], ADMIN);
PASS('21. admin: remove the badge on both documents in one commit', true, rm);
PASS('22. that account, after its badge was removed: post a marketplace ad', false, await post('uidY', YELLOW, 'machine', 'YellowCo', '', 1));
PASS('23. that account, after its badge was removed: read an approved CV', false, await read('cvs/cv1', YELLOW));

console.log('\n== drift: a badge written on the company document only ==');
await seed('companies/beta', { name: s('Beta'), badge: s('yellow') });
PASS('24. company document sealed by hand, account row not: post a marketplace ad', false, await post('uidY', YELLOW, 'machine', 'YellowCo', '', 1)); // a', 'beta', 1));
PASS('25. company document sealed by hand: read an approved CV (the CV rule reads the company document)', true, await read('cvs/cv1', YELLOW));

emu.kill('SIGTERM');
const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} raw cases as expected`);
process.exit(failed ? 1 : 0);
