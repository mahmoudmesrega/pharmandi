#!/usr/bin/env node
/* Unbounded fields (18 Dec 2026 audit, SEC-09).
 *
 * The company profile strings had no ceiling, the phone list had no ceiling, the production and quality
 * item lists had no ceiling, and an ad logo could point anywhere. One save could push a near-1 MiB
 * document into a page every visitor reads, and an ad could carry a logo from a host of the poster's
 * choosing.
 *
 *   node scripts/test-field-caps.mjs
 *   node scripts/test-field-caps.mjs --rules /tmp/old.rules
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';

const PORT = Number(process.env.PM_CAPS_PORT || 8123);
const PROJ = 'pharmandi';
const BASE = `http://127.0.0.1:${PORT}/v1/projects/${PROJ}/databases/(default)/documents`;
const DOCS = `projects/${PROJ}/databases/(default)/documents`;
const JAVA = process.env.PM_JAVA || (existsSync('/usr/bin/java') ? '/usr/bin/java' : 'java');
const JAR = process.env.PM_FS_JAR || homedir() + '/.cache/firebase/emulators/cloud-firestore-emulator-v1.19.8.jar';
const RULES = process.argv.includes('--rules') ? process.argv[process.argv.indexOf('--rules') + 1] : 'firebase/firestore.rules';

const DAY_MS = Date.now() - (Date.now() % 86400000);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
const token = (uid) => {
  const now = Math.floor(Date.now() / 1000);
  return b64({ alg: 'none', typ: 'JWT' }) + '.' + b64({ iss: 'https://securetoken.google.com/' + PROJ, aud: PROJ, sub: uid, user_id: uid,
    email: uid.toLowerCase() + '@example.test', email_verified: true, iat: now - 60, exp: now + 3600 }) + '.';
};
const OWNER = { authorization: 'Bearer owner', 'content-type': 'application/json' };
const H = (t) => ({ authorization: 'Bearer ' + t, 'content-type': 'application/json' });
const str = (v) => ({ stringValue: v });
const int = (v) => ({ integerValue: String(v) });
const bool = (v) => ({ booleanValue: v });
const list = (items) => ({ arrayValue: { values: items } });
const stamp = (ms) => ({ timestampValue: new Date(ms).toISOString() });
const doc = (p) => ({ name: `${DOCS}/${p}` });
const tdoc = (p) => ({ document: `${DOCS}/${p}` });
const REQ = [{ fieldPath: 'ts', setToServerValue: 'REQUEST_TIME' }];

async function seed(path, fields) {
  const r = await fetch(`${BASE}/${path}`, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields }) });
  if (!r.ok) throw new Error('seed ' + path + ' -> ' + r.status + ' ' + (await r.text()).slice(0, 200));
}
async function commit(batch, uid) {
  const r = await fetch(`${BASE}:commit`, { method: 'POST', headers: H(token(uid)), body: JSON.stringify(batch) });
  return { status: r.status, body: r.status === 200 ? '' : (await r.text()).slice(0, 120) };
}
const write = (path, fields) => ({ writes: [{ update: { ...doc(path), fields } }] });
function adBatch(uid, adId, logo, extra = {}) {
  const company = 'Test Pharma Co';
  const ad = {
    kind: str('machine'), section: str('production'), cat: str('Tablet press'), cond: str('used'),
    company: str(company), companyKey: str(company.toLowerCase()), contact: str('sales@testpharma.test'),
    title: str('Fette 1200i'), desc: str('One owner.'), location: str('Cairo'), price: int(1), cur: str('USD'),
    status: str('pending'), owner: str('P'), ownerUid: str(uid), day: str(new Date(DAY_MS).toISOString().slice(0, 10)), dayStart: stamp(DAY_MS),
  };
  if (logo) ad.logo = str(logo);
  Object.assign(ad, extra);
  return { writes: [
    { update: { ...doc('ads/' + adId), fields: ad }, updateTransforms: REQ },
    /* 28 Dec 2026: the pending counter lives on the account's own adCaps/{uid} document */
    { update: { ...doc('adCaps/' + uid), fields: { pending: int(1), ad: str(adId) } }, updateTransforms: [{ fieldPath: 'ts', setToServerValue: 'REQUEST_TIME' }] },
    { update: { ...doc(`counters/adDay_${uid}`), fields: { count: int(1), dayStart: stamp(DAY_MS) } } },
    { update: { ...doc('adCounters/' + adId), fields: { uid: str(uid), day: str('2026-12-18') } } },
    { transform: { ...tdoc(`counters/lastAd_${uid}`), fieldTransforms: REQ } },
  ] };
}

