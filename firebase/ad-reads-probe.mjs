/* NEW-14, the full probe for the ad create path (28 Dec 2026).
   Run: node firebase/ad-reads-probe.mjs        (java + the cached emulator jar; FIREBASE_JAR / EMU_PORT)

   Cases, all against the committed firestore.rules in the emulator, synthetic records only:
   1. a company-bound ad with the counters already present is accepted   (the NEW-14 failure today)
   2. a second ad after it is accepted                                    (two in a row)
   3. an ad past the daily cap is refused by the cap, not by an evaluation error
   4. a counter write naming none of the four counter documents is refused
   5. a non-owner posting is refused
   6. a suspended account is refused
   7. an approved owner posting an ad that names a different company is refused
   8. both counter shapes are accepted: the old three-document shape and the merged one

   It prints PASS/FAIL per case and exits non-zero on any failure, so it can be the proof the fix ships with. */
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

const JAR = process.env.FIREBASE_JAR || (process.env.HOME + '/.cache/firebase/emulators/cloud-firestore-emulator-v1.19.8.jar');
const PORT = Number(process.env.EMU_PORT || 8195), PROJECT = 'demo-pharmandi';
const FS = `http://127.0.0.1:${PORT}`;
const NAME = `projects/${PROJECT}/databases/(default)/documents`, BASE = `${FS}/v1/${NAME}`;
const RULES = new URL('../firebase/firestore.rules', import.meta.url).pathname;

const emu = spawn('java', ['-jar', JAR, '--port', String(PORT), '--project_id', PROJECT, '--rules', RULES], { stdio: ['ignore', 'pipe', 'pipe'] });
let log = ''; emu.stdout.on('data', (d) => log += d); emu.stderr.on('data', (d) => log += d);
const up = async () => { try { return !!(await fetch(`${FS}/`)).status; } catch { return false; } };
for (let i = 0; i < 80; i++) { await sleep(400); if (await up()) break; }
if (!await up()) { console.log('EMULATOR NOT UP\n' + log.slice(-600)); process.exit(1); }

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const tok = (uid, extra = {}) => `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: uid, aud: PROJECT, iss: 'https://securetoken.google.com/' + PROJECT, iat: 1, exp: 9999999999, ...extra })}.`;
const OWNER = tok('uidC', { email_verified: true });
const OTHER = tok('uidB', { email_verified: true });
const SUSP = tok('uidS', { email_verified: true });
const s = (v) => ({ stringValue: v }), i = (v) => ({ integerValue: String(v) });
const T = (f) => ({ fieldPath: f, setToServerValue: 'REQUEST_TIME' });
const seed = async (p, f) => (await fetch(`${BASE}/${p}`, { method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: JSON.stringify({ fields: f }) })).status;
const commit = async (writes, t) => { const r = await fetch(`${FS}/v1/${NAME}:commit`, { method: 'POST', headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: JSON.stringify({ writes }) }); const body = await r.text(); return { status: r.status, raised: /evaluation error/.test(body) }; };

