#!/usr/bin/env node
/* Section 7 flow: a candidate submits a CV, with exactly the batch the page sends.
 * node scripts/test-flow-cv-submit.mjs
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';

const PORT = Number(process.env.PM_FLOW_PORT || 8093);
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
const tdoc = p => ({ document: `${DOCS}/${p}` });  // a transform names its target in `document`, not `name`

async function seed(path, fields) {
  const r = await fetch(`${BASE}/${path}`, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields }) });
  if (!r.ok) throw new Error('seed ' + path + ' -> ' + r.status + ' ' + (await r.text()).slice(0, 200));
}
function pageBatch(uid, cvId, opts = {}) {
  const qual = opts.qual || 'pharmacy';
  const url = `https://pharmandi-upload.pharmandi9.workers.dev/file/cv/${uid}/cv-1.pdf`;
  const pub = { name: str('Test Candidate'), city: str('Cairo'), gov: str('Cairo'), qual: str(qual), qualOther: str(''),
    exp: str('3'), role: str('Production pharmacist'), expText: str('Three years on a vial line.'),
    dept: str('Quality Control'), roleKey: str('qc'), level: str('specialist'),
    hasCv: bool(true), cvUrl: str(url), applicantUid: str(uid), status: str('approved'), day: str(DAY), dayStart: stamp(DAY_MS),
    /* 31 Dec 2026: the page writes consentRef with the consent record - it is the new CV document's own
       id, set at the write (site/index.html line 11979, pub.consentRef=ref.id) - so the fixture carries
       it too, or the shape check compares a record the page no longer writes. */
    consentVersion: str('privacy-2026-12-31'), consentRef: str(cvId) };
  const priv = { applicantUid: str(uid), email: str('candidate@example.test'), phone: str('+201000000000'), cvName: str('cv-1.pdf'), cvUrl: str(url) };
  const counter = `counters/cvDay_${uid}_${DAY_MS}`;
  const writes = [
    { update: { ...doc('cvs/' + cvId), fields: pub }, updateTransforms: [{ fieldPath: 'ts', setToServerValue: 'REQUEST_TIME' }, { fieldPath: 'consentAt', setToServerValue: 'REQUEST_TIME' }] },
    { update: { ...doc('cvs_private/' + cvId), fields: priv }, updateTransforms: [{ fieldPath: 'ts', setToServerValue: 'REQUEST_TIME' }] },
    { transform: { ...tdoc(counter), fieldTransforms: [{ fieldPath: 'count', increment: int(opts.dayStep || 1) }] } },
    { transform: { ...tdoc('cv_stats/' + qual), fieldTransforms: [{ fieldPath: 'n', increment: int(1) }] } }
  ];
  if (!opts.noStatProof) writes.push({ update: { ...doc('cv_stats_private/' + qual), fields: { via: str(cvId) } } });
  return { writes };
}
async function commit(batch, uid, verified = true) {
  const r = await fetch(`${BASE}:commit`, { method: 'POST', headers: uid ? H(token(uid, verified)) : { 'content-type': 'application/json' }, body: JSON.stringify(batch) });
  return { status: r.status, body: r.status === 200 ? '' : (await r.text()).slice(0, 160) };
}
async function dayCount(uid) {
  const r = await fetch(`${BASE}/counters/cvDay_${uid}_${DAY_MS}`, { headers: OWNER });
  if (r.status === 404) return 0;
  const j = await r.json();
  return Number((j.fields && j.fields.count && j.fields.count.integerValue) || 0);
}
async function statCount(qual) {
  const r = await fetch(`${BASE}/cv_stats/${qual}`, { headers: OWNER });
  if (r.status === 404) return 0;
  const j = await r.json();
  return Number((j.fields && j.fields.n && j.fields.n.integerValue) || 0);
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

  let r = await commit(pageBatch('CAND', 'CV1'), 'CAND');
  check("a verified candidate submits the page's batch", r.status, 200, r.body);
  check('  the CV record exists', await exists('cvs/CV1'), true);
  check('  the private half exists', await exists('cvs_private/CV1'), true);
  check('  the daily counter is 1', await dayCount('CAND'), 1);
  check('  the qualification counter is 1', await statCount('pharmacy'), 1);

  r = await commit(pageBatch('UNV', 'CV2'), 'UNV', false);
  check('an unverified email is refused', r.status, 403, r.body);
  check('  and their counter did not move', await dayCount('UNV'), 0);

  r = await commit(pageBatch('SUSP', 'CV3'), 'SUSP');
  check('a suspended account is refused', r.status, 403, r.body);
  check('  and their counter did not move', await dayCount('SUSP'), 0);

  r = await commit(pageBatch('NOBODY', 'CV4'), null);
  check('a signed-out caller is refused', r.status, 403, r.body);

  r = await commit(pageBatch('GREEDY', 'CV5', { dayStep: 2 }), 'GREEDY');
  check('a counter step of two is refused', r.status, 403, r.body);
  check('  and their counter did not move', await dayCount('GREEDY'), 0);
  check('  and no CV was left behind', await exists('cvs/CV5'), false);

  r = await commit(pageBatch('NOPROOF', 'CV6', { noStatProof: true }), 'NOPROOF');
  check('a CV counter without its proof is refused', r.status, 403, r.body);
  check('  and their daily counter did not move', await dayCount('NOPROOF'), 0);
} finally { emu.kill('SIGKILL'); }

