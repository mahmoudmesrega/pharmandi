#!/usr/bin/env node
/* PH-37: the four gates that decide who may open a CV must answer the same question the same way.
 *
 * The question, for one company: "may this company open somebody else's approved CV?"
 * The authority is firebase/firestore.rules - the only place a read is actually refused. The other
 * three decide what people see and whether the file comes back:
 *
 *   rules        firebase/firestore.rules      cvAccess() on cvs/{id}          (the authority)
 *   worker       workers/pharmandi-upload      cvReader() on /file/cv/...      (serves the file)
 *   page         site/index.html               cvViewer()                      (draws the CV list)
 *   admin panel  site/index.html               menuHtml() "CV access Open/Closed" (what the owner is told)
 *
 * This runs the real ruleset in the Firestore emulator, and runs the real functions pulled out of the
 * Worker and the page - not a copy of their logic - so a change to any one of them shows up here as a
 * disagreement instead of as a surprise in production.
 *
 *   node scripts/test-ph37-cv-gate-parity.mjs
 *   node scripts/test-ph37-cv-gate-parity.mjs --rules path/to/firestore.rules   (another ruleset)
 *
 * Run it against a copy of the ruleset the live project enforces and the difference is the point:
 * on 12 Dec 2026 that run reported four disagreements (unverified Premium, unverified Basic with the
 * grant, and both suspended states), because the deployed ruleset does not make the verification and
 * suspend tests the repository's ruleset makes. That is why the rules have to be published before
 * the panel, the page and the Worker can be said to agree with what production enforces.
 *
 * Exits 1 when any state gets two different answers.
 */
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';

const RULES = (process.argv.includes('--rules') ? process.argv[process.argv.indexOf('--rules') + 1] : null) || 'firebase/firestore.rules';
const WORKER = 'workers/pharmandi-upload/worker.js';
const PAGE = 'site/index.html';
const PORT = Number(process.env.PM_PH37_PORT || 8091);
const PROJ = 'pharmandi';
const BASE = `http://127.0.0.1:${PORT}/v1/projects/${PROJ}/databases/(default)/documents`;

/* ---------- the real code, lifted out of the files ---------- */
function block(src, header) {
  const start = src.indexOf(header);
  if (start < 0) throw new Error('not found in source: ' + header);
  let depth = 0, i = src.indexOf('{', start);
  for (let j = i; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}') { depth--; if (depth === 0) return src.slice(start, j + 1); }
  }
  throw new Error('unbalanced braces after: ' + header);
}
function line(src, prefix) {
  const i = src.indexOf(prefix);
  if (i < 0) throw new Error('not found in source: ' + prefix);
  const end = src.indexOf('\n', i);
  return src.slice(i, end < 0 ? src.length : end);
}

const workerJs = await readFile(WORKER, 'utf8');
const workerCvReader = block(workerJs, 'async function cvReader(user)');
const workerIsAdmin = block(workerJs, 'async function isAdmin(user)');
const fieldStr = line(workerJs, 'const fieldStr =');
const fieldBool = line(workerJs, 'const fieldBool =');
const mkCvReader = new Function('accountRow', fieldStr + '\n' + fieldBool + '\n' + workerCvReader + '\nreturn cvReader;');
const mkIsAdmin = new Function('fetch', 'PROJECT_ID', workerIsAdmin + '\nreturn isAdmin;');
const restFields = acct => {
  const f = {};
  for (const [k, v] of Object.entries(acct)) f[k] = typeof v === 'boolean' ? { booleanValue: v } : { stringValue: String(v) };
  return f;
};
const workerVerdict = async acct => (await mkCvReader(async () => (acct ? restFields(acct) : null))({ uid: 'X', token: 't' }));

const pageHtml = await readFile(PAGE, 'utf8');
const pageMyAcct = block(pageHtml, 'function myAcct()');
const pageCvViewer = block(pageHtml, 'function cvViewer()');
const mkCvViewer = new Function('BE', 'MYCO', 'ownerMode', pageMyAcct + '\n' + pageCvViewer + '\nreturn cvViewer;');
const pageVerdict = (acct, isAdmin) => mkCvViewer(true, acct, !!isAdmin)().ok === true;

/* The admin card's "CV access Open/Closed" answer: the three real lines that decide it. */
const highLine = line(pageHtml, 'var high=(plan===\'premium\')');
const cvsLine = line(pageHtml, 'var cvs=');
if (!/cvGrant/.test(cvsLine)) throw new Error('the admin panel CV line changed shape; update this test');
const mkAdminVerdict = new Function('c', 'a', 'var plan=String(c.plan||\'basic\');' + highLine + '\n' + cvsLine + '\nreturn cvs===true;');
const adminVerdict = acct => mkAdminVerdict({ plan: (acct && acct.plan) || 'basic' }, acct || {});

/* ---------- the states: one company account each ---------- */
const STATES = [
  { id: 'NOACCT', label: 'signed in, no account row', acct: null },
  { id: 'UNV_PREM', label: 'not verified, Premium', acct: { plan: 'premium', verified: false } },
  { id: 'UNV_GRANT', label: 'not verified, Basic, the grant is on', acct: { plan: 'basic', verified: false, cvGrant: true } },
  { id: 'VER_FREE', label: 'verified, Free', acct: { plan: 'free', verified: true } },
  { id: 'VER_BASIC', label: 'verified, Basic', acct: { plan: 'basic', verified: true } },
  { id: 'VER_BASIC_GRANT', label: 'verified, Basic, the grant is on', acct: { plan: 'basic', verified: true, cvGrant: true } },
  { id: 'VER_PREM', label: 'verified, Premium', acct: { plan: 'premium', verified: true } },
  { id: 'VER_PLUS', label: 'verified, Premium Plus', acct: { plan: 'plus', verified: true } },
  { id: 'SUSP_PREM', label: 'suspended, verified, Premium', acct: { plan: 'premium', verified: true, suspended: true } },
  { id: 'SUSP_GRANT', label: 'suspended, verified, Basic, the grant is on', acct: { plan: 'basic', verified: true, suspended: true, cvGrant: true } }
];