const emu = spawn(JAVA, ['-jar', JAR, '--rules=' + RULES, '--port=' + String(PORT), '--host=127.0.0.1'], { stdio: ['ignore', 'pipe', 'pipe'] });
let emuErr = '';
emu.stderr.on('data', (d) => { emuErr += d; });
async function ready() {
  for (let i = 0; i < 90; i++) { try { const r = await fetch(`${BASE}/zz`); if (r.status < 500) return true; } catch { } await sleep(500); }
  return false;
}
let fails = 0;
const check = (name, got, want, extra = '') => { const ok = got === want; if (!ok) fails++; console.log((ok ? 'PASS ' : 'FAIL ') + name + ' (got ' + got + ', want ' + want + ')' + (extra ? ' :: ' + extra : '')); };

try {
  if (!(await ready())) throw new Error('emulator did not start' + (emuErr ? ': ' + emuErr.slice(0, 300) : ''));
  await seed('accounts/CO', { plan: str('basic'), verified: bool(true), badge: str('blue') });  // 28 Dec: posting needs a badge
  await seed('companyOwners/acg', { approvedUid: str('CO') });

  let r = await commit(write('companyProfiles/acg', { nameEn: str('ACG'), nameAr: str('ا'.repeat(5000)) }), 'CO');
  check('a 5000-character company name is refused', r.status, 403, r.body);
  r = await commit(write('companyProfiles/acg', { nameEn: str('ACG'), nameAr: str('ا'.repeat(100)) }), 'CO');
  check('a normal profile is accepted', r.status, 200, r.body);

  r = await commit(write('companyContacts/acg', { phone: list(Array.from({ length: 20 }, () => str('+201000000000'))) }), 'CO');
  check('a 20-number phone list is refused', r.status, 403, r.body);
  r = await commit(write('companyContacts/acg', { phone: list([str('+201000000000'), str('+201111111111')]), email: str('info@acg.example') }), 'CO');
  check('a two-number phone list is accepted', r.status, 200, r.body);

  r = await commit(write('companyProduction/acg', { items: list(Array.from({ length: 300 }, () => str('x'))) }), 'CO');
  check('a 300-item section is refused', r.status, 403, r.body);
  r = await commit(write('companyProduction/acg', { items: list([str('Tablet press'), str('Coating')]) }), 'CO');
  check('a normal section is accepted', r.status, 200, r.body);

  r = await commit(adBatch('POSTER', 'ADL1', 'https://evil.example/track.gif'), 'POSTER');
  check('an ad logo from another host is refused', r.status, 403, r.body);
  await seed('counters/lastAd_POSTER2', { ts: stamp(Date.now() - 180000) });
  await seed('accounts/POSTER2', { plan: str('basic'), verified: bool(true), badge: str('blue') });  // 28 Dec: posting needs a badge
  r = await commit(adBatch('POSTER2', 'ADL2', 'https://pharmandi-upload.pharmandi9.workers.dev/file/logo/2026/12/abc.png'), 'POSTER2');
  check('an ad logo from our own upload host is accepted', r.status, 200, r.body);

  /* SEC-10: the badge and the owner row are keyed by slug, so the ad carries the card's slug and the
     rules look the company up by it. A multi-word company name is the case that used to miss. */
  await seed('companies/test-pharma-co', { name: str('Test Pharma Co'), verified: bool(true), badge: str('yellow') });
  await seed('companyCards/POSTER3', { name: str('Test Pharma Co'), claimCompany: str('test-pharma-co'), listed: bool(true), ts: int(1) });
  await seed('accounts/POSTER3', { plan: str('basic'), verified: bool(true), badge: str('blue') });
  await seed('counters/lastAd_POSTER3', { ts: stamp(Date.now() - 180000) });
  r = await commit(adBatch('POSTER3', 'ADL3', null, { companySlug: str('test-pharma-co') }), 'POSTER3');
  check('a sealed multi-word company without its own uid is refused', r.status, 403, r.body);
  await seed('counters/lastAd_POSTER3', { ts: stamp(Date.now() - 180000) });
  r = await commit(adBatch('POSTER3', 'ADL4', null, { companySlug: str('somebody-else'), companyUid: str('POSTER3') }), 'POSTER3');
  check("a slug that is not the poster's own card is refused", r.status, 403, r.body);
  await seed('counters/lastAd_POSTER3', { ts: stamp(Date.now() - 180000) });
  r = await commit(adBatch('POSTER3', 'ADL5', null, { companySlug: str('test-pharma-co'), companyUid: str('POSTER3') }), 'POSTER3');
  check('the card owner posting under its own slug is accepted', r.status, 200, r.body);
} finally { emu.kill('SIGKILL'); }

console.log('');
console.log(fails ? fails + ' FAILED' : 'ALL PASS');
process.exit(fails ? 1 : 0);
