#!/usr/bin/env node
/* The daily ad cap could be reset on demand (18 Dec 2026 audit, finding 2).
 *
 * The counter counters/adDay_<uid> is written by the page in the same batch as the ad, but nothing
 * stopped an account writing it on its own - to a future dayStart with count 1. The next ad then looked
 * like the first of a new window, so the cap of 20 started again as often as the account liked. The
 * claim counter had the same shape.
 *
 * This runs the real rules in the Firestore emulator and drives the attacker's sequence and the honest
 * one side by side.
 *
 *   node scripts/test-adday-reset.mjs
 *   node scripts/test-adday-reset.mjs --rules /tmp/old.rules     (to see it fail on the old rules)
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';

const PORT = Number(process.env.PM_ADDAY_PORT || 8107);
const PROJ = 'pharmandi';
const BASE = `http://127.0.0.1:${PORT}/v1/projects/${PROJ}/databases/(default)/documents`;
const DOCS = `projects/${PROJ}/databases/(default)/documents`;
const JAVA = process.env.PM_JAVA || (existsSync('/usr/bin/java') ? '/usr/bin/java' : 'java');
const JAR = process.env.PM_FS_JAR || homedir() + '/.cache/firebase/emulators/cloud-firestore-emulator-v1.19.8.jar';
const RULES = process.argv.includes('--rules') ? process.argv[process.argv.indexOf('--rules') + 1] : 'firebase/firestore.rules';

const DAY_MS = Date.now() - (Date.now() % 86400000);        // today's UTC midnight
const TOMORROW_MS = DAY_MS + 86400000;
const THREE_DAYS_AGO = DAY_MS - 3 * 86400000;
const day = (ms) => new Date(ms).toISOString().slice(0, 10);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
const token = (uid, verified = true) => {
  const now = Math.floor(Date.now() / 1000);
  return b64({ alg: 'none', typ: 'JWT' }) + '.' + b64({ iss: 'https://securetoken.google.com/' + PROJ, aud: PROJ, sub: uid, user_id: uid,
    email: uid.toLowerCase() + '@example.test', email_verified: verified, iat: now - 60, exp: now + 3600 }) + '.';
};
const OWNER = { authorization: 'Bearer owner', 'content-type': 'application/json' };
const H = (t) => ({ authorization: 'Bearer ' + t, 'content-type': 'application/json' });
const str = (v) => ({ stringValue: v });
const int = (v) => ({ integerValue: String(v) });
const bool = (v) => ({ booleanValue: v });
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
  return { status: r.status, body: r.status === 200 ? '' : (await r.text()).slice(0, 160) };
}
function adBatch(uid, adId, { dayCount = 1, dayStart = DAY_MS, pending } = {}) {
  const company = 'Test Pharma Co';
  const ad = {
    kind: str('machine'), section: str('production'), cat: str('Tablet press'), cond: str('used'),
    company: str(company), companyKey: str(company.toLowerCase()), contact: str('sales@testpharma.test'),
    title: str('Fette 1200i tablet press, 2019'), desc: str('One owner, full service history.'),
    location: str('Cairo'), price: int(45000), cur: str('USD'), status: str('pending'), owner: str('Test Poster'),
    ownerUid: str(uid), day: str(day(dayStart)), dayStart: stamp(dayStart),
  };
  return { writes: [
    { update: { ...doc('ads/' + adId), fields: ad }, updateTransforms: REQ },
    /* 28 Dec 2026: the pending counter is the account's own adCaps/{uid} document now, not a shared
       counters/pendingGlobal row - the rules have no branch for that row, so a batch that writes it is
       refused outright. The page writes {pending, ad} in the same batch as the ad. */
    /* the account's own pending counter: created with the first ad, moved by +1 for a later one */
    (pending === undefined
      ? { update: { ...doc('adCaps/' + uid), fields: { pending: int(1), ad: str(adId) } },
          updateTransforms: [{ fieldPath: 'ts', setToServerValue: 'REQUEST_TIME' }] }
      : { update: { ...doc('adCaps/' + uid), fields: { pending: int(pending), ad: str(adId) } },
          updateTransforms: [{ fieldPath: 'ts', setToServerValue: 'REQUEST_TIME' }] }),
    { update: { ...doc(`counters/adDay_${uid}`), fields: { count: int(dayCount), dayStart: stamp(dayStart) } } },
    { update: { ...doc('adCounters/' + adId), fields: { uid: str(uid), day: str(day(dayStart)) } } },
    { transform: { ...tdoc(`counters/lastAd_${uid}`), fieldTransforms: REQ } },
  ] };
}
const counterWrite = (uid, count, dayStart) => ({
  writes: [{ update: { ...doc(`counters/adDay_${uid}`), fields: { count: int(count), dayStart: stamp(dayStart) } } }],
});
const claimWrite = (uid, count, dayStart) => ({
  writes: [{ update: { ...doc(`counters/claimDay_${uid}`), fields: { count: int(count), dayStart: stamp(dayStart) } } }],
});

