#!/usr/bin/env node
/* Section 7 flow: someone applies to a job, with the batch the page sends.
 *
 * addApplication() writes applications/{id} and bumps counters/appDay_{uid}_{dayStart} by
 * one, in one batch. The rules cap that counter at ten a day, and the CV link on the
 * application must point at the applicant's own folder on the upload host.
 *
 *   node scripts/test-flow-job-application.mjs
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';

const PORT = Number(process.env.PM_FLOW_PORT || 8103);
const PROJ = 'pharmandi';
const BASE = `http://127.0.0.1:${PORT}/v1/projects/${PROJ}/databases/(default)/documents`;
const DOCS = `projects/${PROJ}/databases/(default)/documents`;
const JAVA = process.env.PM_JAVA || (existsSync('/usr/bin/java') ? '/usr/bin/java' : 'java');
const JAR = process.env.PM_FS_JAR || homedir() + '/.cache/firebase/emulators/cloud-firestore-emulator-v1.19.8.jar';
const RULES = process.argv.includes('--rules') ? process.argv[process.argv.indexOf('--rules') + 1] : 'firebase/firestore.rules';

/* The window is today's UTC day, computed when the test runs. The rules compare a record's
   dayStart against the server's own clock, so a pinned date only ever passes on that date - this
   suite was pinned to 12 Dec 2026 and had been red since the 13th. */
const DAY_MS = (() => { const d = new Date(); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()); })();
const DAY = new Date(DAY_MS).toISOString().slice(0, 10);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
const token = (uid, verified = true) => {
  const now = Math.floor(Date.now() / 1000);
  return b64({ alg: 'none', typ: 'JWT' }) + '.' + b64({ iss: 'https://securetoken.google.com/' + PROJ, aud: PROJ, sub: uid, user_id: uid,
    email: uid.toLowerCase() + '@example.test', email_verified: verified, iat: now - 60, exp: now + 3600 }) + '.';
};
const OWNER = { authorization: 'Bearer owner', 'content-type': 'application/json' };
const H = t => ({ authorization: 'Bearer ' + t, 'content-type': 'application/json' });
const str = v => ({ stringValue: v });
const int = v => ({ integerValue: String(v) });
const bool = v => ({ booleanValue: v });
const stamp = ms => ({ timestampValue: new Date(ms).toISOString() });
const doc = p => ({ name: `${DOCS}/${p}` });
const tdoc = p => ({ document: `${DOCS}/${p}` });

async function seed(path, fields) {
  const r = await fetch(`${BASE}/${path}`, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields }) });
  if (!r.ok) throw new Error('seed ' + path + ' -> ' + r.status + ' ' + (await r.text()).slice(0, 200));
}
function appBatch(uid, appId, opts = {}) {
  const rec = {
    applicantUid: str(uid), applicantName: str('Test Applicant'), applicantEmail: str('applicant@example.test'),
    job: str('Production pharmacist'), co: str('Test Pharma Co'), cv: str('cv-1.pdf'),
    cvUrl: str(opts.cvUrl !== undefined ? opts.cvUrl : `https://pharmandi-upload.pharmandi9.workers.dev/file/cv/${uid}/cv-1.pdf`),
    day: str(DAY), dayStart: stamp(DAY_MS)
  };
  if (opts.extra) rec[opts.extra] = str('x');
  return { writes: [
    { update: { ...doc('applications/' + appId), fields: rec }, updateTransforms: [{ fieldPath: 'ts', setToServerValue: 'REQUEST_TIME' }] },
    { transform: { ...tdoc(`counters/appDay_${uid}_${DAY_MS}`), fieldTransforms: [{ fieldPath: 'count', increment: int(opts.step || 1) }] } }
  ] };
}
async function commit(batch, uid, verified = true) {
  const r = await fetch(`${BASE}:commit`, { method: 'POST', headers: uid ? H(token(uid, verified)) : { 'content-type': 'application/json' }, body: JSON.stringify(batch) });
  return { status: r.status, body: r.status === 200 ? '' : (await r.text()).slice(0, 160) };
}
async function count(uid) {
  const r = await fetch(`${BASE}/counters/appDay_${uid}_${DAY_MS}`, { headers: OWNER });
  if (r.status === 404) return 0;
  const j = await r.json();
  return Number((j.fields && j.fields.count && j.fields.count.integerValue) || 0);
}
async function exists(path) { const r = await fetch(`${BASE}/${path}`, { headers: OWNER }); return r.status === 200; }