const d = new Date(), day = d.toISOString().slice(0, 10);
const dayStart = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())).toISOString();
const results = [];
const check = (n, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'} ${n}${detail ? ' | ' + detail : ''}`); };
/* 28 Dec 2026, the auditor's correction: a refusal that arrives as an evaluation error is not a guard
   holding, it is the engine raising. Every negative below must therefore be a CLEAN denial - 403 with no
   "evaluation error" in the body - or it does not count as a pass. */
const deniedCleanly = (r) => r.status === 403 && !r.raised;

await seed('accounts/uidC', { verified: { booleanValue: true }, suspended: { booleanValue: false } });
await seed('accounts/uidB', { verified: { booleanValue: true }, suspended: { booleanValue: false } });
await seed('accounts/uidS', { verified: { booleanValue: true }, suspended: { booleanValue: true } });
await seed('companyCards/uidC', { claimCompany: s('acme'), name: s('Acme') });
await seed('companies/acme', { badge: s('yellow'), sealUntil: i(0) });
await seed('companies/beta', { badge: s('yellow'), sealUntil: i(0) });
await seed('companyOwners/acme', { approvedUid: s('uidC') });
await seed('companyCards/uidS', { claimCompany: s('acme'), name: s('Acme') });

const adFields = (uid, company = 'Acme', slug = 'acme') => ({
  kind: s('machine'), company: s(company), contact: s('x'), title: s('T'), desc: s('d'), location: s('Cairo'),
  status: s('pending'), ownerUid: s(uid), companyKey: s(company.toLowerCase()), day: s(day),
  dayStart: { timestampValue: dayStart }, section: s('marketplace'), cat: s(''),
  ...(uid === 'uidC' ? { companyUid: s(uid), companySlug: s(slug) } : {}),
});
const adWrite = (id, uid, company, slug) => ({ update: { name: `${NAME}/ads/${id}`, fields: adFields(uid, company, slug) }, updateTransforms: [T('ts')] });
const capsWrite = (id, pending) => ({ update: { name: `${NAME}/adCaps/uidC`, fields: { ad: s(id), ts: { timestampValue: new Date().toISOString() }, pending: i(pending) } } });
const dayWrite = (n) => ({ update: { name: `${NAME}/counters/adDay_uidC`, fields: { count: i(n), dayStart: { timestampValue: dayStart } } } });
const adcWrite = (id, uid = 'uidC') => ({ update: { name: `${NAME}/adCounters/${id}`, fields: { uid: s(uid), day: s(day) } } });
const lastWrite = () => ({ transform: { document: `${NAME}/counters/lastAd_uidC`, fieldTransforms: [T('ts')] } });

// state after one ad, so the next ad meets existing counters
await seed('adCaps/uidC', { pending: i(1), cap: i(20), ad: s('seed1') });
await seed('counters/adDay_uidC', { count: i(1), dayStart: { timestampValue: dayStart } });
await seed('counters/lastAd_uidC', { ts: { timestampValue: new Date(Date.now() - 300000).toISOString() } });

const c1 = await commit([adWrite('n1', 'uidC'), capsWrite('n1', 2), dayWrite(2), adcWrite('n1'), lastWrite()], OWNER);
check('a company-bound ad with the counters present is accepted', c1.status === 200, `status ${c1.status}${c1.raised ? ' (evaluation error)' : ''}`);

const c2 = await commit([adWrite('n2', 'uidC'), capsWrite('n2', 3), dayWrite(3), adcWrite('n2'), lastWrite()], OWNER);
check('a second ad straight after it is accepted', c2.status === 200, `status ${c2.status}${c2.raised ? ' (evaluation error)' : ''}`);

const c3 = await commit([adWrite('n3', 'uidC'), capsWrite('n3', 4), dayWrite(6), adcWrite('n3'), lastWrite()], OWNER);
check('a sixth ad of the day is refused by the cap, not by an evaluation error', c3.status === 403 && !c3.raised, `status ${c3.status}${c3.raised ? ' (evaluation error)' : ' (clean denial)'}`);

const c4 = await commit([{ update: { name: `${NAME}/counters/notACounter_uidC`, fields: { count: i(1) } } }], OWNER);
check('a counter write naming none of the four documents is refused', deniedCleanly(c4), `status ${c4.status}${c4.raised ? ' (evaluation error)' : ' (clean denial)'}`);

const c5 = await commit([adWrite('n5', 'uidB', 'Acme', 'acme'), adcWrite('n5', 'uidB')], OTHER);
check('a non-owner posting is refused', deniedCleanly(c5), `status ${c5.status}${c5.raised ? ' (evaluation error)' : ' (clean denial)'}`);

const c6 = await commit([adWrite('n6', 'uidS', 'Acme', 'acme'), adcWrite('n6', 'uidS')], SUSP);
check('a suspended account is refused', deniedCleanly(c6), `status ${c6.status}${c6.raised ? ' (evaluation error)' : ' (clean denial)'}`);

const c7 = await commit([adWrite('n7', 'uidC', 'Beta', 'beta'), capsWrite('n7', 4), dayWrite(3), adcWrite('n7'), lastWrite()], OWNER);
check('an owner posting under another company name is refused', deniedCleanly(c7), `status ${c7.status}${c7.raised ? ' (evaluation error)' : ' (clean denial)'}`);

// The transition: the page that is live today writes adCaps as {pending, ts} with no `ad` field.
await seed('accounts/uidT', { verified: { booleanValue: true }, suspended: { booleanValue: false } });
await seed('companyCards/uidT', { claimCompany: s('acme'), name: s('Acme'), listed: { booleanValue: true } });
await seed('companies/acme', { badge: s('yellow'), sealUntil: i(0) });
await seed('companyOwners/acme', { approvedUid: s('uidT') });
const T2 = tok('uidT', { email_verified: true });
const oldShapeCreate = await commit([
  adWrite('t1', 'uidT', 'Acme', 'acme'),
  { update: { name: `${NAME}/adCaps/uidT`, fields: { pending: i(1), ts: { timestampValue: new Date().toISOString() } } } },
  { update: { name: `${NAME}/counters/adDay_uidT`, fields: { count: i(1), dayStart: { timestampValue: dayStart } } } },
  adcWrite('t1', 'uidT'),
  { transform: { document: `${NAME}/counters/lastAd_uidT`, fieldTransforms: [T('ts')] } },
], T2);
check('the old page\'s counter shape (no `ad` field) is accepted', oldShapeCreate.status === 200, `status ${oldShapeCreate.status}${oldShapeCreate.raised ? ' (evaluation error)' : ''}`);

const oldShapeInc = await commit([
  adWrite('t2', 'uidT', 'Acme', 'acme'),
  { update: { name: `${NAME}/adCaps/uidT`, fields: { pending: i(2), ts: { timestampValue: new Date().toISOString() } } } },
  { update: { name: `${NAME}/counters/adDay_uidT`, fields: { count: i(2), dayStart: { timestampValue: dayStart } } } },
  adcWrite('t2', 'uidT'),
  { transform: { document: `${NAME}/counters/lastAd_uidT`, fieldTransforms: [T('ts')] } },
], T2);
check('the old page\'s increment on an existing counter is accepted', oldShapeInc.status === 200, `status ${oldShapeInc.status}${oldShapeInc.raised ? ' (evaluation error)' : ''}`);

const freeReset = await commit([
  { update: { name: `${NAME}/adCaps/uidT`, fields: { pending: i(0), ts: { timestampValue: new Date().toISOString() } } } },
], T2);
check('a decrement with no ad named is still refused', deniedCleanly(freeReset), `status ${freeReset.status}${freeReset.raised ? ' (evaluation error)' : ' (clean denial)'}`);

emu.kill('SIGTERM');
const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} cases pass`);
process.exit(failed ? 1 : 0);
