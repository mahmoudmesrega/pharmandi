#!/usr/bin/env node
/* A suspended account must not be able to write anything on the site (18 Dec 2026 audit, SEC-05).
 *
 * Every write path carried notSuspended() except two: the company's own card (its public name, city,
 * website, logo and its claim) and a plan request. So a company the owner had stopped could keep
 * changing public directory content and keep re-entering the claim queue.
 *
 *   node scripts/test-suspension-paths.mjs
 *   node scripts/test-suspension-paths.mjs --rules /tmp/old.rules
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';

const PORT = Number(process.env.PM_SUSP_PORT || 8119);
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
const stamp = (ms) => ({ timestampValue: new Date(ms).toISOString() });
const doc = (p) => ({ name: `${DOCS}/${p}` });

async function seed(path, fields) {
  const r = await fetch(`${BASE}/${path}`, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields }) });
  if (!r.ok) throw new Error('seed ' + path + ' -> ' + r.status + ' ' + (await r.text()).slice(0, 200));
}
async function commit(batch, uid) {
  const r = await fetch(`${BASE}:commit`, { method: 'POST', headers: H(token(uid)), body: JSON.stringify(batch) });
  return { status: r.status, body: r.status === 200 ? '' : (await r.text()).slice(0, 140) };
}
const cardRename = (uid, name) => ({ writes: [{ update: { ...doc(`companyCards/${uid}`), fields: { name: str(name), city: str('Cairo'), listed: bool(true), ts: int(1) } } }] });
const planRequest = (uid, id) => ({ writes: [
  { update: { ...doc(`plan_requests/${id}`), fields: {
      plan: str('premium'), planName: str('Premium'), name: str('Test Person'), company: str('Test Pharma Co'),
      email: str(uid.toLowerCase() + '@example.test'), phone: str('+201000000000'), note: str('please'),
      status: str('new'), requesterUid: str(uid), day: str(new Date(DAY_MS).toISOString().slice(0, 10)), dayStart: stamp(DAY_MS),
    } }, updateTransforms: [{ fieldPath: 'ts', setToServerValue: 'REQUEST_TIME' }] },
  { update: { ...doc(`counters/planDay_${uid}_${DAY_MS}`), fields: { count: int(1) } } },
] });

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
  await seed('accounts/SUSP', { plan: str('basic'), verified: bool(true), suspended: bool(true) });
  await seed('accounts/OK', { plan: str('basic'), verified: bool(true) });
  await seed('companyCards/SUSP', { name: str('Old Name'), city: str('Cairo'), listed: bool(true), ts: int(1) });
  await seed('companyCards/OK', { name: str('Old Name'), city: str('Cairo'), listed: bool(true), ts: int(1) });

  let r = await commit(cardRename('SUSP', 'New Name'), 'SUSP');
  check('a suspended company cannot rewrite its public card', r.status, 403, r.body);
  r = await commit(cardRename('OK', 'New Name'), 'OK');
  check('a normal company still can', r.status, 200, r.body);

  r = await commit(planRequest('SUSP', 'PR1'), 'SUSP');
  check('a suspended account cannot file a plan request', r.status, 403, r.body);
  r = await commit(planRequest('OK', 'PR2'), 'OK');
  check('a normal account still can', r.status, 200, r.body);
} finally { emu.kill('SIGKILL'); }

console.log('');
console.log(fails ? fails + ' FAILED' : 'ALL PASS');
process.exit(fails ? 1 : 0);