const emu = spawn(JAVA, ['-jar', JAR, '--rules=' + RULES, '--port=' + String(PORT), '--host=127.0.0.1'], { stdio: ['ignore', 'pipe', 'pipe'] });
let emuErr = '';
emu.stderr.on('data', d => { emuErr += d; });
async function ready() {
  for (let i = 0; i < 90; i++) { try { const r = await fetch(`${BASE}/zz`); if (r.status < 500) return true; } catch { } await sleep(500); }
  return false;
}
const results = [];
const check = (name, got, want, extra = '') => results.push({ name, got, want, ok: got === want, extra });
try {
  if (!(await ready())) throw new Error('emulator did not start' + (emuErr ? ': ' + emuErr.slice(0, 300) : ''));
  await seed('accounts/SUSP', { plan: str('basic'), verified: bool(true), suspended: bool(true) });
  await seed(`counters/appDay_FULL_${DAY_MS}`, { count: int(10), dayStart: stamp(DAY_MS) });

  let r = await commit(appBatch('CO', 'AP1'), 'CO');
  check("a verified applicant sends the page's application", r.status, 200, r.body);
  check('  the application exists', await exists('applications/AP1'), true);
  check('  the daily counter is 1', await count('CO'), 1);

  r = await commit(appBatch('UNV', 'AP2'), 'UNV', false);
  check('an unverified email is refused', r.status, 403, r.body);
  check('  and their counter did not move', await count('UNV'), 0);

  r = await commit(appBatch('SUSP', 'AP3'), 'SUSP');
  check('a suspended account is refused', r.status, 403, r.body);
  check('  and their counter did not move', await count('SUSP'), 0);

  r = await commit(appBatch('THEFT', 'AP4', { cvUrl: 'https://pharmandi-upload.pharmandi9.workers.dev/file/cv/SOMEONE/cv.pdf' }), 'THEFT');
  check("an application pointing at another person's CV file is refused", r.status, 403, r.body);
  check('  and their counter did not move', await count('THEFT'), 0);

  r = await commit(appBatch('EXTRA', 'AP5', { extra: 'note' }), 'EXTRA');
  check('an application with an extra field is refused', r.status, 403, r.body);

  r = await commit(appBatch('STEP', 'AP6', { step: 2 }), 'STEP');
  check('a counter step of two is refused', r.status, 403, r.body);
  check('  and their counter did not move', await count('STEP'), 0);

  r = await commit(appBatch('FULL', 'AP7'), 'FULL');
  check('an eleventh application in one day is refused', r.status, 403, r.body);
  check('  and their counter is still 10', await count('FULL'), 10);

  r = await commit(appBatch('NOBODY', 'AP8'), null);
  check('a signed-out caller is refused', r.status, 403, r.body);
} finally { emu.kill('SIGKILL'); }

/* ---------- the page and the rules this test stands on ---------- */
{
  const pageHtml = readFileSync('site/index.html', 'utf8');
  const rulesSrc = readFileSync(RULES, 'utf8');
  const block = (src, header) => {
    const start = src.indexOf(header);
    if (start < 0) throw new Error('not found: ' + header);
    let depth = 0;
    // start at the header's own opening brace, not an earlier one inside it (match /requests/{reqId} {)
    for (let j = src.indexOf('{', start + header.length - 1); j < src.length; j++) {
      if (src[j] === '{') depth++;
      else if (src[j] === '}') { depth--; if (depth === 0) return src.slice(start, j + 1); }
    }
    throw new Error('unbalanced braces after: ' + header);
  };
  const addAppSrc = block(pageHtml, 'addApplication:function(uid,r){');
  check('the page still writes the application and its day counter this test sends',
    ['applications', 'appDay_', 'increment(1)', 'applicantUid'].every(x => addAppSrc.includes(x)), true);
  check('the page still sends the name, the email and the CV link',
    ['applicantName', 'applicantEmail', 'cvUrl'].every(x => pageHtml.includes(x)), true);
  const appRule = block(rulesSrc, 'match /applications/{appId} {');
  const allowed = new Set((appRule.match(/hasOnly\(\[([^\]]*)\]\)/) || [, ''])[1].split(',').map(x => x.trim().replace(/'/g, '')).filter(Boolean));
  const sent = new Set(Object.keys(appBatch('SHAPE', 'SHAPE1').writes[0].update.fields).concat(['ts']));
  const extras = [...sent].filter(k => !allowed.has(k));
  check('every field this test sends is one the rules accept', extras.length, 0, 'not allowed: ' + extras.join(','));
  check('the rules still accept the whole set this test relies on',
    ['applicantUid', 'applicantName', 'applicantEmail', 'job', 'co', 'cv', 'cvUrl', 'day', 'dayStart', 'ts'].every(k => allowed.has(k)), true);
}

let pass = 0;
for (const t of results) { if (t.ok) pass++; console.log(`${t.ok ? 'PASS' : 'FAIL'}  ${t.name}  expected ${t.want}, got ${t.got}${t.ok ? '' : '  ' + t.extra}`); }
console.log(`${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