const emu = spawn(JAVA, ['-jar', JAR, '--rules=' + RULES, '--port=' + String(PORT), '--host=127.0.0.1'], { stdio: ['ignore', 'pipe', 'pipe'] });
let emuErr = '';
emu.stderr.on('data', (d) => { emuErr += d; });
async function ready() {
  for (let i = 0; i < 90; i++) { try { const r = await fetch(`${BASE}/zz`); if (r.status < 500) return true; } catch { } await sleep(500); }
  return false;
}
const results = [];
const check = (name, got, want, extra = '') => { results.push({ name, ok: got === want }); console.log((got === want ? 'PASS ' : 'FAIL ') + name + ' (got ' + got + ', want ' + want + ')' + (extra ? ' :: ' + extra : '')); };

try {
  if (!(await ready())) throw new Error('emulator did not start' + (emuErr ? ': ' + emuErr.slice(0, 300) : ''));
  await seed('accounts/CO', { plan: str('basic'), verified: bool(true), badge: str('blue') });  // 28 Dec: posting needs a badge

  // the honest path still works: the page's own batch, first ad of the day, then a second
  let r = await commit(adBatch('CO', 'AD1'), 'CO');
  check("the page's own batch posts the first ad of the day", r.status, 200, r.body);
  // the page's one-a-minute gap: the test moves the previous stamp back instead of waiting a minute
  await seed('counters/lastAd_CO', { ts: stamp(Date.now() - 180000) });
  await seed('adCaps/CO', { pending: int(1), cap: int(20) });
  r = await commit(adBatch('CO', 'AD2', { dayCount: 2, pending: 2 }), 'CO');
  check('a second ad the same day still posts', r.status, 200, r.body);

  // the attack: park the counter on a future window, so the next ad looks like the first of a new day
  r = await commit(counterWrite('CO', 1, TOMORROW_MS), 'CO');
  check('a counter written on its own to a FUTURE dayStart is refused', r.status, 403, r.body);

  // the attack, second shape: reset today's counter to 1 without an ad
  r = await commit(counterWrite('CO', 1, DAY_MS), 'CO');
  check('a counter reset to 1 for today, with no ad in the batch, is refused', r.status, 403, r.body);

  // and the cap is intact: the 21st ad of the day is refused
  r = await commit(adBatch('CO', 'AD21', { dayCount: 21 }), 'CO');
  check('a 21st ad in one day is still refused', r.status, 403, r.body);

  // an honest rollover after a gap of three days still works
  await seed('counters/adDay_GAP', { count: int(7), dayStart: stamp(THREE_DAYS_AGO) });
  await seed('accounts/GAP', { plan: str('basic'), verified: bool(true), badge: str('blue') });  // 28 Dec: posting needs a badge
  r = await commit(adBatch('GAP', 'AD30'), 'GAP');
  check('an account that last posted three days ago posts today', r.status, 200, r.body);

  // the same hole on the claim counter
  await seed('counters/claimDay_CC', { count: int(2), dayStart: stamp(DAY_MS) });
  r = await commit(claimWrite('CC', 1, TOMORROW_MS), 'CC');
  check('a claim counter written on its own to a future dayStart is refused', r.status, 403, r.body);
  r = await commit(claimWrite('CC', 1, DAY_MS), 'CC');
  check('a claim counter reset to 1 for today is refused', r.status, 403, r.body);
} finally {
  emu.kill('SIGKILL');
}

const failed = results.filter((x) => !x.ok);
console.log('');
console.log(failed.length ? failed.length + ' FAILED' : 'ALL PASS (' + results.length + ' checks)');
process.exit(failed.length ? 1 : 0);