/* ---------- the page's own shape, so this test cannot drift from what the page sends ---------- */
{
  const PAGE = 'site/index.html';
  const pageHtml = readFileSync(PAGE, 'utf8');
  const block = (src, header) => {
    const start = src.indexOf(header);
    if (start < 0) throw new Error('not found in the page: ' + header);
    let depth = 0;
    for (let j = src.indexOf('{', start); j < src.length; j++) {
      if (src[j] === '{') depth++;
      else if (src[j] === '}') { depth--; if (depth === 0) return src.slice(start, j + 1); }
    }
    throw new Error('unbalanced braces after: ' + header);
  };
  const cvPublic = new Function(block(pageHtml, 'function cvPublic(c){') + '\nreturn cvPublic;')();
  const pagePubKeys = Object.keys(cvPublic({ name: 'a', city: 'b', gov: 'c', qual: 'd', exp: '1', role: 'e', expText: 'f', cvUrl: '', applicantUid: 'u', status: 'pending' }));
  const addCvSrc = block(pageHtml, 'addCv:async function(pub,priv){');
  const expectedPub = new Set(pagePubKeys.concat(addCvSrc.includes('pub.day=') ? ['day'] : [], addCvSrc.includes('pub.dayStart=') ? ['dayStart'] : [], addCvSrc.includes('pub.consentAt=') ? ['consentAt'] : []));
  const call = pageHtml.match(/BE\.addCv\(cvPublic\(rec\),\s*\{([^}]*)\}/);
  const pagePrivKeys = call ? call[1].split(',').map(x => x.split(':')[0].trim()).filter(Boolean) : [];
  const batch = pageBatch('SHAPE', 'SHAPE1');
  // ts is sent as a server-timestamp transform, not as a field, so it counts as written
  const written = w => [...Object.keys(w.update.fields), ...(w.updateTransforms || []).map(t => t.fieldPath)];
  const testPub = new Set(written(batch.writes[0]));
  const testPriv = new Set(written(batch.writes[1]));
  const same = (a, b) => a.size === b.size && [...a].every(k => b.has(k));
  check('the page still writes the public fields this test sends', same(testPub, expectedPub), true,
    'test has [' + [...testPub].sort().join(',') + '], page has [' + [...expectedPub].sort().join(',') + ']');
  check('the page still writes the private fields this test sends', same(testPriv, new Set(pagePrivKeys)), true,
    'test has [' + [...testPriv].sort().join(',') + '], page has [' + pagePrivKeys.sort().join(',') + ']');
  check('the page still writes all five documents this test sends', ['cvs_private', 'counters', "cvDay_", 'cv_stats', 'cv_stats_private']
    .every(x => addCvSrc.includes(x)), true);
  check('the page still increments both counters rather than setting them', (addCvSrc.match(/increment\(1\)/g) || []).length, 2);
}

let pass = 0;
for (const t of results) { if (t.ok) pass++; console.log(`${t.ok ? 'PASS' : 'FAIL'}  ${t.name}  expected ${t.want}, got ${t.got}${t.ok ? '' : '  ' + t.extra}`); }
console.log(`${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