/* ---------- the rules, running for real ---------- */
const sleep = ms => new Promise(r => setTimeout(r, ms));
const emu = spawn('/usr/bin/java', ['-jar', homedir() + '/.cache/firebase/emulators/cloud-firestore-emulator-v1.19.8.jar',
  '--rules=' + RULES, '--port=' + String(PORT), '--host=127.0.0.1'], { stdio: ['ignore', 'pipe', 'pipe'] });
let emuErr = '';
emu.stderr.on('data', d => { emuErr += d; });
async function ready() {
  for (let i = 0; i < 90; i++) {
    try { const r = await fetch(`${BASE}/zz`); if (r.status < 500) return true; } catch { }
    await sleep(500);
  }
  return false;
}
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
const token = uid => {
  const now = Math.floor(Date.now() / 1000);
  return b64({ alg: 'none', typ: 'JWT' }) + '.' + b64({ iss: 'https://securetoken.google.com/' + PROJ, aud: PROJ, sub: uid, user_id: uid,
    email: uid.toLowerCase() + '@example.test', email_verified: true, iat: now - 60, exp: now + 3600 }) + '.';
};
const OWNER = { authorization: 'Bearer owner', 'content-type': 'application/json' };
const H = t => ({ authorization: 'Bearer ' + t, 'content-type': 'application/json' });
const val = v => typeof v === 'boolean' ? { booleanValue: v } : typeof v === 'number' ? { integerValue: String(v) } : { stringValue: v };
async function seed(path, fields) {
  const body = { fields: {} };
  for (const [k, v] of Object.entries(fields)) body.fields[k] = val(v);
  const r = await fetch(`${BASE}/${path}`, { method: 'PATCH', headers: OWNER, body: JSON.stringify(body) });
  if (!r.ok) throw new Error('seed ' + path + ' -> ' + r.status + ' ' + (await r.text()).slice(0, 200));
}
async function read(path, uid) {
  const r = await fetch(`${BASE}/${path}`, { headers: uid ? H(token(uid)) : {} });
  return r.status === 200;
}

let rows = [], failures = 0, adminRow = null;
try {
  if (!(await ready())) throw new Error('the Firestore emulator did not start' + (emuErr ? ': ' + emuErr.slice(0, 300) : ''));
  await seed('admins/ADM', {});
  for (const s of STATES) if (s.acct) await seed('accounts/' + s.id, { company: s.label, ...s.acct });
  // one approved CV belonging to somebody else, with its private half
  await seed('cvs/CV1', { applicantUid: 'APPLICANT', status: 'approved', qual: 'pharmacist', ts: 1 });
  await seed('cvs_private/CV1', { applicantUid: 'APPLICANT', email: 'a@example.test', phone: '000', cvName: 'a.pdf',
    cvUrl: 'https://pharmandi-upload.pharmandi9.workers.dev/file/cv/APPLICANT/a.pdf', ts: 1 });

  for (const s of STATES) {
    const rules = await read('cvs/CV1', s.id);
    const worker = await workerVerdict(s.acct);
    const page = pageVerdict(s.acct, false);
    const admin = adminVerdict(s.acct);
    const answers = { rules, worker, page, admin };
    const distinct = new Set(Object.values(answers));
    if (distinct.size > 1) failures++;
    rows.push({ s, answers, agree: distinct.size === 1 });
  }
  // the owner himself, opening the same CV
  adminRow = {
    rules: await read('cvs/CV1', 'ADM'),
    worker: await mkIsAdmin(async () => ({ ok: true }), PROJ)({ uid: 'ADM', emailVerified: true, token: 't' }),
    page: pageVerdict(null, true)
  };
  if (new Set(Object.values(adminRow)).size > 1) failures++;
} finally {
  emu.kill('SIGKILL');
}

const Y = v => v ? 'yes' : 'no ';
console.log('may this company open an approved CV?\n');
console.log('  ' + 'company state'.padEnd(48) + 'rules  worker page   admin panel');
for (const r of rows) {
  console.log('  ' + r.s.label.padEnd(48) + Y(r.answers.rules) + '   ' + Y(r.answers.worker) + '   ' + Y(r.answers.page) + '   ' + Y(r.answers.admin) + (r.agree ? '' : '   <-- they disagree'));
}
console.log('  ' + 'the owner opening the same CV'.padEnd(48) + Y(adminRow.rules) + '   ' + Y(adminRow.worker) + '   ' + Y(adminRow.page) + '   (not a company question)');
console.log('\nrules = ' + RULES + ' (the authority); worker = cvReader() in ' + WORKER + ';');
console.log('page = cvViewer() and admin panel = menuHtml() CV-access line, both in ' + PAGE + '.');
if (failures) {
  console.error('\nFAIL: ' + failures + ' state(s) get different answers from the four gates.');
  process.exit(1);
}
console.log('\nPASS: all four gates answer the same way for every state.');
